import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { RepoIndex } from "../src/core/indexer/index-repo";

const mocks = vi.hoisted(() => ({
  getRepo: vi.fn(),
  resolveCanonicalRepo: vi.fn(),
  resolveCommitSha: vi.fn(),
  getOrBuildRepoIndex: vi.fn(),
  getReadyIndexVersion: vi.fn(),
  resolveActor: vi.fn(),
  reserveRepoQuota: vi.fn(),
  refundRepo: vi.fn(),
  getActorQuotaUsage: vi.fn(),
  getGitHubByokToken: vi.fn(),
  reserveGitHubOperation: vi.fn(),
  refundUnused: vi.fn(),
}));

vi.mock("../src/core/github/repo", () => ({
  getRepo: mocks.getRepo,
  resolveCanonicalRepo: mocks.resolveCanonicalRepo,
  resolveCommitSha: mocks.resolveCommitSha,
}));
vi.mock("../src/core/indexer/index-repo", () => ({
  getOrBuildRepoIndex: mocks.getOrBuildRepoIndex,
  getReadyIndexVersion: mocks.getReadyIndexVersion,
}));
vi.mock("../src/core/quota/actor", () => ({ resolveActor: mocks.resolveActor }));
vi.mock("../src/core/quota/quota", () => ({
  reserveRepoQuota: mocks.reserveRepoQuota,
  refundRepo: mocks.refundRepo,
  getActorQuotaUsage: mocks.getActorQuotaUsage,
}));
vi.mock("../src/core/github/byok", () => ({ getGitHubByokToken: mocks.getGitHubByokToken }));
vi.mock("../src/core/github/budget", () => ({
  GitHubBusyError: class GitHubBusyError extends Error {},
  GITHUB_OPERATION_ESTIMATES: { open: 3 },
  reserveGitHubOperation: mocks.reserveGitHubOperation,
}));

import { POST } from "../src/app/api/repos/[owner]/[repo]/open/route";
import { INDEX_VERSION } from "../src/core/indexer/version";

const quotaSnapshot = {
  repos: { used: 1, limit: 3, remaining: 2 },
  questions: { used: 0, limit: 10, remaining: 10 },
  aiExtras: { used: 0, limit: 3, remaining: 3 },
  digests: { used: 0, limit: 1, remaining: 1 },
  cacheBytes: { used: 0, limit: 1000, remaining: 1000 },
  resetAt: "2026-11-19T00:00:00.000Z",
};

function makeIndex(): RepoIndex {
  return {
    owner: "acme",
    repo: "project",
    commitSha: "abcdef123456",
    mode: "full",
    indexVersion: 5,
    tree: [{ path: "src/index.ts", blobSha: "b1", size: 10 }],
    parsedFiles: [],
    metaFiles: {},
    languages: { TypeScript: 10 },
    loc: null,
    totalLines: 2,
    dirCount: 1,
    sourceBytes: 10,
    structure: [],
    fileMap: new Map(),
    workspacePackages: {},
    stack: null,
    entryPoints: null,
    graph: null,
    stats: null,
    cpuMs: 1,
    createdAt: Date.now(),
  };
}

function request(owner = "acme", repo = "project"): NextRequest {
  return new NextRequest(`http://localhost:3000/api/repos/${owner}/${repo}/open`, {
    method: "POST",
  });
}

function parseEvents(body: string): Array<Record<string, unknown>> {
  return body
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getRepo.mockResolvedValue({
    owner: "acme",
    repo: "project",
    defaultBranch: "main",
    stars: 1,
    forks: 0,
    openIssuesCount: 0,
    description: "Project",
    language: "TypeScript",
    archived: false,
    isFork: false,
    sizeKb: 1,
    license: "MIT",
    topics: [],
    homepage: null,
    createdAt: "2024-01-01T00:00:00Z",
    pushedAt: null,
  });
  mocks.resolveCommitSha.mockResolvedValue("abcdef123456");
  mocks.getOrBuildRepoIndex.mockImplementation(
    async (
      _owner: string,
      _repo: string,
      _sha: string,
      _token: string | undefined,
      onProgress?: (stage: string, detail?: string) => void
    ) => {
      onProgress?.("fetching_tree", "Fetching recursive repository tree...");
      onProgress?.("building", "Parsed 12 source files...");
      onProgress?.("saving", "Saving index...");
      return makeIndex();
    }
  );
  mocks.resolveActor.mockResolvedValue({ id: "actor-1", ipHash: "ip-hash" });
  mocks.getReadyIndexVersion.mockResolvedValue(null);
  mocks.reserveRepoQuota.mockResolvedValue({ allowed: true, used: 1, limit: 3, charged: true });
  mocks.refundRepo.mockResolvedValue(undefined);
  mocks.getActorQuotaUsage.mockResolvedValue(quotaSnapshot);
  mocks.getGitHubByokToken.mockReturnValue(undefined);
  mocks.reserveGitHubOperation.mockResolvedValue({ refundUnused: mocks.refundUnused });
  mocks.resolveCanonicalRepo.mockImplementation(async (owner: string, repo: string) => ({
    owner,
    repo,
  }));
});

