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
  outlineOnly?: boolean;
  outlineText?: string;
  /** Outline generated from source lines when no symbol metadata exists. */
  outlineFromSource?: boolean;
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

export interface SymbolOutlineItem {
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  exported?: boolean;
  signature?: string;
}

export interface BuildDigestPlanInput {
  tree: DigestEntry[];
  metaFiles?: Record<string, string>;
  entryPoints?: string[];
  symbolCounts?: Map<string, number>;
  symbolMap?: Map<string, SymbolOutlineItem[]>;
  graphNodeDirs?: Set<string>;
  importInDegree?: Map<string, number>;
  sourceFileCounts?: Map<string, number>;
  mainSourceRoot?: string;
  options: DigestOptions;
}

export const OUTLINE_MAX_TOKENS = 800;

export function formatSymbolOutline(
  symbols: SymbolOutlineItem[],
  maxTokens: number = OUTLINE_MAX_TOKENS
): string {
  const maxChars = maxTokens * 4;
  const header = "// outline";
  if (symbols.length === 0) {
    return `${header}\n// (no symbols parsed)`;
  }

  const lines: string[] = [header];
  let currentChars = header.length;

  for (let i = 0; i < symbols.length; i++) {
    const sym = symbols[i]!;
    const exp = sym.exported ? "export " : "";
    const signature = sym.signature ? ` ${sym.signature.slice(0, 100)}` : "";
    const line = `${exp}${sym.kind} ${sym.name} (lines ${sym.startLine}–${sym.endLine})${signature}`;
    const remaining = symbols.length - i;
    const truncationLine = `// … ${remaining} more symbols`;

    if (currentChars + 1 + line.length + 1 + truncationLine.length > maxChars && i > 0) {
      lines.push(truncationLine);
      return lines.join("\n");
    }

    lines.push(line);
    currentChars += 1 + line.length;
  }

  while (lines.length > 1) {
    const last = lines[lines.length - 1] ?? "";
    const body = last.replace(/^export /, "");
    if (!/[=({]$/.test(body.trim())) break;
    lines.pop();
    if (lines.length > 1) lines.push(`// … more symbols`);
  }
  return lines.join("\n");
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

export const BOILERPLATE_NAMES = new Set([
  "code_of_conduct",
  "contributing",
  "agents",
  "claude",
  "security",
  "changelog",
  "license",
  "licence",
  "funding",
  "migration",
]);

export function isBoilerplatePath(path: string): boolean {
  if (isReadmePath(path)) return false;
  // Any dotfile or file within a dot-directory (e.g. .nojekyll, .editorconfig, .gitignore, .claude/...)
  const segments = path.split("/");
  if (segments.some((seg) => seg.startsWith("."))) return true;
  const base = segments[segments.length - 1] ?? path;
  const baseWithoutExt = base.replace(/\.[^.]+$/, "").toLowerCase();
  return BOILERPLATE_NAMES.has(baseWithoutExt);
}

export const DIGEST_DEMOTION_SEGMENTS = new Set([
  "bench",
  "benchmarks",
  "tsc",
  "docs",
  "docs-v3",
  "examples",
  "example",
  "scripts",
  "test",
  "tests",
  "__tests__",
  "fixtures",
  "playground",
  "integration",
  "resolution",
  "treeshake",
]);

export function isDigestDemotedPath(filePath: string): boolean {
  const normalised = filePath.replace(/\\/g, "/").toLowerCase();
  const segments = normalised.split("/");
  return segments.some((seg) => DIGEST_DEMOTION_SEGMENTS.has(seg));
}

function isDemotionExempt(
  prefix: string,
  includeMatchers: Array<(p: string) => boolean>,
  filePath: string
): boolean {
  if (prefix) {
    const prefixLower = prefix.toLowerCase();
    for (const seg of DIGEST_DEMOTION_SEGMENTS) {
      if (prefixLower.includes(seg)) return true;
    }
  }
  if (includeMatchers.length > 0 && matchesAny(filePath, includeMatchers)) {
    return true;
  }
  return false;
}

function depthOf(path: string): number {
  return path.split("/").length - 1;
}

function topLevelDoc(path: string): boolean {
  return !path.includes("/") && isReadmePath(path);
}

function whyTags(
  file: DigestFile,
  importInDegree: Map<string, number>,
  entryPointSet?: Set<string>
): string[] {
  const tags: string[] = [];
  if (isReadmePath(file.path)) tags.push("readme");
  if (isManifestPath(file.path)) tags.push("manifest");
  if (!isReadmePath(file.path) && !isManifestPath(file.path) && entryPointSet?.has(file.path)) {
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


const DIGEST_HARD_EXCLUDED_SEGMENTS = new Set([
  "locales",
  "locale",
  "i18n",
  "translations",
  "v1",
  "v2",
  "v3",
  "legacy",
  "old",
  "wiki",
  "docs",
  "docs-v3",
  "doc",
  "documentation",
  "scratch",
  "tmp",
  "temp",
  "scripts",
]);

function isConfigFile(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.startsWith(".") ||
    lower === "config" ||
    lower.endsWith(".config.js") ||
    lower.endsWith(".config.ts") ||
    lower.endsWith(".config.json") ||
    lower === "tsconfig.json" ||
    lower === "jsconfig.json"
  );
}

function isHardExcluded(path: string, prefix: string, includeMatchers: Array<(p: string) => boolean>): boolean {
  const segments = path.toLowerCase().split("/");
  const name = segments[segments.length - 1] ?? "";
  const exempt = (seg: string) =>
    (prefix && prefix.toLowerCase().includes(seg)) ||
    (includeMatchers.length > 0);

  // root dotfiles / config files / scratch scripts
  if (segments.length === 1) {
    const rootConfigOrScratch =
      name.startsWith(".") ||
      isConfigFile(name) ||
      /\.(jsonc|ya?ml|mjs|cjs)$/i.test(name) ||
      /^(vitest|vite|biome|eslint|prettier|play|mm|tea|scratch|tmp|temp)([.-]|$)/i.test(name);
    if (rootConfigOrScratch && !exempt(name)) return true;
  }
  // package/build config files at any depth
  if (
    /^(tsconfig|jsconfig|vitest\.config|vite\.config|biome(\.jsonc)?|eslint|prettier)/i.test(name) ||
    /\.config\.(js|mjs|cjs|ts|json)$/i.test(name) ||
    /^jsr\.json$/i.test(name)
  ) {
    if (!exempt(name)) return true;
  }
  // scratch / temp / scripts
  if (segments.some((seg) => seg === "scripts" || seg === "scratch" || seg === "tmp" || seg === "temp")) {
    if (!segments.some((seg) => exempt(seg))) return true;
  }
  // locales / i18n
  if (segments.some((seg) => seg === "locales" || seg === "locale" || seg === "i18n" || seg === "translations")) {
    if (!segments.some((seg) => exempt(seg))) return true;
  }
  // legacy versions
  if (segments.some((seg) => seg === "v1" || seg === "v2" || seg === "v3" || seg === "legacy" || seg === "old")) {
    if (!segments.some((seg) => exempt(seg))) return true;
  }
  // wiki / docs
  if (segments.some((seg) => seg === "wiki" || seg === "docs" || seg === "doc" || seg === "documentation")) {
    if (!segments.some((seg) => exempt(seg))) return true;
  }
  // any hard-excluded segment
  if (segments.some((seg) => DIGEST_HARD_EXCLUDED_SEGMENTS.has(seg))) {
    if (!segments.some((seg) => exempt(seg))) return true;
  }
  return false;
}




/**
 * Names of the repo's central modules, derived generically from the files with
 * the highest import in-degree inside the main source root. A file whose stem
 * matches one of these names is a central module even if it lives in a nested
 * directory (e.g. core/parse.ts, classic/schemas.ts).
 */
function centralModuleNames(
  paths: string[],
  importInDegree: Map<string, number> | undefined,
  mainRoot: string
): Set<string> {
  const inMain = mainRoot
    ? paths.filter((path) => path === mainRoot || path.startsWith(`${mainRoot}/`))
    : paths;
  const top = [...inMain]
    .sort((a, b) => (importInDegree?.get(b) ?? 0) - (importInDegree?.get(a) ?? 0) || a.localeCompare(b))
    .slice(0, Math.max(4, Math.ceil(inMain.length * 0.08)));
  const names = new Set<string>();
  for (const path of top) {
    const base = path.split("/").pop() ?? "";
    const stem = base.replace(/\.[^.]+$/, "");
    if (stem) names.add(stem.toLowerCase());
  }
  return names;
}


function computeSourceFileCounts(paths: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const segments = path.split("/");
    for (let index = 1; index < segments.length; index++) {
      const dir = segments.slice(0, index).join("/");
      counts.set(dir, (counts.get(dir) ?? 0) + 1);
    }
  }
  return counts;
}

/** Finds the dominant source directory (e.g. packages/zod/src) generically. */
function detectMainSourceRoot(paths: string[], counts: Map<string, number>): string {
  const candidatesDirs = [...counts.entries()]
    .filter(([dir]) => {
      const name = dir.split("/").pop()?.toLowerCase() ?? "";
      return name === "src" || name === "lib" || name === "source";
    })
    .sort((a, b) => b[1] - a[1] || a[0].split("/").length - b[0].split("/").length || a[0].localeCompare(b[0]));
  return candidatesDirs[0]?.[0] ?? "";
}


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
  const allPaths = input.tree.map((entry) => entry.path);
  const earlyCounts = computeSourceFileCounts(allPaths);
  const earlyRoot = input.mainSourceRoot ?? detectMainSourceRoot(allPaths, earlyCounts);
  const earlyCentralNames = centralModuleNames(allPaths, importInDegree, earlyRoot);
  const oversizedCentralPaths = new Set<string>();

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
    if (isHardExcluded(entry.path, prefix, includeMatchers)) {
      omitted.push({ path: entry.path, reason: "excluded by default" });
      continue;
    }
    if (options.mode === "budget" && isBoilerplatePath(entry.path)) {
      if (includeMatchers.length === 0 || !matchesAny(entry.path, includeMatchers)) {
        omitted.push({ path: entry.path, reason: "boilerplate" });
        continue;
      }
    }
    if (entry.size > maxFileBytes) {
      const stem = (entry.path.split("/").pop() ?? "").replace(/\.[^.]+$/, "").toLowerCase();
      if (
        earlyCentralNames.has(stem) &&
        (importInDegree?.get(entry.path) ?? 0) > 0 &&
        entry.size <= 512 * 1024 &&
        (!earlyRoot || entry.path.startsWith(`${earlyRoot}/`))
      ) {
        oversizedCentralPaths.add(entry.path);
      } else {
        omitted.push({ path: entry.path, reason: "over size limit" });
        continue;
      }
    }
    candidates.push(entry);
  }

  // Dedupe near-identical READMEs: keep only the shallowest copy.
  const seenReadmeContent = new Set<string>();
  const readmeKeep = new Set<string>();
  const readmeEntries = candidates
    .filter((entry) => isReadmePath(entry.path))
    .sort((a, b) => depthOf(a.path) - depthOf(b.path) || a.path.localeCompare(b.path));
  for (const entry of readmeEntries) {
    const content = (metaFiles[entry.path] ?? "").slice(0, 2000);
    const key = content.trim();
    if (seenReadmeContent.has(key)) continue;
    seenReadmeContent.add(key);
    readmeKeep.add(entry.path);
  }

  // Keep at most one non-README markdown file.
  let nonReadmeMarkdownKept = false;

  const keptCandidates: DigestEntry[] = [];
  for (const entry of candidates) {
    if (isReadmePath(entry.path) && !readmeKeep.has(entry.path)) {
      omitted.push({ path: entry.path, reason: "duplicate readme" });
      continue;
    }
    const name = (entry.path.split("/").pop() ?? "").toLowerCase();
    if (!isReadmePath(entry.path) && name.endsWith(".md")) {
      if (nonReadmeMarkdownKept) {
        omitted.push({ path: entry.path, reason: "duplicate markdown" });
        continue;
      }
      nonReadmeMarkdownKept = true;
    }
    keptCandidates.push(entry);
  }
  candidates.length = 0;
  candidates.push(...keptCandidates);

  const candidateSet = new Set(candidates.map((entry) => entry.path));
  const entryPointSet = new Set(entryPoints.filter((path) => candidateSet.has(path)));

  const readmePath = candidates
    .filter((entry) => isReadmePath(entry.path))
    .sort((a, b) => depthOf(a.path) - depthOf(b.path) || a.path.localeCompare(b.path))[0]?.path;

const TOOLING_SEGMENTS = new Set([
  "bench",
  "benchmarks",
  "docs",
  "docs-v3",
  "integration",
  "test",
  "tests",
  "__tests__",
  "fixtures",
  "evals",
  "test-support",
]);

function isTsconfig(path: string): boolean {
  const base = (path.split("/").pop() ?? "").toLowerCase();
  return (base.startsWith("tsconfig") && base.endsWith(".json")) || base === "jsconfig.json";
}

function isPrivateToolingManifest(path: string): boolean {
  const parts = path.toLowerCase().split("/");
  return parts.some((part) => TOOLING_SEGMENTS.has(part));
}

  const manifestPaths = candidates
    .filter((entry) => {
      if (!isManifestPath(entry.path)) return false;
      // Exclude tsconfig files unless pathPrefix explicitly names them
      if (isTsconfig(entry.path)) {
        if (!prefix || (!prefix.toLowerCase().includes("tsconfig") && !prefix.toLowerCase().includes("jsconfig"))) {
          return false;
        }
      }
      // Exclude private bench/docs/integration/test-support packages
      if (isPrivateToolingManifest(entry.path)) return false;
      // Include root manifest
      if (depthOf(entry.path) === 0) return true;
      // Include manifests of packages that are graph nodes of the main code only
      if (input.graphNodeDirs && input.graphNodeDirs.size > 0) {
        const pkgDir = entry.path.split("/").slice(0, -1).join("/");
        return input.graphNodeDirs.has(pkgDir);
      }
      return true;
    })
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

  const localeSegments = new Set(["locales", "locale", "i18n", "translations"]);
  const summaryDirs = new Map<string, number>();
  const localePaths: string[] = [];
  for (const entry of input.tree) {
    if (!underPrefix(entry.path, prefix)) continue;
    const segments = entry.path.toLowerCase().split("/");
    const index = segments.findIndex((segment) => localeSegments.has(segment));
    if (index < 0) continue;
    const dir = entry.path.split("/").slice(0, index + 1).join("/");
    summaryDirs.set(dir, (summaryDirs.get(dir) ?? 0) + 1);
    if (!localePaths.includes(dir)) localePaths.push(`${dir}/__hidden__`);
  }

  const treeSourcePaths = [...candidates.map((entry) => entry.path), ...localePaths];
  const sourceFileCounts = input.sourceFileCounts ?? computeSourceFileCounts(treeSourcePaths);
  const mainSourceRoot = input.mainSourceRoot ?? detectMainSourceRoot(treeSourcePaths, sourceFileCounts);
  const centralNames = centralModuleNames(treeSourcePaths, importInDegree, mainSourceRoot);
  const collapsedTopFiles = new Map<string, Array<{ path: string; degree: number }>>();
  if (input.importInDegree) {
    for (const entry of candidates) {
      const dir = entry.path.includes("/") ? entry.path.slice(0, entry.path.lastIndexOf("/")) : "";
      const degree = input.importInDegree.get(entry.path) ?? 0;
      const list = collapsedTopFiles.get(dir) ?? [];
      list.push({ path: entry.path, degree });
      collapsedTopFiles.set(dir, list);
    }
    for (const [dir, list] of collapsedTopFiles) {
      collapsedTopFiles.set(dir, list.sort((a, b) => b.degree - a.degree || a.path.localeCompare(b.path)));
    }
  }

  const treeRankOptions = {
    sourceFileCounts,
    mainSourceRoot,
    graphNodeDirs: input.graphNodeDirs,
    importInDegree: input.importInDegree,
    summaryDirs,
    collapsedTopFiles,
  };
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
          applyDefaultIgnores: true,
          maxLines: Math.max(16, Math.floor(treeTokenCap / 6)),
          importanceSort: true,
          priorityDirs: entryPointSet,
          ...treeRankOptions,
        });
        const tokens = estimateTokens(rendered.length);
        treeText = rendered;
        treeDepth = depth;
        if (tokens <= treeTokenCap) break;
      }
      const finalTokens = estimateTokens(treeText.length);
      if (!treeNotice && /… \d+ more/.test(treeText)) {
        treeNotice = "The directory tree was shortened to fit the token budget.";
        warnings.push(treeNotice);
      }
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
        applyDefaultIgnores: true,
        maxLines: 2000,
        importanceSort: true,
        priorityDirs: entryPointSet,
        ...treeRankOptions,
      });
    }
  }

  if (options.mode === "full") {
    const maxFiles = DIGEST_LIMITS.maxDigestFiles;
    const maxBytes = DIGEST_LIMITS.maxDigestBytes;
    let bytes = 0;

    const ordered = candidates
      .filter((entry) => !isManifestPath(entry.path) || requiredPaths.has(entry.path))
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
      const isReadme = isReadmePath(entry.path);
      const isManifest = isManifestPath(entry.path);
      const symbols = input.symbolMap?.get(entry.path);
      const isOutlineCandidate = !isReadme && !isManifest && !!(symbols && symbols.length > 0);

      let effectiveChars = knownChars;
      let outlineText: string | undefined;
      let isOutline = false;

      if (isOutlineCandidate && estimateTokens(knownChars) > 3000) {
        outlineText = formatSymbolOutline(symbols!);
        effectiveChars = outlineText.length;
        isOutline = true;
      }

      let cap = isReadme
        ? Math.min(MAX_README_CHARS, knownChars)
        : isManifest
          ? Math.min(MAX_MANIFEST_CHARS, knownChars)
          : effectiveChars;

      if (requiredChars + cap > fileCharBudget) {
        if (!isOutline && isOutlineCandidate) {
          const altOutline = formatSymbolOutline(symbols!);
          if (requiredChars + altOutline.length <= fileCharBudget) {
            outlineText = altOutline;
            isOutline = true;
            cap = altOutline.length;
          } else {
            omitted.push({ path: entry.path, reason: "token budget" });
            continue;
          }
        } else if (isReadme) {
          const allowed = Math.max(0, fileCharBudget - requiredChars);
          if (allowed <= 0 && files.length > 0) {
            omitted.push({ path: entry.path, reason: "token budget" });
            continue;
          }
          cap = allowed;
        } else {
          omitted.push({ path: entry.path, reason: "token budget" });
          continue;
        }
      }

      const why: string[] = [];
      if (isOutline) why.push("outline");
      files.push({
        path: entry.path,
        size: effectiveChars,
        why,
        maxChars: cap,
        required: true,
        outlineOnly: isOutline,
        outlineText,
      });
      selectedSet.add(entry.path);
      requiredChars += cap;
    }

    const remaining = candidates.filter((entry) => {
      if (selectedSet.has(entry.path)) return false;
      if (isManifestPath(entry.path)) {
        omitted.push({ path: entry.path, reason: "excluded manifest" });
        return false;
      }
      return true;
    });
    const maxima: ScoreMaxima = {
      importInDegree: Math.max(1, ...remaining.map((entry) => importInDegree?.get(entry.path) ?? 0)),
      symbolCount: Math.max(1, ...remaining.map((entry) => symbolCounts?.get(entry.path) ?? 0)),
      depth: Math.max(1, ...remaining.map((entry) => depthOf(entry.path))),
      estimatedTokens: Math.max(1, ...remaining.map((entry) => estimateTokens(entry.size))),
    };

    const scored = remaining
      .map((entry) => {
        const rawTokens = estimateTokens(entry.size);
        const symbols = input.symbolMap?.get(entry.path);
        const isOutlineCand = !!(symbols && symbols.length > 0);
        const isCoreOrSchemas =
          entry.path.endsWith("/core.ts") ||
          entry.path.endsWith("/schemas.ts") ||
          entry.path === "core.ts" ||
          entry.path === "schemas.ts";
        const willOutline = isOutlineCand && (rawTokens > 3000 || isCoreOrSchemas);
        const effectiveTokens = willOutline ? Math.min(rawTokens, 800) : rawTokens;
        const fileSymbols = input.symbolMap?.get(entry.path) ?? [];
        const typeOnlyRatio =
          fileSymbols.length > 0
            ? fileSymbols.filter((symbol) =>
                ["type", "interface"].includes(symbol.kind.toLowerCase())
              ).length / fileSymbols.length
            : 0;
        let score = scoreFile(
          {
            importInDegree: importInDegree?.get(entry.path) ?? 0,
            isEntryPoint: entryPointSet.has(entry.path),
            isTopLevelDoc: topLevelDoc(entry.path),
            symbolCount: symbolCounts?.get(entry.path) ?? 0,
            depth: depthOf(entry.path),
            estimatedTokens: effectiveTokens,
          },
          maxima
        );
        const baseStem = (entry.path.split("/").pop() ?? "").replace(/\.[^.]+$/, "").toLowerCase();
        const isCentral =
          (!mainSourceRoot || entry.path.startsWith(`${mainSourceRoot}/`)) &&
          centralNames.has(baseStem);
        if (isCentral) score += 6;
        if (typeOnlyRatio >= 0.8) score -= 3;
        return { entry, tokens: rawTokens, score, isCentral, density: scoreDensity(score, effectiveTokens) };
      })
      .sort((a, b) => b.density - a.density || a.entry.path.localeCompare(b.entry.path))
      .map((item, rank) => ({
        ...item,
        centralTag:
          item.isCentral &&
          ((importInDegree?.get(item.entry.path) ?? 0) >= 5 || rank < 10),
      }));

    const isExempt = (p: string) => isDemotionExempt(prefix, includeMatchers, p);
    const primary = scored.filter(
      (item) => !isDigestDemotedPath(item.entry.path) || isExempt(item.entry.path)
    );
    const demoted = scored.filter(
      (item) => isDigestDemotedPath(item.entry.path) && !isExempt(item.entry.path)
    );
    const candidateQueue = [...primary, ...demoted];

    const SECTION_OVERHEAD_CHARS = 128;

    for (const item of candidateQueue) {
      const symbols = input.symbolMap?.get(item.entry.path);
      const isOutlineCandidate = !!(symbols && symbols.length > 0);
      let effectiveChars = item.entry.size;

      if (oversizedCentralPaths.has(item.entry.path)) {
        const outlineChars = Math.min(3200, Math.max(256, Math.floor(fileCharBudget * 0.08)));
        files.push({
          path: item.entry.path,
          size: outlineChars,
          why: ["outline", "central"],
          maxChars: outlineChars,
          required: false,
          outlineOnly: true,
          outlineFromSource: true,
        });
        selectedSet.add(item.entry.path);
        continue;
      }
      let outlineText: string | undefined;
      let isOutline = false;

      const isCoreOrSchemas =
        item.entry.path.endsWith("/core.ts") ||
        item.entry.path.endsWith("/schemas.ts") ||
        item.entry.path === "core.ts" ||
        item.entry.path === "schemas.ts";

      const fileCap = Math.max(256, Math.floor(fileCharBudget * 0.08));
      const lowEvidence =
        (importInDegree?.get(item.entry.path) ?? 0) < 3 && !entryPointSet.has(item.entry.path);
      if (
        isOutlineCandidate &&
        (item.tokens > 3000 || isCoreOrSchemas || item.entry.size > fileCap || lowEvidence)
      ) {
        outlineText = formatSymbolOutline(symbols!);
        effectiveChars = outlineText.length;
        isOutline = true;
      }
      if (effectiveChars > fileCap) {
        effectiveChars = fileCap;
        if (outlineText) outlineText = outlineText.slice(0, fileCap);
      }

      const needsSourceOutline = !isOutlineCandidate && (lowEvidence || item.tokens > 3000);
      if (needsSourceOutline) {
        const outlineChars = Math.min(fileCap, Math.max(256, Math.floor(fileCharBudget * 0.08)));
        files.push({
          path: item.entry.path,
          size: outlineChars,
          why: lowEvidence ? ["outline"] : ["outline", "large"],
          maxChars: outlineChars,
          required: false,
          outlineOnly: true,
          outlineFromSource: true,
        });
        selectedSet.add(item.entry.path);
        continue;
      }

      const usedChars = getUsedChars(files) + files.length * SECTION_OVERHEAD_CHARS;
      if (usedChars + effectiveChars + SECTION_OVERHEAD_CHARS > fileCharBudget) {
        if (!isOutline && isOutlineCandidate) {
          const altOutline = formatSymbolOutline(symbols!);
          if (usedChars + altOutline.length + SECTION_OVERHEAD_CHARS <= fileCharBudget) {
            outlineText = altOutline;
            effectiveChars = altOutline.length;
            isOutline = true;
          } else {
            omitted.push({ path: item.entry.path, reason: "token budget" });
            continue;
          }
        } else {
          omitted.push({ path: item.entry.path, reason: "token budget" });
          continue;
        }
      }

      const why: string[] = [];
      if (isOutline) why.push("outline");
      if (item.centralTag) why.push("central");
      files.push({
        path: item.entry.path,
        size: effectiveChars,
        why,
        maxChars: effectiveChars,
        required: false,
        outlineOnly: isOutline,
        outlineText,
      });
      selectedSet.add(item.entry.path);
    }
  }

  for (const file of files) {
    const defaultTags = whyTags(file, importInDegree ?? new Map(), entryPointSet);
    const combined = new Set([...file.why, ...defaultTags]);
    file.why = Array.from(combined).slice(0, 4);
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
    total += file.outlineText ? file.outlineText.length : (file.maxChars ?? file.size);
  }
  return total;
}
