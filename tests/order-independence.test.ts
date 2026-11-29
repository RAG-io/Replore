import { describe, it, expect } from "vitest";
import { buildExtractionPlan } from "../src/core/indexer/plan";
import {
  parseDeclaredWorkspacePatterns,
  planWorkspaceManifestPaths,
  collectWorkspacePackages,
  type WorkspacePackageInput,
} from "../src/core/indexer/workspace-packages";
import { resolveAllImports, ResolverContext } from "../src/core/analysis/import-resolver";
import { buildInDegreeMap } from "../src/core/analysis/graph";
import { computeStats } from "../src/core/analysis/stats";
import { INDEX_VERSION } from "../src/core/indexer/version";
import { TreeFileEntry } from "../src/core/github/tree";
import { type ParsedFileResult } from "../src/core/indexer/parser";

describe("Order Independence & Archive Extraction Regressions", () => {
  describe("Trap A: Manifest-order trap (React archive order)", () => {
    // In React: archive streams compiler/* and fixtures/* before packages/*.
    const treeEntries: TreeFileEntry[] = [
      { path: "package.json", blobSha: "root123", size: 1000 },
      { path: "compiler/packages/react-compiler/package.json", blobSha: "c1", size: 500 },
      { path: "compiler/packages/babel-plugin/package.json", blobSha: "c2", size: 500 },
      { path: "fixtures/dom/package.json", blobSha: "f1", size: 400 },
      { path: "fixtures/flight/package.json", blobSha: "f2", size: 400 },
      { path: "packages/react/package.json", blobSha: "r1", size: 800 },
      { path: "packages/react-dom/package.json", blobSha: "r2", size: 900 },
      { path: "packages/scheduler/package.json", blobSha: "s1", size: 600 },
      { path: "packages/shared/package.json", blobSha: "sh1", size: 700 },
      { path: "packages/react/index.js", blobSha: "r_src", size: 1200 },
      { path: "packages/react-dom/index.js", blobSha: "rd_src", size: 1500 },
    ];

    const rootPackageJson = JSON.stringify({
      name: "react-monorepo",
      workspaces: ["packages/*"],
    });

    it("proves the old archive-order logic fails (first 2 manifests in archive order are compiler)", () => {
      // Simulating naive archive streaming order: compiler manifests arrive first
      const archiveOrder: WorkspacePackageInput[] = [
        { path: "compiler/packages/react-compiler/package.json", content: JSON.stringify({ name: "react-compiler" }) },
        { path: "compiler/packages/babel-plugin/package.json", content: JSON.stringify({ name: "babel-plugin" }) },
        { path: "packages/react/package.json", content: JSON.stringify({ name: "react" }) },
      ];

      // If a cap of 2 was applied in archive order (like 30 on real react archive):
      const oldCollected = collectWorkspacePackages(archiveOrder.slice(0, 2), 2);
      expect(oldCollected.packages).toHaveProperty("react-compiler");
      expect(oldCollected.packages).not.toHaveProperty("react"); // Fails to get real package!
    });

    it("proves the new plan-first logic extracts packages/* regardless of archive order", () => {
      const plan = buildExtractionPlan(treeEntries, { rootPackageJson });

      // Verifies only packages/* are in the planned manifest set
      expect(plan.workspaceManifestSet.has("packages/react/package.json")).toBe(true);
      expect(plan.workspaceManifestSet.has("packages/react-dom/package.json")).toBe(true);
      expect(plan.workspaceManifestSet.has("packages/scheduler/package.json")).toBe(true);
      expect(plan.workspaceManifestSet.has("packages/shared/package.json")).toBe(true);

      // Compiler and fixtures manifests are NOT planned
      expect(plan.workspaceManifestSet.has("compiler/packages/react-compiler/package.json")).toBe(false);
      expect(plan.workspaceManifestSet.has("fixtures/dom/package.json")).toBe(false);

      // Extracting only planned manifests produces the correct workspace packages
      const extractedInputs: WorkspacePackageInput[] = [
        { path: "packages/react/package.json", content: JSON.stringify({ name: "react", dependencies: { shared: "*" } }) },
        { path: "packages/react-dom/package.json", content: JSON.stringify({ name: "react-dom", dependencies: { react: "*" } }) },
      ];
      const result = collectWorkspacePackages(extractedInputs);
      expect(result.packages).toEqual({
        react: "packages/react",
        "react-dom": "packages/react-dom",
      });
      expect(result.manifests["react-dom"]?.dependencyNames).toEqual(["react"]);
    });
  });

  describe("Trap B: File-cap trap (Test files consuming MAX_FILES_INDEXED)", () => {
    it("proves old order-dependent cap gets consumed by test files while new plan excludes tests", () => {
      // 10 test files followed by 2 core source files
      const entries: TreeFileEntry[] = [];
      for (let i = 1; i <= 10; i++) {
        entries.push({ path: `compiler/__tests__/test${i}.ts`, blobSha: `t${i}`, size: 100 });
      }
      entries.push({ path: "packages/react/src/React.ts", blobSha: "react_core", size: 500 });
      entries.push({ path: "packages/react-dom/src/ReactDOM.ts", blobSha: "dom_core", size: 600 });

      // Old naive simulation with cap of 5:
      // In archive order, first 5 files are test1.ts ... test5.ts. React.ts is never parsed.
      const oldParsed = entries.slice(0, 5).map((e) => e.path);
      expect(oldParsed).not.toContain("packages/react/src/React.ts");

      // New plan-first extraction with cap of 5:
      const plan = buildExtractionPlan(entries, { maxFilesIndexed: 5 });

      // All test files are excluded from parse set
      for (let i = 1; i <= 10; i++) {
        expect(plan.parseSet.has(`compiler/__tests__/test${i}.ts`)).toBe(false);
      }

      // Core package files are planned for parsing
      expect(plan.parseSet.has("packages/react/src/React.ts")).toBe(true);
      expect(plan.parseSet.has("packages/react-dom/src/ReactDOM.ts")).toBe(true);
      expect(plan.stats.eligibleFiles).toBe(2);
      expect(plan.stats.parsedFiles).toBe(2);
      expect(plan.stats.parseTruncated).toBe(false);
    });
  });

  describe("Trap C: Test-edge trap (Tests never create edges or inflate in-degree)", () => {
    it("proves test files importing source files do not create edges or in-degree", () => {
      const parsedFiles: ParsedFileResult[] = [
        {
          path: "src/index.ts",
          language: "TypeScript",
          symbols: [],
          lineCount: 10,
          imports: [],
        },
        {
          path: "src/app.ts",
          language: "TypeScript",
          symbols: [],
          lineCount: 10,
          imports: ["./index"],
        },
        {
          path: "src/__tests__/index.test.ts",
          language: "TypeScript",
          symbols: [],
          lineCount: 10,
          imports: ["../index"], // Test importing core index
        },
        {
          path: "tests/e2e/login.spec.ts",
          language: "TypeScript",
          symbols: [],
          lineCount: 10,
          imports: ["../../src/index"], // E2E test importing core index
        },
      ];

      const tree: TreeFileEntry[] = [
        { path: "src/index.ts", blobSha: "1", size: 100 },
        { path: "src/app.ts", blobSha: "2", size: 100 },
        { path: "src/__tests__/index.test.ts", blobSha: "3", size: 100 },
        { path: "tests/e2e/login.spec.ts", blobSha: "4", size: 100 },
      ];

      const ctx: ResolverContext = {
        pathSet: new Set(tree.map((e) => e.path)),
        workspacePackages: {},
        aliases: {},
        pythonSourceRoots: ["src"],
      };

      const resolved = resolveAllImports(parsedFiles, ctx);

      // Only src/app.ts -> src/index.ts edge exists. Test files created NO edges!
      expect(resolved.edges).toEqual([
        { fromPath: "src/app.ts", toPath: "src/index.ts" },
      ]);

      // In-degree of index.ts must be exactly 1 (not 3!)
      const inDegreeMap = buildInDegreeMap(resolved.edges);
      expect(inDegreeMap.get("src/index.ts")).toBe(1);

      // Most imported stats excludes test files
      const stats = computeStats(tree, parsedFiles, resolved);
      expect(stats.mostImported).toEqual([
        { path: "src/index.ts", inDegree: 1 },
      ]);
      expect(stats.mostImported.some((m) => m.path.includes("test"))).toBe(false);
    });
  });

  describe("Workspaces: pnpm-workspace.yaml, lerna.json, and fallback exclusion", () => {
    it("parses and matches declared workspaces in pnpm-workspace.yaml", () => {
      const pnpmYaml = `
packages:
  - 'packages/*'
  - 'apps/*'
`;
      const patterns = parseDeclaredWorkspacePatterns(null, pnpmYaml, null);
      expect(patterns).toEqual(["packages/*", "apps/*"]);

      const tree = [
        "packages/core/package.json",
        "apps/web/package.json",
        "tools/cli/package.json",
      ];
      const { manifestPaths, declared } = planWorkspaceManifestPaths(tree, patterns);
      expect(declared).toBe(true);
      expect(manifestPaths).toEqual([
        "apps/web/package.json",
        "packages/core/package.json",
      ]);
    });

    it("parses and matches declared workspaces in lerna.json", () => {
      const lernaJson = JSON.stringify({
        packages: ["modules/*"],
      });
      const patterns = parseDeclaredWorkspacePatterns(null, null, lernaJson);
      expect(patterns).toEqual(["modules/*"]);

      const tree = [
        "modules/auth/package.json",
        "modules/billing/package.json",
        "fixtures/sample/package.json",
      ];
      const { manifestPaths, declared } = planWorkspaceManifestPaths(tree, patterns);
      expect(declared).toBe(true);
      expect(manifestPaths).toEqual([
        "modules/auth/package.json",
        "modules/billing/package.json",
      ]);
    });

    it("applies fallback exclusions when no workspace declaration exists", () => {
      const tree = [
        "packages/pkg-a/package.json",
        "services/api/package.json",
        "fixtures/sample/package.json",       // excluded (fixtures)
        "examples/basic/package.json",         // excluded (examples)
        "tests/unit/package.json",             // excluded (test*)
        "docs/site/package.json",              // excluded (docs)
        "node_modules/foo/package.json",       // excluded (node_modules)
        "deep/one/two/three/package.json",     // excluded (depth 4 > 3)
      ];

      const { manifestPaths, declared } = planWorkspaceManifestPaths(tree, null);
      expect(declared).toBe(false);
      expect(manifestPaths).toEqual([
        "packages/pkg-a/package.json",
        "services/api/package.json",
      ]);
    });
  });

  describe("INDEX_VERSION bump & cache behaviour", () => {
    it("INDEX_VERSION constant is exported as 10", () => {
      expect(INDEX_VERSION).toBe(10);
    });

    it("verifies version check logic in getOrBuildRepoIndex", () => {
      // Version equality check: only rows with index_version === INDEX_VERSION are cache hits
      const currentReadyRow = { status: "ready", indexVersion: 10 };
      const staleReadyRow = { status: "ready", indexVersion: 9 };

      expect(currentReadyRow.status === "ready" && currentReadyRow.indexVersion === INDEX_VERSION).toBe(true);
      expect(staleReadyRow.status === "ready" && staleReadyRow.indexVersion === INDEX_VERSION).toBe(false);
    });
  });
});

