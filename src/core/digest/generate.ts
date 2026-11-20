import type { RepoIndex } from "../indexer/index-repo";
import {
  buildResolverContext,
  resolveAllImports,
  type FileEdge,
} from "../analysis/import-resolver";
import { buildDigestPlan, type DigestOptions, type DigestPlan } from "./select-files";

export interface DigestContext {
  importInDegree: Map<string, number>;
  symbolCounts: Map<string, number>;
  entryPoints: string[];
  resolvedEdges: FileEdge[];
}

/**
 * Rebuilds the file-level import facts from the persisted parsed files. This is
 * deterministic and avoids an index schema change; nothing is written back.
 */
export function buildDigestContext(index: RepoIndex): DigestContext {
  const parsedFiles = index.parsedFiles ?? [];
  const pathSet = new Set(index.tree.map((entry) => entry.path));
  const resolver = buildResolverContext(pathSet, index.workspacePackages ?? {}, index.metaFiles ?? {});
  const resolved = resolveAllImports(
    parsedFiles.map((file) => ({
      path: file.path,
      language: file.language,
      imports: file.imports ?? [],
    })),
    resolver
  );

  const importInDegree = new Map<string, number>();
  for (const edge of resolved.edges) {
    importInDegree.set(edge.toPath, (importInDegree.get(edge.toPath) ?? 0) + 1);
  }

  const symbolCounts = new Map<string, number>();
  for (const file of parsedFiles) {
    symbolCounts.set(file.path, file.symbols?.length ?? 0);
  }

  const entryPointsRaw = index.entryPoints as
    | { startReading?: Array<{ path: string }> }
    | Array<{ path: string }>
    | null;
  const entryPoints = Array.isArray(entryPointsRaw)
    ? entryPointsRaw.map((item) => item.path)
    : (entryPointsRaw?.startReading ?? []).map((item) => item.path);

  return {
    importInDegree,
    symbolCounts,
    entryPoints,
    resolvedEdges: resolved.edges,
  };
}

export function planDigestFromIndex(index: RepoIndex, options: DigestOptions): DigestPlan {
  const context = buildDigestContext(index);
  return buildDigestPlan({
    tree: index.tree.map((entry) => ({ path: entry.path, size: entry.size })),
    metaFiles: index.metaFiles ?? {},
    entryPoints: context.entryPoints,
    symbolCounts: context.symbolCounts,
    importInDegree: context.importInDegree,
    options,
  });
}
