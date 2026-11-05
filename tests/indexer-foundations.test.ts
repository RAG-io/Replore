import { describe, expect, it } from "vitest";
import { countPhysicalLines, summarizeLoc } from "../src/core/indexer/loc";
import { isMetaFile } from "../src/core/indexer/meta-files";
import { collectWorkspacePackages } from "../src/core/indexer/workspace-packages";
import { cpuDeltaMs, cpuMonthKey } from "../src/core/indexer/cpu-accounting";

describe("Phase 4 indexer foundations", () => {
  it("counts physical lines without a trailing-newline phantom line", () => {
    expect(countPhysicalLines("")).toBe(0);
    expect(countPhysicalLines("one\n")).toBe(1);
    expect(countPhysicalLines("one\r\ntwo\r\nthree")).toBe(3);
  });

  it("aggregates LOC by detected language", () => {
    expect(summarizeLoc([
      { path: "src/main.ts", content: "export const a = 1;\nexport const b = 2;\n" },
      { path: "tools/run.py", content: "print('ok')" },
      { path: "README.md", content: "# ignored by LOC map" },
    ])).toEqual({ byLanguage: { TypeScript: 2, Python: 1, Markdown: 1 }, totalLines: 4 });
  });

  it("uses the Phase 4 deterministic meta-file allowlist", () => {
    for (const path of ["README.md", "LICENSE", "Pipfile", "pom.xml", "build.gradle.kts", "Dockerfile.dev", "docker-compose.local.yaml", ".github/workflows/check.yml", "tsconfig.json", ".python-version"]) {
      expect(isMetaFile(path)).toBe(true);
    }
    expect(isMetaFile("CONTRIBUTING.md")).toBe(false);
    expect(isMetaFile(".github/ISSUE_TEMPLATE/bug.md")).toBe(false);
  });

  it("collects bounded workspace packages and their dependency names", () => {
    const result = collectWorkspacePackages([
      { path: "package.json", content: JSON.stringify({ name: "root", dependencies: { zod: "x" } }) },
      { path: "packages/ui/package.json", content: JSON.stringify({ name: "@acme/ui", dependencies: { react: "x" }, peerDependencies: { "react-dom": "x" } }) },
      { path: "packages/deep/too/far/package.json", content: JSON.stringify({ name: "ignored-depth" }) },
      { path: "packages/broken/package.json", content: "{" },
    ]);
    expect(result.packages).toEqual({ root: "", "@acme/ui": "packages/ui" });
    expect(result.manifests["@acme/ui"]).toEqual({ directory: "packages/ui", dependencyNames: ["react", "react-dom"] });
  });

  it("calculates process CPU deltas and UTC month keys", () => {
    expect(cpuDeltaMs({ user: 1_500, system: 2_000 }, { user: 6_600, system: 4_400 })).toBe(8);
    expect(cpuDeltaMs({ user: 9, system: 9 }, { user: 1, system: 1 })).toBe(0);
    expect(cpuMonthKey(new Date("2026-11-05T23:59:59Z"))).toBe("g:cpu:2026-11");
  });
});
