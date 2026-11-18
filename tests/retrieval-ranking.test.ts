import { describe, it, expect } from "vitest";
import { generateCandidates } from "../src/core/chat/candidates";
import type { RepoIndex } from "../src/core/indexer/index-repo";
import type { ParsedFileResult, SymbolInfo } from "../src/core/indexer/parser";

function parsed(path: string, symbols: string[] = []): ParsedFileResult {
  const syms: SymbolInfo[] = symbols.map((name) => ({
    name,
    kind: "function",
    startLine: 1,
    endLine: 5,
  }));
  return { path, language: "TypeScript", symbols: syms, imports: [], lineCount: 20 };
}

let commitCounter = 0;

function makeIndex(
  paths: string[],
  options: {
    parsedFiles?: ParsedFileResult[];
    metaFiles?: Record<string, string>;
  } = {}
): RepoIndex {
  commitCounter += 1;
  const files = options.parsedFiles ?? paths.map((p) => parsed(p));
  return {
    owner: "acme",
    repo: "project",
    commitSha: `ranking-commit-${commitCounter}`,
    mode: "full",
    indexVersion: 5,
    tree: paths.map((path, index) => ({ path, blobSha: `blob-${index}`, size: 100 })),
    parsedFiles: files,
    metaFiles: options.metaFiles ?? {},
    languages: { TypeScript: paths.length },
    loc: null,
    totalLines: paths.length * 20,
    dirCount: 1,
    sourceBytes: paths.length * 100,
    structure: [],
    fileMap: new Map(files.map((file) => [file.path, file])),
    workspacePackages: {},
    stack: null,
    entryPoints: null,
    graph: null,
    stats: null,
    cpuMs: 0,
    createdAt: 0,
  };
}

