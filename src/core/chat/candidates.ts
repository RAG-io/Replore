import MiniSearch from "minisearch";
import path from "node:path";
import type { RepoIndex } from "../indexer/index-repo";
import { buildMiniSearchIndex, searchLexical } from "../indexer/lexical";
import { buildResolverContext, resolveImport } from "../analysis/import-resolver";
import { isHistoryIntent } from "./history-meta";
import { isNonTextCandidatePath } from "../indexer/filters";

// Directory segments that indicate non-primary content (benchmarks, examples, legacy versions, etc.)
const DEMOTION_SEGMENTS = [
  "/bench/", "/benchmarks/", "/benchmark/",
  "/example/", "/examples/", "/docs/", "/locale/", "/locales/",
  "/playground/", "/v2/", "/v3/",
  "/test/", "/tests/", "/__tests__/", "/test-d/", "/spec/",
];

// Keywords that, when present in the question, suppress demotion for the matching segment
const DEMOTION_EXEMPTION_KEYWORDS = [
  "bench", "benchmark", "example", "docs", "locale", "v2", "v3", "test",
];

const ROOT_MANIFESTS = [
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "requirements.txt",
  "setup.cfg",
];

/** Returns true if the path contains any demotion directory segment */
function isDemotionPath(filePath: string): boolean {
  const normalised = "/" + filePath + "/";
  return DEMOTION_SEGMENTS.some((seg) => normalised.includes(seg));
}

/** Returns true if the question text explicitly references demotion-exempt keywords */
function questionExemptsFromDemotion(question: string): boolean {
  const lower = question.toLowerCase();
  return DEMOTION_EXEMPTION_KEYWORDS.some((kw) => new RegExp(`\\b${kw}`).test(lower));
}

/** General / architecture / setup intent detection (for META rule) */
function isGeneralQuestion(question: string): boolean {
  const q = question.toLowerCase();
  return (
    q.includes("what is") ||
    q.includes("overview") ||
    q.includes("architecture") ||
    q.includes("setup") ||
    q.includes("install") ||
    q.includes("how to run") ||
    q.includes("how to use") ||
    q.includes("getting started") ||
    q.includes("readme") ||
    q.includes("structure") ||
    q.includes("layout")
  );
}

// Memoized adjacency map per RepoIndex commitSha
const adjacencyCache = new Map<string, Map<string, Set<string>>>();

