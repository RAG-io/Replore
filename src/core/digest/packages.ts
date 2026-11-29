/**
 * Package resolution for token-budget digests.
 *
 * Package strength comes from cross-package imports only: an import inside the
 * same package never raises that package's rank. The source-file term is the
 * square root of the package's file count, so a broad package still competes
 * with a heavily imported one without letting size dominate.
 *
 * Declared workspace packages are the only packages eligible for the top-five
 * ranking. Nested workspaces (react's compiler/, Rust crates, fixtures,
 * examples, playgrounds and docs packages) are non-declared and share a hard
 * share of the file budget.
 */

import type { FileEdge } from "../analysis/import-resolver";

export interface DigestPackage {
  /** Workspace package name, or the directory basename for inferred packages. */
  name: string;
  /** Collapsed family used for centrality (react-devtools-* → react-devtools). */
  family: string;
  /** Repo-relative directory, "" for the repository root. */
  dir: string;
  /** Declared workspace package and not a tooling/example package. */
  declared: boolean;
  /** Candidate file paths owned by this package. */
  files: string[];
  sourceFileCount: number;
  /** Imports entering this package from a different package. */
  crossInWeight: number;
  /** crossInWeight + sqrt(sourceFileCount). */
  score: number;
}

export interface ResolveDigestPackagesInput {
  /** Every repo path, used to assign owners and discover nested manifests. */
  paths: string[];
  workspacePackages?: Record<string, string>;
  resolvedEdges?: FileEdge[];
  /** Only these paths are reported in `files` (defaults to all source paths). */
  candidatePaths?: string[];
}

const MANIFEST_BASENAMES = new Set([
  "package.json",
  "cargo.toml",
  "pyproject.toml",
  "go.mod",
  "setup.py",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "gemfile",
  "composer.json",
]);

const TOOLING_PACKAGE_SEGMENTS = new Set([
  "bench",
  "benchmarks",
  "docs",
  "doc",
  "wiki",
  "devtools",
  "fb",
  "test",
  "tests",
  "testing",
  "noop",
  "native",
  "art",
  "mock",
  "mocks",
  "fixtures",
  "fixture",
  "eslint",
  "playground",
  "playgrounds",
  "integration",
  "integrations",
  "treeshake",
  "treeshaking",
  "tsc",
  "test",
  "tests",
  "__tests__",
  "testdata",
  "test-support",
  "evals",
  "demo",
  "demos",
  "samples",
]);

const SOURCE_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "rs",
  "go",
  "java",
  "kt",
  "rb",
  "php",
  "cs",
  "c",
  "cc",
  "cpp",
  "h",
  "hpp",
  "swift",
  "scala",
  "ex",
  "exs",
  "lua",
  "vue",
  "svelte",
]);

export function normalisePackageDir(dir: string | undefined): string {
  if (!dir) return "";
  return dir.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/+$/, "");
}

export function isSourcePath(path: string): boolean {
  const base = path.split("/").pop() ?? "";
  const ext = base.includes(".") ? base.split(".").pop()?.toLowerCase() : "";
  return !!ext && SOURCE_EXTENSIONS.has(ext);
}

const PERIPHERAL_PACKAGE_PATTERN =
  /(^|[-_])(devtools|testing|noop|native|art|mock|mocks|eslint|fb)([-_]|$)|^react-devtools(?:-|$)/i;

export function isToolingPackagePath(value: string): boolean {
  const segments = value.replace(/\\/g, "/").toLowerCase().split("/").filter(Boolean);
  return segments.some(
    (segment) => TOOLING_PACKAGE_SEGMENTS.has(segment) || PERIPHERAL_PACKAGE_PATTERN.test(segment)
  );
}

function directoryOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

function manifestName(path: string): string | null {
  const base = (path.split("/").pop() ?? "").toLowerCase();
  return MANIFEST_BASENAMES.has(base) ? base : null;
}

function compareDirsDeepestFirst(a: string, b: string): number {
  const depthA = a ? a.split("/").length : 0;
  const depthB = b ? b.split("/").length : 0;
  return depthB - depthA || a.localeCompare(b);
}

interface PackageDraft {
  name: string;
  family: string;
  dir: string;
  declared: boolean;
  files: string[];
}

/** Devtools packages form one family; imports inside it are not cross-package. */
export function packageFamily(name: string): string {
  return /^react-devtools(?:-|$)/i.test(name) ? "react-devtools" : name;
}

function packageNameForDir(dir: string, manifest: string | null): string {
  if (manifest === "package.json" || manifest === "cargo.toml" || manifest === "pyproject.toml") {
    return dir.split("/").pop() ?? dir;
  }
  return dir.split("/").pop() ?? dir;
}

/**
 * Resolves declared, nested and inferred packages. When a repository declares
 * no workspaces (Python/Go/Rust single-package repos), top-level source
 * directories become declared packages so selection still spreads across the
 * codebase.
 */
