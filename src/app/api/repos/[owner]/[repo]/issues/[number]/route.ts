import { NextRequest, NextResponse } from "next/server";
import { getIssue, getIssueComments, getIssueTimeline } from "@/core/github/issues";
import { evaluateClaimSignals } from "@/core/issues/signals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(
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

  try {
    const [issue, comments, timeline] = await Promise.all([
      getIssue(owner, repo, issueNum),
      getIssueComments(owner, repo, issueNum),
      getIssueTimeline(owner, repo, issueNum),
    ]);

    const signals = evaluateClaimSignals(issue, comments, timeline);

    return NextResponse.json({
      issue,
      comments,
      signals,
    });
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    const status = (err as { status?: number }).status;
    if (
      status === 403 || status === 429 ||
      msg.includes("rate limit") || msg.includes("Request quota exhausted") || msg.includes("GITHUB_RATE_LIMITED")
    ) {
      return NextResponse.json(
        { error: { code: "GITHUB_RATE_LIMITED", message: "GitHub API rate limit reached. Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr." } },
        { status: 429 }
      );
    }
    if (msg.startsWith("NOT_AN_ISSUE")) {
      return NextResponse.json({ error: { code: "NOT_AN_ISSUE", message: msg } }, { status: 409 });
    }
    return NextResponse.json({ error: { code: "INTERNAL", message: msg } }, { status: 500 });
  }
}
