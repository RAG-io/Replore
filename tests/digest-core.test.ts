import { describe, expect, it } from "vitest";
import { renderAsciiTree } from "../src/core/digest/ascii-tree";
import {
  buildDigestPlan,
  formatSymbolOutline,
  isEmptyOutline,
} from "../src/core/digest/select-files";
import { renderDigest, stripLicenseHeader } from "../src/core/digest/render";
import { estimateTokens, scoreFile, SCORE_WEIGHTS } from "../src/core/digest/score";

describe("renderAsciiTree", () => {
  const paths = [
    "README.md",
    "src/index.ts",
    "src/core/a.ts",
    "src/core/b.ts",
    "src/zzz.ts",
    "docs/guide.md",
    "zzz.txt",
  ];

  it("puts directories first and sorts each group alphabetically", () => {
    const tree = renderAsciiTree(paths, { depth: 4 });
    const lines = tree.split("\n");
    const docsIndex = lines.findIndex((line) => line.includes("docs/"));
    const srcIndex = lines.findIndex((line) => line.includes("src/"));
    expect(docsIndex).toBe(0);
    expect(srcIndex).toBeGreaterThan(docsIndex);
    expect(lines[lines.length - 2]).toContain("README.md");
    expect(lines[lines.length - 1]).toContain("zzz.txt");
    expect(tree).toContain("├── core/");
    expect(tree).toContain("├── index.ts");
  });

  it("uses box-drawing connectors and trailing slashes for directories", () => {
    const tree = renderAsciiTree(["src/a.ts", "src/b.ts"], { depth: 3 });
    expect(tree).toBe(["└── src/", "    ├── a.ts", "    └── b.ts"].join("\n"));
  });

  it("expands only up to the requested depth", () => {
    const tree = renderAsciiTree(["a/b/c/d/e.ts"], { depth: 2 });
    expect(tree).toContain("└── a/");
    expect(tree).toContain("    └── b/");
    expect(tree).toContain("… 1 more file");
    expect(tree).not.toContain("e.ts");
  });

  it("hides files when dirsOnly is set", () => {
    const tree = renderAsciiTree(["src/a.ts", "README.md"], { dirsOnly: true });
    expect(tree).toContain("src/");
    expect(tree).not.toContain("README.md");
    expect(tree).not.toContain("a.ts");
  });

  it("renders sizes when asked", () => {
    const tree = renderAsciiTree([{ path: "src/a.ts", size: 2048 }], {
      depth: 3,
      showSizes: true,
    });
    expect(tree).toContain("a.ts (2.0 KB)");
  });

  it("collapses large directories and reports the remaining count", () => {
    const many = Array.from({ length: 6 }, (_, index) => `src/f${index}.ts`);
    const tree = renderAsciiTree(many, { depth: 3, collapseThreshold: 2 });
    expect(tree).toContain("f0.ts");
    expect(tree).toContain("f1.ts");
    expect(tree).not.toContain("f5.ts");
    expect(tree).toMatch(/… 4 more (files|entries)/);
  });

  it("truncates at maxLines with an omitted-entry notice", () => {
    const many = Array.from({ length: 20 }, (_, index) => `f${index}.ts`);
    const tree = renderAsciiTree(many, { maxLines: 5 });
    const lines = tree.split("\n");
    expect(lines).toHaveLength(5);
    expect(lines[4]).toMatch(/^… 16 more entries$/);
  });

  it("applies default ignores and custom globs", () => {
    const tree = renderAsciiTree(
      ["node_modules/pkg/index.js", "src/keep.ts", "src/skip.test.ts", "docs/x.md"],
      { ignore: ["**/*.test.ts", "docs/**"] }
    );
    expect(tree).not.toContain("node_modules");
    expect(tree).not.toContain("skip.test.ts");
    expect(tree).not.toContain("docs/");
    expect(tree).toContain("keep.ts");
  });

  it("keeps unicode names and normalises duplicate paths", () => {
    const tree = renderAsciiTree(["./café/naïve.txt", "café/naïve.txt", "日本/語.ts"], {
      depth: 4,
    });
    expect(tree).toContain("café/");
    expect(tree).toContain("naïve.txt");
    expect(tree).toContain("日本/");
    expect(tree).toContain("語.ts");
    expect(tree.match(/naïve\.txt/g)).toHaveLength(1);
  });

  it("rejects traversal segments", () => {
    const tree = renderAsciiTree(["../secret.ts", "ok.ts"]);
    expect(tree).not.toContain("secret.ts");
    expect(tree).toContain("ok.ts");
  });

  it("never re-parents files of hidden or collapsed directories", () => {
    // Real-world shape: docs/, bench/ and treeshake/ sit under packages/ beside
    // real packages. Their files used to be printed as direct children of
    // packages/ once their directory segment was ignored.
    const paths = [
      "packages/docs/src/components/accordion.tsx",
      "packages/docs/src/components/array.ts",
      "packages/docs/src/components/boolean.ts",
      "packages/bench/src/bench-a.ts",
      "packages/treeshake/src/entry.ts",
      "packages/mini/package.json",
      "packages/mini/src/index.ts",
      "packages/zod/package.json",
      "packages/zod/src/index.ts",
    ];
    const tree = renderAsciiTree(paths, { depth: 6 });
    const packagesLine = tree.split("\n").findIndex((line) => line.includes("packages/"));
    const children = tree.split("\n").slice(packagesLine + 1).filter((line) => line.startsWith("    "));

    expect(children.some((line) => line.includes("accordion.tsx"))).toBe(false);
    expect(children.some((line) => line.includes("array.ts"))).toBe(false);
    expect(children.some((line) => line.includes("boolean.ts"))).toBe(false);
    expect(children.some((line) => line.includes("bench-a.ts"))).toBe(false);
    expect(children.some((line) => line.includes("entry.ts"))).toBe(false);
    expect(tree).toMatch(/docs\/ \(\d+ entries hidden\)/);
    expect(tree).toMatch(/bench\/ \(\d+ entries hidden\)/);
    expect(tree).toMatch(/treeshake\/ \(\d+ entries hidden\)/);
    expect(tree).toContain("mini/");
    expect(tree).toContain("zod/");
  });
});

