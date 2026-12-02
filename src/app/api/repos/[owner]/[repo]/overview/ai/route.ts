import { NextRequest, NextResponse } from "next/server";
import { sameOriginError } from "@/core/http/origin";
import { z } from "zod";
import { resolveActor } from "@/core/quota/actor";
import { getActorQuotaUsage, refundCounter, reserveAiExtraQuota } from "@/core/quota/quota";
import { getGeminiByokKey, getGitHubByokToken } from "@/core/github/byok";
import {
  getLatestReadyIndexRef,
  getOrBuildRepoIndex,
  getReadyIndexVersion,
  INDEX_VERSION,
} from "@/core/indexer/index-repo";
import {
  generateOverviewAiUncached,
  readOverviewAiCache,
} from "@/core/analysis/overview-ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bodySchema = z.object({ sha: z.string().regex(/^[a-f0-9]{7,40}$/i).optional() }).strict();

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const crossOrigin = sameOriginError(request);
  if (crossOrigin) return crossOrigin;

  const { owner, repo } = await params;
  const actor = await resolveActor(request.cookies, request.headers);
  const apiKey = getGeminiByokKey(request.headers);
  const token = getGitHubByokToken(request.headers);

  const body = await request.json().catch(() => ({}));
  const parsedBody = bodySchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "Invalid request body." } },
      { status: 400 }
    );
  }

  let commitSha = parsedBody.data.sha;
  if (!commitSha) {
    commitSha = (await getLatestReadyIndexRef(owner, repo))?.commitSha;
  }
  if (!commitSha) {
    return NextResponse.json(
      { error: { code: "INDEX_REQUIRED", message: "Open this repository before requesting an AI summary." } },
      { status: 409 }
    );
  }

  const version = await getReadyIndexVersion(owner, repo, commitSha);
  if (version === null || version !== INDEX_VERSION) {
    return NextResponse.json(
      { error: { code: "INDEX_REQUIRED", message: "Open this repository again before requesting an AI summary." } },
      { status: 409 }
    );
  }

  const cached = await readOverviewAiCache(owner, repo, commitSha);
  if (cached) {
    const response = NextResponse.json({
      available: true,
      cached: true,
      summary: cached.summary,
      keyAreas: cached.keyAreas,
    });
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  let charged = false;
  if (!apiKey) {
    try {
      const reservation = await reserveAiExtraQuota(actor.id, actor.ipHash, 1);
      if (!reservation.allowed) {
        const usage = await getActorQuotaUsage(actor.id).catch(() => null);
        const response = NextResponse.json({
          available: false,
          cached: false,
          reason: "quota",
          resetAt: usage?.resetAt,
          limit: usage?.aiExtras.limit,
        });
        if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
        return response;
      }
      charged = true;
    } catch {
      const response = NextResponse.json({ available: false, cached: false, reason: "backend" });
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }
  }

  try {
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);
    const generated = await generateOverviewAiUncached({
      owner,
      repo,
      commitSha,
      index,
      apiKey,
      fallbackOnError: false,
    });

    if (!generated) {
      if (charged) await refundCounter(actor.id, "aiextras", 1, actor.ipHash).catch(() => {});
      const response = NextResponse.json({ available: false, cached: false, reason: "llm" });
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }

    const usage = await getActorQuotaUsage(actor.id).catch(() => null);
    const response = NextResponse.json({
      available: true,
      cached: false,
      summary: generated.summary,
      keyAreas: generated.keyAreas,
      quota: usage,
    });
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  } catch (err: unknown) {
    if (charged) await refundCounter(actor.id, "aiextras", 1, actor.ipHash).catch(() => {});
    if (((err as Error).message ?? "").includes("REPO_TOO_LARGE")) {
      const response = NextResponse.json(
        {
          error: {
            code: "REPO_TOO_LARGE",
            message: "This repository is too large to analyze on the free tier. Try a smaller repository.",
          },
        },
        { status: 422 }
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }
    const response = NextResponse.json({ available: false, cached: false, reason: "llm" });
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }
}
