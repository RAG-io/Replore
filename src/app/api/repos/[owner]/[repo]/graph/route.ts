import { NextRequest, NextResponse } from "next/server";
import {
  getLatestReadyIndexRef,
  getOrBuildRepoIndex,
  getReadyIndexVersion,
  INDEX_VERSION,
} from "@/core/indexer/index-repo";
import type { PersistedGraph } from "@/core/analysis/graph-builder";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface DiagramNode {
  id: string;
  label: string;
  fileCount: number;
  lines: number;
  isCore: boolean;
  dominantLanguage: string | null;
  topFiles: string[];
}

interface DiagramEdge {
  source: string;
  target: string;
  weight: number;
}

/**
 * GET /api/repos/[owner]/[repo]/graph
 *
 * Deterministic dependency graph from the persisted index. No GitHub or LLM
 * calls; the same commit always produces the same graph.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const requestedSha = request.nextUrl.searchParams.get("sha");

  let commitSha = requestedSha;
  if (!commitSha) {
    commitSha = (await getLatestReadyIndexRef(owner, repo))?.commitSha ?? null;
  }

  if (!commitSha) {
    return NextResponse.json(
      {
        error: {
          code: "INDEX_REQUIRED",
          message: "This repository has not been prepared yet. Open it once to build its index.",
        },
      },
      { status: 409 }
    );
  }

  const version = await getReadyIndexVersion(owner, repo, commitSha);
  if (version === null || version !== INDEX_VERSION) {
    return NextResponse.json(
      {
        error: {
          code: "INDEX_REQUIRED",
          message: "This repository needs to be opened again before its graph is available.",
        },
      },
      { status: 409 }
    );
  }

  try {
    const index = await getOrBuildRepoIndex(owner, repo, commitSha);
    if (index.commitSha !== commitSha) {
      return NextResponse.json(
        { error: { code: "INDEX_REQUIRED", message: "The requested index version is not available." } },
        { status: 409 }
      );
    }

    const persisted = (index.graph as PersistedGraph | null) ?? null;
    const nodes: DiagramNode[] = (persisted?.nodes ?? []).map((node) => ({
      id: node.id,
      label: node.id,
      fileCount: node.fileCount,
      lines: 0,
      isCore: /core|lib|api|services|models|store/i.test(node.id),
      dominantLanguage: node.dominantLanguage,
      topFiles: node.topFiles ?? [],
    }));
    const edges: DiagramEdge[] = (persisted?.edges ?? []).map((edge) => ({
      source: edge.from,
      target: edge.to,
      weight: edge.weight,
    }));

    return NextResponse.json(
      {
        owner: index.owner,
        repo: index.repo,
        commitSha: index.commitSha,
        mode: index.mode,
        graph: {
          nodes,
          edges,
          depth: persisted?.depth ?? 0,
          layout: persisted?.mode ?? "directory",
          edgeCount: persisted?.edgeCount ?? edges.length,
          unresolvedCount: persisted?.unresolvedCount ?? 0,
        },
      },
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "INDEX_FAILED",
          message: "We could not load this repository's graph. Please try again.",
        },
      },
      { status: 500 }
    );
  }
}
