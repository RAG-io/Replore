import { NextRequest, NextResponse } from "next/server";
import {
  getLatestReadyIndexRef,
  getOrBuildRepoIndex,
  getReadyIndexVersion,
  INDEX_VERSION,
} from "@/core/indexer/index-repo";
import type { PersistedGraph } from "@/core/analysis/graph-builder";
import { env } from "@/core/config/env";
import { getGitHubByokToken } from "@/core/github/byok";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface DiagramNode {
  id: string;
  label: string;
  fileCount: number;
  lines: number;
  isCore: boolean;
  dominantLanguage: string | null;
  languages: Array<{ name: string; files: number }>;
  topFiles: string[];
  inWeight: number;
  outWeight: number;
}

interface DiagramEdge {
  source: string;
  target: string;
  weight: number;
  samples: Array<{ from: string; to: string }>;
}

function nodeForPath(
  path: string,
  nodeIds: Set<string>,
  mode: "workspace" | "directory",
  workspacePackages: Record<string, string>
): string | null {
  // Directory prefixes always win when present (workspace descent expands one
  // package into directory nodes while its siblings stay package ids).
  const directoryCandidates = [...nodeIds]
    .filter((id) => id !== "(other)" && id !== "(root)" && id.includes("/"))
    .sort((a, b) => b.length - a.length);
  for (const id of directoryCandidates) {
    if (path === id || path.startsWith(`${id}/`)) return id;
  }

  if (mode === "workspace") {
    const packages = Object.entries(workspacePackages)
      .filter(([id]) => nodeIds.has(id))
      .sort((a, b) => b[1].length - a[1].length);
    for (const [id, dir] of packages) {
      if (dir && (path === dir || path.startsWith(`${dir}/`))) return id;
    }
    return nodeIds.has("(other)") ? "(other)" : null;
  }

  const candidates = [...nodeIds]
    .filter((id) => id !== "(other)")
    .sort((a, b) => b.length - a.length);
  for (const id of candidates) {
    if (id === "(root)") {
      if (!path.includes("/")) return id;
    } else if (path === id || path.startsWith(`${id}/`)) {
      return id;
    }
  }
  return nodeIds.has("(other)") ? "(other)" : null;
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
  const token = getGitHubByokToken(request.headers);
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
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);
    if (index.commitSha !== commitSha) {
      return NextResponse.json(
        { error: { code: "INDEX_REQUIRED", message: "The requested index version is not available." } },
        { status: 409 }
      );
    }

    const persisted = (index.graph as PersistedGraph | null) ?? null;
    const nodeIds = new Set((persisted?.nodes ?? []).map((node) => node.id));
    const mode = persisted?.mode ?? "directory";
    const workspacePackages = index.workspacePackages ?? {};

    const statsByNode = new Map<
      string,
      { lines: number; languages: Map<string, number> }
    >();
    for (const file of index.parsedFiles ?? []) {
      const nodeId = nodeForPath(file.path, nodeIds, mode, workspacePackages);
      if (!nodeId) continue;
      const stats = statsByNode.get(nodeId) ?? { lines: 0, languages: new Map() };
      stats.lines += file.lineCount ?? 0;
      stats.languages.set(file.language, (stats.languages.get(file.language) ?? 0) + 1);
      statsByNode.set(nodeId, stats);
    }

    const nodes: DiagramNode[] = (persisted?.nodes ?? []).map((node) => {
      const stats = statsByNode.get(node.id);
      const languages = [...(stats?.languages ?? new Map<string, number>()).entries()]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, 4)
        .map(([name, files]) => ({ name, files }));
      return {
        id: node.id,
        label: node.id,
        fileCount: node.fileCount,
        lines: stats?.lines ?? 0,
        isCore: /core|lib|api|services|models|store/i.test(node.id),
        dominantLanguage: node.dominantLanguage,
        languages,
        topFiles: node.topFiles ?? [],
        inWeight: node.inWeight ?? 0,
        outWeight: node.outWeight ?? 0,
      };
    });
    const edges: DiagramEdge[] = (persisted?.edges ?? []).map((edge) => ({
      source: edge.from,
      target: edge.to,
      weight: edge.weight,
      samples: edge.samples ?? [],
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
          totalResolvedEdges: persisted?.totalResolvedEdges ?? 0,
          unresolvedPrefixes: persisted?.unresolvedPrefixes ?? {},
          minEdges: env.MIN_GRAPH_EDGES,
        },
      },
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  } catch (err: unknown) {
    if (((err as Error).message ?? "").includes("REPO_TOO_LARGE")) {
      return NextResponse.json(
        {
          error: {
            code: "REPO_TOO_LARGE",
            message: "This repository is too large to analyze on the free tier. Try a smaller repository.",
          },
        },
        { status: 422 }
      );
    }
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
