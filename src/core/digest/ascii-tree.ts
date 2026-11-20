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
}

export type AsciiTreePath = string | { path: string; size?: number };

const DEFAULT_IGNORED_DIRS = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "vendor",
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
  "third_party",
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
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "svg",
  "avif",
  "bmp",
  "tiff",
  "psd",
  "mp4",
  "webm",
  "mov",
  "avi",
  "mp3",
  "wav",
  "ogg",
  "flac",
  "pdf",
  "zip",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "wasm",
  "bin",
  "exe",
  "dll",
  "so",
  "dylib",
  "class",
  "jar",
  "o",
  "a",
  "lib",
  "ttf",
  "otf",
  "woff",
  "woff2",
  "eot",
]);

interface TreeNode {
  name: string;
  path: string;
  type: "dir" | "file";
  size: number;
  children: Map<string, TreeNode>;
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

function isDefaultIgnored(path: string, isDir: boolean): boolean {
  const segments = path.toLowerCase().split("/");
  const name = segments[segments.length - 1] ?? "";
  if (isDir) {
    return segments.some((segment) => DEFAULT_IGNORED_DIRS.has(segment));
  }
  if (DEFAULT_IGNORED_FILES.has(name)) return true;
  const ext = name.includes(".") ? name.split(".").pop() : undefined;
  if (ext && DEFAULT_IGNORED_EXTENSIONS.has(ext)) return true;
  if (name.endsWith(".min.js") || name.endsWith(".min.css") || name.endsWith(".map")) {
    return true;
  }
  return false;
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

function sortNodes(nodes: TreeNode[]): TreeNode[] {
  return [...nodes].sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name, "en");
  });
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

/**
 * Renders a repository tree with box-drawing characters.
 * Directories come first, then files, both alphabetically.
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

  const root = createDir("", "");
  const sizeByPath = new Map<string, number>();

  for (const entry of paths) {
    const rawPath = typeof entry === "string" ? entry : entry.path;
    const size = typeof entry === "string" ? 0 : entry.size ?? 0;
    const path = normalisePath(rawPath);
    if (!path) continue;
    sizeByPath.set(path, size);

    const segments = path.split("/");
    let cursor = root;
    for (let index = 0; index < segments.length; index++) {
      const name = segments[index]!;
      const isLast = index === segments.length - 1;
      const currentPath = segments.slice(0, index + 1).join("/");

      if (applyDefaults && isDefaultIgnored(currentPath, !isLast)) continue;
      if (isIgnored(currentPath, !isLast, matchers)) continue;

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

  const renderChildren = (parent: TreeNode, prefix: string, level: number): void => {
    const allChildren = sortNodes([...parent.children.values()]);
    const children = options.dirsOnly ? allChildren.filter((child) => child.type === "dir") : allChildren;
    const shown = children.slice(0, collapseThreshold);

    for (let index = 0; index < shown.length; index++) {
      const child = shown[index]!;
      const hasOverflow = index === shown.length - 1 && children.length > shown.length;
      const isLast = index === shown.length - 1 && !hasOverflow;
      const connector = isLast ? "└── " : "├── ";
      const suffix = child.type === "dir" ? "/" : options.showSizes ? ` (${formatSize(child.size)})` : "";
      lines.push(`${prefix}${connector}${child.name}${suffix}`);

      if (child.type === "dir") {
        const childPrefix = prefix + (isLast ? "    " : "│   ");
        if (level >= depth) {
          const files = countFiles(child);
          if (files > 0) lines.push(`${childPrefix}… ${files} more file${files === 1 ? "" : "s"}`);
        } else {
          renderChildren(child, childPrefix, level + 1);
        }
      }
    }

    if (children.length > shown.length) {
      const remaining = children.slice(shown.length);
      const files = remaining.reduce((total, child) => total + countFiles(child), 0);
      const entries = remaining.reduce((total, child) => total + countEntries(child), 0);
      const label = files === entries ? "file" : "entry";
      const count = files === entries ? files : entries;
      lines.push(`${prefix}… ${count} more ${label}${count === 1 ? "" : "s"}`);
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
