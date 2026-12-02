import { NextRequest, NextResponse } from "next/server";
import { sameOriginError } from "@/core/http/origin";
import { z } from "zod";
import { resolveActor } from "@/core/quota/actor";
import { checkBurstLimit } from "@/core/quota/burst";
import { getActorQuotaUsage, refundCounter, reserveDigestQuota } from "@/core/quota/quota";
import {
  getLatestReadyIndexRef,
  getOrBuildRepoIndex,
  getReadyIndexVersion,
  INDEX_VERSION,
} from "@/core/indexer/index-repo";
import { streamRepoTarball } from "@/core/github/archive";
import { getGitHubByokToken } from "@/core/github/byok";
import { planDigestFromIndex } from "@/core/digest/generate";
import { renderDigest } from "@/core/digest/render";
import { DIGEST_LIMITS, GLOBAL_BREAKERS } from "@/core/config/limits";
import { cpuDeltaMs, cpuMonthKey, type CpuUsageSnapshot } from "@/core/indexer/cpu-accounting";
import { redis } from "@/core/redis/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SHA_PATTERN = /^[a-f0-9]{7,40}$/i;

const optionsSchema = z
  .object({
    sha: z.string().regex(SHA_PATTERN).optional(),
    mode: z.enum(["full", "budget"]).default("full"),
    budgetTokens: z.number().int().min(2000).max(200000).optional(),
    include: z.array(z.string().min(1).max(200)).max(30).optional(),
    exclude: z.array(z.string().min(1).max(200)).max(30).optional(),
    pathPrefix: z.string().max(300).optional(),
    maxFileKB: z.number().int().min(1).max(256).default(128),
    excludeTests: z.boolean().default(true),
    excludeGenerated: z.boolean().default(true),
    includeTree: z.boolean().default(true),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.mode === "budget" && value.budgetTokens === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["budgetTokens"],
        message: "budgetTokens is required in token-budget mode.",
      });
    }
  });

async function cpuBudgetFraction(): Promise<number> {
  try {
    const used = await redis.get<number>(cpuMonthKey());
    const usedMs = typeof used === "number" ? used : Number(used ?? 0);
    const budgetMs = GLOBAL_BREAKERS.cpuMonthlyBudgetSeconds * 1000;
    return budgetMs > 0 ? usedMs / budgetMs : 0;
  } catch {
    return 0;
  }
}

async function recordCpu(start: CpuUsageSnapshot): Promise<void> {
  const delta = cpuDeltaMs(start, process.cpuUsage());
  if (delta <= 0) return;
  try {
    await redis.incrby(cpuMonthKey(), delta);
  } catch {
    // CPU accounting is best effort.
  }
}

