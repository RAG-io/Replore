import picomatch from "picomatch";
import { isTestPath, shouldIgnorePath } from "../indexer/filters";
import { DIGEST_LIMITS } from "../config/limits";
import {
  estimateTokens,
  scoreDensity,
  scoreFile,
  type ScoreMaxima,
} from "./score";
import { renderAsciiTree } from "./ascii-tree";

export type DigestMode = "full" | "budget";

export interface DigestEntry {
  path: string;
  size: number;
}

export interface DigestOptions {
  mode: DigestMode;
  budgetTokens?: number;
  include?: string[];
  exclude?: string[];
  pathPrefix?: string;
  maxFileKB?: number;
  excludeTests?: boolean;
  excludeGenerated?: boolean;
  includeTree?: boolean;
}

export interface DigestFile {
  path: string;
  size: number;
  why: string[];
  /** Content character cap enforced while rendering. */
  maxChars?: number;
  required: boolean;
}

export interface DigestOmittedFile {
  path: string;
  reason: string;
}

export interface DigestPlan {
  mode: DigestMode;
  budgetTokens?: number;
  files: DigestFile[];
  omitted: DigestOmittedFile[];
  omittedCount: number;
  totalCandidates: number;
  treePaths: string[];
  treeText: string;
  treeDepth: number;
  treeNotice?: string;
  warnings: string[];
}

export interface BuildDigestPlanInput {
  tree: DigestEntry[];
  metaFiles?: Record<string, string>;
  entryPoints?: string[];
  symbolCounts?: Map<string, number>;
  importInDegree?: Map<string, number>;
  options: DigestOptions;
}

const MANIFEST_NAMES = new Set([
  "package.json",
  "cargo.toml",
  "go.mod",
  "pyproject.toml",
  "requirements.txt",
  "requirements-dev.txt",
  "gemfile",
  "composer.json",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "makefile",
  "setup.cfg",
  "pipfile",
  "tsconfig.json",
  "jsconfig.json",
  "dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
]);

const MAX_README_CHARS = 4000;
const MAX_MANIFEST_CHARS = 4000;
const MAX_REQUIRED_MANIFESTS = 12;
const TREE_BUDGET_SHARE = 0.15;

function normalisePrefix(prefix: string | undefined): string {
  if (!prefix) return "";
  return prefix.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/+$/, "");
}

function underPrefix(path: string, prefix: string): boolean {
  if (!prefix) return true;
  return path === prefix || path.startsWith(`${prefix}/`);
}

function buildGlobMatchers(patterns: string[] | undefined): Array<(path: string) => boolean> {
  return (patterns ?? [])
    .map((pattern) => pattern.trim())
    .filter(Boolean)
    .map((pattern) => picomatch(pattern, { dot: true }));
}

function matchesAny(path: string, matchers: Array<(path: string) => boolean>): boolean {
  const name = path.split("/").pop() ?? path;
  return matchers.some((matcher) => matcher(path) || matcher(name));
}

export function isManifestPath(path: string): boolean {
  const name = (path.split("/").pop() ?? "").toLowerCase();
  return MANIFEST_NAMES.has(name);
}

export function isReadmePath(path: string): boolean {
  return /^README(\.[^.]+)?$/i.test(path.split("/").pop() ?? "");
}

export function isGeneratedPath(path: string): boolean {
  const normalised = path.replace(/\\/g, "/").toLowerCase();
  const segments = normalised.split("/");
  if (segments.some((segment) => segment === "dist" || segment === "build" || segment === "__generated__")) {
    return true;
  }
  const name = segments[segments.length - 1] ?? "";
  return (
    name.includes(".min.") ||
    name.endsWith(".map") ||
    name.includes(".generated.") ||
    name.endsWith(".pb.go") ||
    name.endsWith("_pb2.py")
  );
}

function depthOf(path: string): number {
  return path.split("/").length - 1;
}

function topLevelDoc(path: string): boolean {
  return !path.includes("/") && /\.(md|mdx|txt|rst)$/i.test(path);
}

function whyTags(
  file: DigestFile,
  importInDegree: Map<string, number>
): string[] {
  const tags: string[] = [];
  if (isReadmePath(file.path)) tags.push("readme");
  if (isManifestPath(file.path)) tags.push("manifest");
  if (file.required && !isReadmePath(file.path) && !isManifestPath(file.path)) {
    tags.push("entry point");
  }
  const importedBy = importInDegree.get(file.path) ?? 0;
  if (importedBy > 0) tags.push(`imported by ${importedBy}`);
  if (!file.path.includes("/")) tags.push("top-level");
  if (file.size > 0 && file.size <= 4096) tags.push("small");
  return tags.slice(0, 4);
}

function requiredRank(path: string): number {
  if (isReadmePath(path)) return 0;
  if (isManifestPath(path)) return 1;
  return 2;
}

