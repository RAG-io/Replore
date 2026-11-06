import { describe, it, expect } from "vitest";
import { detectStack } from "../src/core/analysis/stack-detect";
import { DEPENDENCY_STACK_MAP } from "../src/core/analysis/stack-map";
import { detectEntryPoints, buildStartReadingList } from "../src/core/analysis/entry-points";
import { buildHowToRun } from "../src/core/analysis/how-to-run";
import { computeStats } from "../src/core/analysis/stats";
import {
  SYNTHETIC_TS_MONOREPO_META,
  SYNTHETIC_TS_MONOREPO_TREE,
  SYNTHETIC_PYTHON_META,
} from "./fixtures/synthetic-repos";

describe("Phase 4 deterministic insights (§8.2)", () => {
  describe("stack detection", () => {
    it("has >= 100 curated entries in DEPENDENCY_STACK_MAP", () => {
      const entryCount = Object.keys(DEPENDENCY_STACK_MAP).length;
      expect(entryCount).toBeGreaterThanOrEqual(100);
    });

    it("detects stack chips from package.json and file presence", () => {
      const meta = {
        "package.json": JSON.stringify({
          dependencies: {
            next: "^14.0.0",
            react: "^18.0.0",
            tailwindcss: "^3.0.0",
            "drizzle-orm": "^0.30.0",
          },
          devDependencies: {
            vitest: "^1.0.0",
            eslint: "^8.0.0",
          },
        }),
        "Dockerfile": "FROM node:20",
        "tsconfig.json": "{}",
      };

      const chips = detectStack(meta, ["next", "react", "tailwindcss", "drizzle-orm", "vitest", "eslint"]);
      const labels = chips.map((c) => c.label);

      expect(labels).toContain("Next.js");
      expect(labels).toContain("React");
      expect(labels).toContain("Tailwind CSS");
      expect(labels).toContain("Drizzle ORM");
      expect(labels).toContain("Vitest");
      expect(labels).toContain("ESLint");
      expect(labels).toContain("Docker");
      expect(labels).toContain("TypeScript");

      // Verify category and evidence
      const nextChip = chips.find((c) => c.label === "Next.js");
      expect(nextChip?.category).toBe("framework");
      expect(nextChip?.evidence).toBe("package.json");

      const dockerChip = chips.find((c) => c.label === "Docker");
      expect(dockerChip?.category).toBe("infra/ci");
      expect(dockerChip?.evidence).toBe("Dockerfile");
    });

    it("detects Python ecosystem stack dependencies from pyproject.toml and requirements.txt", () => {
      const chips = detectStack(SYNTHETIC_PYTHON_META, []);
      const labels = chips.map((c) => c.label);
      expect(labels).toContain("Python");
      expect(labels).toContain("pytest");
    });
  });

  describe("entry points & start-reading list", () => {
    it("maps package.json main/module/bin/exports to existing tree paths", () => {
      const meta = {
        "package.json": JSON.stringify({
          main: "dist/index.js",
          module: "dist/bundle.mjs",
          bin: "dist/cli.js",
          exports: {
            ".": "./dist/index.js",
          },
        }),
      };

      const tree = [
        { path: "src/index.ts", blobSha: "s1", size: 500 },
        { path: "src/cli.ts", blobSha: "s2", size: 600 },
        { path: "package.json", blobSha: "s3", size: 200 },
      ];

      const entries = detectEntryPoints(meta, tree);
      expect(entries.length).toBeGreaterThan(0);
      expect(entries.some((e) => e.path === "src/index.ts")).toBe(true);
      expect(entries.some((e) => e.path === "src/cli.ts")).toBe(true);

      // Verify every path exists in tree
      const pathSet = new Set(tree.map((t) => t.path));
      for (const ep of entries) {
        expect(pathSet.has(ep.path)).toBe(true);
      }
    });

    it("normalizes a direct ./ declaration before checking the tree", () => {
      const entries = detectEntryPoints(
        { "package.json": JSON.stringify({ main: "./src/index.ts" }) },
        [{ path: "src/index.ts", blobSha: "s1", size: 500 }]
      );
      expect(entries).toContainEqual(expect.objectContaining({ path: "src/index.ts" }));
    });

    it("falls back to conventional files when manifests are absent", () => {
      const tree = [
        { path: "main.py", blobSha: "p1", size: 200 },
        { path: "app.py", blobSha: "p2", size: 300 },
      ];

      const entries = detectEntryPoints({}, tree);
      expect(entries.length).toBe(2);
      expect(entries[0]?.path).toBe("main.py");
      expect(entries[1]?.path).toBe("app.py");
    });

    it("builds start-reading list with README first, then entry points, then core files", () => {
      const entryPoints = [
        { path: "src/index.ts", kind: "entry" as const, reason: "package.json main" },
      ];
      const inDegree = new Map<string, number>([
        ["src/core/engine.ts", 15],
        ["src/core/utils.ts", 8],
      ]);

      const tree = [
        { path: "README.md", blobSha: "r1", size: 400 },
        { path: "src/index.ts", blobSha: "r2", size: 500 },
        { path: "src/core/engine.ts", blobSha: "r3", size: 1000 },
        { path: "src/core/utils.ts", blobSha: "r4", size: 300 },
      ];

      const reading = buildStartReadingList({ "README.md": "# Readme" }, tree, entryPoints, inDegree);

      expect(reading.length).toBeLessThanOrEqual(10);
      expect(reading[0]?.path).toBe("README.md");
      expect(reading[0]?.kind).toBe("readme");
      expect(reading[1]?.path).toBe("src/index.ts");
      expect(reading[1]?.kind).toBe("entry");
      expect(reading[2]?.path).toBe("src/core/engine.ts");
      expect(reading[2]?.kind).toBe("core");

      // Verify every returned path exists in the tree
      const pathSet = new Set(tree.map((t) => t.path));
      for (const item of reading) {
        expect(pathSet.has(item.path)).toBe(true);
      }
    });
  });

  describe("how-to-run command extraction", () => {
    it("extracts verbatim commands that are exact substrings of the README", () => {
      const howToRun = buildHowToRun(SYNTHETIC_TS_MONOREPO_META, SYNTHETIC_TS_MONOREPO_TREE);

      const readmeSection = howToRun.sections.find((s) => s.title === "From README");
      expect(readmeSection).toBeDefined();
      expect(readmeSection!.items.length).toBeGreaterThan(0);

      const readmeSource = SYNTHETIC_TS_MONOREPO_META["README.md"]!;
      for (const item of readmeSection!.items) {
        expect(item.kind).toBe("verbatim");
        // Verify whitespace-normalized substring rule
        const normSource = readmeSource.replace(/\s+/g, " ");
        const normCmd = item.command.replace(/\s+/g, " ");
        expect(normSource.includes(normCmd)).toBe(true);
      }
    });

    it("detects package manager from lockfile and derives run scripts", () => {
      const howToRun = buildHowToRun(SYNTHETIC_TS_MONOREPO_META, SYNTHETIC_TS_MONOREPO_TREE);

      const npmSection = howToRun.sections.find((s) => s.title === "npm scripts");
      expect(npmSection).toBeDefined();

      const commands = npmSection!.items.map((i) => i.command);
      expect(commands).toContain("pnpm run dev");
      expect(commands).toContain("pnpm run build");
      expect(commands).toContain("pnpm run test");

      for (const item of npmSection!.items) {
        expect(item.kind).toBe("derived");
      }
    });

    it("extracts Makefile targets and conventional commands", () => {
      const meta = {
        Makefile: "build:\n\tcargo build\n\ntest:\n\tcargo test\n",
        "Cargo.toml": "[package]\nname = 'test'\n",
      };
      const tree = [
        { path: "Makefile", blobSha: "m1", size: 50 },
        { path: "Cargo.toml", blobSha: "c1", size: 40 },
      ];

      const howToRun = buildHowToRun(meta, tree);
      const makeSection = howToRun.sections.find((s) => s.title === "Makefile targets");
      expect(makeSection).toBeDefined();
      expect(makeSection!.items.map((i) => i.command)).toEqual(["make build", "make test"]);

      const convSection = howToRun.sections.find((s) => s.title === "Conventional commands");
      expect(convSection).toBeDefined();
      expect(convSection!.items.map((i) => i.command)).toEqual(["cargo build", "cargo test"]);
    });
  });

  describe("deterministic stats", () => {
    it("computes largestFiles, mostImported, and externalTop", () => {
      const tree = [
        { path: "src/big.ts", blobSha: "b1", size: 5000 },
        { path: "src/small.ts", blobSha: "b2", size: 500 },
        { path: "src/core.ts", blobSha: "b3", size: 3000 },
      ];

      const parsedFiles = [
        { path: "src/big.ts", language: "TypeScript", symbols: [], imports: [], lineCount: 100 },
        { path: "src/small.ts", language: "TypeScript", symbols: [], imports: [], lineCount: 20 },
        { path: "src/core.ts", language: "TypeScript", symbols: [], imports: [], lineCount: 80 },
      ];

      const resolved = {
        edges: [
          { fromPath: "src/big.ts", toPath: "src/core.ts" },
          { fromPath: "src/small.ts", toPath: "src/core.ts" },
        ],
        unresolvedCount: 1,
        externalModules: new Map([
          ["react", 2],
          ["lodash", 1],
        ]),
      };

      const stats = computeStats(tree, parsedFiles, resolved);

      expect(stats.largestFiles[0]?.path).toBe("src/big.ts");
      expect(stats.largestFiles[1]?.path).toBe("src/core.ts");

      expect(stats.mostImported[0]?.path).toBe("src/core.ts");
      expect(stats.mostImported[0]?.inDegree).toBe(2);

      expect(stats.externalTop[0]?.name).toBe("react");
      expect(stats.externalTop[0]?.importingFiles).toBe(2);
    });
  });
});
