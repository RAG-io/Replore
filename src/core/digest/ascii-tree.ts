import picomatch from "picomatch";

/**
 * Pure ASCII tree renderer shared by the digest API and the browser tree tab.
 * It never touches the network and produces identical output for identical input.
 */

export interface AsciiTreeOptions {
  /** Maximum directory levels to expand. */
  depth?: number;
  dirsOnly?: boolean;
  showSizes?: boolean;
  /** Glob patterns matched against repository-relative paths. */
  ignore?: string[];
  applyDefaultIgnores?: boolean;
  maxLines?: number;
  collapseThreshold?: number;
  importanceSort?: boolean;
  priorityDirs?: Set<string>;
  /** Source-file counts by directory path, used for expansion ranking. */
  sourceFileCounts?: Map<string, number>;
  /** Directories that are graph nodes, used for expansion ranking. */
  graphNodeDirs?: Set<string>;
  /** Import in-degree by path, used for expansion ranking. */
  importInDegree?: Map<string, number>;
  /** Main source root; at least two levels below it are always expanded. */
  mainSourceRoot?: string;
  /** Directory names to summarize with a caller-supplied hidden count. */
  /** Directory paths to summarize with a caller-supplied hidden count. */
  summaryDirs?: Map<string, number>;
  /** Files that must stay visible even inside normally summarized directories. */
  keepPaths?: Set<string>;
  /** Top files by in-degree to show before a collapsed directory's summary. */
  collapsedTopFiles?: Map<string, Array<{ path: string; degree: number }>>;
  /** Directory paths whose children are expanded within a share of the line budget. */
  expandDirs?: Map<string, number>;
  /** Preferred directory order (by name or path) before size-based ranking. */
  dirOrder?: string[];
}

export type AsciiTreePath = string | { path: string; size?: number };

export const DEFAULT_IGNORED_DIRS = new Set([
  "examples",
  "example",
  "bench",
  "benchmarks",
  "evals",
  "test",
  "tests",
  "__tests__",
  "__testfixtures__",
  "fixtures",
  "testdata",
  "docs",
  "docs-v3",
  "wiki",
  "treeshake",
  "tsc",
  "resolution",
  "integration",
  ".github",
  ".agents",
  ".claude",
  ".cursor",
  ".codex",
  ".conductor",
  ".devcontainer",
  ".husky",
  ".vscode",
  "compiled",
  "vendor",
  "third_party",
  "errors",
  "patches",
  "review",
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  "target",
  "__pycache__",
  "venv",
  ".venv",
  "coverage",
]);

export const TOP_LEVEL_SUMMARY_DIRS = new Set([
  "examples",
  "example",
  "bench",
  "benchmarks",
  "evals",
  "test",
  "tests",
  "__tests__",
  "__testfixtures__",
  "fixtures",
  "testdata",
  "docs",
  "docs-v3",
  "wiki",
  "treeshake",
  "tsc",
  "resolution",
  "integration",
  ".github",
  ".agents",
  ".claude",
  ".cursor",
  ".codex",
  ".conductor",
  ".devcontainer",
  ".husky",
  ".vscode",
  "compiled",
  "vendor",
  "third_party",
  "errors",
  "patches",
  "review",
]);

const DEFAULT_IGNORED_FILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "npm-shrinkwrap.json",
  "cargo.lock",
  "poetry.lock",
  "uv.lock",
  "pipfile.lock",
  "gemfile.lock",
  "composer.lock",
  "go.sum",
]);

const DEFAULT_IGNORED_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "ico", "svg", "avif", "bmp", "tiff",
  "psd", "mp4", "webm", "mov", "avi", "mp3", "wav", "ogg", "flac", "pdf",
  "zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "wasm", "bin", "exe",
  "dll", "so", "dylib", "class", "jar", "o", "a", "lib", "ttf", "otf", "woff",
  "woff2", "eot",
]);

interface TreeNode {
  name: string;
  path: string;
  type: "dir" | "file";
  size: number;
  children: Map<string, TreeNode>;
  hiddenCount?: number;
}

function createDir(name: string, path: string): TreeNode {
  return { name, path, type: "dir", size: 0, children: new Map() };
}

function normalisePath(raw: string): string | null {
  const path = raw.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/+$/, "");
  if (!path || path.includes("\0")) return null;
  if (path.split("/").some((segment) => segment === "..")) return null;
  return path;
}

function isDefaultIgnoredDir(path: string): boolean {
  return path.toLowerCase().split("/").some((segment) => DEFAULT_IGNORED_DIRS.has(segment));
}

