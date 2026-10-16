import { NextRequest, NextResponse } from "next/server";
import { getRepo, resolveCommitSha } from "@/core/github/repo";
import { getBlobContent } from "@/core/github/tree";
import { getOrBuildRepoIndex } from "@/core/indexer/index-repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const filePath = req.nextUrl.searchParams.get("path");

  if (!filePath) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "Missing file path query parameter" } },
      { status: 400 }
    );
  }

  const authHeader = req.headers.get("authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "") || undefined;

  try {
    const meta = await getRepo(owner, repo, token);
    const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, token);
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);

    // Check if in metaFiles first (e.g. README.md, package.json)
    if (index.metaFiles[filePath]) {
      const content = index.metaFiles[filePath];
      return NextResponse.json({
        path: filePath,
        content,
        lines: content.split("\n").length,
        size: Buffer.byteLength(content, "utf-8"),
        symbols: index.fileMap.get(filePath)?.symbols || [],
      });
    }

    // Look up blobSha from index.tree
    const treeEntry = index.tree.find((entry) => entry.path === filePath);
    if (!treeEntry) {
      return NextResponse.json(
        { error: { code: "FILE_NOT_FOUND", message: `File ${filePath} not found in repository tree` } },
        { status: 404 }
      );
    }

    const content = await getBlobContent(owner, repo, treeEntry.blobSha, token);
    const parsed = index.fileMap.get(filePath);

    return NextResponse.json({
      path: filePath,
      content,
      lines: content.split("\n").length,
      size: treeEntry.size,
      symbols: parsed?.symbols || [],
      language: parsed?.language,
    });
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    const status = (err as { status?: number }).status;
    const isRateLimit =
      status === 403 ||
      status === 429 ||
      msg.includes("rate limit") ||
      msg.includes("GITHUB_RATE_LIMITED");

    if (isRateLimit) {
      return NextResponse.json(
        {
          error: {
            code: "GITHUB_RATE_LIMITED",
            message: "GitHub API rate limit reached. Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr.",
          },
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      { error: { code: "FILE_LOAD_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