describe("buildDigestPlan filters", () => {
  const tree = [
    { path: "README.md", size: 100 },
    { path: "package.json", size: 50 },
    { path: "src/index.ts", size: 200 },
    { path: "src/app.ts", size: 300 },
    { path: "src/app.test.ts", size: 100 },
    { path: "src/api.generated.ts", size: 120 },
    { path: "src/huge.ts", size: 200 * 1024 },
    { path: "node_modules/pkg/index.js", size: 60 },
    { path: "docs/guide.md", size: 200 },
    { path: "assets/logo.png", size: 900 },
  ];

  const baseOptions = {
    mode: "budget" as const,
    budgetTokens: 2000,
    maxFileKB: 128,
    excludeTests: true,
    excludeGenerated: true,
    includeTree: false,
  };

  it("drops ignored, test, generated, binary, and oversized files", () => {
    const plan = buildDigestPlan({ tree, options: baseOptions });
    const selected = plan.files.map((file) => file.path);
    expect(selected).toEqual(
      expect.arrayContaining(["README.md", "package.json", "src/index.ts", "src/app.ts"])
    );
    // Design and architecture docs under docs/ are eligible by design.
    expect(selected).toContain("docs/guide.md");
    expect(selected).not.toContain("src/app.test.ts");
    expect(selected).not.toContain("src/api.generated.ts");
    expect(selected).not.toContain("src/huge.ts");
    expect(selected).not.toContain("node_modules/pkg/index.js");
    expect(selected).not.toContain("assets/logo.png");

    const reasons = new Map(plan.omitted.map((entry) => [entry.path, entry.reason]));
    expect(reasons.get("src/app.test.ts")).toBe("test file");
    expect(reasons.get("src/api.generated.ts")).toBe("generated file");
    expect(reasons.get("src/huge.ts")).toBe("over size limit");
  });

  it("honours pathPrefix and include/exclude globs", () => {
    const plan = buildDigestPlan({
      tree,
      options: {
        ...baseOptions,
        pathPrefix: "src",
        include: ["src/**"],
        exclude: ["**/index.ts"],
      },
    });
    const selected = plan.files.map((file) => file.path);
    expect(selected).toContain("src/app.ts");
    expect(selected).not.toContain("src/index.ts");
    expect(selected).not.toContain("README.md");
  });

  it("always keeps the README and root manifests in budget mode", () => {
    const plan = buildDigestPlan({ tree, options: baseOptions });
    const selected = plan.files.map((file) => file.path);
    expect(selected[0]).toBe("README.md");
    expect(selected).toContain("package.json");
    expect(plan.files.find((file) => file.path === "README.md")?.required).toBe(true);
  });

  it("marks entry points as required", () => {
    const plan = buildDigestPlan({
      tree,
      entryPoints: ["src/index.ts"],
      options: baseOptions,
    });
    expect(plan.files.find((file) => file.path === "src/index.ts")?.required).toBe(true);
  });

  it("reduces tree depth before spending the digest budget", () => {
    const wide = Array.from({ length: 60 }, (_, index) => ({
      path: `src/dir${index}/deep/file${index}.ts`,
      size: 100,
    }));
    const plan = buildDigestPlan({
      tree: wide,
      options: { ...baseOptions, mode: "budget", budgetTokens: 2000, includeTree: true },
    });
    expect(plan.treeText.length).toBeGreaterThan(0);
    expect(estimateTokens(plan.treeText.length)).toBeLessThanOrEqual(
      Math.max(32, Math.floor(2000 * 0.15))
    );
    expect(plan.treeNotice).toBeTruthy();
  });
});

describe("digest rendering", () => {
  const tree = [
    { path: "README.md", size: 100 },
    { path: "package.json", size: 50 },
    { path: "src/index.ts", size: 200 },
    { path: "src/app.ts", size: 300 },
    { path: "src/big.ts", size: 9000 },
  ];

  it("never exceeds the requested token budget", () => {
    const plan = buildDigestPlan({
      tree,
      options: { mode: "budget", budgetTokens: 2000, includeTree: false },
    });
    const contents = new Map([
      ["README.md", "r".repeat(5000)],
      ["package.json", "{}"],
      ["src/index.ts", "i".repeat(20000)],
      ["src/app.ts", "a".repeat(20000)],
      ["src/big.ts", "b".repeat(20000)],
    ]);
    const rendered = renderDigest({
      owner: "acme",
      repo: "project",
      commitSha: "abcdef123456",
      plan,
      contents,
      totalFiles: tree.length,
    });

    expect(rendered.text.length).toBeLessThanOrEqual(2000 * 4);
    expect(rendered.estimatedTokens).toBeLessThanOrEqual(2000);
    expect(rendered.text).toContain("README.md");
    expect(rendered.text).toContain("package.json");
    expect(rendered.text).toContain("≈");
  });

  it("reports why tags and omitted reasons", () => {
    const plan = buildDigestPlan({
      tree,
      entryPoints: ["src/index.ts"],
      importInDegree: new Map([["src/app.ts", 3]]),
      options: { mode: "budget", budgetTokens: 2000, includeTree: false },
    });
    const contents = new Map(
      tree.map((entry) => [entry.path, `${entry.path} contents`])
    );
    const rendered = renderDigest({
      owner: "acme",
      repo: "project",
      commitSha: "abcdef123456",
      plan,
      contents,
      totalFiles: tree.length,
    });
    expect(rendered.files.find((file) => file.path === "README.md")?.why).toContain("readme");
    expect(rendered.files.find((file) => file.path === "package.json")?.why).toContain("manifest");
    expect(rendered.omitted.length).toBeGreaterThanOrEqual(0);
    expect(rendered.text).toContain("Omitted files");
  });
});