function isDefaultIgnoredFile(path: string): boolean {
  const name = path.split("/").pop() ?? path;
  if (DEFAULT_IGNORED_FILES.has(name)) return true;
  const ext = name.includes(".") ? name.split(".").pop() : undefined;
  if (ext && DEFAULT_IGNORED_EXTENSIONS.has(ext)) return true;
  return name.endsWith(".min.js") || name.endsWith(".min.css") || name.endsWith(".map");
}

function isSummaryDir(name: string): boolean {
  return TOP_LEVEL_SUMMARY_DIRS.has(name.toLowerCase());
}

function buildMatchers(patterns: string[] | undefined): Array<(path: string) => boolean> {
  if (!patterns || patterns.length === 0) return [];
  return patterns
    .map((pattern) => pattern.trim())
    .filter(Boolean)
    .map((pattern) => picomatch(pattern, { dot: true, nocase: false }));
}

function isIgnored(
  path: string,
  isDir: boolean,
  matchers: Array<(path: string) => boolean>
): boolean {
  for (const matcher of matchers) {
    if (matcher(path)) return true;
    if (isDir && matcher(`${path}/`)) return true;
    if (!isDir) {
      const name = path.split("/").pop() ?? path;
      if (matcher(name)) return true;
    }
  }
  return false;
}

const SOURCE_PRIORITY_DIRS = new Set(["src", "lib", "core", "packages", "app", "apps"]);

/** Ranking score for a directory; higher means expand earlier. */
function rankDir(node: TreeNode, options: AsciiTreeOptions): number {
  if (node.hiddenCount !== undefined) return -1;
  const fileCount = options.sourceFileCounts?.get(node.path) ?? countFiles(node);
  const isGraphNode =
    options.graphNodeDirs?.has(node.path) === true ||
    options.graphNodeDirs?.has(node.name) === true;
  const inDegree = options.importInDegree?.get(node.path) ?? 0;
  const priority = options.priorityDirs?.has(node.path) || options.priorityDirs?.has(node.name);
  return (
    Math.min(1000, fileCount) * 3 +
    (isGraphNode ? 200 : 0) +
    Math.min(200, inDegree) * 2 +
    (priority ? 100 : 0) +
    (SOURCE_PRIORITY_DIRS.has(node.name.toLowerCase()) ? 50 : 0) -
    (isSummaryDir(node.name) ? 1000 : 0)
  );
}

function preferredDirRank(node: TreeNode, order: string[] | undefined): number {
  if (!order || order.length === 0) return -1;
  const byName = order.indexOf(node.name);
  if (byName !== -1) return byName;
  return order.indexOf(node.path);
}

function sortNodes(nodes: TreeNode[], options: AsciiTreeOptions): TreeNode[] {
  return [...nodes].sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    if (a.hiddenCount !== undefined || b.hiddenCount !== undefined) {
      if (a.hiddenCount !== undefined && b.hiddenCount !== undefined) {
        return rankDir(b, options) - rankDir(a, options) || a.name.localeCompare(b.name, "en");
      }
      return a.hiddenCount !== undefined ? -1 : 1;
    }
    if (options.importanceSort && a.type === "dir" && b.type === "dir") {
      const rankA = preferredDirRank(a, options.dirOrder);
      const rankB = preferredDirRank(b, options.dirOrder);
      if (rankA !== -1 || rankB !== -1) {
        const left = rankA === -1 ? Number.MAX_SAFE_INTEGER : rankA;
        const right = rankB === -1 ? Number.MAX_SAFE_INTEGER : rankB;
        if (left !== right) return left - right;
      }
      const delta = rankDir(b, options) - rankDir(a, options);
      if (delta !== 0) return delta;
    }
    return a.name.localeCompare(b.name, "en");
  });
}

function countDirs(node: TreeNode): number {
  if (node.type === "file") return 0;
  let total = 0;
  for (const child of node.children.values()) {
    if (child.type === "dir") total += 1 + countDirs(child);
  }
  return total;
}

function countFiles(node: TreeNode): number {
  if (node.type === "file") return 1;
  let total = 0;
  for (const child of node.children.values()) total += countFiles(child);
  return total;
}

function countEntries(node: TreeNode): number {
  if (node.type === "file") return 1;
  let total = 1;
  for (const child of node.children.values()) total += countEntries(child);
  return total;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function normaliseRoot(value: string | undefined): string {
  return (value ?? "").replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/+$/, "");
}

