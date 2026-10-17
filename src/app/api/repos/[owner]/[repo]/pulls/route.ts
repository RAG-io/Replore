import { NextRequest, NextResponse } from "next/server";
import { listPullRequests, ListPullRequestsParams } from "@/core/prs/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const { searchParams } = new URL(req.url);

  const tab = (searchParams.get("tab") || "open") as ListPullRequestsParams["tab"];
  const page = searchParams.get("page") ? parseInt(searchParams.get("page")!, 10) : 1;

  // Extract GitHub token from Authorization header if passed from client
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;

  try {
    const result = await listPullRequests(
      owner,
      repo,
      {
        tab,
        page,
        perPage: 30,
      },
      token
    );

    return NextResponse.json(result);
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    const isRateLimit = msg.includes("GITHUB_RATE_LIMITED") || msg.includes("rate limit");

    if (isRateLimit) {
      return NextResponse.json(
        {
          error: {
            code: "GITHUB_RATE_LIMITED",
            message:
              "GitHub API rate limit reached. Add a personal GITHUB_TOKEN in Settings for 5,000 req/hr.",
          },
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      { error: { code: "GITHUB_ERROR", message: msg } },
      { status: 500 }
    );
  }
}
