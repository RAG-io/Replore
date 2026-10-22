import { NextRequest, NextResponse } from "next/server";
import { explainIssue } from "@/core/issues/explain";
import { resolveActor } from "@/core/auth/actor";
import { reserveGuideQuota, refundCounter, getActorQuotaUsage } from "@/core/quota/quota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string; number: string }> }
) {
  const { owner, repo, number } = await params;
  const issueNum = parseInt(number, 10);

  if (isNaN(issueNum)) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "Issue number must be a valid integer" } },
      { status: 400 }
    );
  }

  const actor = await resolveActor(req.cookies, req.headers);

  // 1. Reserve guide quota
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

  try {
    const explanation = await explainIssue(owner, repo, issueNum, actor.githubToken);
    const res = NextResponse.json(explanation);
    if (actor.cookieToSet) res.headers.set("Set-Cookie", actor.cookieToSet);
    return res;
  } catch (err: unknown) {
    await refundCounter(actor.id, "guides", 1).catch(() => {});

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
      { error: { code: "EXPLAIN_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