function getAdjacencyMap(index: RepoIndex): Map<string, Set<string>> {
  const cacheKey = `${index.owner}/${index.repo}@${index.commitSha}`;
  const cached = adjacencyCache.get(cacheKey);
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

  // 4. MiniSearch lexical search over parsed symbols, plus path search over the
  // tree so large files excluded from AST parsing can still be retrieved.
  if (index.parsedFiles && index.parsedFiles.length > 0) {
    const searchIdx = buildMiniSearchIndex(index.parsedFiles);
    const searchHits = searchLexical(searchIdx, question, 50);
    for (const hit of searchHits) {
      candidateSet.add(hit);
    }
  }
  if (index.tree && index.tree.length > 0) {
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

  // ── Scoring / ranking layer ──────────────────────────────────────────────
  // Binary assets, lockfiles and repository templates are never evidence.
  for (const candidate of Array.from(candidateSet)) {
    if (isNonTextCandidatePath(candidate)) candidateSet.delete(candidate);
  }
  const rawCandidates = Array.from(candidateSet);

  // Determine intent flags
  const historyIntent = isHistoryIntent(question);
  const generalIntent = isGeneralQuestion(question);
  const demotionExempt = questionExemptsFromDemotion(question);

  // Question word tokens (3+ chars) for boost matching. The repository and
  // owner names are excluded so every path does not match the repo name.
  const questionWordTokens = new Set(
    question
      .toLowerCase()
      .split(/[^a-z0-9_$]+/)
      .filter((w) => w.length >= 3)
  );
  questionWordTokens.delete(index.repo.toLowerCase());
  questionWordTokens.delete(index.owner.toLowerCase());

  const wordVariants = (word: string): string[] => {
    const lower = word.toLowerCase();
    const variants = new Set([lower]);
    if (lower.endsWith("s")) variants.add(lower.slice(0, -1));
    else variants.add(lower + "s");
    return [...variants];
  };

  const matchesQuestionTerm = (candidate: string): boolean => {
    const lower = candidate.toLowerCase();
    for (const variant of wordVariants(lower)) {
      if (questionWordTokens.has(variant)) return true;
    }
    return false;
  };

  // Pinned file set: pinned files always stay at the front of the final list.
  const pinnedSet = new Set(
    pinnedFiles.filter((p) => treePathSet.has(p) && !isNonTextCandidatePath(p))
  );

  // ── DEMOTION (rule a) ────────────────────────────────────────────────────
  const demoted: string[] = [];
  const nonDemoted: string[] = [];

  for (const p of rawCandidates) {
    if (!pinnedSet.has(p) && !demotionExempt && isDemotionPath(p)) {
      demoted.push(p);
    } else {
      nonDemoted.push(p);
    }
  }

  // ── BOOST (rule b) ──────────────────────────────────────────────────────
  // Among non-demoted, boost files under src/ or core/ whose path segments or
  // basename match a question term, then files whose symbols match. Path-name
  // matches are stronger evidence than a symbol exported from several modules.
  const boostedPath: string[] = [];
  const boostedSymbol: string[] = [];
  const unranked: string[] = [];

  const fileSymbolNames = new Map<string, string[]>();
  if (index.parsedFiles) {
    for (const pf of index.parsedFiles) {
      fileSymbolNames.set(pf.path, pf.symbols.map((s) => s.name));
    }
  }

  for (const p of nonDemoted) {
    if (pinnedSet.has(p)) continue;
    const inSrcOrCore =
      p.includes("/src/") || p.includes("/core/") ||
      p.startsWith("src/") || p.startsWith("core/");
    if (inSrcOrCore) {
      const basename = path.basename(p, path.extname(p));
      const segments = p.split("/");
      const symbols = fileSymbolNames.get(p) ?? [];
      const pathMatches =
        matchesQuestionTerm(basename) ||
        segments.some((segment) => matchesQuestionTerm(segment.replace(/\.[^.]+$/, "")));
      if (pathMatches) {
        boostedPath.push(p);
        continue;
      }
      if (symbols.some((sym) => matchesQuestionTerm(sym))) {
        boostedSymbol.push(p);
        continue;
      }
    }
    unranked.push(p);
  }

  // ── META (rule c) ───────────────────────────────────────────────────────
  const metaToAdd: string[] = [];
  if (generalIntent && index.metaFiles) {
    const readmePath = Object.keys(index.metaFiles).find((p) =>
      /^README(\..+)?$/i.test(p)
    );
    if (readmePath && treePathSet.has(readmePath)) {
      metaToAdd.push(readmePath);
    }
    for (const mp of ROOT_MANIFESTS) {
      if (index.metaFiles[mp] && treePathSet.has(mp)) {
        metaToAdd.push(mp);
        break;
      }
    }
  }

  // ── Assemble final order ────────────────────────────────────────────────
  // Pinned first, then meta files, boosted source files, the remaining
  // candidates, and finally demoted benchmark/docs/locale material.
  const ordered: string[] = [];
  const seen = new Set<string>();
  const append = (items: string[]) => {
    for (const item of items) {
      if (!seen.has(item)) {
        seen.add(item);
        ordered.push(item);
      }
    }
  };
  append(Array.from(pinnedSet));
  append(metaToAdd);
  append(boostedPath);
  append(boostedSymbol);
  append(unranked);
  append(demoted);

  // ── HISTORY_META cap (rule d) ────────────────────────────────────────────
  if (historyIntent) {
    const metaFileKeys = new Set(Object.keys(index.metaFiles ?? {}));
    const codeFiles = ordered.filter((p) => !metaFileKeys.has(p) && !pinnedSet.has(p));
    const metaFiles = ordered.filter((p) => metaFileKeys.has(p) || pinnedSet.has(p));
    return [...metaFiles, ...codeFiles.slice(0, 5)];
  }

  return ordered;
}
