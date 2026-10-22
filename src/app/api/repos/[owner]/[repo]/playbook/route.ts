import { NextRequest, NextResponse } from "next/server";
import { generatePlaybook } from "@/core/contribute/playbook";
import { getRepo, resolveCommitSha } from "@/core/github/repo";
import { resolveActor } from "@/core/auth/actor";
import { reserveGuideQuota, refundCounter, getActorQuotaUsage } from "@/core/quota/quota";
import { db } from "@/core/db/client";
import { repoPlaybooks } from "@/core/db/schema";
import { eq, and } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const actor = await resolveActor(req.cookies, req.headers);

  try {
    const meta = await getRepo(owner, repo, actor.githubToken);
    const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, actor.githubToken);

    // 1. Check Neon Postgres cache
    try {
      const [cached] = await db
        .select()
        .from(repoPlaybooks)
        .where(
          and(
            eq(repoPlaybooks.owner, owner),
            eq(repoPlaybooks.repo, repo),
            eq(repoPlaybooks.commitSha, commitSha)
          )
        )
        .limit(1);

      if (cached) {
        const res = NextResponse.json(cached.playbook);
        if (actor.cookieToSet) res.headers.set("Set-Cookie", actor.cookieToSet);
        return res;
      }
    } catch (cacheErr) {
      console.warn("repo_playbooks cache read skipped:", (cacheErr as Error).message);
    }

    // 2. Cache miss — reserve guide quota
    let reservation;
    try {
      reservation = await reserveGuideQuota(actor.id, actor.kind === "anon");
    } catch (err: unknown) {
      return NextResponse.json(
        { error: { code: "QUOTA_BACKEND_DOWN", message: (err as Error).message } },
        { status: 503 }
      );
    }

    if (!reservation.allowed) {
      const usage = await getActorQuotaUsage(actor.id, actor.kind === "anon");
      const res = NextResponse.json(
        {
          error: {
            code: "QUOTA_GUIDES_EXHAUSTED",
            message:
              actor.kind === "anon"
                ? "You have reached your daily guide limit of 5. Sign in with GitHub for 20 guides/day."
                : "You have reached your daily guide limit of 20. Quota resets at UTC midnight.",
            resetAt: usage.resetAt,
          },
        },
        { status: 429 }
      );
      if (actor.cookieToSet) res.headers.set("Set-Cookie", actor.cookieToSet);
      return res;
    }

    // 3. Generate playbook
    try {
      const playbook = await generatePlaybook(owner, repo);

      // Persist to Neon Postgres
      try {
        await db
          .insert(repoPlaybooks)
          .values({
            owner,
            repo,
            commitSha,
            playbook,
            createdAt: new Date(),
          })
          .onConflictDoNothing();
      } catch (dbErr) {
        console.warn("repo_playbooks insert skipped:", (dbErr as Error).message);
      }

      const res = NextResponse.json(playbook);
      if (actor.cookieToSet) res.headers.set("Set-Cookie", actor.cookieToSet);
      return res;
    } catch (genErr) {
      await refundCounter(actor.id, "guides", 1).catch(() => {});
      throw genErr;
    }
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    const status = (err as { status?: number }).status;
    if (
      status === 403 ||
      status === 429 ||
      msg.includes("rate limit") ||
      msg.includes("GITHUB_RATE_LIMITED")
    ) {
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
      { error: { code: "PLAYBOOK_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
