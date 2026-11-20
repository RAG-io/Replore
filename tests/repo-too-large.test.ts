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