describe("POST /open", () => {
  it("streams progress stages and returns the refreshed quota for the usage meter", async () => {
    const response = await POST(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");

    const body = await response.text();
    const events = parseEvents(body);
    const stages = events
      .filter((event) => event.type === "status")
      .map((event) => event.stage);
    expect(stages).toEqual(expect.arrayContaining(["resolving", "fetching_tree", "parsing", "saving"]));

    const ready = events.find((event) => event.type === "ready");
    expect(ready).toBeDefined();
    expect(ready).toMatchObject({
      type: "ready",
      commitSha: "abcdef123456",
      defaultBranch: "main",
      quota: { repos: { used: 1, limit: 3 } },
    });

    expect(mocks.getOrBuildRepoIndex).toHaveBeenCalledWith(
      "acme",
      "project",
      "abcdef123456",
      undefined,
      expect.any(Function)
    );
  });

  it("forwards a visitor GitHub token to every GitHub call", async () => {
    mocks.getGitHubByokToken.mockReturnValue("ghp_visitor");
    const response = await POST(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });
    await response.text();

    expect(mocks.getOrBuildRepoIndex).toHaveBeenCalledWith(
      "acme",
      "project",
      "abcdef123456",
      "ghp_visitor",
      expect.any(Function)
    );
    expect(mocks.getRepo).toHaveBeenCalledWith("acme", "project", "ghp_visitor");
    expect(mocks.resolveCommitSha).toHaveBeenCalledWith(
      "acme",
      "project",
      "main",
      "ghp_visitor"
    );
  });

  it("opens the canonical repository when the slug is a GitHub alias", async () => {
    mocks.resolveCanonicalRepo.mockResolvedValue({ owner: "facebook", repo: "react" });
    const response = await POST(request("react", "react"), {
      params: Promise.resolve({ owner: "react", repo: "react" }),
    });
    const events = parseEvents(await response.text());

    expect(mocks.resolveCanonicalRepo).toHaveBeenCalledWith("react", "react", undefined);
    expect(mocks.getRepo).toHaveBeenCalledWith("facebook", "react", undefined);
    expect(mocks.reserveRepoQuota).toHaveBeenCalledWith(
      "actor-1",
      "ip-hash",
      "facebook/react"
    );
    expect(events.find((event) => event.type === "ready")).toBeDefined();
  });

  it("refunds the reserved repository slot when indexing fails", async () => {
    mocks.getOrBuildRepoIndex.mockRejectedValue(new Error("INDEX_FAILED: parser crashed"));
    const response = await POST(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });
    const events = parseEvents(await response.text());
    expect(events.find((event) => event.type === "error")).toMatchObject({
      type: "error",
      error: { code: "INDEX_FAILED" },
    });
    expect(mocks.refundRepo).toHaveBeenCalledWith("actor-1", "ip-hash", "acme/project");
  });
});

describe("POST /open curated repositories", () => {
  function curatedParams(owner: string, repo: string) {
    return { params: Promise.resolve({ owner, repo }) };
  }

  it("does not reserve a repository slot when the current head commit is already indexed", async () => {
    mocks.getReadyIndexVersion.mockResolvedValue(INDEX_VERSION);
    const response = await POST(request("colinhacks", "zod"), curatedParams("colinhacks", "zod"));
    const events = parseEvents(await response.text());

    expect(events.find((event) => event.type === "ready")).toBeDefined();
    expect(mocks.getReadyIndexVersion).toHaveBeenCalledWith(
      "colinhacks",
      "zod",
      "abcdef123456"
    );
    expect(mocks.reserveRepoQuota).not.toHaveBeenCalled();
    expect(mocks.getOrBuildRepoIndex).toHaveBeenCalledWith(
      "colinhacks",
      "zod",
      "abcdef123456",
      undefined,
      expect.any(Function)
    );
  });

  it("charges a cold curated repository normally", async () => {
    mocks.getReadyIndexVersion.mockResolvedValue(null);
    const response = await POST(request("colinhacks", "zod"), curatedParams("colinhacks", "zod"));
    const events = parseEvents(await response.text());

    expect(events.find((event) => event.type === "ready")).toBeDefined();
    expect(mocks.reserveRepoQuota).toHaveBeenCalledWith("actor-1", "ip-hash", "colinhacks/zod");
  });

  it("charges a curated repository whose index was built by an older indexer version", async () => {
    mocks.getReadyIndexVersion.mockResolvedValue(INDEX_VERSION - 1);
    const response = await POST(request("colinhacks", "zod"), curatedParams("colinhacks", "zod"));
    const events = parseEvents(await response.text());

    expect(events.find((event) => event.type === "ready")).toBeDefined();
    expect(mocks.reserveRepoQuota).toHaveBeenCalledWith("actor-1", "ip-hash", "colinhacks/zod");
  });
});
