import picomatch from "picomatch";
import { isTestPath, shouldIgnorePath } from "../indexer/filters";
import { DIGEST_LIMITS, FULL_MODE_TOKEN_CAP } from "../config/limits";
import type { FileEdge } from "../analysis/import-resolver";
import {
  estimateTokens,
  scoreDensity,
  scoreFile,
  type ScoreMaxima,
} from "./score";
import { renderAsciiTree } from "./ascii-tree";
import {
  isSourcePath,
  resolveDigestPackages,
} from "./packages";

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
  /** Re-export-only barrels, listed as one line instead of file blocks. */
  barrels?: string[];
  /** Package statistics used by the digest eval and the CLI report. */
  packages?: DigestPackageStat[];
  /** Highest-scoring declared-package files, used to check outline coverage. */
  highScorePaths?: string[];
}

export interface DigestPackageStat {
  name: string;
  family: string;
  dir: string;
  declared: boolean;
  candidateFiles: number;
  includedFiles: number;
  tokens: number;
  crossInWeight: number;
  score: number;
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
  workspacePackages?: Record<string, string>;
  resolvedEdges?: FileEdge[];
  /** Files that only re-export other modules; listed in one line. */
  barrelPaths?: Set<string>;
  options: DigestOptions;
}

export const OUTLINE_MAX_TOKENS = 1200;

const OUTLINE_KIND_ORDER: Record<string, number> = {
  function: 0,
  class: 0,
  const: 0,
  variable: 0,
  let: 0,
  var: 0,
  enum: 0,
  method: 0,
  interface: 1,
  type: 1,
};

function outlineKindRank(kind: string): number {
  return OUTLINE_KIND_ORDER[kind.toLowerCase()] ?? 2;
}

/**
 * Compact declaration outline. Exported functions/classes/consts come first,
 * then exported types/interfaces, then non-exported declarations. Lines use
 * `kind name L10-L40` so a 1,200-token outline lists many more declarations
 * than the first 40 symbols in file order.
 */
export function formatSymbolOutline(
  symbols: SymbolOutlineItem[],
  maxTokens: number = OUTLINE_MAX_TOKENS
): string {
  const maxChars = maxTokens * 4;
  const header = "// outline";
  if (symbols.length === 0) {
    return `${header}\n// (no symbols parsed)`;
  }

  const ordered = [...symbols].sort((a, b) => {
    const exportRank = Number(!a.exported) - Number(!b.exported);
    if (exportRank !== 0) return exportRank;
    const kindRank = outlineKindRank(a.kind) - outlineKindRank(b.kind);
    if (kindRank !== 0) return kindRank;
    return a.startLine - b.startLine || a.name.localeCompare(b.name);
  });

  const lines: string[] = [header];
  let currentChars = header.length;

  for (let index = 0; index < ordered.length; index++) {
    const symbol = ordered[index]!;
    const exported = symbol.exported ? "export " : "";
    const line = `${exported}${symbol.kind} ${symbol.name} L${symbol.startLine}-L${symbol.endLine}`;
    const remaining = ordered.length - index;
    const truncationLine = `// … ${remaining} more symbols`;

    if (currentChars + 1 + line.length + 1 + truncationLine.length > maxChars && index > 0) {
      lines.push(truncationLine);
      return lines.join("\n");
    }

    lines.push(line);
    currentChars += 1 + line.length;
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
/** Largest source file we can fetch and outline from source (256 KB). */
const MAX_OUTLINE_SOURCE_BYTES = 256 * 1024;
/** Per design/architecture document character cap (≈ 10,000 tokens). */
const MAX_DESIGN_DOC_CHARS = 40_000;
const MAX_DESIGN_DOCS = 6;
const TREE_BUDGET_SHARE = 0.08;
/**
 * No single workspace package may claim more than this share of the full-mode
 * file budget. Without it a very large package (for example react-reconciler)
 * crowds every other package out of the digest.
 */
const FULL_MODE_PACKAGE_SHARE = 0.3;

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
  "devtools",
  "noop",
  "native",
  "art",
  "mock",
  "mocks",
  "eslint",
  "fb",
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
  "treeshake",
]);

const PERIPHERAL_SEGMENT_PATTERN =
  /(^|[-_])(devtools|testing|noop|native|art|mock|mocks|eslint|fb)([-_]|$)|^react-devtools(?:-|$)/i;