describe("digest scoring", () => {
  const maxima = {
    importInDegree: 10,
    symbolCount: 20,
    depth: 5,
    estimatedTokens: 5000,
  };

  it("rewards import in-degree, entry points, and top-level docs", () => {
    const base = {
      importInDegree: 0,
      isEntryPoint: false,
      isTopLevelDoc: false,
      symbolCount: 0,
      depth: 3,
      estimatedTokens: 500,
    };
    const plain = scoreFile(base, maxima);
    const imported = scoreFile({ ...base, importInDegree: 10 }, maxima);
    const entry = scoreFile({ ...base, isEntryPoint: true }, maxima);
    const doc = scoreFile({ ...base, isTopLevelDoc: true }, maxima);

    expect(imported - plain).toBeCloseTo(SCORE_WEIGHTS.importInDegree, 5);
    expect(entry - plain).toBeCloseTo(SCORE_WEIGHTS.entryPoint, 5);
    expect(doc - plain).toBeCloseTo(SCORE_WEIGHTS.topLevelDoc, 5);
  });

  it("penalises depth and size", () => {
    const base = {
      importInDegree: 0,
      isEntryPoint: false,
      isTopLevelDoc: false,
      symbolCount: 0,
      depth: 0,
      estimatedTokens: 0,
    };
    expect(scoreFile({ ...base, depth: 5 }, maxima)).toBeLessThan(scoreFile(base, maxima));
    expect(scoreFile({ ...base, estimatedTokens: 5000 }, maxima)).toBeLessThan(
      scoreFile(base, maxima)
    );
  });

  it("estimates tokens as ceil(chars / 4)", () => {
    expect(estimateTokens(0)).toBe(0);
    expect(estimateTokens(1)).toBe(1);
    expect(estimateTokens(4)).toBe(1);
    expect(estimateTokens(5)).toBe(2);
  });
});

describe("outline substitution and mid-file truncation", () => {
  it("outlines a large file instead of keeping a truncated fragment", () => {
    const symbolMap = new Map([
      [
        "src/large.ts",
        [
          { name: "Parser", kind: "class", startLine: 1, endLine: 100, exported: true },
          { name: "parse", kind: "function", startLine: 101, endLine: 200, exported: true },
        ],
      ],
    ]);
    const plan = buildDigestPlan({
      tree: [
        { path: "README.md", size: 100 },
        { path: "src/large.ts", size: 16000 },
      ],
      symbolMap,
      options: { mode: "budget", budgetTokens: 10000, includeTree: false },
    });
    const largeFile = plan.files.find((f) => f.path === "src/large.ts");
    expect(largeFile).toBeDefined();
    expect(largeFile?.outlineOnly).toBe(true);
    expect(largeFile?.outlineText).toContain("class Parser");
    expect(largeFile?.maxChars).toBeLessThanOrEqual(largeFile!.size!);
  });

  it("caps symbol outlines at ~1,200 tokens and truncates with '… N more symbols'", () => {
    const manySymbols = Array.from({ length: 400 }, (_, i) => ({
      name: `extremelyLongDescriptiveFunctionNameNumber${i}`,
      kind: "function",
      startLine: i * 20 + 1,
      endLine: i * 20 + 18,
      exported: true,
    }));
    const outline = formatSymbolOutline(manySymbols);
    expect(estimateTokens(outline.length)).toBeLessThanOrEqual(1200);
    expect(outline).toMatch(/\/\/ … \d+ more symbols/);
  });

  it("labels entry point only for files in detected entry-point list, and high in-degree files get imported by N only", () => {
    const plan = buildDigestPlan({
      tree: [
        { path: "README.md", size: 100 },
        { path: "src/index.ts", size: 500 },
        { path: "src/core-helper.ts", size: 500 },
      ],
      entryPoints: ["src/index.ts"],
      importInDegree: new Map([
        ["src/index.ts", 2],
        ["src/core-helper.ts", 45],
      ]),
      options: { mode: "budget", budgetTokens: 10000, includeTree: false },
    });
    const entryFile = plan.files.find((f) => f.path === "src/index.ts");
    const helperFile = plan.files.find((f) => f.path === "src/core-helper.ts");

    expect(entryFile?.why).toContain("entry point");
    expect(entryFile?.why).toContain("imported by 2");

    expect(helperFile?.why).not.toContain("entry point");
    expect(helperFile?.why).toContain("imported by 45");
  });

  it("never truncates a file mid-content in budget mode", () => {
    const tree = [
      { path: "README.md", size: 500 },
      { path: "src/a.ts", size: 1000 },
      { path: "src/b.ts", size: 1000 },
    ];
    const plan = buildDigestPlan({
      tree,
      importInDegree: new Map([["src/a.ts", 5], ["src/b.ts", 4]]),
      options: { mode: "budget", budgetTokens: 350, includeTree: false },
    });
    const contents = new Map([
      ["README.md", "README content"],
      ["src/a.ts", "a".repeat(1000)],
      ["src/b.ts", "b".repeat(1000)],
    ]);
    const rendered = renderDigest({
      owner: "acme",
      repo: "proj",
      commitSha: "sha1",
      plan,
      contents,
      totalFiles: 3,
    });
    for (const f of rendered.files) {
      if (f.path === "README.md") continue;
      const expected = f.path === "src/a.ts" ? "a".repeat(1000) : "b".repeat(1000);
      expect(rendered.text).toContain(expected);
    }
    expect(rendered.omitted.some((o) => o.reason === "token budget")).toBe(true);
  });
});

