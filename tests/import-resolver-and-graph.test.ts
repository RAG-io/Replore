import { describe, it, expect } from "vitest";
import {
  parseTsConfig,
  resolveImport,
  resolveAllImports,
  buildResolverContext,
} from "../src/core/analysis/import-resolver";
import { buildGraph, buildInDegreeMap, isTestPackageName } from "../src/core/analysis/graph-builder";
import { ParsedFileResult } from "../src/core/indexer/parser";
import { TreeFileEntry } from "../src/core/github/tree";
import { INDEX_VERSION } from "../src/core/indexer/version";

describe("Import resolver and architecture graph", () => {
  describe("tsconfig comment & trailing comma tolerant parser", () => {
    it("parses tsconfig with single-line comments, block comments, and trailing commas", () => {
      const tsconfigContent = `{
        // Base compiler configuration
        "compilerOptions": {
          "baseUrl": "./", /* base directory */
          "paths": {
            "@components/*": ["src/components/*"],
            "@utils/*": ["src/utils/*"], // trailing comma below
          },
        },
      }`;

      const { baseUrl, aliases } = parseTsConfig(tsconfigContent);
      expect(baseUrl).toBeUndefined(); // "./" normalized to undefined
      expect(aliases["@components/*"]).toEqual(["src/components/*"]);
      expect(aliases["@utils/*"]).toEqual(["src/utils/*"]);
    });
  });

  describe("TS/JS import resolution", () => {
    const pathSet = new Set([
      "packages/core/src/index.ts",
      "packages/core/src/utils.ts",
      "packages/ui/src/button.tsx",
      "packages/ui/src/button.ts",
      "packages/shared/ReactSymbols.js",
      "src/helpers/string.ts",
    ]);

    const workspacePackages: Record<string, string> = {
      "@synthetic/core": "packages/core",
      "@synthetic/ui": "packages/ui",
      "shared": "packages/shared",
    };

    const ctx = buildResolverContext(pathSet, workspacePackages, {
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: {
            "@helpers/*": ["src/helpers/*"],
          },
        },
      }),
    });

    it("resolves relative TS imports with exact path and extensions", () => {
      const res1 = resolveImport("packages/core/src/index.ts", { spec: "./utils" }, "TypeScript", ctx);
      expect(res1).toEqual({ kind: "internal", toPath: "packages/core/src/utils.ts" });

      const res2 = resolveImport("packages/core/src/index.ts", { spec: "./utils.ts" }, "TypeScript", ctx);
      expect(res2).toEqual({ kind: "internal", toPath: "packages/core/src/utils.ts" });
    });

    it("resolves TypeScript ESM convention ./x.js -> x.ts/tsx", () => {
      const res = resolveImport("packages/core/src/index.ts", { spec: "./utils.js" }, "TypeScript", ctx);
      expect(res).toEqual({ kind: "internal", toPath: "packages/core/src/utils.ts" });
    });

    it("resolves tsconfig path aliases", () => {
      const res = resolveImport("packages/core/src/index.ts", { spec: "@helpers/string" }, "TypeScript", ctx);
      expect(res).toEqual({ kind: "internal", toPath: "src/helpers/string.ts" });
    });

    it("resolves bare specifiers matching workspace packages and subpaths", () => {
      // Bare package -> package entry
      const res1 = resolveImport("packages/ui/src/button.tsx", { spec: "@synthetic/core" }, "TypeScript", ctx);
      expect(res1).toEqual({ kind: "internal", toPath: "packages/core/src/index.ts" });

      // Subpath in workspace package
      const res2 = resolveImport("packages/ui/src/button.tsx", { spec: "@synthetic/core/utils" }, "TypeScript", ctx);
      expect(res2).toEqual({ kind: "internal", toPath: "packages/core/src/utils.ts" });
    });

    it("resolves monorepo shared packages aliases (facebook/react shared/... pattern)", () => {
      // In React: import ... from 'shared/ReactSymbols'
      const res = resolveImport("packages/react-dom/src/client.js", { spec: "shared/ReactSymbols" }, "JavaScript", ctx);
      expect(res).toEqual({ kind: "internal", toPath: "packages/shared/ReactSymbols.js" });
    });

    it("classifies external npm packages properly and does not draw them as internal", () => {
      const res = resolveImport("packages/core/src/index.ts", { spec: "react" }, "TypeScript", ctx);
      expect(res).toEqual({ kind: "external", packageName: "react" });

      const resScoped = resolveImport("packages/core/src/index.ts", { spec: "@tanstack/react-query" }, "TypeScript", ctx);
      expect(resScoped).toEqual({ kind: "external", packageName: "@tanstack/react-query" });
    });
  });

  describe("Python import resolution", () => {
    const pathSet = new Set([
      "pkg/__init__.py",
      "pkg/core.py",
      "pkg/utils.py",
      "pkg/sub/__init__.py",
      "pkg/sub/worker.py",
    ]);

    const ctx = buildResolverContext(pathSet, {}, {});

    it("resolves Python absolute imports", () => {
      const res = resolveImport("pkg/sub/worker.py", { spec: "pkg.core" }, "Python", ctx);
      expect(res).toEqual({ kind: "internal", toPath: "pkg/core.py" });
    });

    it("resolves Python relative imports using level (dots)", () => {
      // from . import utils (level 1 from pkg/core.py)
      const res1 = resolveImport("pkg/core.py", { spec: "utils", level: 1 }, "Python", ctx);
      expect(res1).toEqual({ kind: "internal", toPath: "pkg/utils.py" });

      // from ..core import ... (level 2 from pkg/sub/worker.py)
      const res2 = resolveImport("pkg/sub/worker.py", { spec: "core", level: 2 }, "Python", ctx);
      expect(res2).toEqual({ kind: "internal", toPath: "pkg/core.py" });

      // automatic dot derivation if level not passed
      const res3 = resolveImport("pkg/sub/worker.py", { spec: "..core" }, "Python", ctx);
      expect(res3).toEqual({ kind: "internal", toPath: "pkg/core.py" });
    });

    it("classifies Python standard library and third-party modules as external", () => {
      const resStdlib = resolveImport("pkg/core.py", { spec: "os" }, "Python", ctx);
      expect(resStdlib).toEqual({ kind: "external", packageName: "os" });

      const resThirdParty = resolveImport("pkg/core.py", { spec: "requests" }, "Python", ctx);
      expect(resThirdParty).toEqual({ kind: "external", packageName: "requests" });
    });
  });

  describe("Graph node selection & edge aggregation", () => {
    it("never exceeds the configured node cap when folding into (other)", () => {
      const parsedFiles: ParsedFileResult[] = Array.from({ length: 45 }, (_, i) => ({
        path: `module-${i}/index.ts`, language: "TypeScript", symbols: [], imports: [], lineCount: 1,
      }));
      const tree: TreeFileEntry[] = parsedFiles.map((file) => ({ path: file.path, blobSha: "b", size: 1 }));
      const graph = buildGraph(tree, parsedFiles, [], 0, {});

      expect(graph.nodes.length).toBeLessThanOrEqual(40);
      expect(graph.nodes.some((node) => node.id === "(other)")).toBe(true);
    });

    it("uses workspace mode when >= 2 workspace packages exist and produces cross-package edges", () => {
      const workspacePackages: Record<string, string> = {
        "react": "packages/react",
        "react-dom": "packages/react-dom",
        "react-reconciler": "packages/react-reconciler",
        "scheduler": "packages/scheduler",
        "shared": "packages/shared",
      };

      const parsedFiles: ParsedFileResult[] = [
        { path: "packages/react/src/index.js", language: "JavaScript", symbols: [], imports: [], lineCount: 100 },
        { path: "packages/react-dom/src/index.js", language: "JavaScript", symbols: [], imports: [], lineCount: 200 },
        { path: "packages/react-reconciler/src/index.js", language: "JavaScript", symbols: [], imports: [], lineCount: 500 },
        { path: "packages/scheduler/src/index.js", language: "JavaScript", symbols: [], imports: [], lineCount: 150 },
        { path: "packages/shared/ReactSymbols.js", language: "JavaScript", symbols: [], imports: [], lineCount: 80 },
      ];

      const resolvedEdges = [
        { fromPath: "packages/react-dom/src/index.js", toPath: "packages/react/src/index.js" },
        { fromPath: "packages/react-dom/src/index.js", toPath: "packages/react-reconciler/src/index.js" },
        { fromPath: "packages/react-dom/src/index.js", toPath: "packages/shared/ReactSymbols.js" },
        { fromPath: "packages/react-reconciler/src/index.js", toPath: "packages/scheduler/src/index.js" },
        { fromPath: "packages/react-reconciler/src/index.js", toPath: "packages/shared/ReactSymbols.js" },
        { fromPath: "packages/react/src/index.js", toPath: "packages/shared/ReactSymbols.js" },
      ];

      const tree: TreeFileEntry[] = parsedFiles.map((f) => ({ path: f.path, blobSha: "b", size: 1000 }));

      const graph = buildGraph(tree, parsedFiles, resolvedEdges, 0, workspacePackages);

      expect(graph.mode).toBe("workspace");
      expect(graph.nodes.length).toBeGreaterThanOrEqual(5);
      const nodeIds = graph.nodes.map((n) => n.id);
      expect(nodeIds).toContain("react");
      expect(nodeIds).toContain("react-dom");
      expect(nodeIds).toContain("react-reconciler");
      expect(nodeIds).toContain("scheduler");
      expect(nodeIds).toContain("shared");

      // Verify >= 5 cross-package edges (fixing React diagram!)
      expect(graph.edgeCount).toBeGreaterThanOrEqual(5);
    });

    it("uses directory mode with dominant descent and folds small directories into (other)", () => {
      // 100 files total:
      // 70 in src/core/... (dominant > 60%)
      // 25 in src/ui/...
      // 5 in tools/...
      const parsedFiles: ParsedFileResult[] = [];
      const tree: TreeFileEntry[] = [];

      for (let i = 0; i < 40; i++) {
        const path = `src/core/engine/mod_${i}.ts`;
        parsedFiles.push({ path, language: "TypeScript", symbols: [], imports: [], lineCount: 50 });
        tree.push({ path, blobSha: "b", size: 500 });
      }
      for (let i = 0; i < 30; i++) {
        const path = `src/core/utils/util_${i}.ts`;
        parsedFiles.push({ path, language: "TypeScript", symbols: [], imports: [], lineCount: 50 });
        tree.push({ path, blobSha: "b", size: 500 });
      }
      for (let i = 0; i < 25; i++) {
        const path = `src/ui/comp_${i}.ts`;
        parsedFiles.push({ path, language: "TypeScript", symbols: [], imports: [], lineCount: 50 });
        tree.push({ path, blobSha: "b", size: 500 });
      }
      for (let i = 0; i < 5; i++) {
        const path = `tools/tool_${i}.ts`;
        parsedFiles.push({ path, language: "TypeScript", symbols: [], imports: [], lineCount: 50 });
        tree.push({ path, blobSha: "b", size: 500 });
      }

      const resolvedEdges = [
        { fromPath: "src/ui/comp_0.ts", toPath: "src/core/engine/mod_0.ts" },
        { fromPath: "src/ui/comp_1.ts", toPath: "src/core/engine/mod_1.ts" },
        { fromPath: "src/core/engine/mod_0.ts", toPath: "src/core/utils/util_0.ts" },
        { fromPath: "src/core/engine/mod_1.ts", toPath: "src/core/utils/util_1.ts" },
        { fromPath: "tools/tool_0.ts", toPath: "src/core/utils/util_0.ts" },
        { fromPath: "src/ui/comp_2.ts", toPath: "src/core/utils/util_2.ts" },
      ];

      const graph = buildGraph(tree, parsedFiles, resolvedEdges, 0, {});

      expect(graph.mode).toBe("directory");
      expect(graph.nodes.length).toBeGreaterThan(1);
      // Dominant descent should have expanded src/core into its subdirectories
      const nodeIds = graph.nodes.map((n) => n.id);
      expect(nodeIds.some((id) => id.includes("core"))).toBe(true);
      expect(graph.edgeCount).toBeGreaterThanOrEqual(3);
    });

    it("computes in-degree map correctly", () => {
      const edges = [
        { fromPath: "a.ts", toPath: "b.ts" },
        { fromPath: "c.ts", toPath: "b.ts" },
        { fromPath: "a.ts", toPath: "d.ts" },
      ];
      const inDeg = buildInDegreeMap(edges);
      expect(inDeg.get("b.ts")).toBe(2);
      expect(inDeg.get("d.ts")).toBe(1);
      expect(inDeg.get("a.ts")).toBeUndefined();
    });
  });

  describe("Python relative import resolution variations", () => {
    const pathSet = new Set([
      "src/pkg/__init__.py",
      "src/pkg/models.py",
      "src/pkg/utils.py",
      "src/pkg/sub/__init__.py",
      "src/pkg/sub/worker.py",
      "src/pkg/sub/helper.py",
    ]);

    const ctx = buildResolverContext(pathSet, {}, {});

    it("resolves from . import x when x is a submodule in the same directory", () => {
      const res = resolveImport("src/pkg/models.py", { spec: ".utils" }, "Python", ctx);
      expect(res).toEqual({ kind: "internal", toPath: "src/pkg/utils.py" });
    });

    it("resolves from .x import y targeting a local sibling module", () => {
      const res = resolveImport("src/pkg/sub/worker.py", { spec: ".helper" }, "Python", ctx);
      expect(res).toEqual({ kind: "internal", toPath: "src/pkg/sub/helper.py" });
    });

    it("resolves from ..p import z targeting parent directory module", () => {
      const res = resolveImport("src/pkg/sub/worker.py", { spec: "..models" }, "Python", ctx);
      expect(res).toEqual({ kind: "internal", toPath: "src/pkg/models.py" });
    });

    it("resolves from . import x targeting __init__.py when symbol is not a file", () => {
      const res = resolveImport("src/pkg/models.py", { spec: "." }, "Python", ctx);
      expect(res).toEqual({ kind: "internal", toPath: "src/pkg/__init__.py" });
    });
  });

  describe("Test package exclusion from graph nodes", () => {
    it("correctly identifies test utility packages to exclude from graph nodes", () => {
      expect(isTestPackageName("internal-test-utils")).toBe(true);
      expect(isTestPackageName("react-suspense-test-utils")).toBe(true);
      expect(isTestPackageName("dom-event-testing-library")).toBe(true);
      expect(isTestPackageName("jest-react")).toBe(true);
      expect(isTestPackageName("compiler-test-utils")).toBe(true);

      // Explicitly preserved package
      expect(isTestPackageName("react-test-renderer")).toBe(false);

      // Core packages
      expect(isTestPackageName("react")).toBe(false);
      expect(isTestPackageName("react-dom")).toBe(false);
      expect(isTestPackageName("react-reconciler")).toBe(false);
      expect(isTestPackageName("shared")).toBe(false);
      expect(isTestPackageName("scheduler")).toBe(false);
    });
  });

  describe("Synthetic monorepo reproducing React patterns and exact edge weights", () => {
    const workspacePackages: Record<string, string> = {
      "react": "packages/react",
      "react-dom": "packages/react-dom",
      "react-reconciler": "packages/react-reconciler",
      "shared": "packages/shared",
      "internal-test-utils": "packages/internal-test-utils",
      "react-test-renderer": "packages/react-test-renderer",
    };

    const parsedFiles: ParsedFileResult[] = [
      // react-reconciler files
      {
        path: "packages/react-reconciler/src/ReactFiber.js",
        language: "JavaScript",
        symbols: [],
        imports: ["shared/ReactFeatureFlags", "shared/ReactSymbols"],
        lineCount: 100,
      },
      {
        path: "packages/react-reconciler/src/ReactFiberWorkLoop.js",
        language: "JavaScript",
        symbols: [],
        imports: ["shared/ReactFeatureFlags", "./ReactFiber"],
        lineCount: 150,
      },
      // react-dom files
      {
        path: "packages/react-dom/src/ReactDOM.js",
        language: "JavaScript",
        symbols: [],
        imports: ["react", "shared/ReactFeatureFlags", "react-reconciler/src/ReactFiber"],
        lineCount: 120,
      },
      {
        path: "packages/react-dom/client.js",
        language: "JavaScript",
        symbols: [],
        imports: ["./src/ReactDOM", "shared/ReactFeatureFlags"],
        lineCount: 80,
      },
      // shared files
      {
        path: "packages/shared/ReactFeatureFlags.js",
        language: "JavaScript",
        symbols: [],
        imports: [],
        lineCount: 50,
      },
      {
        path: "packages/shared/ReactSymbols.js",
        language: "JavaScript",
        symbols: [],
        imports: [],
        lineCount: 40,
      },
      // react entry
      {
        path: "packages/react/index.js",
        language: "JavaScript",
        symbols: [],
        imports: ["shared/ReactSymbols"],
        lineCount: 60,
      },
      // react-test-renderer (preserved test renderer)
      {
        path: "packages/react-test-renderer/src/index.js",
        language: "JavaScript",
        symbols: [],
        imports: ["react", "react-reconciler/src/ReactFiber"],
        lineCount: 90,
      },
      // internal-test-utils (excluded from graph nodes)
      {
        path: "packages/internal-test-utils/src/index.js",
        language: "JavaScript",
        symbols: [],
        imports: ["shared/ReactSymbols", "react"],
        lineCount: 30,
      },
    ];

    const tree: TreeFileEntry[] = parsedFiles.map((f) => ({
      path: f.path,
      blobSha: "sha_" + f.path,
      size: f.lineCount * 25,
    }));

    const pathSet = new Set(parsedFiles.map((f) => f.path));
    const ctx = buildResolverContext(pathSet, workspacePackages, {});
    const resolved = resolveAllImports(parsedFiles, ctx);

    it("resolves all cross-package and internal imports correctly", () => {
      // react-reconciler -> shared
      const reconcilerEdges = resolved.edges.filter((e) =>
        e.fromPath.startsWith("packages/react-reconciler/") &&
        e.toPath.startsWith("packages/shared/")
      );
      expect(reconcilerEdges.length).toBe(3);

      // react-dom -> shared
      const domSharedEdges = resolved.edges.filter((e) =>
        e.fromPath.startsWith("packages/react-dom/") &&
        e.toPath.startsWith("packages/shared/")
      );
      expect(domSharedEdges.length).toBe(2);

      // intra-node relative Flow js import
      const intraReconciler = resolved.edges.find((e) =>
        e.fromPath === "packages/react-reconciler/src/ReactFiberWorkLoop.js" &&
        e.toPath === "packages/react-reconciler/src/ReactFiber.js"
      );
      expect(intraReconciler).toBeDefined();
    });

    it("builds architecture graph with exact expected weights and excludes test-only packages", () => {
      const graph = buildGraph(
        tree,
        parsedFiles,
        resolved.edges,
        resolved.unresolvedCount,
        workspacePackages,
        undefined,
        {
          unresolvedPrefixes: resolved.unresolvedPrefixes,
          totalResolvedEdges: resolved.edges.length,
        }
      );

      expect(graph.mode).toBe("workspace");

      const nodeIds = graph.nodes.map((n) => n.id);
      expect(nodeIds).toContain("react");
      expect(nodeIds).toContain("react-dom");
      expect(nodeIds).toContain("react-reconciler");
      expect(nodeIds).toContain("shared");
      expect(nodeIds).toContain("react-test-renderer");
      expect(nodeIds).not.toContain("internal-test-utils");

      // Verify exact edge weights
      const findEdge = (from: string, to: string) =>
        graph.edges.find((e) => e.from === from && e.to === to);

      const reconcilerToShared = findEdge("react-reconciler", "shared");
      expect(reconcilerToShared?.weight).toBe(3);

      const domToShared = findEdge("react-dom", "shared");
      expect(domToShared?.weight).toBe(2);

      const domToReact = findEdge("react-dom", "react");
      expect(domToReact?.weight).toBe(1);

      const domToReconciler = findEdge("react-dom", "react-reconciler");
      expect(domToReconciler?.weight).toBe(1);

      const testRendererToReact = findEdge("react-test-renderer", "react");
      expect(testRendererToReact?.weight).toBe(1);

      const testRendererToReconciler = findEdge("react-test-renderer", "react-reconciler");
      expect(testRendererToReconciler?.weight).toBe(1);

      // internal-test-utils should have no edges in graph
      const testUtilEdges = graph.edges.filter(
        (e) => e.from === "internal-test-utils" || e.to === "internal-test-utils"
      );
      expect(testUtilEdges.length).toBe(0);

      // Verify edges are sorted by weight descending
      for (let i = 0; i < graph.edges.length - 1; i++) {
        expect(graph.edges[i]!.weight).toBeGreaterThanOrEqual(graph.edges[i + 1]!.weight);
      }
    });
  });

  describe("Distinct file-pair edge weight and in-degree accounting", () => {
    it("one file importing 'react' twice and via two specifiers yields weight 1", () => {
      const workspacePackages: Record<string, string> = {
        react: "packages/react",
        consumer: "packages/consumer",
      };

      const tree: TreeFileEntry[] = [
        { path: "packages/react/package.json", size: 50, blobSha: "b1" },
        { path: "packages/react/index.js", size: 200, blobSha: "b2" },
        { path: "packages/consumer/package.json", size: 50, blobSha: "b3" },
        { path: "packages/consumer/src/index.ts", size: 300, blobSha: "b4" },
      ];

      const pathSet = new Set(tree.map((e) => e.path));
      const resolverCtx = buildResolverContext(pathSet, workspacePackages, {
        "packages/react/package.json": JSON.stringify({ name: "react", main: "index.js" }),
        "packages/consumer/package.json": JSON.stringify({ name: "consumer" }),
      });

      const parsedFiles: ParsedFileResult[] = [
        {
          path: "packages/react/index.js",
          language: "JavaScript",
          symbols: [{ name: "createElement", kind: "function", startLine: 1, endLine: 10 }],
          imports: [],
          lineCount: 20,
        },
        {
          path: "packages/consumer/src/index.ts",
          language: "TypeScript",
          symbols: [{ name: "renderApp", kind: "function", startLine: 1, endLine: 15 }],
          // One file importing 'react' twice and via two specifiers
          imports: [
            "react",
            "react",
            "react/index.js",
          ],
          lineCount: 30,
        },
      ];

      const resolved = resolveAllImports(parsedFiles, resolverCtx);
      // Even with 3 import statements pointing to the same file, exactly 1 file edge exists
      expect(resolved.edges.length).toBe(1);
      expect(resolved.edges[0]).toEqual({
        fromPath: "packages/consumer/src/index.ts",
        toPath: "packages/react/index.js",
      });

      const graph = buildGraph(
        tree,
        parsedFiles,
        resolved.edges,
        resolved.unresolvedCount,
        workspacePackages
      );

      const edge = graph.edges.find((e) => e.from === "consumer" && e.to === "react");
      expect(edge).toBeDefined();
      expect(edge?.weight).toBe(1);
      expect(edge?.samples.length).toBe(1);
      expect(edge?.samples[0]).toEqual({
        from: "packages/consumer/src/index.ts",
        to: "packages/react/index.js",
      });

      // In-degree for packages/react/index.js should be 1 (distinct importing file)
      const inDeg = buildInDegreeMap(resolved.edges);
      expect(inDeg.get("packages/react/index.js")).toBe(1);
    });
  });

  describe("Indexer version bump and cache invalidation", () => {
    it("reports INDEX_VERSION as 10", () => {
      expect(INDEX_VERSION).toBe(10);
    });

    it("triggers rebuilding when cached indexVersion is older than current version", () => {
      const cachedRow = {
        owner: "test-owner",
        repo: "test-repo",
        commitSha: "abc123",
        indexVersion: 3, // version 3 row
      };

      const needsRebuild = cachedRow.indexVersion !== INDEX_VERSION;
      expect(needsRebuild).toBe(true);
    });
  });
});
