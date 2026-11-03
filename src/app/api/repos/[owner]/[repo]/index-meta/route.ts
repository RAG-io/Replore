import { NextRequest, NextResponse } from "next/server";
import { eq, and, desc } from "drizzle-orm";
import { db } from "@/core/db/client";
import { repoIndex } from "@/core/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/repos/[owner]/[repo]/index-meta
 * Returns lightweight metadata from the most recent repo_index entry:
 * workspace packages, language breakdown, stats, and structure.
 * Returns 404 if the repo has not been indexed yet.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;

  const [row] = await db
    .select({
      commitSha: repoIndex.commitSha,
      fileCount: repoIndex.fileCount,
      dirCount: repoIndex.dirCount,
      sourceBytes: repoIndex.sourceBytes,
      tree: repoIndex.tree,
      stats: repoIndex.stats,
      workspacePackages: repoIndex.workspacePackages,
      languages: repoIndex.languages,
      structure: repoIndex.structure,
      indexedAt: repoIndex.createdAt,
    })
    .from(repoIndex)
    .where(and(eq(repoIndex.owner, owner), eq(repoIndex.repo, repo)))
    .orderBy(desc(repoIndex.createdAt))
    .limit(1);

  if (!row) {
    return NextResponse.json(
      {
        error: {
          code: "NOT_INDEXED",
          message: "This repository has not been indexed yet. Open it first to build the index.",
        },
      },
      { status: 404 }
    );
  }

  // Calculate total directories and source size from tree
  let totalDirectories = row.dirCount;
  let sourceBytes = row.sourceBytes;

  if (Array.isArray(row.tree)) {
    const dirSet = new Set<string>();
    let bytesSum = 0;
    for (const file of row.tree as { path: string; size?: number }[]) {
      bytesSum += (file.size || 0);
      const parts = file.path.split("/");
      for (let i = 1; i < parts.length; i++) {
        dirSet.add(parts.slice(0, i).join("/"));
      }
    }
    if (dirSet.size > 0) totalDirectories = dirSet.size;
    if (bytesSum > 0) sourceBytes = bytesSum;
  }

  return NextResponse.json({
    commitSha: row.commitSha,
    stats: {
      fileCount: row.fileCount,
      dirCount: totalDirectories,
      sizeBytes: sourceBytes,
      ...((row.stats as Record<string, unknown>) || {}),
    },
    workspacePackages: (row.workspacePackages as Record<string, string>) ?? {},
    languages: row.languages ?? [],
    structure: row.structure ?? [],
    indexedAt: row.indexedAt,
  });
}