describe("manifest filtering", () => {
  it("includes root manifest and manifests of graph node packages, excludes private tooling manifests and tsconfigs", () => {
    const tree = [
      { path: "package.json", size: 100 },
      { path: "tsconfig.json", size: 100 },
      { path: "bench/package.json", size: 100 },
      { path: "tests/package.json", size: 100 },
      { path: "packages/core/package.json", size: 100 },
      { path: "packages/ignored/package.json", size: 100 },
    ];
    const plan = buildDigestPlan({
      tree,
      graphNodeDirs: new Set(["packages/core"]),
      options: { mode: "budget", budgetTokens: 10000, includeTree: false },
    });
    const paths = plan.files.map((f) => f.path);
    expect(paths).toContain("package.json");
    expect(paths).toContain("packages/core/package.json");
    expect(paths).not.toContain("tsconfig.json");
    expect(paths).not.toContain("bench/package.json");
    expect(paths).not.toContain("tests/package.json");
    expect(paths).not.toContain("packages/ignored/package.json");
  });

  it("includes tsconfig when pathPrefix explicitly names it", () => {
    const tree = [{ path: "tsconfig.json", size: 100 }];
    const plan = buildDigestPlan({
      tree,
      options: { mode: "budget", pathPrefix: "tsconfig.json", budgetTokens: 10000, includeTree: false },
    });
    expect(plan.files.map((f) => f.path)).toContain("tsconfig.json");
  });
});

describe("tree ordering with synthetic Next.js-like tree", () => {
  it("keeps packages/next/src expanded while examples/ and test/ are summarized", () => {
    const paths: string[] = [
      "packages/next/src/index.ts",
      "packages/next/src/server.ts",
      ...Array.from({ length: 50 }, (_, i) => `examples/demo-${i}/page.tsx`),
      ...Array.from({ length: 50 }, (_, i) => `test/unit/test-${i}.ts`),
    ];
    const tree = renderAsciiTree(paths, {
      applyDefaultIgnores: true,
      importanceSort: true,
      depth: 4,
    });
    expect(tree).toContain("packages/");
    expect(tree).toContain("next/");
    expect(tree).toContain("src/");
    expect(tree).toContain("index.ts");
    expect(tree).toContain("examples/ (50 entries hidden)");
    expect(tree).toContain("test/ (50 entries hidden)");
  });

  it("folders-only mode never prints files, only folders", () => {
    const paths = [
      "packages/a/1.ts",
      "packages/a/2.ts",
      "packages/b/1.ts",
    ];
    const tree = renderAsciiTree(paths, { dirsOnly: true });
    expect(tree).not.toContain("more file");
    expect(tree).not.toContain("1.ts");
  });
});

describe("budget mode file exclusion and demotion", () => {
  it("excludes boilerplate but keeps design docs and the root license", () => {
    const tree = [
      { path: "README.md", size: 100 },
      { path: "CODE_OF_CONDUCT.md", size: 100 },
      { path: "CONTRIBUTING.md", size: 100 },
      { path: "ARCHITECTURE.md", size: 400 },
      { path: "CLAUDE.md", size: 100 },
      { path: "SECURITY.md", size: 100 },
      { path: "CHANGELOG.md", size: 100 },
      { path: "LICENSE", size: 100 },
      { path: "FUNDING.yml", size: 100 },
      { path: "MIGRATION.md", size: 100 },
      { path: ".editorconfig", size: 100 },
      { path: ".gitignore", size: 100 },
      { path: ".nojekyll", size: 100 },
      { path: ".claude/config.json", size: 100 },
      { path: "src/main.ts", size: 100 },
    ];
    const plan = buildDigestPlan({
      tree,
      options: { mode: "budget", budgetTokens: 10000, includeTree: false },
    });
    const paths = plan.files.map((f) => f.path);
    expect(paths).toContain("README.md");
    expect(paths).toContain("src/main.ts");
    expect(paths).not.toContain("CODE_OF_CONDUCT.md");
    expect(paths).not.toContain("CONTRIBUTING.md");
    expect(paths).toContain("ARCHITECTURE.md");
    expect(paths).not.toContain("CLAUDE.md");
    expect(paths).not.toContain("SECURITY.md");
    expect(paths).not.toContain("CHANGELOG.md");
    expect(paths).toContain("LICENSE");
    expect(paths).not.toContain("FUNDING.yml");
    expect(paths).not.toContain("MIGRATION.md");
    expect(paths).not.toContain(".editorconfig");
    expect(paths).not.toContain(".gitignore");
    expect(paths).not.toContain(".nojekyll");
    expect(paths).not.toContain(".claude/config.json");
  });

  it("demotes tooling and documentation directories below primary code", () => {
    const tree = [
      { path: "bench/perf.ts", size: 100 },
      { path: "benchmarks/speed.ts", size: 100 },
      { path: "docs/index.md", size: 100 },
      { path: "examples/demo.ts", size: 100 },
      { path: "scripts/build.ts", size: 100 },
      { path: "test/test.ts", size: 100 },
      { path: "fixtures/fixture.json", size: 100 },
      { path: "src/core.ts", size: 100 },
    ];
    const plan = buildDigestPlan({
      tree,
      options: { mode: "budget", budgetTokens: 10000, includeTree: false },
    });
    const paths = plan.files.map((f) => f.path);
    expect(paths[0]).toBe("src/core.ts");
  });

  it("excludes demoted tooling directories from the file list", () => {
    const tree = [
      { path: "src/main.ts", size: 200 },
      { path: "src/other.ts", size: 200 },
      { path: "bench/bench1.ts", size: 200 },
      { path: "treeshake/bench2.ts", size: 200 },
    ];
    const plan = buildDigestPlan({
      tree,
      options: { mode: "budget", budgetTokens: 2000, includeTree: false },
    });
    const paths = plan.files.map((f) => f.path);
    expect(paths).toContain("src/main.ts");
    expect(paths.some((p) => p.startsWith("bench/"))).toBe(false);
    expect(paths.some((p) => p.startsWith("treeshake/"))).toBe(false);
    expect(plan.omitted.find((entry) => entry.path === "bench/bench1.ts")?.reason).toBe(
      "demoted directory"
    );
  });
});


