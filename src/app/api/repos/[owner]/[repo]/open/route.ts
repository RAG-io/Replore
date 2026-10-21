import { NextRequest, NextResponse } from "next/server";
import { getRepo, resolveCommitSha } from "@/core/github/repo";
import { getOrBuildRepoIndex } from "@/core/indexer/index-repo";
import { getSessionAccessToken } from "@/core/auth/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;

  try {
    const sessionCookie = req.cookies.get("replore_session")?.value;
    const sessionToken = await getSessionAccessToken(sessionCookie);

    const meta = await getRepo(owner, repo, sessionToken);
    const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, sessionToken);
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, sessionToken);

    return NextResponse.json({
      status: "ready",
      owner,
      repo,
      commitSha,
      defaultBranch: meta.defaultBranch,
      fileCount: index.tree.length,
      languages: index.languages,
      structure: index.structure,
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
      { error: { code: "INDEX_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
