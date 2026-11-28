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
  /** Short metadata summary substituted for a large manifest. */
  summary?: string;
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
  /** Highest-scoring files that were left out, for explaining spare budget. */
  omittedRanked?: DigestOmittedFile[];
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

/**
 * An outline that only contains its header and truncation notes carries no
 * declarations, so callers fall back to capped full text instead.
 */
export function isEmptyOutline(outline: string): boolean {
  return outline
    .split("\n")
    .every((line) => !line.trim() || line.trim().startsWith("//"));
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

const MAX_README_CHARS = 8000;
const MAX_MANIFEST_CHARS = 4000;
const MAX_REQUIRED_MANIFESTS = 12;
/** Files at or below this size are always included in full, never outlined. */
const SMALL_FILE_TOKENS = 400;
/** Per design/architecture document character cap (≈ 4,000 tokens). */
const MAX_DESIGN_DOC_CHARS = 16_000;
const MAX_DESIGN_DOCS = 3;
const TREE_BUDGET_SHARE = 0.08;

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
  if (isPackageRootManifest(file.path)) tags.push("package manifest");
  if (file.summary) tags.push("summary");
  if (!isReadmePath(file.path) && !isManifestPath(file.path) && entryPointSet?.has(file.path)) {
    tags.push("entry point");
  }
  const importedBy = importInDegree.get(file.path) ?? 0;
  if (importedBy > 0) tags.push(`imported by ${importedBy}`);
  if (!file.path.includes("/")) tags.push("top-level");
  // Only tag as "small" for full-text files under ~1k tokens (4096 chars).
  // Outline files are always small; don't tag them.
  if (
    !file.outlineOnly &&
    !file.outlineFromSource &&
    file.size > 0 &&
    file.size <= 4096
  ) {
    tags.push("small");
  }
  return tags.slice(0, 4);
}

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

/** True for a manifest that roots a workspace package (has a sibling source dir). */
function isPackageRootManifest(path: string): boolean {
  if (!isManifestPath(path)) return false;
  return !isPrivateToolingManifest(path);
}

/** Manifest paths that root a workspace package, grouped by their directory. */
function packageManifestSummaries(
  manifestPaths: string[],
  metaFiles: Record<string, string>
): Map<string, string> {
  const summaries = new Map<string, string>();
  for (const path of manifestPaths) {
    const raw = metaFiles[path];
    if (!raw) continue;
    const name = (path.split("/").pop() ?? "").toLowerCase();
    let summary = "";
    try {
      if (name === "package.json") {
        const parsed = JSON.parse(raw) as {
          name?: string;
          version?: string;
          description?: string;
          private?: boolean;
          main?: string;
          exports?: unknown;
        };
        const bits = [
          parsed.name ? `name ${parsed.name}` : "",
          parsed.version ? `version ${parsed.version}` : "",
          parsed.description ? parsed.description : "",
          parsed.private ? "private package" : "",
          parsed.main ? `entry ${parsed.main}` : "",
        ].filter(Boolean);
        summary = bits.join(", ");
      } else if (name === "cargo.toml") {
        const packageName = raw.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
        const version = raw.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1];
        const description = raw.match(/^\s*description\s*=\s*"([^"]+)"/m)?.[1];
        summary = [packageName ? `name ${packageName}` : "", version ? `version ${version}` : "", description ?? ""]
          .filter(Boolean)
          .join(", ");
      } else if (name === "pyproject.toml") {
        const packageName = raw.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
        const version = raw.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1];
        summary = [packageName ? `name ${packageName}` : "", version ? `version ${version}` : ""]
          .filter(Boolean)
          .join(", ");
      } else if (name === "go.mod") {
        const moduleName = raw.match(/^module\s+(\S+)/m)?.[1];
        const goVersion = raw.match(/^go\s+(\S+)/m)?.[1];
        summary = [moduleName ? `module ${moduleName}` : "", goVersion ? `go ${goVersion}` : ""]
          .filter(Boolean)
          .join(", ");
      }
    } catch {
      summary = "";
    }
    if (!summary) continue;
    summaries.set(path, truncateSummary(summary, 200));
  }
  return summaries;
}

