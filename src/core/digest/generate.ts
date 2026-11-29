import type { RepoIndex } from "../indexer/index-repo";
import type { PersistedGraph } from "../analysis/graph-builder";
import { isTestPath } from "../indexer/filters";
import {
  buildResolverContext,
  resolveAllImports,
  type FileEdge,
} from "../analysis/import-resolver";
import {
  buildDigestPlan,
  type DigestOptions,
  type DigestPlan,
  type SymbolOutlineItem,
} from "./select-files";

export interface DigestContext {
  importInDegree: Map<string, number>;
  symbolCounts: Map<string, number>;
  symbolMap: Map<string, SymbolOutlineItem[]>;
  graphNodeDirs: Set<string>;
  entryPoints: string[];
  resolvedEdges: FileEdge[];
  barrelPaths: Set<string>;
}

/**
 * Barrel files only re-export other modules. The parser records their imports
 * but no declarations, so `index.*` / `mod.rs` files with imports and zero
 * symbols are treated as barrels and listed as one line instead of blocks.
 */
export function detectBarrelPaths(index: RepoIndex): Set<string> {
  const barrels = new Set<string>();
  for (const file of index.parsedFiles ?? []) {
    const base = (file.path.split("/").pop() ?? "").toLowerCase();
    if (!/^(index\.(ts|tsx|js|jsx|mjs|cjs)|mod\.rs)$/.test(base)) continue;
    if ((file.symbols?.length ?? 0) > 0) continue;
    if ((file.imports?.length ?? 0) === 0) continue;
    if (isTestPath(file.path)) continue;
    barrels.add(file.path);
  }
  return barrels;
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
  const symbolMap = new Map<string, SymbolOutlineItem[]>();
  for (const file of parsedFiles) {
    symbolCounts.set(file.path, file.symbols?.length ?? 0);
    if (file.symbols && file.symbols.length > 0) {
      symbolMap.set(
        file.path,
        file.symbols.map((s) => ({
          name: s.name,
          kind: s.kind,
          startLine: s.startLine,
          endLine: s.endLine,
          exported: s.exported,
          signature: s.signature,
        }))
      );
    }
  }

  const graphNodeDirs = new Set<string>();
  const persistedGraph = index.graph as PersistedGraph | null;
  if (persistedGraph?.nodes) {
    for (const node of persistedGraph.nodes) {
      graphNodeDirs.add(node.id);
    }
  }
  if (index.workspacePackages) {
    for (const pkgPath of Object.keys(index.workspacePackages)) {
      graphNodeDirs.add(pkgPath);
    }
  }

  const entryPointsRaw = index.entryPoints as
    | { detected?: Array<{ path: string }>; startReading?: Array<{ path: string }> }
    | Array<{ path: string }>
    | null;
  const entryPoints = Array.isArray(entryPointsRaw)
    ? entryPointsRaw.map((item) => item.path)
    : (entryPointsRaw?.detected ?? []).map((item) => item.path);

  return {
    importInDegree,
    symbolCounts,
    symbolMap,
    graphNodeDirs,
    entryPoints,
    resolvedEdges: resolved.edges,
    barrelPaths: detectBarrelPaths(index),
  };
}

export function planDigestFromIndex(index: RepoIndex, options: DigestOptions): DigestPlan {
  const context = buildDigestContext(index);
  return buildDigestPlan({
    tree: index.tree.map((entry) => ({ path: entry.path, size: entry.size })),
    metaFiles: index.metaFiles ?? {},
    entryPoints: context.entryPoints,
    symbolCounts: context.symbolCounts,
    symbolMap: context.symbolMap,
    graphNodeDirs: context.graphNodeDirs,
    importInDegree: context.importInDegree,
    workspacePackages: index.workspacePackages ?? {},
    resolvedEdges: context.resolvedEdges,
    barrelPaths: context.barrelPaths,
    options,
  });
}