describe("renderAsciiTree ranking", () => {
  it("expands the highest-ranked source branch first and summarizes larger tooling dirs", () => {
    const paths: string[] = [];
    // Tooling directories are much larger than the real source tree.
    for (const dir of ["bench", "treeshake", "tsc", "resolution", "integration"]) {
      const count = { bench: 50, treeshake: 40, tsc: 30, resolution: 20, integration: 15 }[dir]!;
      for (let i = 0; i < count; i++) paths.push(`${dir}/file-${i}.ts`);
    }
    for (const sub of ["core", "classic", "mini"]) {
      for (let i = 0; i < 4; i++) paths.push(`packages/zod/src/v4/${sub}/file-${i}.ts`);
    }
    for (let i = 0; i < 3; i++) paths.push(`packages/zod/src/locales/file-${i}.ts`);
    for (let i = 0; i < 3; i++) paths.push(`packages/zod/src/v3/file-${i}.ts`);

    const sourceFileCounts = new Map<string, number>([
      ["bench", 50], ["treeshake", 40], ["tsc", 30], ["resolution", 20], ["integration", 15],
      ["packages/zod/src", 18], ["packages/zod/src/v4", 12],
    ]);
    const graphNodeDirs = new Set(["packages/zod/src", "packages/zod/src/v4"]);
    const importInDegree = new Map<string, number>([["packages/zod/src/v4", 25]]);

    const tree = renderAsciiTree(paths, {
      depth: 4,
      maxLines: 40,
      importanceSort: true,
      sourceFileCounts,
      graphNodeDirs,
      importInDegree,
      mainSourceRoot: "packages/zod/src",
    });

    expect(tree).toContain("v4/");
    for (const sub of ["core", "classic", "mini"]) {
      expect(tree).toContain(`${sub}/`);
    }
    for (const dir of ["bench", "treeshake", "tsc", "resolution", "integration"]) {
      expect(tree).toMatch(new RegExp(`${dir}/ \\(\\d+ entries hidden\\)`));
    }
    expect(tree).toContain("v4/");
    expect(tree).toContain("bench/ (");
  });
});


describe("formatSymbolOutline compact lines", () => {
  it("uses kind, name and line range without pasting signatures", () => {
    const outline = formatSymbolOutline([
      {
        name: "parse",
        kind: "function",
        startLine: 10,
        endLine: 42,
        exported: true,
        signature: "export function parse(schema: ZodType, value: unknown) {",
      },
      {
        name: "schemas",
        kind: "variable",
        startLine: 50,
        endLine: 80,
        exported: true,
        signature: "export const schemas = { string, number, object } as const;",
      },
    ]);
    expect(outline).toContain("export function parse L10-L42");
    expect(outline).toContain("export variable schemas L50-L80");
    expect(outline).not.toContain("ZodType");
  });

  it("puts exported functions/classes/consts before exported types and non-exported symbols", () => {
    const outline = formatSymbolOutline([
      { name: "InternalType", kind: "type", startLine: 90, endLine: 92, exported: true },
      { name: "helper", kind: "function", startLine: 80, endLine: 85, exported: false },
      { name: "ZodType", kind: "interface", startLine: 60, endLine: 70, exported: true },
      { name: "clone", kind: "function", startLine: 1, endLine: 4, exported: true },
      { name: "extend", kind: "function", startLine: 5, endLine: 8, exported: true },
      { name: "defineLazy", kind: "const", startLine: 9, endLine: 9, exported: true },
    ]);
    const lines = outline.split("\n").filter((line) => line && !line.startsWith("//"));
    expect(lines.slice(0, 3)).toEqual([
      "export function clone L1-L4",
      "export function extend L5-L8",
      "export const defineLazy L9-L9",
    ]);
    expect(lines.indexOf("export interface ZodType L60-L70")).toBeLessThan(
      lines.indexOf("function helper L80-L85")
    );
  });
});


describe("central module selection", () => {
  it("boosts central modules by import in-degree inside the main source root", () => {
    const files = [
      { path: "packages/widget/src/core/parse.ts", size: 9000 },
      { path: "packages/widget/src/core/core.ts", size: 9000 },
      { path: "packages/widget/src/classic/schemas.ts", size: 9000 },
      { path: "packages/widget/src/util/random-helper.ts", size: 100 },
    ];
    const plan = buildDigestPlan({
      tree: files,
      importInDegree: new Map([
        ["packages/widget/src/core/parse.ts", 40],
        ["packages/widget/src/core/core.ts", 35],
        ["packages/widget/src/classic/schemas.ts", 30],
        ["packages/widget/src/util/random-helper.ts", 1],
      ]),
      mainSourceRoot: "packages/widget/src",
      options: { mode: "budget", budgetTokens: 32_000, includeTree: false },
    });
    const selected = plan.files.map((file) => file.path);
    expect(selected).toContain("packages/widget/src/core/parse.ts");
    expect(selected).toContain("packages/widget/src/core/core.ts");
    expect(selected).toContain("packages/widget/src/classic/schemas.ts");
    expect(plan.files.some((file) => file.why.includes("central"))).toBe(true);
  });
});


