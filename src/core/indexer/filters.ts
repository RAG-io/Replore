/**
 * Replore — Indexer path filters.
 * Section 8.1: Ignore node_modules, vendor, dist, build, .next, target, __pycache__,
 * venv, .git, third_party, minified files, lockfiles, snapshots, fixtures, testdata.
 * Section 8.1/8.2: Test patterns and fixture/generated exclusions.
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
  "png", "jpg", "jpeg", "gif", "webp", "ico", "svg", "avif", "bmp", "tiff",
  "ai", "psd", "eps", "sketch", "fig", "xcf",
  "mp4", "webm", "mov", "avi", "mp3", "wav", "ogg", "flac",
  "pdf", "zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "wasm", "bin",
  "exe", "dll", "so", "dylib", "class", "jar", "o", "a", "lib",
  "ttf", "otf", "woff", "woff2", "eot",
]);

const LOCKFILE_NAMES = new Set([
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

/**
 * True for binary assets, lockfiles and repository templates that should never
 * become chat evidence, even when a lexical or path search matches them.
 */
export function isNonTextCandidatePath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  const fileName = normalized.split("/").pop()?.toLowerCase() ?? "";
  if (LOCKFILE_NAMES.has(fileName)) return true;
  if (normalized.toLowerCase().startsWith(".github/issue_template/")) return true;
  if (/^pull_request_template(\.|$)/i.test(fileName)) return true;
  const ext = fileName.includes(".") ? fileName.split(".").pop() : undefined;
  return !!ext && BINARY_EXTENSIONS.has(ext);
}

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

/**
 * Returns true if a path matches test file or test directory patterns.
 * Matches __tests__, *.test.*, *.spec.*, test/, tests/, e2e/.
 * Excluded from parse plan, import edges, in-degree, mostImported, startReading.
 */
export function isTestPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  const segments = normalized.split("/");
  const fileName = segments[segments.length - 1] ?? "";

  // Directory segment check
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i]!.toLowerCase();
    if (
      seg === "__tests__" ||
      seg === "test" ||
      seg === "tests" ||
      seg === "e2e" ||
      seg === "testdata" ||
      seg === "__snapshots__"
    ) {
      return true;
    }
  }

  // Filename check
  const lowerFile = fileName.toLowerCase();
  if (
    /\.(test|spec)\.[^.]+$/.test(lowerFile) ||
    /^test_[^.]+\.py$/.test(lowerFile) ||
    /_test\.[^.]+$/.test(lowerFile) ||
    lowerFile === "test.ts" ||
    lowerFile === "test.js" ||
    lowerFile === "test.py"
  ) {
    return true;
  }

  return false;
}

/**
 * Returns true if a path matches fixtures, generated, or vendored files.
 * Eligible source files exclude tests, fixtures, generated and vendored files.
 */
export function isFixtureOrGenerated(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  const segments = normalized.split("/");
  const fileName = segments[segments.length - 1] ?? "";

  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (
      lower === "fixtures" ||
      lower === "fixture" ||
      lower === "__mocks__" ||
      lower === "mocks" ||
      lower === "mock" ||
      lower === "__generated__" ||
      lower === "generated" ||
      lower === "examples" ||
      lower === "example" ||
      lower === "docs" ||
      lower === "third_party" ||
      lower === "vendor" ||
      lower === "node_modules"
    ) {
      return true;
    }
  }

  const lowerFile = fileName.toLowerCase();
  if (
    lowerFile.includes(".generated.") ||
    lowerFile.endsWith(".min.js") ||
    lowerFile.endsWith(".min.css") ||
    lowerFile.endsWith(".map") ||
    lowerFile.endsWith(".pb.go") ||
    lowerFile.endsWith("_pb2.py")
  ) {
    return true;
  }

  return false;
}
