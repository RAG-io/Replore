import { NextRequest, NextResponse } from "next/server";
import { analyzeRepository } from "@/core/analysis/analyzer";
import { isRateLimitError } from "@/core/github/client";
import { getGitHubByokToken } from "@/core/github/byok";
import { GitHubBusyError } from "@/core/github/budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const token = getGitHubByokToken(req.headers);

  const url = new URL(req.url);
  const includeAi = url.searchParams.get("includeAi") === "true";
  const forceRefresh = url.searchParams.get("refresh") === "true";

  try {
    const analysis = await analyzeRepository(owner, repo, token, {
      includeAi,
      forceRefresh,
    });

    return NextResponse.json(analysis);
  } catch (err: unknown) {
    const msg = (err as Error).message || "";

    if (err instanceof GitHubBusyError) {
      return NextResponse.json({ error: { code: err.code, message: err.message, resetAt: err.resetAt } }, { status: 503 });
    }

    if (isRateLimitError(err)) {
      return NextResponse.json(
        {
          error: {
            code: "GITHUB_RATE_LIMITED",
            message:
              "GitHub API rate limit reached. Add a GitHub token in Settings or GITHUB_SERVER_PAT in .env.local for 5,000 req/hr.",
          },
        },
        { status: 429 }
      );
    }

    if (msg.includes("REPO_NOT_FOUND")) {
      return NextResponse.json(
        { error: { code: "REPO_NOT_FOUND", message: msg } },
        { status: 404 }
      );
    }

    if (msg.includes("REPO_TOO_LARGE")) {
      return NextResponse.json(
        { error: { code: "REPO_TOO_LARGE", message: msg } },
        { status: 413 }
      );
    }

    return NextResponse.json(
      { error: { code: "ANALYSIS_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