describe("digest selection rules", () => {
  it("uses a source outline (never a raw preview) for oversized central files", () => {
    const content = [
      "import { x } from 'y';",
      "export const first = 1;",
      "export function second() {",
      "  return 2;",
      "}",
    ].join("\n");
    const rendered = renderDigest({
      owner: "acme", repo: "big", commitSha: "sha",
      plan: {
        mode: "budget", budgetTokens: 1000,
        files: [{ path: "src/core/schemas.ts", size: content.length, why: ["outline", "central"], maxChars: 500, required: false, outlineOnly: true, outlineFromSource: true }],
        omitted: [], omittedCount: 0, totalCandidates: 1,
        treePaths: [], treeText: "", treeDepth: 1, warnings: [],
      },
      contents: new Map([["src/core/schemas.ts", content]]),
      totalFiles: 1,
    });
    expect(rendered.text).toContain("// outline (from source)");
    expect(rendered.text).toContain("export const first = 1;");
    expect(rendered.text).not.toContain("import { x } from 'y';");
  });

  it("skips trailing outline lines that end with an incomplete signature", () => {
    const outline = formatSymbolOutline([
      { name: "complete", kind: "function", startLine: 1, endLine: 2, signature: "function complete() {" },
      { name: "partial", kind: "variable", startLine: 3, endLine: 4, signature: "export const partial =" },
    ]);
    expect(outline).not.toContain("partial =");
    expect(outline).toContain("complete");
  });

  it("tags only high in-degree files as central", () => {
    const plan = buildDigestPlan({
      tree: [
        { path: "src/a.ts", size: 200 },
        { path: "src/b.ts", size: 200 },
      ],
      importInDegree: new Map([["src/a.ts", 7], ["src/b.ts", 2]]),
      mainSourceRoot: "src",
      options: { mode: "budget", budgetTokens: 4000, includeTree: false },
    });
    const a = plan.files.find((file) => file.path === "src/a.ts");
    const b = plan.files.find((file) => file.path === "src/b.ts");
    expect(a?.why).toContain("central");
    expect(b?.why).not.toContain("central");
  });

  it("clips README at a boundary and marks truncation", () => {
    const content = "# Title\n\nFirst paragraph here.\n\nSecond paragraph that is much longer than the cap and should be cut away after the boundary.";
    const rendered = renderDigest({
      owner: "acme", repo: "proj", commitSha: "sha",
      plan: {
        mode: "budget", budgetTokens: 400,
        files: [{ path: "README.md", size: 80, why: ["readme"], maxChars: 60, required: true }],
        omitted: [], omittedCount: 0, totalCandidates: 1,
        treePaths: [], treeText: "", treeDepth: 1, warnings: [],
      },
      contents: new Map([["README.md", content]]),
      totalFiles: 1,
    });
    expect(rendered.text).toContain("... truncated");
  });
});

