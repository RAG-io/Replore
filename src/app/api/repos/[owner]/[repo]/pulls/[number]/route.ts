import { NextRequest, NextResponse } from "next/server";
import { getPullRequestDetail } from "@/core/prs/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string; number: string }> }
) {
  const { owner, repo, number } = await params;
  const pullNumber = parseInt(number, 10);

  if (isNaN(pullNumber)) {
    return NextResponse.json({ error: { message: "Invalid pull request number" } }, { status: 400 });
  }

  const authHeader = req.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;

  try {
    const detail = await getPullRequestDetail(owner, repo, pullNumber, token);
    return NextResponse.json(detail);
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    const isRateLimit = msg.includes("GITHUB_RATE_LIMITED") || msg.includes("rate limit");

    if (isRateLimit) {
      return NextResponse.json(
        {
          error: {
            code: "GITHUB_RATE_LIMITED",
            message: "GitHub API rate limit reached. Add a GITHUB_TOKEN in Settings.",
          },
        },
        { status: 429 }
      );
    }

    return NextResponse.json({ error: { code: "GITHUB_ERROR", message: msg } }, { status: 500 });
  }
}
