import { describe, expect, it } from "vitest";
import { buildGraph } from "../src/core/analysis/graph-builder";
import type { FileEdge } from "../src/core/analysis/import-resolver";
import type { ParsedFileResult } from "../src/core/indexer/parser";
import type { TreeFileEntry } from "../src/core/github/tree";

function files(...paths: string[]): TreeFileEntry[] {
  return paths.map((path, index) => ({ path, blobSha: `sha-${index}`, size: 100 + index }));
}

function parsed(path: string, imports: string[] = []): ParsedFileResult {
  return {
    path,
    language: "TypeScript",
    symbols: [],
    imports,
    lineCount: 12,
  };
}

const tree = files(
  "README.md",
  "src/index.ts",
  "src/app.ts",
  "src/core/a.ts",
  "src/core/b.ts",
  "src/core/c.ts",
  "src/api/handler.ts",
  "src/api/router.ts",
  "src/ui/view.ts",
  "src/ui/button.ts",
  "docs/guide.md"
);

const parsedFiles = [
  parsed("src/index.ts", ["src/app"]),
  parsed("src/app.ts", ["src/core/a", "src/api/handler"]),
  parsed("src/core/a.ts", ["src/core/b"]),
  parsed("src/core/b.ts", ["src/core/c"]),
  parsed("src/core/c.ts", []),
  parsed("src/api/handler.ts", ["src/core/a"]),
  parsed("src/api/router.ts", ["src/api/handler"]),
  parsed("src/ui/view.ts", ["src/ui/button", "src/api/router"]),
  parsed("src/ui/button.ts", []),
];

const edges: FileEdge[] = [
  { fromPath: "src/index.ts", toPath: "src/app.ts" },
  { fromPath: "src/app.ts", toPath: "src/core/a.ts" },
  { fromPath: "src/app.ts", toPath: "src/api/handler.ts" },
  { fromPath: "src/core/a.ts", toPath: "src/core/b.ts" },
  { fromPath: "src/core/b.ts", toPath: "src/core/c.ts" },
  { fromPath: "src/api/handler.ts", toPath: "src/core/a.ts" },
  { fromPath: "src/api/router.ts", toPath: "src/api/handler.ts" },
  { fromPath: "src/ui/view.ts", toPath: "src/ui/button.ts" },
  { fromPath: "src/ui/view.ts", toPath: "src/api/router.ts" },
];

describe("buildGraph determinism", () => {
  it("returns identical output for repeated runs on directory graphs", () => {
    const first = buildGraph(tree, parsedFiles, edges, 3, {});
    const second = buildGraph(tree, parsedFiles, edges, 3, {});

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(first.mode).toBe("directory");
    expect(first.nodes.length).toBeGreaterThan(1);
    expect(first.edges.length).toBeGreaterThan(0);
  });

  it("returns identical output for repeated runs on workspace graphs", () => {
    const workspaces = {
      "@acme/ui": "packages/ui",
      "@acme/core": "packages/core",
    };
    const workspaceTree = files(
      "package.json",
      "packages/ui/src/index.ts",
      "packages/ui/src/view.ts",
      "packages/core/src/index.ts",
      "packages/core/src/math.ts"
    );
    const workspaceParsed = [
      parsed("packages/ui/src/index.ts", ["@acme/core"]),
      parsed("packages/ui/src/view.ts", ["packages/ui/src/index.ts"]),
      parsed("packages/core/src/index.ts", ["packages/core/src/math.ts"]),
      parsed("packages/core/src/math.ts", []),
    ];
    const workspaceEdges: FileEdge[] = [
      { fromPath: "packages/ui/src/index.ts", toPath: "packages/core/src/index.ts" },
      { fromPath: "packages/ui/src/view.ts", toPath: "packages/ui/src/index.ts" },
      { fromPath: "packages/core/src/index.ts", toPath: "packages/core/src/math.ts" },
    ];

    const first = buildGraph(workspaceTree, workspaceParsed, workspaceEdges, 0, workspaces);
    const second = buildGraph(workspaceTree, workspaceParsed, workspaceEdges, 0, workspaces);

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(first.mode).toBe("workspace");
  });

  it("does not mutate its inputs", () => {
    const treeSnapshot = JSON.stringify(tree);
    const parsedSnapshot = JSON.stringify(parsedFiles);
    const edgeSnapshot = JSON.stringify(edges);

    buildGraph(tree, parsedFiles, edges, 3, {});

    expect(JSON.stringify(tree)).toBe(treeSnapshot);
    expect(JSON.stringify(parsedFiles)).toBe(parsedSnapshot);
    expect(JSON.stringify(edges)).toBe(edgeSnapshot);
  });
});