describe("budget-aware digest rules", () => {
  it("includes files under ~400 tokens in full, never as an outline", () => {
    const plan = buildDigestPlan({
      tree: [
        { path: "src/small.ts", size: 800 },
        { path: "src/other.ts", size: 900 },
      ],
      symbolMap: new Map([
        ["src/small.ts", [{ name: "small", kind: "function", startLine: 1, endLine: 4, exported: true }]],
      ]),
      importInDegree: new Map([["src/small.ts", 0]]),
      options: { mode: "budget", budgetTokens: 4000, includeTree: false },
    });
    const small = plan.files.find((file) => file.path === "src/small.ts");
    expect(small?.outlineOnly).toBeFalsy();
    expect(small?.maxChars).toBe(800);
    expect(small?.size).toBe(800);
  });

  it("lists only top-level declarations in a source outline", () => {
    const content = [
      "export function topLevel() {",
      "  const localOnly = 1;",
      "}",
      "const objectValue = {",
      '  nestedKey: "value",',
      "};",
    ].join("\n");
    const rendered = renderDigest({
      owner: "acme", repo: "proj", commitSha: "sha",
      plan: {
        mode: "budget", budgetTokens: 2000,
        files: [{ path: "src/top.ts", size: content.length, why: ["outline"], maxChars: 800, required: false, outlineOnly: true, outlineFromSource: true }],
        omitted: [], omittedCount: 0, totalCandidates: 1,
        treePaths: [], treeText: "", treeDepth: 1, warnings: [],
      },
      contents: new Map([["src/top.ts", content]]),
      totalFiles: 1,
    });
    expect(rendered.text).toContain("export function topLevel()");
    expect(rendered.text).toContain("const objectValue = {");
    expect(rendered.text).not.toContain("localOnly");
    expect(rendered.text).not.toContain("nestedKey");
  });

  it("uses full text for an outline when no top-level declarations exist", () => {
    const content = "just prose with no declarations at all";
    const rendered = renderDigest({
      owner: "acme", repo: "proj", commitSha: "sha",
      plan: {
        mode: "budget", budgetTokens: 2000,
        files: [{ path: "notes/readme.txt", size: 100, why: ["outline"], maxChars: 100, required: false, outlineOnly: true, outlineFromSource: true }],
        omitted: [], omittedCount: 0, totalCandidates: 1,
        treePaths: [], treeText: "", treeDepth: 1, warnings: [],
      },
      contents: new Map([["notes/readme.txt", content]]),
      totalFiles: 1,
    });
    expect(rendered.text).toContain("just prose with no declarations");
  });

  it("outlines large files rather than truncating them to the per-file cap", () => {
    const tree = Array.from({ length: 24 }, (_, index) => ({
      path: `src/file${index}.ts`,
      size: 100_000,
    }));
    const symbolMap = new Map(
      tree.map((entry) => [
        entry.path,
        [{ name: "a", kind: "function", startLine: 1, endLine: 3, exported: true }],
      ])
    );
    const plan = buildDigestPlan({
      tree,
      symbolMap,
      importInDegree: new Map(tree.map((entry, index) => [entry.path, 24 - index])),
      options: { mode: "budget", budgetTokens: 32_000, includeTree: false },
    });
    const full = plan.files.filter((file) => !file.outlineOnly);
    const outlines = plan.files.filter((file) => file.outlineOnly);
    expect(full).toHaveLength(0);
    expect(outlines.length).toBeGreaterThan(5);
    for (const file of outlines) {
      expect(file.maxChars).toBeLessThan(4000);
    }
  });

  it("keeps demoted tooling directories out of the tree", () => {
    const plan = buildDigestPlan({
      tree: [
        { path: "src/main.ts", size: 200 },
        { path: "bench/b.ts", size: 200 },
        { path: "integration/i.ts", size: 200 },
      ],
      options: { mode: "budget", budgetTokens: 4000, includeTree: true },
    });
    expect(plan.treePaths).toContain("src/main.ts");
    expect(plan.treePaths).not.toContain("bench/b.ts");
    expect(plan.treePaths).not.toContain("integration/i.ts");
  });

  it("adds up to six design docs while budget remains", () => {
    const tree = [
      { path: "src/main.ts", size: 200 },
      { path: "docs/a.md", size: 200 },
      { path: "docs/b.md", size: 200 },
      { path: "ARCHITECTURE.md", size: 200 },
      { path: "wiki/c.md", size: 200 },
    ];
    const plan = buildDigestPlan({
      tree,
      options: { mode: "budget", budgetTokens: 8000, includeTree: false },
    });
    const docs = plan.files.filter((file) => /docs\/|ARCHITECTURE\.md|wiki\//i.test(file.path));
    expect(docs.length).toBeLessThanOrEqual(6);
    expect(docs.length).toBeGreaterThan(0);
  });

  it("scales the README cap with the budget up to 8,000 characters", () => {
    const plan = buildDigestPlan({
      tree: [
        { path: "README.md", size: 20_000 },
        { path: "src/main.ts", size: 200 },
      ],
      options: { mode: "budget", budgetTokens: 128_000, includeTree: false },
    });
    const readme = plan.files.find((file) => file.path === "README.md");
    expect(readme?.maxChars).toBeGreaterThan(4000);
    expect(readme?.maxChars).toBeLessThanOrEqual(8000);
  });

  it("cuts README before a lead-in paragraph that opens a code block", () => {
    const content = [
      "# Project",
      "",
      "A concise introduction that explains the project.",
      "",
      "Usage:",
      "",
      "```bash",
      "pnpm install",
      "```",
    ].join("\n");
    const rendered = renderDigest({
      owner: "acme", repo: "proj", commitSha: "sha",
      plan: {
        mode: "budget", budgetTokens: 4000,
        files: [{ path: "README.md", size: content.length, why: ["readme"], maxChars: 70, required: true }],
        omitted: [], omittedCount: 0, totalCandidates: 1,
        treePaths: [], treeText: "", treeDepth: 1, warnings: [],
      },
      contents: new Map([["README.md", content]]),
      totalFiles: 1,
    });
    expect(rendered.text).toContain("A concise introduction");
    expect(rendered.text).not.toContain("Usage:");
    expect(rendered.text).toContain("... truncated");
  });

  it("always prints budget used in budget mode", () => {
    const rendered = renderDigest({
      owner: "acme", repo: "proj", commitSha: "sha",
      plan: {
        mode: "budget", budgetTokens: 1000,
        files: [{ path: "src/a.ts", size: 100, why: [], maxChars: 100, required: false }],
        omitted: [], omittedCount: 0, totalCandidates: 1,
        treePaths: [], treeText: "", treeDepth: 1, warnings: [],
      },
      contents: new Map([["src/a.ts", "export const a = 1;\n"]]),
      totalFiles: 1,
    });
    expect(rendered.text).toContain("Budget used:");
  });
});

describe("empty symbol outlines", () => {
  it("returns a header-only outline when no symbols exist", () => {
    const empty = formatSymbolOutline([]);
    expect(empty).toBe("// outline\n// (no symbols parsed)");
    expect(isEmptyOutline(empty)).toBe(true);
    expect(isEmptyOutline("// outline\nexport function real()")).toBe(false);
  });

  it("outlines a large file from source when no symbol metadata exists", () => {
    const tree = [
      { path: "src/reexports.ts", size: 20_000 },
      { path: "src/main.ts", size: 400 },
    ];
    const symbolMap = new Map([
      [
        "src/main.ts",
        [{ name: "main", kind: "function", startLine: 1, endLine: 2, exported: true }],
      ],
    ]);
    const plan = buildDigestPlan({
      tree,
      symbolMap,
      importInDegree: new Map([
        ["src/reexports.ts", 9],
        ["src/main.ts", 1],
      ]),
      options: { mode: "budget", budgetTokens: 32_000, includeTree: false },
    });
    const file = plan.files.find((entry) => entry.path === "src/reexports.ts");
    expect(file).toBeDefined();
    expect(file?.outlineFromSource || file?.outlineOnly).toBe(true);
    expect(file?.maxChars).toBeLessThanOrEqual(20_000);
    expect(plan.files.some((entry) => entry.path === "src/main.ts")).toBe(true);
  });
});

describe("full mode defaults and tree fidelity", () => {
  it("applies boilerplate exclusions and keeps design docs and the root license", () => {
    const tree = [
      { path: "README.md", size: 800 },
      { path: "LICENSE", size: 200 },
      { path: "packages/a/LICENSE", size: 200 },
      { path: ".claude/settings.json", size: 100 },
      { path: ".gitignore", size: 100 },
      { path: "docs/ARCHITECTURE.md", size: 500 },
      { path: "ARCHITECTURE.md", size: 500 },
      { path: "src/index.ts", size: 2048 },
    ];
    const plan = buildDigestPlan({
      tree,
      metaFiles: { "README.md": "# Example\n\n".repeat(80) },
      options: { mode: "full" },
    });
    const paths = plan.files.map((file) => file.path);
    expect(paths).toContain("README.md");
    expect(paths).toContain("LICENSE");
    expect(paths).toContain("docs/ARCHITECTURE.md");
    expect(paths).toContain("ARCHITECTURE.md");
    expect(paths).toContain("src/index.ts");
    expect(paths).not.toContain("packages/a/LICENSE");
    expect(paths).not.toContain(".claude/settings.json");
    expect(paths).not.toContain(".gitignore");

    for (const file of plan.files) {
      if (file.outlineOnly) continue;
      expect(plan.treeText).toContain(file.path.split("/").pop());
    }
    expect(plan.treeText).toContain("2.0 KB");
  });

  it("omits placeholder READMEs under 100 tokens", () => {
    const plan = buildDigestPlan({
      tree: [{ path: "README.md", size: 50 }, { path: "src/main.ts", size: 100 }],
      metaFiles: { "README.md": "# hi" },
      options: { mode: "full" },
    });
    expect(plan.files.map((file) => file.path)).not.toContain("README.md");
    expect(plan.omitted.some((entry) => entry.path === "README.md" && entry.reason === "placeholder readme")).toBe(true);
  });
});

describe("package-first digest selection", () => {
  it("ranks every file of the strongest package before weaker packages", () => {
    const tree = [
      { path: "README.md", size: 40 },
      { path: "package.json", size: 40 },
      { path: "core/a.ts", size: 900 },
      { path: "core/b.ts", size: 900 },
      { path: "core/c.ts", size: 900 },
      { path: "edge/d.ts", size: 900 },
    ];
    const importInDegree = new Map([
      ["core/a.ts", 9],
      ["core/b.ts", 8],
      ["core/c.ts", 7],
      ["edge/d.ts", 6],
    ]);
    const plan = buildDigestPlan({
      tree,
      importInDegree,
      options: { mode: "budget", budgetTokens: 4000, includeTree: false },
    });
    const paths = plan.files.map((file) => file.path);
    const lastCore = Math.max(
      ...paths.map((path, index) => (path.startsWith("core/") ? index : -1))
    );
    const firstEdge = paths.findIndex((path) => path.startsWith("edge/"));
    expect(lastCore).toBeGreaterThanOrEqual(0);
    expect(firstEdge).toBeGreaterThan(lastCore);
  });
});

describe("manifest summaries and license headers", () => {
  it("summarises a large package manifest instead of pasting it", () => {
    const manifest = JSON.stringify(
      {
        name: "example-pkg",
        version: "1.2.3",
        description: "An example workspace package",
        private: true,
        main: "dist/index.js",
        scripts: Object.fromEntries(
          Array.from({ length: 40 }, (_, index) => [`task${index}`, "echo hello world"])
        ),
      },
      null,
      2
    );
    const tree = [
      { path: "README.md", size: 20 },
      { path: "package.json", size: manifest.length },
    ];
    const plan = buildDigestPlan({
      tree,
      metaFiles: { "package.json": manifest, "README.md": "Example." },
      options: { mode: "budget", budgetTokens: 4000, includeTree: false },
    });
    const manifestFile = plan.files.find((file) => file.path === "package.json");
    expect(manifestFile?.outlineOnly).toBe(true);
    expect(manifestFile?.summary).toContain("name example-pkg");
    expect(manifestFile?.outlineText).toContain("// package summary");
    expect(manifestFile?.outlineText).not.toContain("task39");

    const rendered = renderDigest({
      owner: "acme",
      repo: "repo",
      commitSha: "abc123",
      plan,
      contents: new Map([
        ["README.md", "Example."],
        ["package.json", manifest],
      ]),
      totalFiles: tree.length,
    });
    expect(rendered.text).toContain("name example-pkg");
    expect(rendered.text).not.toContain("task39");
  });

  it("strips a leading license block but keeps license text in the body", () => {
    const source = `/*
 * Copyright 2024 Example Authors
 * SPDX-License-Identifier: MIT
 */
export const answer = 42;
// Copyright notice retained below
export const other = 1;
`;
    const stripped = stripLicenseHeader(source);
    expect(stripped).toContain("export const answer = 42;");
    expect(stripped).toContain("// Copyright notice retained below");
    expect(stripped).not.toContain("SPDX-License-Identifier");

    const plan = buildDigestPlan({
      tree: [{ path: "src/index.ts", size: source.length }],
      options: { mode: "full" },
    });
    const rendered = renderDigest({
      owner: "acme",
      repo: "repo",
      commitSha: "abc123",
      plan,
      contents: new Map([["src/index.ts", source]]),
      totalFiles: 1,
    });
    expect(rendered.text).toContain("export const answer = 42;");
    expect(rendered.text).not.toContain("SPDX-License-Identifier");
  });
});

describe("full-mode monorepo tree expansion", () => {
  it("expands packages/ by rank instead of collapsing it to one line", () => {
    const tree: Array<{ path: string; size: number }> = [];
    const workspacePackages: Record<string, string> = {};
    for (let pkg = 0; pkg < 60; pkg++) {
      const name = `pkg-${String(pkg).padStart(2, "0")}`;
      workspacePackages[name] = `packages/${name}`;
      for (let file = 0; file < 8; file++) {
        tree.push({ path: `packages/${name}/src/file-${file}.ts`, size: 400 });
      }
    }
    const plan = buildDigestPlan({
      tree,
      workspacePackages,
      options: { mode: "full" },
    });
    const lines = plan.treeText.split("\n");
    expect(lines.length).toBeLessThanOrEqual(400);
    expect(plan.treeText).toContain("packages/");
    const packagesLine = lines.findIndex(
      (line) => line.includes("packages/") && !line.includes("pkg-")
    );
    expect(packagesLine).toBeGreaterThanOrEqual(0);
    const children = lines
      .slice(packagesLine + 1)
      .filter((line) => /^\s+[├└]── (pkg-\d+\/|… )/.test(line));
    expect(children.length).toBeGreaterThan(1);
    expect(children.some((line) => line.includes("pkg-00/"))).toBe(true);
    // The folder is no longer a single opaque "N more files" line.
    expect(plan.treeText).not.toMatch(/… \d+ more files in packages\//);
  });
});

describe("full-mode per-package share cap", () => {
  it("stops one package from claiming more than 30% of the file budget", () => {
    const tree: Array<{ path: string; size: number }> = [
      { path: "package.json", size: 60 },
      { path: "packages/small/src/index.ts", size: 800 },
    ];
    for (let file = 0; file < 800; file++) {
      tree.push({ path: `packages/huge/src/file-${file}.ts`, size: 1_200 });
    }
    const plan = buildDigestPlan({
      tree,
      workspacePackages: {
        huge: "packages/huge",
        small: "packages/small",
      },
      options: { mode: "full", includeTree: false },
    });
    const paths = plan.files.map((file) => file.path);
    const hugeFiles = paths.filter((path) => path.startsWith("packages/huge/"));
    const smallFiles = paths.filter((path) => path.startsWith("packages/small/"));
    expect(smallFiles.length).toBeGreaterThan(0);
    // 30% of the ~1.14M char budget allows roughly 285 files; allow one extra
    // for the always-included first file of the package.
    expect(hugeFiles.length).toBeGreaterThan(0);
    expect(hugeFiles.length).toBeLessThanOrEqual(300);
    expect(plan.omitted.some((entry) => entry.reason === "package share cap")).toBe(true);
  });
});