function jsonError(
  code: string,
  message: string,
  status: number,
  extra?: Record<string, unknown>
) {
  return NextResponse.json({ error: { code, message, ...extra } }, { status });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const crossOrigin = sameOriginError(request);
  if (crossOrigin) return crossOrigin;

  const { owner, repo } = await params;
  const cpuStart = process.cpuUsage();

  let rawBody: unknown = {};
  try {
    rawBody = await request.json();
  } catch {
    rawBody = {};
  }

  const parsed = optionsSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return jsonError(
      "INVALID_INPUT",
      "The digest options are not valid. Check the token budget and glob patterns.",
      400
    );
  }

  const actor = await resolveActor(request.cookies, request.headers);
  const options = parsed.data;

  const burst = await checkBurstLimit(actor.id, "digest", 30);
  if (!burst.allowed) {
    const response = jsonError(
      "BURST_LIMIT_EXCEEDED",
      "Too many digest requests. Wait a few seconds and try again.",
      429,
      { retryAfterSec: burst.resetSec }
    );
    response.headers.set("Retry-After", String(burst.resetSec));
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  let commitSha = options.sha;
  if (!commitSha) {
    commitSha = (await getLatestReadyIndexRef(owner, repo))?.commitSha;
  }
  if (!commitSha) {
    const response = jsonError(
      "INDEX_REQUIRED",
      "This repository has not been prepared yet. Open it once to build its index.",
      409
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  const version = await getReadyIndexVersion(owner, repo, commitSha);
  if (version === null || version !== INDEX_VERSION) {
    const response = jsonError(
      "INDEX_REQUIRED",
      "This repository needs to be opened again before a digest is available.",
      409
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  let reservation;
  try {
    reservation = await reserveDigestQuota(actor.id, actor.ipHash, 1);
  } catch {
    const response = jsonError(
      "QUOTA_BACKEND_DOWN",
      "The usage service is waking up. Your digest was not charged; please try again.",
      503
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  if (!reservation.allowed) {
    const usage = await getActorQuotaUsage(actor.id).catch(() => null);
    const response = jsonError(
      "QUOTA_DIGESTS_EXHAUSTED",
      "You have used all digests for today. Limits are per browser and per network.",
      429,
      { resetAt: usage?.resetAt, limit: reservation.limit, scope: reservation.scope }
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  let charged = true;
  try {
    const cpuFraction = await cpuBudgetFraction();
    if (cpuFraction >= GLOBAL_BREAKERS.cpuDigestRefuseThreshold) {
      await refundCounter(actor.id, "digests", 1, actor.ipHash).catch(() => {});
      charged = false;
      const response = jsonError(
        "GLOBAL_CPU_BUSY",
        "Replore is at its shared processing limit right now. Please try again shortly.",
        503
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }

    const token = getGitHubByokToken(request.headers);
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);
    if (index.commitSha !== commitSha) {
      await refundCounter(actor.id, "digests", 1, actor.ipHash).catch(() => {});
      charged = false;
      const response = jsonError(
        "INDEX_REQUIRED",
        "The requested index version is not available.",
        409
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }

    const plan = planDigestFromIndex(index, {
      mode: options.mode,
      budgetTokens: options.budgetTokens,
      include: options.include,
      exclude: options.exclude,
      pathPrefix: options.pathPrefix,
      maxFileKB: options.maxFileKB,
      excludeTests: options.excludeTests,
      excludeGenerated: options.excludeGenerated,
      includeTree: options.includeTree,
    });

    const plannedBytes = plan.files.reduce((total, file) => total + file.size, 0);
    if (plannedBytes > DIGEST_LIMITS.maxDigestBytes) {
      await refundCounter(actor.id, "digests", 1, actor.ipHash).catch(() => {});
      charged = false;
      const response = jsonError(
        "DIGEST_TOO_LARGE",
        "This digest would exceed the size limit. Use token-budget mode or exclude more files.",
        413,
        { limitBytes: DIGEST_LIMITS.maxDigestBytes }
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }

    const plannedPaths = new Set(plan.files.map((file) => file.path));
    const contents = new Map<string, string>();
    // Meta files come from the index so resolved README symlinks are available
    // even when the archive does not contain a regular file for them.
    for (const path of plannedPaths) {
      const meta = index.metaFiles[path];
      if (meta !== undefined) contents.set(path, meta);
    }
    if (plannedPaths.size > 0) {
      await streamRepoTarball(
        owner,
        repo,
        commitSha,
        token,
        (file) => {
          if (plannedPaths.has(file.path)) contents.set(file.path, file.content);
        },
        plannedPaths,
        { maxFileBytes: Math.max(options.maxFileKB * 1024, 256 * 1024) }
      );
    }

    const rendered = renderDigest({
      owner,
      repo,
      commitSha,
      plan,
      contents,
      totalFiles: index.tree.length,
    });

    const response = NextResponse.json({
      meta: {
        owner,
        repo,
        commitSha,
        mode: plan.mode,
        budgetTokens: plan.budgetTokens,
        totalFiles: index.tree.length,
        candidateCount: plan.totalCandidates,
        includedCount: rendered.includedCount,
        omittedCount: rendered.omittedCount,
        estimatedTokens: rendered.estimatedTokens,
        sizeBytes: rendered.sizeBytes,
        treeDepth: plan.treeDepth,
        treeNotice: plan.treeNotice,
        warnings: rendered.warnings,
        approximateTokens: true,
        quota: {
          used: reservation.used,
          limit: reservation.limit,
        },
      },
      files: rendered.files,
      omitted: rendered.omitted,
      text: rendered.text,
    });
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  } catch (err: unknown) {
    if (charged) {
      await refundCounter(actor.id, "digests", 1, actor.ipHash).catch(() => {});
      charged = false;
    }
    const message = (err as Error).message ?? "";
    if (message.includes("REPO_TOO_LARGE")) {
      const response = jsonError(
        "REPO_TOO_LARGE",
        "This repository is too large to analyze on the free tier. Try a smaller repository.",
        422
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }
    if (message.includes("ARCHIVE_TOO_LARGE")) {
      const response = jsonError(
        "DIGEST_TOO_LARGE",
        "The repository archive is larger than the digest limit. Try token-budget mode or exclude more files.",
        413
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }
    if (message.includes("GITHUB_RATE_LIMITED") || message.includes("rate limit")) {
      const response = jsonError(
        "GITHUB_RATE_LIMITED",
        "GitHub is asking us to slow down. Try again shortly, or add a personal GitHub token in Settings.",
        429
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }
    const response = jsonError(
      "INDEX_FAILED",
      "We could not build this digest. Please try again in a moment.",
      500
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  } finally {
    await recordCpu(cpuStart);
  }
}
