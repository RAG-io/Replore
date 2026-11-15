import MiniSearch from "minisearch";
import type { RepoIndex } from "../indexer/index-repo";
import { buildMiniSearchIndex, searchLexical } from "../indexer/lexical";
import { buildResolverContext, resolveImport } from "../analysis/import-resolver";

// Memoized adjacency map per RepoIndex commitSha
const adjacencyCache = new Map<string, Map<string, Set<string>>>();

function getAdjacencyMap(index: RepoIndex): Map<string, Set<string>> {
  const cached = adjacencyCache.get(index.commitSha);
  if (cached) return cached;

  const adj = new Map<string, Set<string>>();
  if (index.parsedFiles && index.parsedFiles.length > 0) {
    const pathSet = new Set(index.tree.map((f) => f.path));
    const resolverCtx = buildResolverContext(pathSet, index.workspacePackages || {}, index.metaFiles || {});
    for (const file of index.parsedFiles) {
      if (!adj.has(file.path)) adj.set(file.path, new Set());
      for (const imp of file.imports) {
        const resolved = resolveImport(file.path, imp, file.language, resolverCtx);
        if (resolved.kind === "internal" && resolved.toPath) {
          adj.get(file.path)!.add(resolved.toPath);
          if (!adj.has(resolved.toPath)) adj.set(resolved.toPath, new Set());
          adj.get(resolved.toPath)!.add(file.path);
        }
      }
    }
  }
  adjacencyCache.set(index.commitSha, adj);
  return adj;
}

export function generateCandidates(
  question: string,
  index: RepoIndex,
  pinnedFiles: string[] = []
): string[] {
  const candidateSet = new Set<string>();
  const treePathSet = new Set(index.tree.map((f) => f.path));

  // 1. Pinned files always placed first
  for (const pinned of pinnedFiles) {
    if (treePathSet.has(pinned)) {
      candidateSet.add(pinned);
    }
  }

  // 2. Direct path mentions in question
  const tokens = question.split(/[\s,()"'`]+/);
  for (const token of tokens) {
    if (token.includes(".") || token.includes("/")) {
      for (const entry of index.tree) {
        if (entry.path === token || entry.path.endsWith("/" + token)) {
          candidateSet.add(entry.path);
        }
      }
    }
  }

  // 3. Exact symbol matches in parsed files
  if (index.parsedFiles && index.parsedFiles.length > 0) {
    const wordTokens = new Set(
      question
        .split(/[^a-zA-Z0-9_$]+/)
        .filter((w) => w.length >= 3)
    );

    for (const file of index.parsedFiles) {
      for (const sym of file.symbols) {
        if (wordTokens.has(sym.name)) {
          candidateSet.add(file.path);
          break;
        }
      }
    }
  }

  // 4. MiniSearch lexical search
  if (index.parsedFiles && index.parsedFiles.length > 0) {
    const searchIdx = buildMiniSearchIndex(index.parsedFiles);
    const searchHits = searchLexical(searchIdx, question, 50);
    for (const hit of searchHits) {
      candidateSet.add(hit);
    }
  } else if (index.tree && index.tree.length > 0) {
    // Light mode: paths only search
    const pathSearch = new MiniSearch<{ id: string; path: string }>({
      fields: ["path"],
      storeFields: ["path"],
      searchOptions: { prefix: true, fuzzy: 0.2 },
    });
    pathSearch.addAll(index.tree.map((t, idx) => ({ id: `${idx}_${t.path}`, path: t.path })));
    const pathHits = pathSearch.search(question).slice(0, 50);
    for (const hit of pathHits) {
      candidateSet.add(hit.path);
    }
  }

  // 5. Meta files if question mentions setup/build/install/test/contribute
  const lowerQ = question.toLowerCase();
  if (
    lowerQ.includes("setup") ||
    lowerQ.includes("install") ||
    lowerQ.includes("contribute") ||
    lowerQ.includes("test") ||
    lowerQ.includes("build") ||
    lowerQ.includes("how to run") ||
    lowerQ.includes("readme")
  ) {
    for (const metaPath of Object.keys(index.metaFiles)) {
      if (treePathSet.has(metaPath)) {
        candidateSet.add(metaPath);
      }
    }
  }

  // 6. Direct import neighbours of the top 5 candidates
  const top5 = Array.from(candidateSet).slice(0, 5);
  const adj = getAdjacencyMap(index);
  for (const f of top5) {
    const neighbours = adj.get(f);
    if (neighbours) {
      for (const n of neighbours) {
        if (treePathSet.has(n)) {
          candidateSet.add(n);
        }
      }
    }
  }

  // 7. Fallback to top repository files if still fewer than 5
  if (candidateSet.size < 5) {
    if (index.parsedFiles && index.parsedFiles.length > 0) {
      for (const entry of index.parsedFiles.slice(0, 10)) {
        candidateSet.add(entry.path);
      }
    } else {
      for (const entry of index.tree.slice(0, 10)) {
        candidateSet.add(entry.path);
      }
    }
  }

  return Array.from(candidateSet);
}
