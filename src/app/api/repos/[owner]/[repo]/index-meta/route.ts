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

  return NextResponse.json({
    commitSha: row.commitSha,
    stats: row.stats,
    workspacePackages: (row.workspacePackages as Record<string, string>) ?? {},
    languages: row.languages ?? [],
    structure: row.structure ?? [],
    indexedAt: row.indexedAt,
  });
}