describe("workspace dominant descent", () => {
  const workspaces = {
    zod: "packages/zod",
    "zod-mini": "packages/mini",
    docs: "packages/docs",
  };

  const zodFiles = [
    ...Array.from({ length: 30 }, (_, i) => `packages/zod/src/v4/core/class_${i}.ts`),
    ...Array.from({ length: 10 }, (_, i) => `packages/zod/src/v4/classic/classic_${i}.ts`),
    ...Array.from({ length: 4 }, (_, i) => `packages/zod/src/v4/mini/mini_${i}.ts`),
    ...Array.from({ length: 3 }, (_, i) => `packages/zod/src/locales/locale_${i}.ts`),
    ...Array.from({ length: 2 }, (_, i) => `packages/zod/src/v3/v3_${i}.ts`),
  ];
  const miniFiles = [
    ...Array.from({ length: 8 }, (_, i) => `packages/mini/src/mini_${i}.ts`),
  ];

  const tree = files(...zodFiles, ...miniFiles);
  const parsedFiles = [...zodFiles, ...miniFiles].map((path) => parsed(path, []));

  const resolvedEdges: FileEdge[] = [
    { fromPath: "packages/zod/src/v4/core/class_0.ts", toPath: "packages/zod/src/v4/classic/classic_0.ts" },
    { fromPath: "packages/zod/src/v4/classic/classic_0.ts", toPath: "packages/zod/src/v4/mini/mini_0.ts" },
    { fromPath: "packages/mini/src/mini_0.ts", toPath: "packages/zod/src/v4/core/class_1.ts" },
    { fromPath: "packages/zod/src/v4/mini/mini_1.ts", toPath: "packages/zod/src/locales/locale_0.ts" },
    { fromPath: "packages/zod/src/v3/v3_0.ts", toPath: "packages/zod/src/v4/core/class_2.ts" },
    { fromPath: "packages/mini/src/mini_2.ts", toPath: "packages/zod/src/v3/v3_1.ts" },
    ...Array.from({ length: 8 }, (_, i) => ({
      fromPath: `packages/zod/src/v4/classic/classic_${i}.ts`,
      toPath: `packages/mini/src/mini_${i}.ts`,
    })),
  ];

  it("replaces a package holding >60% of source files with its children", () => {
    const graph = buildGraph(tree, parsedFiles, resolvedEdges, 0, workspaces);
    const ids = graph.nodes.map((node) => node.id);

    expect(graph.mode).toBe("workspace");
    expect(graph.expandedPackages).toEqual(["zod"]);
    expect(ids).not.toContain("zod");
    expect(ids).toContain("packages/zod/src/v4/core");
    expect(ids).toContain("packages/zod/src/v4/classic");
    expect(ids).toContain("packages/zod/src/v4/mini");
    expect(ids).toContain("packages/zod/src/locales");
    expect(ids).toContain("packages/zod/src/v3");
    // Siblings survive the expansion.
    expect(ids).toContain("zod-mini");
    // Children stay inside the expanded package's own source root.
    for (const id of ids) {
      if (id.startsWith("packages/zod/")) expect(id.startsWith("packages/zod/src/")).toBe(true);
    }
  });

  it("is deterministic and stable across repeated runs", () => {
    const first = buildGraph(tree, parsedFiles, resolvedEdges, 0, workspaces);
    const second = buildGraph(tree, parsedFiles, resolvedEdges, 0, workspaces);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(first.nodes.length).toBeLessThanOrEqual(40);
    expect(first.edges.length).toBeGreaterThan(0);
    expect(first.nodes.some((node) => node.id.startsWith("packages/zod/src/"))).toBe(true);
  });

  it("keeps package nodes when no package dominates", () => {
    const graph = buildGraph(
      files(
        "packages/ui/src/index.ts",
        "packages/ui/src/view.ts",
        "packages/core/src/index.ts",
        "packages/core/src/math.ts"
      ),
      [
        parsed("packages/ui/src/index.ts"),
        parsed("packages/ui/src/view.ts"),
        parsed("packages/core/src/index.ts"),
        parsed("packages/core/src/math.ts"),
      ],
      [],
      0,
      { ui: "packages/ui", core: "packages/core" }
    );
    expect(graph.nodes.map((node) => node.id)).toEqual(["ui", "core"]);
    expect(graph.expandedPackages).toBeUndefined();
  });
});