export function resolveDigestPackages(input: ResolveDigestPackagesInput): DigestPackage[] {
  const paths = input.paths;
  const candidateSet = input.candidatePaths ? new Set(input.candidatePaths) : null;
  const workspacePackages = input.workspacePackages ?? {};

  const declaredByName = new Map<string, { name: string; dir: string; tooling: boolean }>();
  for (const [name, rawDir] of Object.entries(workspacePackages)) {
    const dir = normalisePackageDir(rawDir);
    if (!dir) continue;
    const tooling = isToolingPackagePath(dir) || isToolingPackagePath(name);
    declaredByName.set(dir, { name, dir, tooling });
  }

  const drafts = new Map<string, PackageDraft>();
  for (const entry of declaredByName.values()) {
    drafts.set(entry.dir, {
      name: entry.name,
      family: packageFamily(entry.name),
      dir: entry.dir,
      declared: !entry.tooling,
      files: [],
    });
  }

  // Nested manifests are packages only when they are not the declared root.
  for (const path of paths) {
    const manifest = manifestName(path);
    if (!manifest) continue;
    const dir = directoryOf(path);
    if (!dir) continue;
    if (drafts.has(dir)) continue;
    const declaredParent = [...declaredByName.keys()].some(
      (declaredDir) => declaredDir === dir
    );
    if (declaredParent) continue;
    const name = packageNameForDir(dir, manifest);
    drafts.set(dir, {
      name,
      family: packageFamily(name),
      dir,
      declared: false,
      files: [],
    });
  }

  // No declared workspaces: infer top-level source directories.
  if (declaredByName.size === 0) {
    const counts = new Map<string, number>();
    for (const path of paths) {
      if (!isSourcePath(path)) continue;
      const top = path.split("/")[0];
      if (!top || top.startsWith(".")) continue;
      counts.set(top, (counts.get(top) ?? 0) + 1);
    }
    for (const [top, count] of counts) {
      if (count < 2) continue;
      drafts.set(top, {
        name: top,
        family: packageFamily(top),
        dir: top,
        declared: !isToolingPackagePath(top),
        files: [],
      });
    }
  }

  const dirs = [...drafts.keys()].sort(compareDirsDeepestFirst);
  const ownerByPath = new Map<string, string>();
  const ownerFor = (path: string): string | null => {
    const cached = ownerByPath.get(path);
    if (cached !== undefined) return cached || null;
    let owner = "";
    for (const dir of dirs) {
      if (path === dir || path.startsWith(`${dir}/`)) {
        owner = dir;
        break;
      }
    }
    ownerByPath.set(path, owner);
    return owner || null;
  };

  for (const path of paths) {
    if (!isSourcePath(path)) continue;
    if (candidateSet && !candidateSet.has(path)) continue;
    const owner = ownerFor(path);
    if (!owner) continue;
    drafts.get(owner)!.files.push(path);
  }

  const familyByDir = new Map([...drafts.entries()].map(([dir, draft]) => [dir, draft.family]));
  const familyCounts = new Map<string, number>();
  for (const draft of drafts.values()) {
    familyCounts.set(draft.family, (familyCounts.get(draft.family) ?? 0) + draft.files.length);
  }
  const crossInWeight = new Map<string, number>();
  for (const edge of input.resolvedEdges ?? []) {
    const from = ownerFor(edge.fromPath);
    const to = ownerFor(edge.toPath);
    if (!from || !to) continue;
    const fromFamily = familyByDir.get(from) ?? from;
    const toFamily = familyByDir.get(to) ?? to;
    if (fromFamily === toFamily) continue;
    crossInWeight.set(toFamily, (crossInWeight.get(toFamily) ?? 0) + 1);
  }

  const packages: DigestPackage[] = [];
  for (const draft of drafts.values()) {
    draft.files.sort((a, b) => a.localeCompare(b));
    const sourceFileCount = draft.files.length;
    const cross = crossInWeight.get(draft.family) ?? 0;
    const familySize = familyCounts.get(draft.family) ?? sourceFileCount;
    packages.push({
      name: draft.name,
      family: draft.family,
      dir: draft.dir,
      declared: draft.declared,
      files: draft.files,
      sourceFileCount,
      crossInWeight: cross,
      score: cross + Math.sqrt(familySize),
    });
  }

  return packages.sort(
    (a, b) =>
      Number(b.declared) - Number(a.declared) ||
      b.score - a.score ||
      a.dir.localeCompare(b.dir)
  );
}

/** Directory of the deepest package that owns `path`, or "" for loose files. */
export function packageDirectoryForPath(
  path: string,
  packages: DigestPackage[]
): string {
  let best = "";
  for (const pkg of packages) {
    if (!pkg.dir) continue;
    if ((path === pkg.dir || path.startsWith(`${pkg.dir}/`)) && pkg.dir.length > best.length) {
      best = pkg.dir;
    }
  }
  return best;
}
