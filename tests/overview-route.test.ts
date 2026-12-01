import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { RepoIndex } from "../src/core/indexer/index-repo";

const mocks = vi.hoisted(() => ({
  getLatestReadyIndexRef: vi.fn(),
  getReadyIndexVersion: vi.fn(),
  getOrBuildRepoIndex: vi.fn(),
  readOverviewAiCache: vi.fn(),
  getRepo: vi.fn(),
  getRepoLanguages: vi.fn(),
  reserveGitHubOperation: vi.fn(),
  generateJson: vi.fn(),
}));

vi.mock("../src/core/indexer/index-repo", () => ({
  INDEX_VERSION: 5,
  getLatestReadyIndexRef: mocks.getLatestReadyIndexRef,
  getReadyIndexVersion: mocks.getReadyIndexVersion,
  getOrBuildRepoIndex: mocks.getOrBuildRepoIndex,
}));
vi.mock("../src/core/analysis/overview-ai", () => ({
  readOverviewAiCache: mocks.readOverviewAiCache,
}));
vi.mock("../src/core/github/repo", () => ({
  getRepo: mocks.getRepo,
  getRepoLanguages: mocks.getRepoLanguages,
}));
vi.mock("../src/core/github/budget", () => ({
  GITHUB_OPERATION_ESTIMATES: { analysis: 4 },
  reserveGitHubOperation: mocks.reserveGitHubOperation,
}));
vi.mock("../src/core/llm/router", () => ({
  llmRouter: { generateJson: mocks.generateJson },
}));

import { GET } from "../src/app/api/repos/[owner]/[repo]/overview/route";

function makeIndex(commitSha = "abcdef123456"): RepoIndex {
  return {
    owner: "acme",
    repo: "project",
    commitSha,
    mode: "full",
    indexVersion: 5,
    tree: [
      { path: "README.md", blobSha: "b1", size: 100 },
      { path: "src/index.ts", blobSha: "b2", size: 200 },
      { path: "src/core/parser.ts", blobSha: "b3", size: 300 },
    ],
    parsedFiles: [],
    metaFiles: { "README.md": "# Project", "package.json": "{}" },
    languages: { TypeScript: 500, Markdown: 100 },
    loc: { TypeScript: 42, Markdown: 5 },
    totalLines: 47,
    dirCount: 2,
    sourceBytes: 600,
    structure: [
      { directory: "src", fileCount: 2, moduleCount: 1, dominantLanguage: "TypeScript" },
    ],
    fileMap: new Map(),
    workspacePackages: { "@acme/core": "packages/core" },
    stack: [{ label: "TypeScript", category: "language/runtime", evidence: "package.json" }],
    entryPoints: {
      entries: [],
      startReading: [{ path: "README.md", kind: "readme", reason: "Read the README first" }],
      howToRun: {
        sections: [
          {
            title: "Install",
            items: [
              {
                command: "pnpm install",
                source: { path: "README.md", hint: "Install" },
                kind: "verbatim",
              },
            ],
          },
        ],
        notes: [],
      },
    },
    graph: null,
    stats: {
      largestFiles: [{ path: "src/core/parser.ts", size: 300 }],
      mostImported: [{ path: "src/core/parser.ts", inDegree: 2 }],
      externalTop: [{ name: "zod", importingFiles: 1 }],
    },
    cpuMs: 10,
    createdAt: Date.now(),
  };
}

const metadata = {
  owner: "acme",
  repo: "project",
  defaultBranch: "main",
  stars: 42,
  forks: 7,
  openIssuesCount: 0,
  description: "A project",
  language: "TypeScript",
  archived: false,
  isFork: false,
  sizeKb: 128,
  license: "MIT",
  topics: ["typescript"],
  homepage: null,
  createdAt: "2024-01-01T00:00:00Z",
  pushedAt: "2026-11-10T00:00:00Z",
};

function request(sha = "abcdef123456"): NextRequest {
  return new NextRequest(
    `http://localhost:3000/api/repos/acme/project/overview?sha=${sha}`
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getLatestReadyIndexRef.mockResolvedValue({ commitSha: "abcdef123456", indexVersion: 5 });
  mocks.getReadyIndexVersion.mockResolvedValue(5);
  mocks.getOrBuildRepoIndex.mockResolvedValue(makeIndex());
  mocks.readOverviewAiCache.mockResolvedValue(null);
  mocks.getRepo.mockResolvedValue(metadata);
  mocks.getRepoLanguages.mockResolvedValue({ TypeScript: 500, Markdown: 100 });
  mocks.reserveGitHubOperation.mockResolvedValue({ refundUnused: vi.fn() });
});

describe("GET /overview", () => {
  it("returns deterministic facts without calling an LLM", async () => {
    const response = await GET(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.owner).toBe("acme");
    expect(body.repo).toBe("project");
    expect(body.commitSha).toBe("abcdef123456");
    expect(body.stats).toMatchObject({
      fileCount: 3,
      dirCount: 2,
      totalLines: 47,
      sourceBytes: 600,
    });
    expect(body.languages.map((language: { name: string }) => language.name)).toEqual([
      "TypeScript",
      "Markdown",
    ]);
    expect(body.languages.reduce((sum: number, language: { percentage: number }) => sum + language.percentage, 0)).toBe(100);
    expect(body.ai).toBeNull();
    expect(body.startReading[0].path).toBe("README.md");
    expect(mocks.generateJson).not.toHaveBeenCalled();
  });

  it("accepts the latest ready index when no sha is supplied", async () => {
    const response = await GET(
      new NextRequest("http://localhost:3000/api/repos/acme/project/overview"),
      { params: Promise.resolve({ owner: "acme", repo: "project" }) }
    );
    expect(response.status).toBe(200);
    expect(mocks.getOrBuildRepoIndex).toHaveBeenCalledWith(
      "acme",
      "project",
      "abcdef123456",
      undefined
    );
  });

  it("forwards a visitor GitHub token when the index is rebuilt", async () => {
    const response = await GET(
      new NextRequest("http://localhost:3000/api/repos/acme/project/overview", {
        headers: { "x-replore-github-token": "ghp_visitor" },
      }),
      { params: Promise.resolve({ owner: "acme", repo: "project" }) }
    );
    expect(response.status).toBe(200);
    expect(mocks.getOrBuildRepoIndex).toHaveBeenCalledWith(
      "acme",
      "project",
      "abcdef123456",
      "ghp_visitor"
    );
  });

  it("returns INDEX_REQUIRED when the repository has never been opened", async () => {
    mocks.getLatestReadyIndexRef.mockResolvedValue(null);
    const response = await GET(
      new NextRequest("http://localhost:3000/api/repos/acme/project/overview"),
      { params: Promise.resolve({ owner: "acme", repo: "project" }) }
    );
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error.code).toBe("INDEX_REQUIRED");
  });
});
