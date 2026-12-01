import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getLatestReadyIndexRef: vi.fn(),
  getReadyIndexVersion: vi.fn(),
  getOrBuildRepoIndex: vi.fn(),
  getGitHubByokToken: vi.fn(),
  getRepo: vi.fn(),
  getRepoLanguages: vi.fn(),
  resolveCommitSha: vi.fn(),
  reserveGitHubOperation: vi.fn(),
  refundUnused: vi.fn(),
  readOverviewAiCache: vi.fn(),
  resolveActor: vi.fn(),
  checkBurstLimit: vi.fn(),
}));

vi.mock("../src/core/indexer/index-repo", () => ({
  INDEX_VERSION: 5,
  getLatestReadyIndexRef: mocks.getLatestReadyIndexRef,
  getReadyIndexVersion: mocks.getReadyIndexVersion,
  getOrBuildRepoIndex: mocks.getOrBuildRepoIndex,
}));
vi.mock("../src/core/github/byok", () => ({ getGitHubByokToken: mocks.getGitHubByokToken }));
vi.mock("../src/core/github/repo", () => ({
  getRepo: mocks.getRepo,
  getRepoLanguages: mocks.getRepoLanguages,
  resolveCommitSha: mocks.resolveCommitSha,
}));
vi.mock("../src/core/github/budget", () => ({
  GitHubBusyError: class GitHubBusyError extends Error {},
  GITHUB_OPERATION_ESTIMATES: { open: 3, analysis: 4 },
  reserveGitHubOperation: mocks.reserveGitHubOperation,
}));
vi.mock("../src/core/analysis/overview-ai", () => ({
  readOverviewAiCache: mocks.readOverviewAiCache,
}));
vi.mock("../src/core/quota/actor", () => ({ resolveActor: mocks.resolveActor }));
vi.mock("../src/core/quota/burst", () => ({ checkBurstLimit: mocks.checkBurstLimit }));

import { GET as searchIndex } from "../src/app/api/repos/[owner]/[repo]/search-index/route";
import { GET as tree } from "../src/app/api/repos/[owner]/[repo]/tree/route";
import { GET as graph } from "../src/app/api/repos/[owner]/[repo]/graph/route";
import { GET as overview } from "../src/app/api/repos/[owner]/[repo]/overview/route";

const params = { params: Promise.resolve({ owner: "acme", repo: "project" }) };

function getRequest(path: string): NextRequest {
  return new NextRequest(`http://localhost:3000/api/repos/acme/project/${path}`);
}

async function expectTooLarge(response: Response) {
  expect(response.status).toBe(422);
  const body = (await response.json()) as { error: { code: string; message: string } };
  expect(body.error.code).toBe("REPO_TOO_LARGE");
  expect(body.error.message).toContain("too large");
  expect(body.error.message).toContain("smaller repository");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getLatestReadyIndexRef.mockResolvedValue({ commitSha: "abcdef123456" });
  mocks.getReadyIndexVersion.mockResolvedValue(5);
  mocks.getOrBuildRepoIndex.mockRejectedValue(new Error("REPO_TOO_LARGE: archive too big"));
  mocks.getGitHubByokToken.mockReturnValue(undefined);
  mocks.getRepo.mockResolvedValue({
    owner: "acme",
    repo: "project",
    defaultBranch: "main",
    stars: 0,
    forks: 0,
    openIssuesCount: 0,
    description: null,
    language: null,
    archived: false,
    isFork: false,
    sizeKb: 1,
    license: null,
    topics: [],
    homepage: null,
    createdAt: "2024-01-01T00:00:00Z",
    pushedAt: null,
  });
  mocks.getRepoLanguages.mockResolvedValue(null);
  mocks.resolveCommitSha.mockResolvedValue("abcdef123456");
  mocks.reserveGitHubOperation.mockResolvedValue({ refundUnused: mocks.refundUnused });
  mocks.readOverviewAiCache.mockResolvedValue(null);
  mocks.resolveActor.mockResolvedValue({ id: "actor-1", ipHash: "ip-hash" });
  mocks.checkBurstLimit.mockResolvedValue({ allowed: true, remaining: 59, resetSec: 60 });
});

describe("REPO_TOO_LARGE is a typed 422 on every index-backed route", () => {
  it("search-index", async () => {
    await expectTooLarge(await searchIndex(getRequest("search-index"), params));
  });

  it("tree", async () => {
    await expectTooLarge(await tree(getRequest("tree"), params));
  });

  it("graph", async () => {
    await expectTooLarge(await graph(getRequest("graph"), params));
  });

  it("overview", async () => {
    await expectTooLarge(await overview(getRequest("overview"), params));
  });
});

describe("decideTreeMode behavior", () => {
  it("returns facts_only when truncated is true", async () => {
    const { decideTreeMode } = await import("../src/core/indexer/tree-mode");
    const result = decideTreeMode(1000, true, 60000);
    expect(result.kind).toBe("facts_only");
    expect(result.lightMode).toBe(true);
  });

  it("returns too_large when pathCount exceeds maxPaths", async () => {
    const { decideTreeMode } = await import("../src/core/indexer/tree-mode");
    const result = decideTreeMode(65000, false, 60000);
    expect(result.kind).toBe("too_large");
    expect(result.lightMode).toBe(false);
  });

  it("returns light mode for 20000-60000 paths", async () => {
    const { decideTreeMode } = await import("../src/core/indexer/tree-mode");
    const result = decideTreeMode(30000, false, 60000);
    expect(result.kind).toBe("light");
    expect(result.lightMode).toBe(true);
  });
});

describe("environment validation", () => {
  it("warns when MAX_TREE_PATHS is below 60000", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { envSchema } = await import("../src/core/config/env");
    const res = envSchema.safeParse({ MAX_TREE_PATHS: "20000" });
    expect(res.success).toBe(true);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("MAX_TREE_PATHS overrides the default; large repositories will be rejected")
    );
    warnSpy.mockRestore();
  });

  it("rejects trailing garbage clearly with 'must be a number'", async () => {
    const { envSchema } = await import("../src/core/config/env");
    const res = envSchema.safeParse({ CACHE_GLOBAL_MAX_MB: "300MB" });
    expect(res.success).toBe(false);
    if (!res.success) {
      const issue = res.error.issues.find((i) => i.path[0] === "CACHE_GLOBAL_MAX_MB");
      expect(issue).toBeDefined();
      expect(issue?.message).toBe("must be a number");
    }
  });
});