describe("candidate ranking", () => {
  it("keeps pinned files ahead of lexical matches", () => {
    const index = makeIndex(["README.md", "src/parser.ts"], {
      parsedFiles: [parsed("src/parser.ts", ["parse"])],
      metaFiles: { "README.md": "# Project" },
    });

    const candidates = generateCandidates("How does parse work?", index, ["README.md"]);

    expect(candidates[0]).toBe("README.md");
  });

  it("excludes binary assets, lockfiles and repository templates from evidence", () => {
    const index = makeIndex(
      [
        "src/requests/sessions.py",
        "ext/requests-logo.png",
        "ext/requests-logo.svg",
        "ext/requests-logo.ai",
        "public/favicon.ico",
        "pnpm-lock.yaml",
        "package-lock.json",
        ".github/ISSUE_TEMPLATE/bug.md",
        "PULL_REQUEST_TEMPLATE.md",
      ],
      {
        parsedFiles: [parsed("src/requests/sessions.py", ["Session"])],
      }
    );

    const candidates = generateCandidates(
      "How does the requests-logo session work in pnpm-lock.yaml?",
      index,
      ["ext/requests-logo.png"]
    );

    expect(candidates).toContain("src/requests/sessions.py");
    expect(candidates).not.toContain("ext/requests-logo.png");
    expect(candidates).not.toContain("ext/requests-logo.svg");
    expect(candidates).not.toContain("ext/requests-logo.ai");
    expect(candidates).not.toContain("public/favicon.ico");
    expect(candidates).not.toContain("pnpm-lock.yaml");
    expect(candidates).not.toContain("package-lock.json");
    expect(candidates).not.toContain(".github/ISSUE_TEMPLATE/bug.md");
    expect(candidates).not.toContain("PULL_REQUEST_TEMPLATE.md");
  });

  it("ranks a src implementation above a bench file on the same symbol match", () => {
    const index = makeIndex(
      ["packages/bench/safeparse.ts", "src/parser/safeparse.ts", "packages/bench/metabench.ts"],
      {
        parsedFiles: [
          parsed("packages/bench/safeparse.ts", ["safeparse"]),
          parsed("src/parser/safeparse.ts", ["safeparse"]),
          parsed("packages/bench/metabench.ts", ["metabench"]),
        ],
      }
    );

    const candidates = generateCandidates("How does safeparse work?", index);

    expect(candidates.indexOf("src/parser/safeparse.ts")).toBeLessThan(
      candidates.indexOf("packages/bench/safeparse.ts")
    );
  });

  it("ranks src above locale copies matched by path name", () => {
    const index = makeIndex(["locales/en/messages.ts", "src/messages.ts"], {
      parsedFiles: [],
    });

    const candidates = generateCandidates("Where are messages defined?", index);

    expect(candidates.indexOf("src/messages.ts")).toBeLessThan(
      candidates.indexOf("locales/en/messages.ts")
    );
  });

  it("does not demote benchmark files when the question names benchmarks", () => {
    const index = makeIndex(["packages/bench/bench.ts", "src/core/other.ts"], {
      parsedFiles: [],
    });

    const candidates = generateCandidates("benchmark performance", index);

    expect(candidates.indexOf("packages/bench/bench.ts")).toBeLessThan(
      candidates.indexOf("src/core/other.ts")
    );
  });

  it("adds README and the root manifest for general questions", () => {
    const index = makeIndex(["src/core/engine.ts", "README.md", "package.json"], {
      parsedFiles: [parsed("src/core/engine.ts", ["engine"])],
      metaFiles: { "README.md": "# Project", "package.json": "{}" },
    });

    const candidates = generateCandidates("What is the architecture of this project?", index);

    expect(candidates.slice(0, 2)).toEqual(["README.md", "package.json"]);
    expect(candidates.indexOf("README.md")).toBeLessThan(
      candidates.indexOf("src/core/engine.ts")
    );
  });

  it("matches plural path segments against singular question terms", () => {
    const index = makeIndex(["src/parsers.ts", "src/unrelated.ts"], {
      parsedFiles: [parsed("src/parsers.ts", ["parseFile"]), parsed("src/unrelated.ts", ["other"])],
    });

    const candidates = generateCandidates("How does the parser work?", index);

    expect(candidates.indexOf("src/parsers.ts")).toBeLessThan(
      candidates.indexOf("src/unrelated.ts")
    );
  });

  it("caps code candidates for history questions while keeping meta files", () => {
    const codePaths = Array.from({ length: 8 }, (_, index) => `src/file-${index}.ts`);
    const index = makeIndex([...codePaths, "CHANGELOG.md", "package.json"], {
      parsedFiles: [],
      metaFiles: { "CHANGELOG.md": "# Changes", "package.json": "{}" },
    });

    const candidates = generateCandidates("What changed recently in the commits?", index);
    const metaKeys = new Set(["CHANGELOG.md", "package.json"]);
    const codeCandidates = candidates.filter((path) => !metaKeys.has(path));

    expect(candidates).toEqual(expect.arrayContaining(["CHANGELOG.md", "package.json"]));
    expect(codeCandidates.length).toBeLessThanOrEqual(5);
  });

  it("keeps import adjacency isolated between repositories that share a commit label", () => {
    const first = makeIndex(["src/a.ts", "src/b.ts"], {
      parsedFiles: [
        { ...parsed("src/a.ts", ["alpha"]), imports: ["./b"] },
        parsed("src/b.ts", ["beta"]),
      ],
    });
    first.owner = "first";
    first.commitSha = "HEAD";

    const second = makeIndex(
      [
        "src/match-1.ts",
        "src/match-2.ts",
        "src/match-3.ts",
        "src/match-4.ts",
        "src/match-5.ts",
        "src/neighbour.ts",
      ],
      {
        parsedFiles: [
          { ...parsed("src/match-1.ts", ["matchOne"]), imports: ["./neighbour"] },
          parsed("src/match-2.ts", ["matchTwo"]),
          parsed("src/match-3.ts", ["matchThree"]),
          parsed("src/match-4.ts", ["matchFour"]),
          parsed("src/match-5.ts", ["matchFive"]),
          parsed("src/neighbour.ts", ["neighbourHelper"]),
        ],
      }
    );
    second.owner = "second";
    second.commitSha = "HEAD";

    generateCandidates("How does alpha work?", first);
    const candidates = generateCandidates("Show me the match files", second);

    expect(candidates).toContain("src/neighbour.ts");
  });
});
