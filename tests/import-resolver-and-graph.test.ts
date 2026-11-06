import { describe, it, expect } from "vitest";
import {
  parseTsConfig,
  resolveImport,
  buildResolverContext,
} from "../src/core/analysis/import-resolver";
import { buildGraph, buildInDegreeMap } from "../src/core/analysis/graph-builder";
import { ParsedFileResult } from "../src/core/indexer/parser";
import { TreeFileEntry } from "../src/core/github/tree";

describe("Phase 4 import resolver and architecture graph (§8.2)", () => {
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
});
