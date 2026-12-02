import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { RepoIndex } from "../src/core/indexer/index-repo";

const mocks = vi.hoisted(() => ({
  getLatestReadyIndexRef: vi.fn(),
  getReadyIndexVersion: vi.fn(),
  getOrBuildRepoIndex: vi.fn(),
  getGitHubByokToken: vi.fn(),
  detectLanguageName: vi.fn(),
  resolveActor: vi.fn(),
  checkBurstLimit: vi.fn(),
}));

vi.mock("../src/core/indexer/index-repo", () => ({
  getLatestReadyIndexRef: mocks.getLatestReadyIndexRef,
  getReadyIndexVersion: mocks.getReadyIndexVersion,
  getOrBuildRepoIndex: mocks.getOrBuildRepoIndex,
}));
vi.mock("../src/core/indexer/languages", () => ({
  detectLanguageName: mocks.detectLanguageName,
}));
vi.mock("../src/core/github/byok", () => ({
  getGitHubByokToken: mocks.getGitHubByokToken,
}));
vi.mock("../src/core/quota/actor", () => ({ resolveActor: mocks.resolveActor }));
vi.mock("../src/core/quota/burst", () => ({ checkBurstLimit: mocks.checkBurstLimit }));

import { GET } from "../src/app/api/repos/[owner]/[repo]/search-index/route";

function makeIndex(): RepoIndex {
  const parsed = {
    path: "src/index.ts",
    language: "TypeScript",
    symbols: [
      { name: "main", kind: "function" as const, startLine: 1, endLine: 5, exported: true },
      { name: "helper", kind: "function" as const, startLine: 8, endLine: 12, exported: false },
    ],
    imports: [],
    lineCount: 12,
  };

  return {
    owner: "acme",
    repo: "project",
    commitSha: "abcdef123456",
    mode: "full",
    indexVersion: 7,
    tree: [
      { path: "src/index.ts", blobSha: "b1", size: 120 },
      { path: "README.md", blobSha: "b2", size: 40 },
    ],
    parsedFiles: [parsed],
    metaFiles: { "README.md": "# Project" },
    languages: { TypeScript: 120 },
    loc: null,
    totalLines: 12,
    dirCount: 1,
    sourceBytes: 160,
    structure: [],
    fileMap: new Map([[parsed.path, parsed]]),
    workspacePackages: {},
    stack: null,
    entryPoints: null,
    graph: null,
    stats: null,
    cpuMs: 1,
    createdAt: Date.now(),
  };
}

function request(query = ""): NextRequest {
  return new NextRequest(`http://localhost:3000/api/repos/acme/project/search-index${query}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getLatestReadyIndexRef.mockResolvedValue({
    commitSha: "abcdef123456",
    indexVersion: 7,
  });
  mocks.getReadyIndexVersion.mockResolvedValue(7);
  mocks.getOrBuildRepoIndex.mockResolvedValue(makeIndex());
  mocks.getGitHubByokToken.mockReturnValue(null);
  mocks.detectLanguageName.mockReturnValue("Markdown");
  mocks.resolveActor.mockResolvedValue({ id: "actor-1", ipHash: "ip-hash" });
  mocks.checkBurstLimit.mockResolvedValue({ allowed: true, remaining: 59, resetSec: 42 });
});

describe("search-index route", () => {
  it("returns files and symbols for the latest ready commit", async () => {
    const response = await GET(request(), { params: Promise.resolve({ owner: "acme", repo: "project" }) });
    const payload = (await response.json()) as {
      files: { path: string; lang: string | null }[];
      symbols: { name: string; fileIndex: number; exported: boolean }[];
      mode: string;
      truncated: boolean;
    };

    expect(response.status).toBe(200);
    expect(payload.files).toHaveLength(2);
    expect(payload.files[0]).toMatchObject({ path: "src/index.ts", lang: "TypeScript" });
    expect(payload.files[1]).toMatchObject({ path: "README.md", lang: "Markdown" });
    expect(payload.symbols).toHaveLength(2);
    expect(payload.symbols[0]).toMatchObject({
      name: "main",
      fileIndex: 0,
      exported: true,
    });
    expect(payload.symbols[1]).toMatchObject({ name: "helper", exported: false });
    expect(payload.truncated).toBe(false);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Replore-Commit")).toBe("abcdef123456");
  });

  it("caches immutable payloads when a commit SHA is supplied", async () => {
    const response = await GET(request("?sha=abcdef123456"), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600, immutable");
    expect(mocks.getReadyIndexVersion).toHaveBeenCalledWith("acme", "project", "abcdef123456");
    expect(mocks.getLatestReadyIndexRef).not.toHaveBeenCalled();
  });

  it("rejects malformed SHAs", async () => {
    const response = await GET(request("?sha=not-a-sha"), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });

    expect(response.status).toBe(400);
    expect(mocks.getOrBuildRepoIndex).not.toHaveBeenCalled();
  });

  it("asks the client to open the repository when no index exists", async () => {
    mocks.getLatestReadyIndexRef.mockResolvedValue(null);

    const response = await GET(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });
    const payload = (await response.json()) as { error: { code: string } };

    expect(response.status).toBe(409);
    expect(payload.error.code).toBe("INDEX_REQUIRED");
  });
});

describe("search-index burst limiter", () => {
  it("returns 429 before reading the index when the visitor exceeds 60/min", async () => {
    mocks.checkBurstLimit.mockResolvedValue({ allowed: false, remaining: 0, resetSec: 17 });

    const response = await GET(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("17");
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe("BURST_LIMIT_EXCEEDED");
    expect(mocks.checkBurstLimit).toHaveBeenCalledWith("actor-1", "search-index", 60);
    expect(mocks.getOrBuildRepoIndex).not.toHaveBeenCalled();
  });
});
