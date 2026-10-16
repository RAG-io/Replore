/**
 * Replore — Indexer path filters.
 * Section 8.1: Ignore node_modules, vendor, dist, build, .next, target, __pycache__,
 * venv, .git, third_party, minified files, lockfiles, snapshots, fixtures, testdata.
 */

const IGNORED_DIRS = new Set([
  "node_modules",
  "vendor",
  "dist",
  "build",
  "out",
  ".next",
  "target",
  "__pycache__",
  "venv",
  ".venv",
  "env",
  ".git",
  ".github",
  "third_party",
  "__snapshots__",
  "fixtures",
  "testdata",
]);

const BINARY_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "ico", "svg",
  "mp4", "webm", "mp3", "wav",
  "pdf", "zip", "tar", "gz", "tgz", "wasm", "bin",
  "exe", "dll", "so", "dylib", "class", "jar",
  "ttf", "woff", "woff2", "eot",
]);

export function shouldIgnorePath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  const segments = normalized.split("/");

  for (const seg of segments) {
    if (IGNORED_DIRS.has(seg)) {
      return true;
    }
  }

  // Check minified
  if (normalized.includes(".min.") || normalized.endsWith(".bundle.js")) {
    return true;
  }

  // Check binary extension
  const ext = normalized.split(".").pop()?.toLowerCase();
  if (ext && BINARY_EXTENSIONS.has(ext)) {
    return true;
  }

  return false;
}
