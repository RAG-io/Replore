import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  resolveActor: vi.fn(),
  checkBurstLimit: vi.fn(),
  getRepo: vi.fn(),
  resolveCommitSha: vi.fn(),
  getOrBuildRepoIndex: vi.fn(),
  getGitHubByokToken: vi.fn(),
  reserveGitHubOperation: vi.fn(),
  refundUnused: vi.fn(),
}));

vi.mock("../src/core/quota/actor", () => ({ resolveActor: mocks.resolveActor }));
vi.mock("../src/core/quota/burst", () => ({ checkBurstLimit: mocks.checkBurstLimit }));
vi.mock("../src/core/github/repo", () => ({
  getRepo: mocks.getRepo,
  resolveCommitSha: mocks.resolveCommitSha,
}));
vi.mock("../src/core/indexer/index-repo", () => ({
  getOrBuildRepoIndex: mocks.getOrBuildRepoIndex,
}));
vi.mock("../src/core/github/byok", () => ({ getGitHubByokToken: mocks.getGitHubByokToken }));
vi.mock("../src/core/github/budget", () => ({
  GitHubBusyError: class GitHubBusyError extends Error {},
  GITHUB_OPERATION_ESTIMATES: { open: 3 },
  reserveGitHubOperation: mocks.reserveGitHubOperation,
}));

import { GET as tree } from "../src/app/api/repos/[owner]/[repo]/tree/route";

const params = { params: Promise.resolve({ owner: "acme", repo: "project" }) };

function request(): NextRequest {
  return new NextRequest("http://localhost:3000/api/repos/acme/project/tree");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveActor.mockResolvedValue({ id: "actor-1", ipHash: "ip-hash" });
  mocks.checkBurstLimit.mockResolvedValue({ allowed: true, remaining: 59, resetSec: 42 });
  mocks.getGitHubByokToken.mockReturnValue(undefined);
  mocks.getRepo.mockResolvedValue({ defaultBranch: "main" });
  mocks.resolveCommitSha.mockResolvedValue("abcdef123456");
  mocks.getOrBuildRepoIndex.mockResolvedValue({ tree: [{ path: "src/app.ts", size: 10 }] });
  mocks.reserveGitHubOperation.mockResolvedValue({ refundUnused: mocks.refundUnused });
});

describe("tree burst limiter", () => {
  it("throttles a visitor with 429 before any GitHub work", async () => {
    mocks.checkBurstLimit.mockResolvedValue({ allowed: false, remaining: 0, resetSec: 42 });

    const response = await tree(request(), params);

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("42");
    const body = (await response.json()) as { error: { code: string; retryAfterSec: number } };
    expect(body.error.code).toBe("BURST_LIMIT_EXCEEDED");
    expect(body.error.retryAfterSec).toBe(42);
    expect(mocks.getRepo).not.toHaveBeenCalled();
    expect(mocks.reserveGitHubOperation).not.toHaveBeenCalled();
  });

  it("serves the tree under the shared 60/min bucket", async () => {
    const response = await tree(request(), params);

    expect(response.status).toBe(200);
    expect(mocks.checkBurstLimit).toHaveBeenCalledWith("actor-1", "tree", 60);
    expect(mocks.refundUnused).toHaveBeenCalledWith(3);
  });
});
