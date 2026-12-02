import { NextRequest, NextResponse } from "next/server";
import { sameOriginError } from "@/core/http/origin";
import { z } from "zod";
import { resolveActor } from "@/core/quota/actor";
import { getActorQuotaUsage } from "@/core/quota/quota";
import { getGeminiByokKey, getGitHubByokToken } from "@/core/github/byok";
import {
  getLatestReadyIndexRef,
  getOrBuildRepoIndex,
  getReadyIndexVersion,
  INDEX_VERSION,
} from "@/core/indexer/index-repo";
import {
  buildDeterministicSystemDiagram,
  enrichSystemDiagram,
  getOrGenerateSystemDiagram,
  readSystemDiagramRaw,
} from "@/core/analysis/system-diagram-store";
import { buildSystemDiagramMermaid } from "@/core/analysis/system-diagram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const SHA_PATTERN = /^[a-f0-9]{7,40}$/i;
const bodySchema = z
  .object({ sha: z.string().regex(SHA_PATTERN).optional() })
  .strict();

function jsonError(code: string, message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: { code, message, ...extra } }, { status });
}

async function resolveCommit(
  request: NextRequest,
  owner: string,
  repo: string,
  bodySha?: string
): Promise<{ commitSha?: string; error?: NextResponse }> {
  const querySha = request.nextUrl.searchParams.get("sha") ?? undefined;
  const requested = bodySha ?? querySha;

  let commitSha = requested;
  if (!commitSha) {
    commitSha = (await getLatestReadyIndexRef(owner, repo))?.commitSha;
  }
  if (!commitSha) {
    return {
      error: jsonError(
        "INDEX_REQUIRED",
        "This repository has not been prepared yet. Open it once to build its index.",
        409
      ),
    };
  }

  const version = await getReadyIndexVersion(owner, repo, commitSha);
  if (version === null || version !== INDEX_VERSION) {
    return {
      error: jsonError(
        "INDEX_REQUIRED",
        "This repository needs to be opened again before its diagram is available.",
        409
      ),
    };
  }

  return { commitSha };
}

function repoTooLarge(): NextResponse {
  return jsonError(
    "REPO_TOO_LARGE",
    "This repository is too large to analyze on the free tier. Try a smaller repository.",
    422
  );
}

/** GET /api/repos/[owner]/[repo]/diagram/system — cached system design or 404. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const token = getGitHubByokToken(request.headers);
  const requestedSha = request.nextUrl.searchParams.get("sha");
  if (requestedSha && !SHA_PATTERN.test(requestedSha)) {
    return jsonError("INVALID_INPUT", "Invalid commit SHA.", 400);
  }

  const resolved = await resolveCommit(request, owner, repo);
  if (resolved.error) return resolved.error;
  const commitSha = resolved.commitSha!;

  try {
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);
    const raw = await readSystemDiagramRaw(owner, repo, commitSha, index);
    if (!raw) {
      const diagram = buildDeterministicSystemDiagram(index);
      return NextResponse.json({
        available: false,
        cached: false,
        deterministic: true,
        commitSha,
        diagram,
        mermaid: buildSystemDiagramMermaid(diagram),
        message: "AI summary unavailable, showing file structure only",
      });
    }

    const diagram = enrichSystemDiagram(index, raw);

    return NextResponse.json(
      {
        available: true,
        cached: true,
        commitSha,
        diagram,
        mermaid: buildSystemDiagramMermaid(diagram),
      },
      { headers: { "Cache-Control": "private, max-age=60" } }
    );
  } catch (err: unknown) {
    if (((err as Error).message ?? "").includes("REPO_TOO_LARGE")) {
      return repoTooLarge();
    }
    return jsonError("DIAGRAM_FAILED", "We could not load the system design.", 500);
  }
}

/** POST /api/repos/[owner]/[repo]/diagram/system — generate on a cache miss. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const crossOrigin = sameOriginError(request);
  if (crossOrigin) return crossOrigin;

  const { owner, repo } = await params;
  const actor = await resolveActor(request.cookies, request.headers);
  const apiKey = getGeminiByokKey(request.headers) ?? undefined;
  const token = getGitHubByokToken(request.headers);

  const body = await request.json().catch(() => ({}));
  const parsedBody = bodySchema.safeParse(body);
  if (!parsedBody.success) {
    const response = jsonError("INVALID_INPUT", "Invalid request body.", 400);
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  const resolved = await resolveCommit(request, owner, repo, parsedBody.data.sha);
  if (resolved.error) {
    if (actor.cookieToSet) resolved.error.headers.set("Set-Cookie", actor.cookieToSet);
    return resolved.error;
  }
  const commitSha = resolved.commitSha!;

  try {
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);
    if (index.commitSha !== commitSha) {
      const response = jsonError(
        "INDEX_REQUIRED",
        "The requested index version is not available.",
        409
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }

    const outcome = await getOrGenerateSystemDiagram({
      owner,
      repo,
      commitSha,
      index,
      actorId: actor.id,
      ipHash: actor.ipHash,
      apiKey,
      signal: request.signal,
    });

    if (outcome.status === "quota") {
      const usage = await getActorQuotaUsage(actor.id).catch(() => null);
      const response = jsonError(
        "QUOTA_AI_EXTRAS_EXHAUSTED",
        "You have used all AI summaries today. Limits are per browser and per network.",
        429,
        {
          resetAt: usage?.resetAt,
          limit: outcome.reservation.limit,
          scope: outcome.reservation.scope,
        }
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }

    if (outcome.status === "backend") {
      const response = jsonError(
        "QUOTA_BACKEND_DOWN",
        "The usage service is waking up. Your request was not charged; please try again.",
        503
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }

    if (outcome.status === "failed") {
      const response = NextResponse.json({
        available: false,
        cached: false,
        reason: outcome.reason,
        message:
          "The system design could not be generated this time. Your AI allowance was not used.",
      });
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }

    const usage = await getActorQuotaUsage(actor.id).catch(() => null);
    const response = NextResponse.json({
      available: true,
      cached: outcome.cached,
      commitSha,
      diagram: outcome.diagram,
      mermaid: buildSystemDiagramMermaid(outcome.diagram),
      quota: usage ?? undefined,
    });
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  } catch (err: unknown) {
    if (((err as Error).message ?? "").includes("REPO_TOO_LARGE")) {
      const response = repoTooLarge();
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }
    const response = NextResponse.json({
      available: false,
      cached: false,
      reason: "llm",
      message: "The system design could not be generated this time.",
    });
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }
}
