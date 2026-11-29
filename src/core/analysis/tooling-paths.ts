/**
 * Shared path rules for directories that are support material rather than
 * product code. Both the module graph and the system design use this list so a
 * package classified as peripheral in one view is treated the same way in the
 * other.
 */

export const TOOLING_DIR_NAMES = new Set([
  "bench",
  "benchmark",
  "benchmarks",
  "benchmarking",
  "perf",
  "perftest",
  "docs",
  "docs-v3",
  "doc",
  "documentation",
  "examples",
  "example",
  "demo",
  "demos",
  "playground",
  "playgrounds",
  "storybook",
  "stories",
  "treeshake",
  "treeshaking",
  "tsc",
  "integration",
  "integrations",
  "internal-integrations",
  "resolution",
  "scripts",
  "tools",
  "hack",
  "test",
  "tests",
  "testing",
  "spec",
  "specs",
  "__tests__",
  "__testfixtures__",
  "testdata",
  "fixtures",
  "evals",
  "e2e",
  "cypress",
  "coverage",
  ".github",
  "website",
  "www",
  "site",
  "devtools",
  "testing",
  "noop",
  "native",
  "art",
  "mock",
  "mocks",
  "fixtures",
  "evals",
  "e2e",
  "cypress",
  "coverage",
  ".github",
  "website",
  "www",
  "site",
  "eslint",
  "fb",
  "v1",
  "v2",
  "v3",
  "legacy",
  "old",
]);

function tokensOf(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/\\/g, "/")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** True when an id or any of its paths names a support-only directory. */
export function isToolingPath(id: string, paths: string[] = []): boolean {
  if (tokensOf(id).some((token) => TOOLING_DIR_NAMES.has(token))) return true;
  return paths.some((path) => tokensOf(path).some((token) => TOOLING_DIR_NAMES.has(token)));
}