export function isDigestDemotedPath(filePath: string): boolean {
  const normalised = filePath.replace(/\\/g, "/").toLowerCase();
  const segments = normalised.split("/");
  return segments.some(
    (seg) => DIGEST_DEMOTION_SEGMENTS.has(seg) || PERIPHERAL_SEGMENT_PATTERN.test(seg)
  );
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
  "integrations",
  "test",
  "tests",
  "__tests__",
  "fixtures",
  "evals",
  "test-support",
  "playground",
  "playgrounds",
  "examples",
  "example",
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

/** Commands worth surfacing when a manifest declares a script of that name. */
const RELEVANT_SCRIPT_NAMES = [
  "dev",
  "start",
  "build",
  "test",
  "lint",
  "typecheck",
  "type-check",
  "check",
  "format",
];

function workspaceList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (value && typeof value === "object") {
    const packages = (value as { packages?: unknown }).packages;
    if (Array.isArray(packages)) {
      return packages.filter((item): item is string => typeof item === "string");
    }
  }
  return [];
}

function packageJsonSummary(raw: string): string {
  const parsed = JSON.parse(raw) as {
    name?: string;
    version?: string;
    description?: string;
    private?: boolean;
    main?: string;
    type?: string;
    packageManager?: string;
    workspaces?: unknown;
    engines?: Record<string, unknown>;
    scripts?: Record<string, unknown>;
    dependencies?: Record<string, unknown>;
    devDependencies?: Record<string, unknown>;
    peerDependencies?: Record<string, unknown>;
  };

  const bits: string[] = [];
  if (parsed.name) bits.push(`name ${parsed.name}`);
  if (parsed.version) bits.push(`version ${parsed.version}`);
  if (parsed.private !== undefined) bits.push(`private ${parsed.private}`);
  if (parsed.type) bits.push(`type ${parsed.type}`);
  if (parsed.main) bits.push(`entry ${parsed.main}`);
  if (parsed.description) bits.push(parsed.description);

  const workspaces = workspaceList(parsed.workspaces);
  if (workspaces.length > 0) bits.push(`workspaces ${workspaces.join(", ")}`);
  if (parsed.packageManager) bits.push(`packageManager ${parsed.packageManager}`);

  const engines = Object.entries(parsed.engines ?? {})
    .map(([name, value]) => `${name} ${String(value)}`)
    .sort((a, b) => a.localeCompare(b));
  if (engines.length > 0) bits.push(`engines ${engines.join(", ")}`);

  const scriptNames = Object.keys(parsed.scripts ?? {}).sort((a, b) => a.localeCompare(b));
  if (scriptNames.length > 0) {
    const shown = scriptNames.slice(0, 12);
    const suffix = scriptNames.length > shown.length ? `, … ${scriptNames.length - shown.length} more` : "";
    bits.push(`scripts ${shown.join(", ")}${suffix}`);
  }

  const commands = RELEVANT_SCRIPT_NAMES.filter((name) => scriptNames.includes(name)).slice(0, 5);
  if (commands.length > 0) {
    bits.push(
      `commands ${commands.map((name) => `${name}: ${String(parsed.scripts?.[name] ?? "")}`).join(" | ")}`
    );
  }

  bits.push(
    `dependencies ${Object.keys(parsed.dependencies ?? {}).length}`,
    `devDependencies ${Object.keys(parsed.devDependencies ?? {}).length}`,
    `peerDependencies ${Object.keys(parsed.peerDependencies ?? {}).length}`
  );

  return bits.filter(Boolean).join(", ");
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
        summary = packageJsonSummary(raw);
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
    summaries.set(path, truncateSummary(summary, 600));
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

const LOCKFILE_NAMES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "npm-shrinkwrap.json",
  "cargo.lock",
  "go.sum",
  "poetry.lock",
  "uv.lock",
  "pipfile.lock",
  "gemfile.lock",
  "composer.lock",
]);

const VENDORED_DIGEST_SEGMENTS = new Set([
  "vendor",
  "vendored",
  "third_party",
  "third-party",
  "flow-typed",
  "typings",
  "node_modules",
  "bower_components",
  "jspm_packages",
]);

/** Lockfiles, flow/typings caches and vendored source are never digest files. */
export function isDigestArtifactPath(path: string): boolean {
  const normalised = path.replace(/\\/g, "/").toLowerCase();
  const segments = normalised.split("/");
  const name = segments[segments.length - 1] ?? "";
  if (LOCKFILE_NAMES.has(name) || name.endsWith(".lock")) return true;
  return segments.some((segment) => VENDORED_DIGEST_SEGMENTS.has(segment));
}

/** Regex-literal tables are useful only after the real modules are covered. */
function isRegexLiteralPath(path: string): boolean {
  const base = (path.split("/").pop() ?? "").toLowerCase();
  return /^regex(es)?\.(ts|tsx|js|jsx|mjs|cjs)$/.test(base);
}

