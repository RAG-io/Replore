import { NextRequest, NextResponse } from "next/server";
import { listIssues, ListIssuesParams, getRepoLabels } from "@/core/github/issues";
import { rankGoodFirstIssues } from "@/core/issues/good-first";
import { getSessionAccessToken } from "@/core/auth/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const { searchParams } = new URL(req.url);

  const state = (searchParams.get("state") || "open") as "open" | "closed" | "all";
  const labels = searchParams.get("labels") || undefined;
  const sort = (searchParams.get("sort") || "updated") as "created" | "updated" | "comments";
  const assignee = searchParams.get("assignee") || undefined;
  const q = searchParams.get("q") || undefined;
  const page = searchParams.get("page") ? parseInt(searchParams.get("page")!, 10) : 1;
  const preset = searchParams.get("preset");

  try {
    const sessionCookie = req.cookies.get("replore_session")?.value;
    const sessionToken = await getSessionAccessToken(sessionCookie);

    const listParams: ListIssuesParams = {
      state,
      labels,
      sort,
      assignee,
      q,
      page,
      perPage: 30,
    };

    const result = await listIssues(owner, repo, listParams, sessionToken);
    const repoLabels = await getRepoLabels(owner, repo, sessionToken);

    // If preset is good_first, rank accordingly
    let issues = result.issues;
    if (preset === "good_first") {
      const ranked = rankGoodFirstIssues(issues);
      issues = ranked.map((r) => r.issue);
    }

    return NextResponse.json({
      issues,
      labels: repoLabels,
      totalCount: result.totalCount,
      hasNextPage: result.hasNextPage,
    });
  } catch (err: unknown) {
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
      { error: { code: "GITHUB_ERROR", message: msg } },
      { status: 500 }
    );
  }
}