/**
 * Computes the exact selection plan without touching the network.
 * Tokens are approximate: ceil(characters / 4).
 */
export function buildDigestPlan(input: BuildDigestPlanInput): DigestPlan {
  const { tree, metaFiles = {}, entryPoints = [], symbolCounts, importInDegree } = input;
  const options = input.options;
  const prefix = normalisePrefix(options.pathPrefix);
  const includeMatchers = buildGlobMatchers(options.include);
  const excludeMatchers = buildGlobMatchers(options.exclude);
  const maxFileBytes = (options.maxFileKB ?? 128) * 1024;
  const excludeTests = options.excludeTests !== false;
  const excludeGenerated = options.excludeGenerated !== false;

  const omitted: DigestOmittedFile[] = [];
  const candidates: DigestEntry[] = [];

  for (const entry of tree) {
    if (!underPrefix(entry.path, prefix)) continue;
    if (shouldIgnorePath(entry.path)) {
      omitted.push({ path: entry.path, reason: "ignored by default" });
      continue;
    }
    if (includeMatchers.length > 0 && !matchesAny(entry.path, includeMatchers)) {
      omitted.push({ path: entry.path, reason: "not matched by include patterns" });
      continue;
    }
    if (matchesAny(entry.path, excludeMatchers)) {
      omitted.push({ path: entry.path, reason: "excluded by pattern" });
      continue;
    }
    if (excludeTests && isTestPath(entry.path)) {
      omitted.push({ path: entry.path, reason: "test file" });
      continue;
    }
    if (excludeGenerated && isGeneratedPath(entry.path)) {
      omitted.push({ path: entry.path, reason: "generated file" });
      continue;
    }
    if (entry.size > maxFileBytes) {
      omitted.push({ path: entry.path, reason: "over size limit" });
      continue;
    }
    candidates.push(entry);
  }

  const candidateSet = new Set(candidates.map((entry) => entry.path));
  const entryPointSet = new Set(entryPoints.filter((path) => candidateSet.has(path)));

  const readmePath = candidates
    .filter((entry) => isReadmePath(entry.path))
    .sort((a, b) => depthOf(a.path) - depthOf(b.path) || a.path.localeCompare(b.path))[0]?.path;

  const manifestPaths = candidates
    .filter((entry) => isManifestPath(entry.path))
    .sort((a, b) => depthOf(a.path) - depthOf(b.path) || a.path.localeCompare(b.path))
    .slice(0, MAX_REQUIRED_MANIFESTS)
    .map((entry) => entry.path);

  const requiredPaths = new Set<string>();
  if (readmePath) requiredPaths.add(readmePath);
  for (const path of manifestPaths) requiredPaths.add(path);
  for (const path of entryPointSet) requiredPaths.add(path);

  const byPath = new Map(tree.map((entry) => [entry.path, entry]));

  const files: DigestFile[] = [];
  const selectedSet = new Set<string>();
  const warnings: string[] = [];

  const treeSourcePaths = candidates.map((entry) => entry.path);
  let treeDepth = 4;
  let treeText = "";
  let treeNotice: string | undefined;

  if (options.includeTree !== false) {
    const budget = options.budgetTokens;
    if (options.mode === "budget" && budget) {
      const treeTokenCap = Math.max(32, Math.floor(budget * TREE_BUDGET_SHARE));
      const depthOrder = [4, 3, 2, 1];
      treeText = "";
      for (const depth of depthOrder) {
        const rendered = renderAsciiTree(treeSourcePaths, {
          depth,
          showSizes: false,
          applyDefaultIgnores: false,
          maxLines: 800,
        });
        const tokens = estimateTokens(rendered.length);
        treeText = rendered;
        treeDepth = depth;
        if (tokens <= treeTokenCap) break;
      }
      const finalTokens = estimateTokens(treeText.length);
      if (treeDepth < 4 || finalTokens > treeTokenCap) {
        treeNotice =
          treeDepth < 4
            ? `The directory tree was shortened to ${treeDepth} level${treeDepth === 1 ? "" : "s"} to fit the token budget.`
            : "The directory tree was shortened to fit the token budget.";
        warnings.push(treeNotice);
      }
    } else {
      treeText = renderAsciiTree(treeSourcePaths, {
        depth: treeDepth,
        showSizes: true,
        applyDefaultIgnores: false,
        maxLines: 2000,
      });
    }
  }

  if (options.mode === "full") {
    const maxFiles = DIGEST_LIMITS.maxDigestFiles;
    const maxBytes = DIGEST_LIMITS.maxDigestBytes;
    let bytes = 0;

    const ordered = candidates
      .map((entry) => entry.path)
      .sort((a, b) => {
        if (requiredPaths.has(a) !== requiredPaths.has(b)) return requiredPaths.has(a) ? -1 : 1;
        if (requiredPaths.has(a) && requiredPaths.has(b)) {
          return requiredRank(a) - requiredRank(b) || a.localeCompare(b);
        }
        return a.localeCompare(b);
      });

    for (const path of ordered) {
      const entry = byPath.get(path)!;
      if (files.length >= maxFiles) {
        omitted.push({ path, reason: "file limit" });
        continue;
      }
      if (bytes + entry.size > maxBytes) {
        omitted.push({ path, reason: "size limit" });
        continue;
      }
      files.push({ path, size: entry.size, why: [], required: requiredPaths.has(path) });
      selectedSet.add(path);
      bytes += entry.size;
    }
    if (files.length >= maxFiles) {
      warnings.push(`The digest stopped after ${maxFiles.toLocaleString()} files.`);
    }
  } else {
    const budget = options.budgetTokens ?? 32000;
    const treeTokens = options.includeTree === false ? 0 : estimateTokens(treeText.length);
    const fileTokenBudget = Math.max(0, budget - treeTokens);
    const fileCharBudget = fileTokenBudget * 4;

    let requiredChars = 0;
    const required = candidates
      .filter((entry) => requiredPaths.has(entry.path))
      .sort((a, b) => requiredRank(a.path) - requiredRank(b.path) || a.path.localeCompare(b.path));

    for (const entry of required) {
      const knownChars = metaFiles[entry.path]?.length ?? entry.size;
      const cap = isReadmePath(entry.path)
        ? Math.min(MAX_README_CHARS, knownChars)
        : isManifestPath(entry.path)
          ? Math.min(MAX_MANIFEST_CHARS, knownChars)
          : knownChars;
      const allowed = Math.max(0, Math.min(cap, fileCharBudget - requiredChars));
      if (allowed <= 0 && files.length > 0) {
        omitted.push({ path: entry.path, reason: "token budget" });
        continue;
      }
      files.push({
        path: entry.path,
        size: entry.size,
        why: [],
        maxChars: allowed,
        required: true,
      });
      selectedSet.add(entry.path);
      requiredChars += allowed;
    }

    const remaining = candidates.filter((entry) => !selectedSet.has(entry.path));
    const maxima: ScoreMaxima = {
      importInDegree: Math.max(1, ...remaining.map((entry) => importInDegree?.get(entry.path) ?? 0)),
      symbolCount: Math.max(1, ...remaining.map((entry) => symbolCounts?.get(entry.path) ?? 0)),
      depth: Math.max(1, ...remaining.map((entry) => depthOf(entry.path))),
      estimatedTokens: Math.max(1, ...remaining.map((entry) => estimateTokens(entry.size))),
    };

    const scored = remaining
      .map((entry) => {
        const tokens = estimateTokens(entry.size);
        const score = scoreFile(
          {
            importInDegree: importInDegree?.get(entry.path) ?? 0,
            isEntryPoint: entryPointSet.has(entry.path),
            isTopLevelDoc: topLevelDoc(entry.path),
            symbolCount: symbolCounts?.get(entry.path) ?? 0,
            depth: depthOf(entry.path),
            estimatedTokens: tokens,
          },
          maxima
        );
        return { entry, tokens, score, density: scoreDensity(score, tokens) };
      })
      .sort((a, b) => b.density - a.density || a.entry.path.localeCompare(b.entry.path));

    for (const item of scored) {
      const usedChars = getUsedChars(files);
      if (usedChars + item.tokens * 4 > fileCharBudget) {
        omitted.push({ path: item.entry.path, reason: "token budget" });
        continue;
      }
      files.push({
        path: item.entry.path,
        size: item.entry.size,
        why: [],
        maxChars: item.entry.size,
        required: false,
      });
      selectedSet.add(item.entry.path);
    }
  }

  for (const file of files) {
    if (file.why.length === 0) {
      file.why = whyTags(file, importInDegree ?? new Map());
    }
  }

  const omittedSorted = [...omitted].sort((a, b) => a.path.localeCompare(b.path));
  const omittedLimit = 500;
  if (omittedSorted.length > omittedLimit) {
    warnings.push(
      `${(omittedSorted.length - omittedLimit).toLocaleString()} further files were omitted and are not listed individually.`
    );
  }

  return {
    mode: options.mode,
    budgetTokens: options.budgetTokens,
    files,
    omitted: omittedSorted.slice(0, omittedLimit),
    omittedCount: omittedSorted.length,
    totalCandidates: candidates.length,
    treePaths: treeSourcePaths,
    treeText,
    treeDepth,
    treeNotice,
    warnings,
  };
}

function getUsedChars(files: DigestFile[]): number {
  let total = 0;
  for (const file of files) {
    total += file.maxChars ?? file.size;
  }
  return total;
}