function isHardExcluded(path: string, prefix: string, includeMatchers: Array<(p: string) => boolean>): boolean {
  const designDoc = isDesignDocPath(path);
  const segments = path.toLowerCase().split("/");
  const name = segments[segments.length - 1] ?? "";
  const exempt = (seg: string) =>
    (prefix && prefix.toLowerCase().includes(seg)) ||
    (includeMatchers.length > 0);

  // lockfiles, dependency caches and vendored source never belong in a digest
  if (isDigestArtifactPath(path) && !exempt(name)) return true;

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
    if (isDigestArtifactPath(entry.path)) {
      omitted.push({ path: entry.path, reason: "lockfile or vendored source" });
      continue;
    }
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
    } else if ((entry.path.split("/").pop() ?? "").toLowerCase().endsWith(".md")) {
      const text = metaFiles[entry.path];
      const chars = text !== undefined ? text.length : entry.size;
      if (estimateTokens(chars) < 50) {
        omitted.push({ path: entry.path, reason: "placeholder markdown" });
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
      } else if (
        options.mode === "budget" &&
        (options.maxFileKB ?? 128) >= 128 &&
        isSourcePath(entry.path) &&
        entry.size <= MAX_OUTLINE_SOURCE_BYTES &&
        ((importInDegree?.get(entry.path) ?? 0) > 0 ||
          (input.symbolMap?.get(entry.path)?.length ?? 0) > 0)
      ) {
        // Large source files stay eligible: selection will outline them instead
        // of spending the whole budget or dropping them for size.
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

  // Re-export barrels are listed in one line and never spend file budget.
  const barrelSet = input.barrelPaths ?? new Set<string>();
  const barrelPaths = candidates
    .filter((entry) => barrelSet.has(entry.path))
    .map((entry) => entry.path)
    .sort((a, b) => a.localeCompare(b));
  if (barrelPaths.length > 0) {
    const nonBarrels = candidates.filter((entry) => !barrelSet.has(entry.path));
    candidates.length = 0;
    candidates.push(...nonBarrels);
  }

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
      const pkgDir = entry.path.split("/").slice(0, -1).join("/");
      // Declared workspaces only; nested compiler/example manifests stay out.
      const declaredDirs = new Set(
        Object.values(input.workspacePackages ?? {}).map((dir) =>
          dir.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/+$/, "")
        )
      );
      if (declaredDirs.size > 0) return declaredDirs.has(pkgDir);
      // Include manifests of packages that are graph nodes of the main code only
      if (input.graphNodeDirs && input.graphNodeDirs.size > 0) {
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
  let planPackages: DigestPackageStat[] = [];
  let planHighScorePaths: string[] = [];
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
  const fullPackages =
    options.mode === "full"
      ? resolveDigestPackages({
          paths: candidates.map((entry) => entry.path),
          workspacePackages: input.workspacePackages,
          resolvedEdges: input.resolvedEdges,
          candidatePaths: candidates.map((entry) => entry.path),
        })
      : undefined;

  // Monorepos keep their packages under one folder (packages/, crates/, apps/).
  // When that folder would otherwise collapse into a single "N more files" line,
  // expand its declared packages by rank so the tree stays useful.
  let expandDirs: Map<string, number> | undefined;
  let dirOrder: string[] | undefined;
  if (fullPackages) {
    const declared = fullPackages.filter((pkg) => pkg.declared && pkg.dir);
    const parents = new Map<string, number>();
    for (const pkg of declared) {
      const parent = pkg.dir.includes("/") ? pkg.dir.slice(0, pkg.dir.lastIndexOf("/")) : "";
      if (!parent) continue;
      parents.set(parent, (parents.get(parent) ?? 0) + 1);
    }
    const expandable = new Map<string, number>();
    for (const [parent, count] of parents) {
      if (count >= 2) expandable.set(parent, 200);
    }
    if (expandable.size > 0) {
      expandDirs = expandable;
      dirOrder = [
        ...new Set(
          declared.map((pkg) => pkg.dir.slice(pkg.dir.lastIndexOf("/") + 1)).filter(Boolean)
        ),
      ];
    }
  }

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
      treeText = clipTreeToTokens(treeText, treeTokenCap);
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
      const treeTokenCap = Math.floor(FULL_MODE_TOKEN_CAP * TREE_BUDGET_SHARE);
      treeText = "";
      for (const depth of [4, 3, 2, 1]) {
        const rendered = renderAsciiTree(treeSourcePaths, {
          depth,
          showSizes: false,
          applyDefaultIgnores: true,
          maxLines: 400,
          importanceSort: true,
          priorityDirs: entryPointSet,
          expandDirs,
          dirOrder,
          ...treeRankOptions,
        });
        treeText = rendered;
        treeDepth = depth;
        if (estimateTokens(rendered.length) <= treeTokenCap) break;
      }
      if (/… \d+ more/.test(treeText) || treeDepth < 4) {
        treeNotice = `The directory tree was shortened to ${treeDepth} level${treeDepth === 1 ? "" : "s"} and at most 400 entries to fit the full-mode cap.`;
        warnings.push(treeNotice);
      }
    }
  }

  const manifestSummaries = packageManifestSummaries(
    candidates.filter((entry) => isManifestPath(entry.path)).map((entry) => entry.path),
    metaFiles
  );

  if (options.mode === "full") {
    const maxFiles = DIGEST_LIMITS.maxDigestFiles;
    const maxBytes = DIGEST_LIMITS.maxDigestBytes;
    const treeTokens = options.includeTree === false ? 0 : estimateTokens(treeText.length);
    const fileCharBudget = Math.max(
      0,
      (FULL_MODE_TOKEN_CAP - treeTokens - 16_000) * 4
    );
    let usedChars = 0;

    const packages =
      fullPackages ??
      resolveDigestPackages({
        paths: candidates.map((entry) => entry.path),
        workspacePackages: input.workspacePackages,
        resolvedEdges: input.resolvedEdges,
        candidatePaths: candidates.map((entry) => entry.path),
      });
    const ownerDirOf = (pathname: string): string => {
      let best = "";
      for (const pkg of packages) {
        if (!pkg.dir) continue;
        if ((pathname === pkg.dir || pathname.startsWith(`${pkg.dir}/`)) && pkg.dir.length > best.length) {
          best = pkg.dir;
        }
      }
      return best;
    };
    const declaredFamilies = [...new Set(packages.filter((pkg) => pkg.declared).map((pkg) => pkg.family))];
    const familyRank = (family: string): number => {
      const index = declaredFamilies.indexOf(family);
      return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    };

    const maxima: ScoreMaxima = {
      importInDegree: Math.max(1, ...candidates.map((entry) => importInDegree?.get(entry.path) ?? 0)),
      symbolCount: Math.max(1, ...candidates.map((entry) => symbolCounts?.get(entry.path) ?? 0)),
      depth: Math.max(1, ...candidates.map((entry) => depthOf(entry.path))),
      estimatedTokens: Math.max(1, ...candidates.map((entry) => estimateTokens(entry.size))),
    };
    const scoreOf = (entry: DigestEntry): number => {
      const pkg = packages.find((candidate) => candidate.dir === ownerDirOf(entry.path));
      const base = scoreFile(
        {
          importInDegree: importInDegree?.get(entry.path) ?? 0,
          isEntryPoint: entryPointSet.has(entry.path),
          isTopLevelDoc: topLevelDoc(entry.path),
          symbolCount: symbolCounts?.get(entry.path) ?? 0,
          depth: depthOf(entry.path),
          estimatedTokens: estimateTokens(entry.size),
        },
        maxima
      );
      return (pkg?.score ?? 0) * 2 + base;
    };

    const ranked = candidates
      .filter((entry) => !isManifestPath(entry.path) || requiredPaths.has(entry.path))
      .map((entry) => ({
        entry,
        owner: ownerDirOf(entry.path),
        family: packages.find((pkg) => pkg.dir === ownerDirOf(entry.path))?.family ?? "",
      }))
      .sort((a, b) => {
        const requiredDiff = Number(requiredPaths.has(b.entry.path)) - Number(requiredPaths.has(a.entry.path));
        if (requiredDiff !== 0) return requiredDiff;
        if (requiredPaths.has(a.entry.path)) {
          return requiredRank(a.entry.path) - requiredRank(b.entry.path) || a.entry.path.localeCompare(b.entry.path);
        }
        return (
          familyRank(a.family) - familyRank(b.family) ||
          scoreOf(b.entry) - scoreOf(a.entry) ||
          a.entry.path.localeCompare(b.entry.path)
        );
      });

    let omittedForCap = 0;
    const packageCharCap = Math.floor(fileCharBudget * FULL_MODE_PACKAGE_SHARE);
    const usedByFamily = new Map<string, number>();
    const overPackageCap = (family: string, cost: number): boolean => {
      if (!family) return false;
      const used = usedByFamily.get(family);
      // Always let a package include its first file, even when that one file is
      // larger than the share, so small budgets never starve a whole package.
      if (used === undefined) return false;
      return used + cost > packageCharCap;
    };
    for (const { entry, family } of ranked) {
      const path = entry.path;
      const required = requiredPaths.has(path);
      if (files.length >= maxFiles) {
        omitted.push({ path, reason: "file limit" });
        omittedForCap++;
        continue;
      }
      if (entry.size > maxBytes) {
        omitted.push({ path, reason: "size limit" });
        omittedForCap++;
        continue;
      }
      const summary = manifestSummaries.get(path);
      if (summary && (path === "package.json" || (metaFiles[path]?.length ?? 0) > 1200)) {
        const chars = summary.length;
        if (!required && overPackageCap(family, chars)) {
          omitted.push({ path, reason: "package share cap" });
          omittedForCap++;
          continue;
        }
        if (usedChars + chars > fileCharBudget) {
          omitted.push({ path, reason: "full mode token cap" });
          omittedForCap++;
          continue;
        }
        files.push({
          path,
          size: chars,
          why: ["manifest", "summary"],
          maxChars: chars,
          required,
          outlineOnly: true,
          outlineText: `// package summary\n${summary}`,
          summary,
        });
        usedChars += chars;
        if (family) usedByFamily.set(family, (usedByFamily.get(family) ?? 0) + chars);
      } else {
        if (!required && overPackageCap(family, entry.size)) {
          omitted.push({ path, reason: "package share cap" });
          omittedForCap++;
          continue;
        }
        if (usedChars + entry.size > fileCharBudget) {
          omitted.push({ path, reason: "full mode token cap" });
          omittedForCap++;
          continue;
        }
        files.push({ path, size: entry.size, why: ["full"], required });
        usedChars += entry.size;
        if (family) usedByFamily.set(family, (usedByFamily.get(family) ?? 0) + entry.size);
      }
      selectedSet.add(path);
    }
    if (omittedForCap > 0) {
      const warning = `Full mode stopped at ${FULL_MODE_TOKEN_CAP.toLocaleString()} tokens; ${omittedForCap.toLocaleString()} eligible files were omitted.`;
      warnings.push(warning);
    }

    const statByFamily = new Map<string, DigestPackageStat>();
    for (const pkg of packages) {
      const stat = statByFamily.get(pkg.family) ?? {
        name: pkg.family,
        family: pkg.family,
        dir: pkg.dir,
        declared: pkg.declared,
        candidateFiles: 0,
        includedFiles: 0,
        tokens: 0,
        crossInWeight: pkg.crossInWeight,
        score: pkg.score,
      };
      stat.candidateFiles += pkg.files.length;
      stat.declared = stat.declared || pkg.declared;
      stat.crossInWeight = Math.max(stat.crossInWeight, pkg.crossInWeight);
      stat.score = Math.max(stat.score, pkg.score);
      statByFamily.set(pkg.family, stat);
    }
    for (const file of files) {
      const dir = ownerDirOf(file.path);
      const family = packages.find((pkg) => pkg.dir === dir)?.family;
      if (!family) continue;
      const stat = statByFamily.get(family)!;
      stat.includedFiles++;
      stat.tokens += digestFileTokens(file);
    }
    planPackages = [...statByFamily.values()].sort(
      (a, b) => b.crossInWeight - a.crossInWeight || b.score - a.score || a.name.localeCompare(b.name)
    );
    planHighScorePaths = ranked
      .filter(({ entry }) => !isDesignDocPath(entry.path))
      .slice(0, 3)
      .map(({ entry }) => entry.path);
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
        if (candidate && (entry.path === "package.json" || knownChars > 1200)) {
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

    const packages = resolveDigestPackages({
      paths: candidates.map((entry) => entry.path),
      workspacePackages: input.workspacePackages,
      resolvedEdges: input.resolvedEdges,
      candidatePaths: candidates.map((entry) => entry.path),
    });
    const packageByDir = new Map(packages.map((pkg) => [pkg.dir, pkg]));
    const ownerDirOf = (path: string): string => {
      let best = "";
      for (const pkg of packages) {
        if (!pkg.dir) continue;
        if ((path === pkg.dir || path.startsWith(`${pkg.dir}/`)) && pkg.dir.length > best.length) {
          best = pkg.dir;
        }
      }
      return best;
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
        const effectiveTokens = willOutline ? Math.min(rawTokens, OUTLINE_MAX_TOKENS) : rawTokens;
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
        const pkgDir = ownerDirOf(entry.path);
        const owner = pkgDir ? packageByDir.get(pkgDir) : undefined;
        return {
          entry,
          tokens: rawTokens,
          score,
          isCentral,
          density: scoreDensity(score, effectiveTokens),
          pkgDir,
          declared: owner ? owner.declared : true,
        };
      })
      .sort((a, b) => b.score - a.score || b.density - a.density || a.entry.path.localeCompare(b.entry.path))
      .map((item, rank) => ({
        ...item,
        centralTag:
          item.isCentral &&
          ((importInDegree?.get(item.entry.path) ?? 0) >= 5 ||
            (rank < 10 && (importInDegree?.get(item.entry.path) ?? 0) >= 3)),
      }));

    const isExempt = (p: string) => isDemotionExempt(prefix, includeMatchers, p);
    const primary = scored.filter(
      (item) =>
        (!isDigestDemotedPath(item.entry.path) || isExempt(item.entry.path)) &&
        (!isRegexLiteralPath(item.entry.path) || isExempt(item.entry.path))
    );
    const demoted = scored.filter(
      (item) =>
        (isDigestDemotedPath(item.entry.path) && !isExempt(item.entry.path)) ||
        isRegexLiteralPath(item.entry.path)
    );

    const SECTION_OVERHEAD_CHARS = 128;
    const usedChars = () => getUsedChars(files) + files.length * SECTION_OVERHEAD_CHARS;
    const roomLeft = () => fileCharBudget - usedChars() - SECTION_OVERHEAD_CHARS;
    const fileCap = Math.max(256, Math.floor(fileCharBudget * 0.08));
    const outlineCap = Math.min(fileCap, OUTLINE_MAX_TOKENS * 4);
    const nonDeclaredCapChars = Math.floor(fileCharBudget * 0.1);
    let nonDeclaredChars = 0;
    const designDocsSelected = () =>
      files.filter((file) => isDesignDocPath(file.path)).length;

    const fileTokens = (file: DigestFile): number =>
      estimateTokens(file.outlineText?.length ?? file.maxChars ?? file.size);
    const selectedTokensByDir = new Map<string, number>();
    const bumpSelected = (path: string, tokens: number) => {
      const dir = ownerDirOf(path);
      if (!dir) return;
      selectedTokensByDir.set(dir, (selectedTokensByDir.get(dir) ?? 0) + tokens);
    };

    type ScoredItem = (typeof scored)[number];

    const addEntry = (
      item: ScoredItem,
      whyExtra: string[],
      optionsForEntry: { designDoc?: boolean } = {}
    ): boolean => {
      const path = item.entry.path;
      if (selectedSet.has(path) || barrelSet.has(path)) return false;
      const isDesignDoc = optionsForEntry.designDoc ?? isDesignDocPath(path);
      const remainingChars = roomLeft();
      if (remainingChars < 256) return false;
      const perFileCap = isDesignDoc ? Math.min(fileCap, MAX_DESIGN_DOC_CHARS) : fileCap;
      const symbols = input.symbolMap?.get(path);
      const symbolOutline = symbols && symbols.length > 0 ? formatSymbolOutline(symbols) : "";
      const owner = item.pkgDir ? packageByDir.get(item.pkgDir) : undefined;
      const isNonDeclared = Boolean(owner && !owner.declared);

      let record: DigestFile | null = null;
      const isSmall = item.tokens < SMALL_FILE_TOKENS;

      if (isDesignDoc) {
        if (item.entry.size > MAX_DESIGN_DOC_CHARS) return false;
        if (item.entry.size > remainingChars) return false;
        record = {
          path,
          size: item.entry.size,
          why: ["design doc", ...whyExtra],
          maxChars: item.entry.size,
          required: false,
        };
      } else if (isSmall) {
        if (item.entry.size > remainingChars) return false;
        record = {
          path,
          size: item.entry.size,
          why: item.centralTag ? ["central", ...whyExtra] : [...whyExtra],
          maxChars: item.entry.size,
          required: false,
        };
      } else if (item.entry.size <= perFileCap) {
        if (item.entry.size > remainingChars) return false;
        record = {
          path,
          size: item.entry.size,
          why: item.centralTag ? ["central", ...whyExtra] : [...whyExtra],
          maxChars: item.entry.size,
          required: false,
        };
      } else if (symbolOutline && !isEmptyOutline(symbolOutline)) {
        const outlineChars = Math.min(symbolOutline.length, perFileCap);
        if (outlineChars > remainingChars) return false;
        record = {
          path,
          size: outlineChars,
          why: item.centralTag ? ["outline", "central", ...whyExtra] : ["outline", ...whyExtra],
          maxChars: outlineChars,
          required: false,
          outlineOnly: true,
          outlineText: symbolOutline.slice(0, outlineChars),
        };
      } else {
        // Large files without parsed symbols: only source files can be
        // outlined. Large non-design markdown is omitted instead of cut.
        if (!isSourcePath(path)) return false;
        const cap = Math.min(outlineCap, remainingChars);
        if (cap < 256) return false;
        record = {
          path,
          size: cap,
          why: item.centralTag ? ["outline", "central", ...whyExtra] : ["outline", ...whyExtra],
          maxChars: cap,
          required: false,
          outlineFromSource: true,
        };
      }

      const cost = record.outlineText?.length ?? record.maxChars ?? record.size;
      if (isNonDeclared && !isDesignDoc) {
        if (nonDeclaredChars + cost > nonDeclaredCapChars) return false;
      }

      files.push(record);
      selectedSet.add(path);
      if (isNonDeclared && !isDesignDoc) nonDeclaredChars += cost;
      bumpSelected(path, estimateTokens(cost));
      return true;
    };

    // Highest-scoring declared files are guaranteed a full-text or outline slot.
    const highScorePaths = scored
      .filter(
        (item) =>
          item.declared &&
          !isDesignDocPath(item.entry.path) &&
          !isDigestDemotedPath(item.entry.path)
      )
      .slice(0, 3)
      .map((item) => item.entry.path);
    for (const path of highScorePaths) {
      const item = scored.find((candidate) => candidate.entry.path === path);
      if (item) addEntry(item, ["high score"]);
    }

    // Build per-package queues. Declared packages are served round-robin so
    // the strongest packages each receive several files before weaker ones.
    const queueFor = new Map<string, ScoredItem[]>();
    for (const item of scored) {
      if (isDesignDocPath(item.entry.path)) continue;
      const key = item.pkgDir;
      const queue = queueFor.get(key) ?? [];
      queue.push(item);
      queueFor.set(key, queue);
    }
    for (const queue of queueFor.values()) {
      queue.sort((a, b) => b.score - a.score || a.entry.path.localeCompare(b.entry.path));
    }

    const declaredWithQueue = packages
      .filter((pkg) => pkg.declared)
      .sort(
        (a, b) =>
          b.crossInWeight - a.crossInWeight ||
          b.score - a.score ||
          a.dir.localeCompare(b.dir)
      )
      .map((pkg) => ({ pkg, queue: queueFor.get(pkg.dir) ?? [] }))
      .filter((entry) => entry.queue.length > 0);
    const declaredQueues = [...declaredWithQueue]
      .sort((a, b) => b.pkg.score - a.pkg.score || a.pkg.dir.localeCompare(b.pkg.dir))
      .map((entry) => entry.queue);
    const nonDeclaredQueues = packages
      .filter((pkg) => !pkg.declared)
      .sort((a, b) => b.score - a.score || a.dir.localeCompare(b.dir))
      .map((pkg) => queueFor.get(pkg.dir) ?? [])
      .filter((queue) => queue.length > 0);
    const looseQueue = queueFor.get("") ?? [];
    const topFive = declaredWithQueue.slice(0, 5);
    const topFiveQueues = topFive.map((entry) => entry.queue);

    const tryNext = (queue: ScoredItem[], why: string[]): boolean => {
      while (queue.length > 0) {
        const item = queue.shift()!;
        if (addEntry(item, why)) return true;
        if (roomLeft() < 256) return false;
      }
      return false;
    };

    // Two passes over the top five declared packages guarantee at least two
    // files each whenever the package has that many candidates.
    for (let round = 0; round < 2; round++) {
      for (const queue of topFiveQueues) {
        tryNext(queue, round === 0 ? ["package"] : ["package"]);
      }
    }

    // Top packages keep receiving files until they reach 3% of the requested
    // budget. This runs before the general round-robin so a large repository
    // cannot spend the whole budget on one file per package first.
    const minimumTopChars = Math.floor((options.budgetTokens ?? 32000) * 0.03 * 4);
    for (let index = 0; index < topFive.length; index++) {
      const pkg = topFive[index]!.pkg;
      while (
        (selectedTokensByDir.get(pkg.dir) ?? 0) * 4 < minimumTopChars &&
        roomLeft() >= 256
      ) {
        if (!tryNext(topFiveQueues[index]!, ["package"])) break;
      }
    }

    // Core runtime packages keep at least two files even when a large
    // devtools family competes for the same budget.
    for (const name of ["react-dom", "scheduler"]) {
      const pkg = packages.find((entry) => entry.declared && entry.name === name);
      if (!pkg) continue;
      const queue = queueFor.get(pkg.dir) ?? [];
      while (
        files.filter((file) => file.path === pkg.dir || file.path.startsWith(`${pkg.dir}/`)).length < 2 &&
        roomLeft() >= 256
      ) {
        if (!tryNext(queue, ["core package"])) break;
      }
    }

    let progress = true;
    while (progress && roomLeft() >= 256) {
      progress = false;
      for (const queue of [...declaredQueues, looseQueue]) {
        if (tryNext(queue, ["package"])) progress = true;
        if (roomLeft() < 256) break;
      }
    }

    // Non-declared packages share at most 10% of the file budget.
    progress = true;
    while (progress && roomLeft() >= 256 && nonDeclaredChars < nonDeclaredCapChars) {
      progress = false;
      for (const queue of nonDeclaredQueues) {
        if (tryNext(queue, ["nested package"])) progress = true;
        if (roomLeft() < 256 || nonDeclaredChars >= nonDeclaredCapChars) break;
      }
    }

    // Design/architecture documents are added while budget remains.
    for (const item of scored) {
      if (designDocsSelected() >= MAX_DESIGN_DOCS) break;
      if (selectedSet.has(item.entry.path) || !isDesignDocPath(item.entry.path)) continue;
      addEntry(item, [], { designDoc: true });
    }

    // Fill any leftover budget with the next-best source files, then any
    // remaining design docs. Barrels never enter this pass.
    for (const item of [...primary, ...demoted]) {
      if (selectedSet.has(item.entry.path)) continue;
      if (isDesignDocPath(item.entry.path) || isManifestPath(item.entry.path) || isReadmePath(item.entry.path)) {
        continue;
      }
      if (roomLeft() < 256) break;
      addEntry(item, ["fill"]);
    }
    for (const item of scored) {
      if (designDocsSelected() >= MAX_DESIGN_DOCS) break;
      if (selectedSet.has(item.entry.path) || !isDesignDocPath(item.entry.path)) continue;
      addEntry(item, ["fill"], { designDoc: true });
    }

    for (const item of scored) {
      if (selectedSet.has(item.entry.path)) continue;
      omitted.push({ path: item.entry.path, reason: "token budget" });
    }

    const packageStats: DigestPackageStat[] = packages.map((pkg) => {
      const selected = files.filter((file) => {
        if (!pkg.dir) return false;
        return file.path === pkg.dir || file.path.startsWith(`${pkg.dir}/`);
      });
      return {
        name: pkg.name,
        family: pkg.family,
        dir: pkg.dir,
        declared: pkg.declared,
        candidateFiles: pkg.files.length,
        includedFiles: selected.length,
        tokens: selected.reduce((sum, file) => sum + fileTokens(file), 0),
        crossInWeight: pkg.crossInWeight,
        score: pkg.score,
      };
    });

    leftoverRanked = scored
      .filter((item) => !selectedSet.has(item.entry.path))
      .slice(0, 10)
      .map((item) => ({
        path: item.entry.path,
        reason: `ranked out (score ${item.score.toFixed(2)}, ${item.tokens.toLocaleString()} tokens)`,
      }));

    planPackages = packageStats;
    planHighScorePaths = highScorePaths;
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
        expandDirs,
        dirOrder,
        ...treeRankOptions,
      });
    const treeTokenCap =
      options.mode === "full"
        ? Math.floor(FULL_MODE_TOKEN_CAP * TREE_BUDGET_SHARE)
        : Math.max(32, Math.floor((options.budgetTokens ?? 32000) * TREE_BUDGET_SHARE));
    const lineCap = options.mode === "full" ? 400 : Math.max(16, Math.floor(treeTokenCap / 6));
    for (const depth of [4, 3, 2, 1]) {
      treeText = renderTree(depth, lineCap);
      treeDepth = depth;
      if (estimateTokens(treeText.length) <= treeTokenCap) break;
    }
    treeText = clipTreeToTokens(treeText, treeTokenCap);
    if (options.mode === "full" && (treeDepth < 4 || treeText.split("\n").length > 400)) {
      treeNotice = `The directory tree was shortened to ${treeDepth} level${treeDepth === 1 ? "" : "s"} and at most 400 entries to fit the full-mode cap.`;
      warnings.push(treeNotice);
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
    barrels: barrelPaths,
    packages: planPackages,
    highScorePaths: planHighScorePaths,
  };
}

function getUsedChars(files: DigestFile[]): number {
  let total = 0;
  for (const file of files) {
    total += file.outlineText ? file.outlineText.length : (file.maxChars ?? file.size);
  }
  return total;
}

function clipTreeToTokens(text: string, tokenCap: number): string {
  let lines = text.split("\n");
  while (estimateTokens(text.length) > tokenCap && lines.length > 2) {
    const removed = lines.length - 1;
    lines = [...lines.slice(0, -2), `… ${removed} more entries`];
    text = lines.join("\n");
  }
  return text;
}

function digestFileTokens(file: DigestFile): number {
  return Math.ceil(
    Math.max(0, file.outlineText?.length ?? file.maxChars ?? file.size) / 4
  );
}
