import { NextRequest, NextResponse } from "next/server";
import { getRepo, resolveCommitSha } from "@/core/github/repo";
import { getOrBuildRepoIndex } from "@/core/indexer/index-repo";
import { resolveActor } from "@/core/quota/actor";
import { reserveRepoQuota, refundRepo, getActorQuotaUsage } from "@/core/quota/quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const actor = await resolveActor(req.cookies, req.headers);
  const repoSlug = `${owner}/${repo}`.toLowerCase();

  // 1. Quota reservation (idempotent for already opened repos)
  let reservation;
  try {
    reservation = await reserveRepoQuota(actor.id, actor.ipHash, repoSlug);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: { code: "QUOTA_BACKEND_DOWN", message: (err as Error).message } },
      { status: 503 }
    );
  }

  if (!reservation.allowed) {
    const usage = await getActorQuotaUsage(actor.id);
    const response = NextResponse.json(
      {
        error: {
          code: "QUOTA_REPOS_EXHAUSTED",
          message: "You have reached your daily quota of repositories. Quota resets at UTC midnight.",
          resetAt: usage.resetAt,
        },
      },
      { status: 429 }
    );
    if (actor.cookieToSet) {
      response.headers.set("Set-Cookie", actor.cookieToSet);
    }
    return response;
  }

  try {
    const meta = await getRepo(owner, repo);
    const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch);
    const index = await getOrBuildRepoIndex(owner, repo, commitSha);

    const usage = await getActorQuotaUsage(actor.id);

    const response = NextResponse.json({
      status: "ready",
      owner,
      repo,
      commitSha,
      defaultBranch: meta.defaultBranch,
      fileCount: index.tree.length,
      languages: index.languages,
      structure: index.structure,
      quota: usage,
    });

    if (actor.cookieToSet) {
      response.headers.set("Set-Cookie", actor.cookieToSet);
    }

    return response;
  } catch (err: unknown) {
    // Refund repo reservation if charged on opening error
    if (reservation.charged) {
      await refundRepo(actor.id, actor.ipHash, repoSlug).catch(() => {});
    }

    const msg = (err as Error).message || "Failed to open repository";
    const status = msg.includes("GITHUB_RATE_LIMITED") ? 429 : 500;

    const response = NextResponse.json(
      { error: { code: "OPEN_FAILED", message: msg } },
      { status }
    );
    if (actor.cookieToSet) {
      response.headers.set("Set-Cookie", actor.cookieToSet);
    }
    return response;
  }
}
