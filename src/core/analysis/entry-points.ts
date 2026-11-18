/**
 * Replore — Entry points detection.
 * Deterministic, no LLM. Every path in the output must exist in the tree.
 */

import { TreeFileEntry } from "../github/tree";
import { isTestPath } from "../indexer/filters";

export interface EntryPoint {
  path: string;
  kind: "readme" | "entry" | "core";
  reason: string;
}

/** Returns the set of all paths in the tree for fast lookup. */
function buildPathSet(tree: TreeFileEntry[]): Set<string> {
  return new Set(tree.map((e) => e.path));
}

/**
 * Map a declared path (possibly pointing to dist) to a source path that
 * actually exists. Returns the matched path or null.
 */
function resolveToExisting(declared: string, pathSet: Set<string>): string | null {
  // package.json declarations conventionally start with "./", while tree paths
  // are stored without it. Keep the returned path tree-relative.
  const normalized = declared.replace(/^\.\//, "");
  if (pathSet.has(normalized)) return normalized;

  // dist → src mapping (best effort)
  const srcVariants = [
    normalized.replace(/^dist\//, "src/").replace(/\.js$/, ".ts"),
    normalized.replace(/^dist\//, "src/").replace(/\.js$/, ".tsx"),
    normalized.replace(/^dist\//, "src/").replace(/\.cjs$/, ".ts"),
    normalized.replace(/^dist\//, "src/").replace(/\.mjs$/, ".ts"),
    normalized.replace(/\.js$/, ".ts"),
    normalized.replace(/\.js$/, ".tsx"),
  ];
  for (const v of srcVariants) {
    if (pathSet.has(v)) return v;
  }
  return null;
}

/**
 * Conventional files that signal an entry point, in priority order.
 * Checked for existence in the tree.
 */
const CONVENTIONAL_ENTRIES: Array<{ path: string; reason: string }> = [
  { path: "src/index.ts", reason: "conventional TS source entry" },
  { path: "src/index.tsx", reason: "conventional TSX source entry" },
  { path: "src/index.js", reason: "conventional JS source entry" },
  { path: "src/main.ts", reason: "conventional TS main entry" },
  { path: "src/main.tsx", reason: "conventional TSX main entry" },
  { path: "src/main.js", reason: "conventional JS main entry" },
  { path: "index.ts", reason: "conventional root entry" },
  { path: "index.tsx", reason: "conventional root entry" },
  { path: "index.js", reason: "conventional root entry" },
  { path: "app/page.tsx", reason: "Next.js root page" },
  { path: "app/page.ts", reason: "Next.js root page" },
  { path: "app/layout.tsx", reason: "Next.js root layout" },
  { path: "pages/index.tsx", reason: "Next.js pages entry" },
  { path: "pages/index.js", reason: "Next.js pages entry" },
  { path: "pages/_app.tsx", reason: "Next.js app wrapper" },
  { path: "pages/_app.js", reason: "Next.js app wrapper" },
  { path: "main.py", reason: "Python main entry" },
  { path: "app.py", reason: "Python app entry" },
  { path: "manage.py", reason: "Django management CLI" },
  { path: "__main__.py", reason: "Python package __main__" },
  { path: "wsgi.py", reason: "WSGI entry point" },
  { path: "asgi.py", reason: "ASGI entry point" },
  { path: "main.go", reason: "Go main entry" },
  { path: "src/main.rs", reason: "Rust binary entry" },
  { path: "src/lib.rs", reason: "Rust library entry" },
  { path: "Program.cs", reason: ".NET program entry" },
  { path: "Main.java", reason: "Java main class" },
];

/**
 * Detect entry points from package.json fields and conventional paths.
 * Returns ≤ 10 items, all with paths that exist in the tree.
 */
export function detectEntryPoints(
  metaFiles: Record<string, string>,
  tree: TreeFileEntry[]
): EntryPoint[] {
  const pathSet = buildPathSet(tree);
  const entries: EntryPoint[] = [];
  const seenPaths = new Set<string>();

  function add(path: string, reason: string) {
    const resolved = resolveToExisting(path, pathSet);
    if (resolved && !seenPaths.has(resolved) && !isTestPath(resolved)) {
      seenPaths.add(resolved);
      entries.push({ path: resolved, kind: "entry", reason });
    }
  }

  // 1. package.json manifest fields
  if (metaFiles["package.json"]) {
    try {
      const pkg = JSON.parse(metaFiles["package.json"]) as Record<string, unknown>;

      if (typeof pkg.main === "string") add(pkg.main, "package.json main");
      if (typeof pkg.module === "string") add(pkg.module, "package.json module");

      if (typeof pkg.bin === "string") {
        add(pkg.bin, "package.json bin");
      } else if (pkg.bin && typeof pkg.bin === "object" && !Array.isArray(pkg.bin)) {
        for (const v of Object.values(pkg.bin as Record<string, string>)) {
          if (typeof v === "string") add(v, "package.json bin");
        }
      }

      if (pkg.exports && typeof pkg.exports === "object" && !Array.isArray(pkg.exports)) {
        const exportsMap = pkg.exports as Record<string, unknown>;
        const dotExport = exportsMap["."];
        if (typeof dotExport === "string") {
          add(dotExport, "package.json exports[\".\"]");
        } else if (dotExport && typeof dotExport === "object") {
          const ex = dotExport as Record<string, unknown>;
          const val = ex.import ?? ex.require ?? ex.default;
          if (typeof val === "string") add(val, "package.json exports[\".\"]");
        }
      }
    } catch {
      // malformed package.json — skip manifest fields
    }
  }

  // 2. Go: cmd/*/main.go pattern
  for (const e of tree) {
    if (/^cmd\/[^/]+\/main\.go$/.test(e.path) && !seenPaths.has(e.path)) {
      seenPaths.add(e.path);
      entries.push({ path: e.path, kind: "entry", reason: "Go cmd entry" });
    }
  }

  // 3. Java *Application.java
  for (const e of tree) {
    if (/Application\.java$/.test(e.path) && !seenPaths.has(e.path)) {
      seenPaths.add(e.path);
      entries.push({ path: e.path, kind: "entry", reason: "Spring Boot application entry" });
    }
  }

  // 4. Conventional fallbacks
  for (const conv of CONVENTIONAL_ENTRIES) {
    if (entries.length >= 10) break;
    if (pathSet.has(conv.path) && !seenPaths.has(conv.path)) {
      seenPaths.add(conv.path);
      entries.push({ path: conv.path, kind: "entry", reason: conv.reason });
    }
  }

  return entries.slice(0, 10);
}

/**
 * Build the "Where to start reading" list (≤ 10 items).
 * Order: README → entry points → most-imported source files.
 */
export function buildStartReadingList(
  metaFiles: Record<string, string>,
  tree: TreeFileEntry[],
  entryPoints: EntryPoint[],
  importInDegree: Map<string, number>
): EntryPoint[] {
  const pathSet = buildPathSet(tree);
  const list: EntryPoint[] = [];
  const seenPaths = new Set<string>();

  function add(item: EntryPoint) {
    if (!seenPaths.has(item.path) && pathSet.has(item.path)) {
      seenPaths.add(item.path);
      list.push(item);
    }
  }

  // 1. README: prefer a loaded meta file, otherwise still list the root path
  // from the tree so large READMEs are not silently omitted.
  const readmePath =
    Object.keys(metaFiles).find((p) => /^README(\..+)?$/i.test(p)) ||
    tree.find((entry) => /^README(\..+)?$/i.test(entry.path))?.path;
  if (readmePath && pathSet.has(readmePath)) {
    add({ path: readmePath, kind: "readme", reason: "project README" });
  }

  // 2. Up to 3 entry points
  for (const ep of entryPoints.slice(0, 3)) {
    add({ ...ep, kind: "entry" });
  }

  // 3. Most-imported source files (in-degree ≥ 3), excluding tests/generated/bench/examples
  const STARTREADING_EXCLUDE = /\/bench\/|\/benchmarks\/|\/benchmark\/|\/examples\/|\/docs\/|\/scripts\//;
  const topImported = [...importInDegree.entries()]
    .filter(([p, deg]) =>
      deg >= 3 &&
      !isTestPath(p) &&
      pathSet.has(p) &&
      !STARTREADING_EXCLUDE.test("/" + p + "/")
    )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);

  for (const [p, deg] of topImported) {
    add({ path: p, kind: "core", reason: `imported by ${deg} files` });
  }

  return list.slice(0, 10);
}