function truncateSummary(value: string, limit: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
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

/** Design/architecture markdown, which is allowed even inside docs/ and wiki/. */
export function isDesignDocPath(filePath: string): boolean {
  const normalised = filePath.replace(/\\/g, "/").toLowerCase();
  const base = normalised.split("/").pop() ?? "";
  if (!base.endsWith(".md")) return false;
  if (/^(architecture|design|agents)/.test(base)) return true;
  return /(^|\/)(docs|doc|wiki)\//.test(normalised);
}

/** Directories demoted out of the digest entirely unless explicitly requested. */
const HIDDEN_DIGEST_DIRS = new Set([
  "bench",
  "benchmarks",
  "tsc",
  "resolution",
  "integration",
  "treeshake",
]);

function isHiddenDigestDir(
  filePath: string,
  prefix: string,
  includeMatchers: Array<(p: string) => boolean>
): boolean {
  if (isDemotionExempt(prefix, includeMatchers, filePath)) return false;
  const segments = filePath.replace(/\\/g, "/").toLowerCase().split("/");
  return segments.some((segment) => HIDDEN_DIGEST_DIRS.has(segment));
}

function isHardExcluded(path: string, prefix: string, includeMatchers: Array<(p: string) => boolean>): boolean {
  const designDoc = isDesignDocPath(path);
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
  // wiki / docs (design and architecture docs stay eligible)
  if (
    !designDoc &&
    segments.some((seg) => seg === "wiki" || seg === "docs" || seg === "doc" || seg === "documentation")
  ) {
    if (!segments.some((seg) => exempt(seg))) return true;
  }
  // any hard-excluded segment
  if (!designDoc && segments.some((seg) => DIGEST_HARD_EXCLUDED_SEGMENTS.has(seg))) {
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

  const licensePaths = allPaths.filter((path) => /^license(\.[^.]+)?$/i.test(path.split("/").pop() ?? ""));
  const keptLicense = [...licensePaths].sort(
    (a, b) => depthOf(a) - depthOf(b) || a.localeCompare(b)
  )[0];
  const duplicateLicenses = new Set(licensePaths.filter((path) => path !== keptLicense));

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
    if (isHiddenDigestDir(entry.path, prefix, includeMatchers)) {
      omitted.push({ path: entry.path, reason: "demoted directory" });
      continue;
    }
    if (isHardExcluded(entry.path, prefix, includeMatchers)) {
      omitted.push({ path: entry.path, reason: "excluded by default" });
      continue;
    }
    if (
      isBoilerplatePath(entry.path) &&
      !isDesignDocPath(entry.path) &&
      entry.path !== keptLicense
    ) {
      if (duplicateLicenses.has(entry.path)) {
        omitted.push({ path: entry.path, reason: "duplicate license" });
        continue;
      }
      if (includeMatchers.length === 0 || !matchesAny(entry.path, includeMatchers)) {
        omitted.push({ path: entry.path, reason: "boilerplate" });
        continue;
      }
    }
    if (isReadmePath(entry.path)) {
      const text = metaFiles[entry.path];
      if (text !== undefined && estimateTokens(text.length) < 100) {
        omitted.push({ path: entry.path, reason: "placeholder readme" });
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

  // Keep up to three design/architecture docs plus one other markdown file.
  let nonReadmeMarkdownKept = false;
  let designDocsKept = 0;

  const keptCandidates: DigestEntry[] = [];
  for (const entry of candidates) {
    if (isReadmePath(entry.path) && !readmeKeep.has(entry.path)) {
      omitted.push({ path: entry.path, reason: "duplicate readme" });
      continue;
    }
    const name = (entry.path.split("/").pop() ?? "").toLowerCase();
    if (!isReadmePath(entry.path) && name.endsWith(".md")) {
      if (isDesignDocPath(entry.path)) {
        if (designDocsKept >= MAX_DESIGN_DOCS) {
          omitted.push({ path: entry.path, reason: "design doc limit" });
          continue;
        }
        designDocsKept++;
      } else if (nonReadmeMarkdownKept) {
        omitted.push({ path: entry.path, reason: "duplicate markdown" });
        continue;
      } else {
        nonReadmeMarkdownKept = true;
      }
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
  let leftoverRanked: DigestOmittedFile[] = [];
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

  const manifestSummaries = packageManifestSummaries(
    candidates.filter((entry) => isManifestPath(entry.path)).map((entry) => entry.path),
    metaFiles
  );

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
      const summary = manifestSummaries.get(path);
      if (summary && (metaFiles[path]?.length ?? 0) > 1200) {
        files.push({
          path,
          size: summary.length,
          why: ["manifest", "summary"],
          maxChars: summary.length,
          required: requiredPaths.has(path),
          outlineOnly: true,
          outlineText: `// package summary\n${summary}`,
          summary,
        });
      } else {
        files.push({ path, size: entry.size, why: [], required: requiredPaths.has(path) });
      }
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
    const readmeCap = Math.max(600, Math.min(MAX_README_CHARS, Math.floor(fileCharBudget * 0.1)));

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
      let summary: string | undefined;

      if (isManifest) {
        const candidate = manifestSummaries.get(entry.path);
        if (candidate && knownChars > 1200) {
          summary = candidate;
          outlineText = `// package summary\n${candidate}`;
          effectiveChars = outlineText.length;
          isOutline = true;
        }
      }

      if (
        isOutlineCandidate &&
        estimateTokens(knownChars) > 3000 &&
        estimateTokens(knownChars) >= SMALL_FILE_TOKENS
      ) {
        const outline = formatSymbolOutline(symbols!);
        if (!isEmptyOutline(outline)) {
          outlineText = outline;
          effectiveChars = outline.length;
          isOutline = true;
        } else {
          // No declarations survived: keep capped full text instead.
          effectiveChars = Math.min(knownChars, Math.max(256, Math.floor(fileCharBudget * 0.08)));
        }
      }

      let cap = isReadme
        ? Math.min(readmeCap, knownChars)
        : isManifest
          ? isOutline
            ? effectiveChars
            : Math.min(MAX_MANIFEST_CHARS, knownChars)
          : effectiveChars;

      if (requiredChars + cap > fileCharBudget) {
        if (!isOutline && isOutlineCandidate) {
          const altOutline = formatSymbolOutline(symbols!);
          if (!isEmptyOutline(altOutline) && requiredChars + altOutline.length <= fileCharBudget) {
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
        summary,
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

    // Package root directories carry the modules that define a repo's shape, so
    // they rank as a block: every member of the strongest package is scored
    // before any member of a weaker package. Package strength is the sum of its
    // members' base scores, so a package of many well-connected modules wins.
    const packageOf = (path: string): string => {
      const segments = path.split("/");
      return segments.length > 1 ? segments[0]! : "";
    };
    const packageStrength = new Map<string, number>();
    for (const entry of remaining) {
      const pkg = packageOf(entry.path);
      if (!pkg) continue;
      const rawTokens = estimateTokens(entry.size);
      const symbols = input.symbolMap?.get(entry.path);
      const isOutlineCand = !!(symbols && symbols.length > 0);
      const base = scoreFile(
        {
          importInDegree: importInDegree?.get(entry.path) ?? 0,
          isEntryPoint: entryPointSet.has(entry.path),
          isTopLevelDoc: topLevelDoc(entry.path),
          symbolCount: symbolCounts?.get(entry.path) ?? 0,
          depth: depthOf(entry.path),
          estimatedTokens: isOutlineCand ? Math.min(rawTokens, 800) : rawTokens,
        },
        maxima
      );
      packageStrength.set(pkg, (packageStrength.get(pkg) ?? 0) + base);
    }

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
        return {
          entry,
          tokens: rawTokens,
          score,
          isCentral,
          density: scoreDensity(score, effectiveTokens),
          pkg: packageOf(entry.path),
        };
      })
      .sort(
        (a, b) =>
          (b.pkg ? packageStrength.get(b.pkg) ?? 0 : 0) -
            (a.pkg ? packageStrength.get(a.pkg) ?? 0 : 0) ||
          b.density - a.density ||
          a.entry.path.localeCompare(b.entry.path)
      )
      .map((item, rank) => ({
        ...item,
        centralTag:
          item.isCentral &&
          ((importInDegree?.get(item.entry.path) ?? 0) >= 5 ||
            (rank < 10 && (importInDegree?.get(item.entry.path) ?? 0) >= 3)),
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
    const usedChars = () => getUsedChars(files) + files.length * SECTION_OVERHEAD_CHARS;
    const fileCap = Math.max(256, Math.floor(fileCharBudget * 0.08));
    const designDocsSelected = () =>
      files.filter((file) => isDesignDocPath(file.path)).length;
    const hasRoom = (chars: number) =>
      usedChars() + chars + SECTION_OVERHEAD_CHARS <= fileCharBudget;

    for (const item of candidateQueue) {
      if (selectedSet.has(item.entry.path)) continue;
      const symbols = input.symbolMap?.get(item.entry.path);
      const isOutlineCandidate = !!(symbols && symbols.length > 0);
      const isDesignDoc = isDesignDocPath(item.entry.path);
      const perFileCap = isDesignDoc ? Math.min(fileCap, MAX_DESIGN_DOC_CHARS) : fileCap;
      const isSmall = item.tokens < SMALL_FILE_TOKENS;

      // Small files are always full text, never outlines.
      if (isSmall) {
        if (!hasRoom(item.entry.size)) {
          omitted.push({ path: item.entry.path, reason: "token budget" });
          continue;
        }
        files.push({
          path: item.entry.path,
          size: item.entry.size,
          why: item.centralTag ? ["central"] : [],
          maxChars: item.entry.size,
          required: false,
        });
        selectedSet.add(item.entry.path);
        continue;
      }

      // Prefer full text for files that fit the per-file cap. A larger file is
      // never added as a fragment; it must be outlined or omitted.
      if (item.entry.size <= perFileCap && hasRoom(item.entry.size)) {
        files.push({
          path: item.entry.path,
          size: item.entry.size,
          why: item.centralTag ? ["central"] : [],
          maxChars: item.entry.size,
          required: false,
        });
        selectedSet.add(item.entry.path);
        continue;
      }

      const symbolOutline = isOutlineCandidate ? formatSymbolOutline(symbols!) : "";
      if (isOutlineCandidate && !isEmptyOutline(symbolOutline)) {
        const outlineChars = Math.min(symbolOutline.length, perFileCap);
        if (hasRoom(outlineChars)) {
          files.push({
            path: item.entry.path,
            size: outlineChars,
            why: item.centralTag ? ["outline", "central"] : ["outline"],
            maxChars: outlineChars,
            required: false,
            outlineOnly: true,
            outlineText: symbolOutline.slice(0, outlineChars),
          });
          selectedSet.add(item.entry.path);
          continue;
        }
      }

      if (!isOutlineCandidate && item.entry.size > perFileCap) {
        const source = metaFiles[item.entry.path];
        if (source && source.length > perFileCap && hasRoom(Math.min(perFileCap, 3600))) {
          const cap = Math.min(perFileCap, 3600);
          files.push({
            path: item.entry.path,
            size: cap,
            why: item.centralTag ? ["outline", "central"] : ["outline"],
            maxChars: cap,
            required: false,
            outlineFromSource: true,
          });
          selectedSet.add(item.entry.path);
          continue;
        }
      }

      // No usable symbols (or no outline room): keep only files that fit whole.
      if (item.entry.size >= 256 && item.entry.size <= perFileCap && hasRoom(item.entry.size)) {
        files.push({
          path: item.entry.path,
          size: item.entry.size,
          why: item.centralTag ? ["central"] : ["full"],
          maxChars: item.entry.size,
          required: false,
        });
        selectedSet.add(item.entry.path);
        continue;
      }

      omitted.push({ path: item.entry.path, reason: "token budget" });
    }

    // Design/architecture documents are added while budget remains.
    for (const item of scored) {
      if (designDocsSelected() >= MAX_DESIGN_DOCS) break;
      if (selectedSet.has(item.entry.path) || !isDesignDocPath(item.entry.path)) continue;
      const remaining =
        fileCharBudget - usedChars() - SECTION_OVERHEAD_CHARS;
      if (remaining < 400) break;
      const cap = Math.min(MAX_DESIGN_DOC_CHARS, item.entry.size, remaining);
      if (cap < item.entry.size || cap < 400) continue;
      files.push({
        path: item.entry.path,
        size: cap,
        why: ["design doc"],
        maxChars: cap,
        required: false,
      });
      selectedSet.add(item.entry.path);
    }

    // Fill any leftover budget with the next-best source files, never outlines
    // for files that are small enough to read in full.
    for (const item of scored) {
      if (selectedSet.has(item.entry.path)) continue;
      if (isDesignDocPath(item.entry.path) || isManifestPath(item.entry.path) || isReadmePath(item.entry.path)) {
        continue;
      }
      const remaining = fileCharBudget - usedChars() - SECTION_OVERHEAD_CHARS;
      if (remaining < 256) break;
      const isSmall = item.tokens < SMALL_FILE_TOKENS;
      const symbols = input.symbolMap?.get(item.entry.path);
      if (isSmall) {
        if (item.entry.size <= remaining) {
          files.push({
            path: item.entry.path,
            size: item.entry.size,
            why: ["fill"],
            maxChars: item.entry.size,
            required: false,
          });
          selectedSet.add(item.entry.path);
        }
        continue;
      }
      if (symbols && symbols.length > 0) {
        const outline = formatSymbolOutline(symbols!);
        if (!isEmptyOutline(outline)) {
          if (outline.length <= remaining) {
            files.push({
              path: item.entry.path,
              size: outline.length,
              why: ["outline", "fill"],
              maxChars: outline.length,
              required: false,
              outlineOnly: true,
              outlineText: outline,
            });
            selectedSet.add(item.entry.path);
          }
          continue;
        }
      }
      const cap = Math.min(item.entry.size, remaining, Math.max(3200, fileCap));
      if (cap >= 256 && cap >= item.entry.size) {
        files.push({
          path: item.entry.path,
          size: cap,
          why: ["fill"],
          maxChars: cap,
          required: false,
        });
        selectedSet.add(item.entry.path);
      }
    }

    leftoverRanked = scored
      .filter((item) => !selectedSet.has(item.entry.path))
      .slice(0, 10)
      .map((item) => ({
        path: item.entry.path,
        reason: `ranked out (score ${item.score.toFixed(2)}, ${item.tokens.toLocaleString()} tokens)`,
      }));
  }

  // Final tree: real sizes and every selected file, even inside summarized dirs.
  if (options.includeTree !== false) {
    const keepPaths = new Set(files.map((file) => file.path));
    const treeEntries = treeSourcePaths.map((path) => ({
      path,
      size: byPath.get(path)?.size ?? metaFiles[path]?.length ?? 0,
    }));
    const renderTree = (depth: number, maxLines: number): string =>
      renderAsciiTree(treeEntries, {
        depth,
        showSizes: options.mode === "full",
        applyDefaultIgnores: true,
        maxLines,
        importanceSort: true,
        priorityDirs: entryPointSet,
        keepPaths,
        ...treeRankOptions,
      });
    if (options.mode === "budget" && options.budgetTokens) {
      const treeTokenCap = Math.max(32, Math.floor(options.budgetTokens * TREE_BUDGET_SHARE));
      for (const depth of [4, 3, 2, 1]) {
        treeText = renderTree(depth, Math.max(16, Math.floor(treeTokenCap / 6)));
        treeDepth = depth;
        if (estimateTokens(treeText.length) <= treeTokenCap) break;
      }
    } else {
      treeText = renderTree(4, 2000);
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
    omittedRanked: leftoverRanked,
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
