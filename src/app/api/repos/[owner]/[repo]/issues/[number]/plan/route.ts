import { NextRequest, NextResponse } from "next/server";
import { generateContributionPlan } from "@/core/contribute/plan";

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

  try {
    const plan = await generateContributionPlan(owner, repo, issueNum);
    return NextResponse.json(plan);
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    const status = (err as { status?: number }).status;
    if (
      status === 403 || status === 429 ||
      msg.includes("rate limit") || msg.includes("GITHUB_RATE_LIMITED")
    ) {
      return NextResponse.json(
        { error: { code: "GITHUB_RATE_LIMITED", message: "GitHub API rate limit reached. Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr." } },
        { status: 429 }
      );
    }
    return NextResponse.json(
      { error: { code: "PLAN_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
