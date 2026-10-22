import { NextRequest, NextResponse } from "next/server";
import { getRepo, resolveCommitSha } from "@/core/github/repo";
import { getOrBuildRepoIndex } from "@/core/indexer/index-repo";
import { resolveActor } from "@/core/auth/actor";
import { reserveRepoQuota, refundRepo, getActorQuotaUsage } from "@/core/quota/quota";
import { db } from "@/core/db/client";
import { userRepos } from "@/core/db/schema";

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
    reservation = await reserveRepoQuota(actor.id, actor.kind === "anon", repoSlug);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: { code: "QUOTA_BACKEND_DOWN", message: (err as Error).message } },
      { status: 503 }
    );
  }

  if (!reservation.allowed) {
    const usage = await getActorQuotaUsage(actor.id, actor.kind === "anon");
    const response = NextResponse.json(
      {
        error: {
          code: "QUOTA_REPOS_EXHAUSTED",
          message:
            actor.kind === "anon"
              ? "You have reached the limit of 2 repositories per day. Sign in with GitHub for higher limits (10/day)."
              : "You have reached your daily quota of 10 repositories. Quota resets at UTC midnight.",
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
    const meta = await getRepo(owner, repo, actor.githubToken);

    const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, actor.githubToken);
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, actor.githubToken, undefined, meta.defaultBranch);

    // 2. Track opened repo for signed-in users in Neon Postgres
    if (actor.kind === "user") {
      try {
        await db
          .insert(userRepos)
          .values({
            userId: actor.id,
            owner,
            repo,
            lastOpenedAt: new Date(),
            lastBranch: meta.defaultBranch,
            pinned: false,
          })
          .onConflictDoUpdate({
            target: [userRepos.userId, userRepos.owner, userRepos.repo],
            set: {
              lastOpenedAt: new Date(),
              lastBranch: meta.defaultBranch,
            },
          });
      } catch (dbErr) {
        console.warn("user_repos tracking skipped:", (dbErr as Error).message);
      }
    }

    const response = NextResponse.json({
      status: "ready",
      owner,
      repo,
      commitSha,
      defaultBranch: meta.defaultBranch,
      fileCount: index.tree.length,
      languages: index.languages,
      structure: index.structure,
    });

    if (actor.cookieToSet) {
      response.headers.set("Set-Cookie", actor.cookieToSet);
    }

    return response;
  } catch (err: unknown) {
    // If opening was charged and failed, refund the repo slot
    if (reservation.charged) {
      await refundRepo(actor.id, repoSlug).catch(() => {});
    }

    const msg = (err as Error).message || "";
    const status = (err as { status?: number }).status;
    const isRateLimit =
      status === 403 ||
      status === 429 ||
      msg.includes("rate limit") ||
      msg.includes("Request quota exhausted") ||
      msg.includes("GITHUB_RATE_LIMITED");

    if (isRateLimit) {
      return NextResponse.json(
        {
          error: {
            code: "GITHUB_RATE_LIMITED",
            message:
              "GitHub API rate limit reached. Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr.",
          },
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      { error: { code: "INDEX_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