/**
 * Renders a repository tree with box-drawing characters.
 *
 * A hidden or collapsed directory is emitted as exactly one summary line; its
 * files are never re-parented to the last visible ancestor. Directories are
 * ordered by source-file count, graph membership and import in-degree, and the
 * highest-ranked branches are expanded first within the line budget.
 */
export function renderAsciiTree(
  paths: AsciiTreePath[],
  options: AsciiTreeOptions = {}
): string {
  const depth = Math.max(0, options.depth ?? 4);
  const maxLines = Math.max(1, options.maxLines ?? 2000);
  const collapseThreshold = Math.max(1, options.collapseThreshold ?? 50);
  const matchers = buildMatchers(options.ignore);
  const applyDefaults = options.applyDefaultIgnores !== false;
  const mainRoot = normaliseRoot(options.mainSourceRoot);
  const mainRootSegments = mainRoot ? mainRoot.split("/").length : 0;
  const keepPaths = options.keepPaths ?? new Set<string>();
  const keptDirs = new Set<string>();
  for (const path of keepPaths) {
    const parts = path.split("/");
    for (let index = 1; index < parts.length; index++) {
      keptDirs.add(parts.slice(0, index).join("/"));
    }
  }
  const hasKeptDescendant = (path: string): boolean =>
    keptDirs.has(path) || [...keepPaths].some((kept) => kept.startsWith(`${path}/`));

  const root = createDir("", "");
  const sizeByPath = new Map<string, number>();

  const addSummary = (parent: TreeNode, name: string): void => {
    let node = parent.children.get(name);
    if (!node) {
      node = createDir(name, parent.path ? `${parent.path}/${name}` : name);
      parent.children.set(name, node);
    }
    node.hiddenCount = (node.hiddenCount ?? 0) + 1;
  };

  for (const entry of paths) {
    const rawPath = typeof entry === "string" ? entry : entry.path;
    const size = typeof entry === "string" ? 0 : entry.size ?? 0;
    const path = normalisePath(rawPath);
    if (!path) continue;
    sizeByPath.set(path, size);
    const kept = keepPaths.has(path);
    if (!kept && isIgnored(path, false, matchers)) continue;

    const segments = path.split("/");
    let cursor = root;

    for (let index = 0; index < segments.length; index++) {
      const name = segments[index]!;
      const isLast = index === segments.length - 1;
      const currentPath = segments.slice(0, index + 1).join("/");

      if (!isLast) {
        const callerSummary = options.summaryDirs?.has(currentPath) === true;
        if (!keptDirs.has(currentPath) && !hasKeptDescendant(currentPath) &&
            ((applyDefaults && isDefaultIgnoredDir(currentPath)) || callerSummary)) {
          // One summary line for the hidden directory, then stop walking this
          // path so none of its files attach to the last visible ancestor.
          if (isSummaryDir(name) || callerSummary) addSummary(cursor, name);
          break;
        }
        if (!kept && !keptDirs.has(currentPath) && isIgnored(currentPath, true, matchers)) break;
      } else if (
        !kept &&
        ((applyDefaults && isDefaultIgnoredFile(currentPath)) ||
          isIgnored(currentPath, false, matchers))
      ) {
        break;
      }

      const existing = cursor.children.get(name);
      if (existing) {
        cursor = existing;
        continue;
      }

      const node: TreeNode = isLast
        ? { name, path: currentPath, type: "file", size, children: new Map() }
        : createDir(name, currentPath);
      cursor.children.set(name, node);
      cursor = node;
    }
  }

  const lines: string[] = [];

  /**
   * Renders the contents of a directory as its own tree. Used when a directory
   * would otherwise collapse into a single "N more files" line, so monorepo
   * package folders stay readable within the overall line budget.
   */
  const renderExpandedDir = (dir: TreeNode, budget: number): string[] => {
    const dirPrefix = `${dir.path}/`;
    const subPaths: AsciiTreePath[] = [];
    for (const entry of paths) {
      const raw = typeof entry === "string" ? entry : entry.path;
      const normalised = normalisePath(raw);
      if (!normalised || !normalised.startsWith(dirPrefix)) continue;
      const relative = normalised.slice(dirPrefix.length);
      subPaths.push(
        typeof entry === "string" ? relative : { path: relative, size: entry.size ?? 0 }
      );
    }
    if (subPaths.length === 0) return [];
    return renderAsciiTree(subPaths, {
      depth: 2,
      maxLines: budget,
      importanceSort: options.importanceSort,
      collapseThreshold: options.collapseThreshold,
      applyDefaultIgnores: true,
      dirOrder: options.dirOrder,
    }).split("\n");
  };

  const renderChildren = (parent: TreeNode, prefix: string, level: number): void => {
    const allChildren = sortNodes([...parent.children.values()], options);
    const children = options.dirsOnly ? allChildren.filter((child) => child.type === "dir") : allChildren;
    const required = children.filter(
      (child) => keepPaths.has(child.path) || (child.type === "dir" && hasKeptDescendant(child.path))
    );
    const limit = Math.max(collapseThreshold, required.length);
    const shown = [...children.slice(0, limit)];
    for (const child of required) {
      if (!shown.includes(child)) shown.push(child);
    }
    shown.sort((a, b) => children.indexOf(a) - children.indexOf(b));

    for (let index = 0; index < shown.length; index++) {
      const child = shown[index]!;
      const hasOverflow = index === shown.length - 1 && children.length > shown.length;
      const isLast = index === shown.length - 1 && !hasOverflow;
      const connector = isLast ? "└── " : "├── ";

      if (child.hiddenCount !== undefined) {
        const hidden = options.summaryDirs?.get(child.path) ?? child.hiddenCount ?? 0;
        lines.push(`${prefix}${connector}${child.name}/ (${hidden.toLocaleString()} entries hidden)`);
        continue;
      }

      const suffix = child.type === "dir" ? "/" : options.showSizes ? ` (${formatSize(child.size)})` : "";
      lines.push(`${prefix}${connector}${child.name}${suffix}`);

      if (child.type === "dir") {
        const childPrefix = prefix + (isLast ? "    " : "│   ");
        const underMainRoot = mainRoot && (child.path === mainRoot || child.path.startsWith(`${mainRoot}/`));
        const mainRootLevel = mainRootSegments + 1;
        const childLevel = child.path.split("/").length;
        const mustExpand =
          (underMainRoot && childLevel <= mainRootLevel + 1) || hasKeptDescendant(child.path);
        const effectiveDepth = hasKeptDescendant(child.path)
          ? 100
          : mustExpand
            ? Math.max(depth, mainRootSegments + 2)
            : depth;
        const subtreeLines = options.dirsOnly ? countDirs(child) : countEntries(child) - 1;
        const remaining = maxLines - lines.length - 1;

        if (level >= effectiveDepth || subtreeLines > remaining) {
          const expandBudget = options.expandDirs?.get(child.path);
          if (expandBudget !== undefined && remaining > 2) {
            const nested = renderExpandedDir(child, Math.max(2, Math.min(expandBudget, remaining)));
            for (const nestedLine of nested) lines.push(`${childPrefix}${nestedLine}`);
            continue;
          }
          const topFiles = options.collapsedTopFiles?.get(child.path) ?? [];
          for (const top of topFiles.slice(0, 8)) {
            const name = top.path.slice(child.path.length + 1);
            if (!name || name.includes("/")) continue;
            lines.push(`${childPrefix}├── ${name} (in-degree ${top.degree})`);
          }
          if (options.dirsOnly) {
            const subdirs = countDirs(child);
            if (subdirs > 0) {
              lines.push(`${childPrefix}… ${subdirs} more folder${subdirs === 1 ? "" : "s"} in ${child.name}/`);
            }
          } else {
            const files = countFiles(child);
            if (files > 0) {
              lines.push(`${childPrefix}… ${files} more file${files === 1 ? "" : "s"} in ${child.name}/`);
            }
          }
        } else {
          renderChildren(child, childPrefix, level + 1);
        }
      }
    }

    if (children.length > shown.length) {
      const remainingChildren = children.slice(shown.length);
      const dirName = parent.name ? ` in ${parent.name}/` : "";
      if (options.dirsOnly) {
        const count = remainingChildren.length;
        lines.push(`${prefix}… ${count} more folder${count === 1 ? "" : "s"}${dirName}`);
      } else {
        const files = remainingChildren.reduce((total, child) => total + countFiles(child), 0);
        const entries = remainingChildren.reduce((total, child) => total + countEntries(child), 0);
        const label = files === entries ? "file" : "entry";
        const count = files === entries ? files : entries;
        lines.push(`${prefix}… ${count} more ${label}${count === 1 ? "" : "s"}${dirName}`);
      }
    }
  };

  renderChildren(root, "", 1);

  if (lines.length > maxLines) {
    const keep = Math.max(0, maxLines - 1);
    const omitted = lines.length - keep;
    return [...lines.slice(0, keep), `… ${omitted} more entr${omitted === 1 ? "y" : "ies"}`].join("\n");
  }

  return lines.join("\n");
}
