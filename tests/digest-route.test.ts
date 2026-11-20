import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { RepoIndex } from "../src/core/indexer/index-repo";
import type { DigestPlan } from "../src/core/digest/select-files";

const mocks = vi.hoisted(() => ({
  resolveActor: vi.fn(),
  checkBurstLimit: vi.fn(),
  getActorQuotaUsage: vi.fn(),
  reserveDigestQuota: vi.fn(),
  refundCounter: vi.fn(),
  getLatestReadyIndexRef: vi.fn(),
  getReadyIndexVersion: vi.fn(),
  getOrBuildRepoIndex: vi.fn(),
  streamRepoTarball: vi.fn(),
  getGitHubByokToken: vi.fn(),
  planDigestFromIndex: vi.fn(),
  redisGet: vi.fn(),
  redisIncrby: vi.fn(),
}));

vi.mock("../src/core/quota/actor", () => ({ resolveActor: mocks.resolveActor }));
vi.mock("../src/core/quota/burst", () => ({ checkBurstLimit: mocks.checkBurstLimit }));
vi.mock("../src/core/quota/quota", () => ({
  getActorQuotaUsage: mocks.getActorQuotaUsage,
  reserveDigestQuota: mocks.reserveDigestQuota,
  refundCounter: mocks.refundCounter,
}));
vi.mock("../src/core/indexer/index-repo", () => ({
  INDEX_VERSION: 5,
  getLatestReadyIndexRef: mocks.getLatestReadyIndexRef,
  getReadyIndexVersion: mocks.getReadyIndexVersion,
  getOrBuildRepoIndex: mocks.getOrBuildRepoIndex,
}));
vi.mock("../src/core/github/archive", () => ({ streamRepoTarball: mocks.streamRepoTarball }));
vi.mock("../src/core/github/byok", () => ({ getGitHubByokToken: mocks.getGitHubByokToken }));
vi.mock("../src/core/digest/generate", () => ({
  planDigestFromIndex: mocks.planDigestFromIndex,
}));
vi.mock("../src/core/redis/client", () => ({
  redis: { get: mocks.redisGet, incrby: mocks.redisIncrby },
}));

import { POST } from "../src/app/api/repos/[owner]/[repo]/digest/route";

const quotaSnapshot = {
  repos: { used: 1, limit: 3, remaining: 2 },
  questions: { used: 0, limit: 15, remaining: 15 },
  aiExtras: { used: 0, limit: 6, remaining: 6 },
  digests: { used: 1, limit: 10, remaining: 9 },
  cacheBytes: { used: 0, limit: 1000, remaining: 1000 },
  resetAt: "2026-11-20T00:00:00.000Z",
};

function makeIndex(): RepoIndex {
  return {
    owner: "acme",
    repo: "project",
    commitSha: "abcdef123456",
    mode: "full",
    indexVersion: 5,
    tree: [
      { path: "README.md", blobSha: "b1", size: 20 },
      { path: "src/index.ts", blobSha: "b2", size: 30 },
    ],
    parsedFiles: [],
    metaFiles: { "README.md": "# Project" },
    languages: { TypeScript: 50 },
    loc: null,
    totalLines: 2,
    dirCount: 1,
    sourceBytes: 50,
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

function makePlan(overrides: Partial<DigestPlan> = {}): DigestPlan {
  return {
    mode: "full",
    files: [{ path: "README.md", size: 20, why: ["readme"], required: true }],
    omitted: [],
    omittedCount: 0,
    totalCandidates: 1,
    treePaths: ["README.md"],
    treeText: "└── README.md",
    treeDepth: 4,
    warnings: [],
    ...overrides,
  };
}

function request(body: unknown = { mode: "full" }): NextRequest {
  return new NextRequest("http://localhost:3000/api/repos/acme/project/digest", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const params = { params: Promise.resolve({ owner: "acme", repo: "project" }) };

async function call(body: unknown = { mode: "full" }) {
  return POST(request(body), params);
}

async function errorBody(response: Response): Promise<{ error: { code: string; message: string } }> {
  return (await response.json()) as { error: { code: string; message: string } };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveActor.mockResolvedValue({ id: "actor-1", ipHash: "ip-hash" });
  mocks.checkBurstLimit.mockResolvedValue({ allowed: true, remaining: 29, resetSec: 30 });
  mocks.getActorQuotaUsage.mockResolvedValue(quotaSnapshot);
  mocks.reserveDigestQuota.mockResolvedValue({
    allowed: true,
    used: 1,
    limit: 10,
    charged: true,
  });
  mocks.refundCounter.mockResolvedValue(undefined);
  mocks.getLatestReadyIndexRef.mockResolvedValue({ commitSha: "abcdef123456" });
  mocks.getReadyIndexVersion.mockResolvedValue(5);
  mocks.getOrBuildRepoIndex.mockResolvedValue(makeIndex());
  mocks.getGitHubByokToken.mockReturnValue(undefined);
  mocks.planDigestFromIndex.mockReturnValue(makePlan());
  mocks.streamRepoTarball.mockImplementation(
    async (
      _owner: string,
      _repo: string,
      _sha: string,
      _token: string | undefined,
      onFile?: (file: { path: string; size: number; content: string; isMeta: boolean }) => void
    ) => {
      onFile?.({ path: "README.md", size: 20, content: "# Project", isMeta: true });
      return { totalFiles: 2, totalBytes: 50 };
    }
  );
  mocks.redisGet.mockResolvedValue(0);
  mocks.redisIncrby.mockResolvedValue(1);
});

describe("POST /digest", () => {
  it("requires a ready index", async () => {
    mocks.getLatestReadyIndexRef.mockResolvedValue(null);
    const response = await call();
    expect(response.status).toBe(409);
    const body = await errorBody(response);
    expect(body.error.code).toBe("INDEX_REQUIRED");
  });

  it("requires the current index version", async () => {
    mocks.getReadyIndexVersion.mockResolvedValue(4);
    const response = await call();
    expect(response.status).toBe(409);
    expect((await errorBody(response)).error.code).toBe("INDEX_REQUIRED");
  });

  it("rejects invalid options", async () => {
    const response = await call({ mode: "budget" });
    expect(response.status).toBe(400);
    expect((await errorBody(response)).error.code).toBe("INVALID_INPUT");
    expect(mocks.reserveDigestQuota).not.toHaveBeenCalled();
  });

  it("enforces the burst limiter before charging", async () => {
    mocks.checkBurstLimit.mockResolvedValue({ allowed: false, remaining: 0, resetSec: 12 });
    const response = await call();
    expect(response.status).toBe(429);
    expect((await errorBody(response)).error.code).toBe("BURST_LIMIT_EXCEEDED");
    expect(mocks.reserveDigestQuota).not.toHaveBeenCalled();
  });

  it("returns a typed quota error for the exhausted scope", async () => {
    mocks.reserveDigestQuota.mockResolvedValue({
      allowed: false,
      used: 30,
      limit: 30,
      charged: false,
      scope: "network",
    });
    const response = await call();
    expect(response.status).toBe(429);
    const body = (await response.json()) as {
      error: { code: string; scope?: string; message: string };
    };
    expect(body.error.code).toBe("QUOTA_DIGESTS_EXHAUSTED");
    expect(body.error.scope).toBe("network");
    expect(body.error.message).toContain("per browser and per network");
  });

  it("refuses work and refunds when the CPU budget is nearly exhausted", async () => {
    mocks.redisGet.mockResolvedValue(Number.MAX_SAFE_INTEGER);
    const response = await call();
    expect(response.status).toBe(503);
    expect((await errorBody(response)).error.code).toBe("GLOBAL_CPU_BUSY");
    expect(mocks.refundCounter).toHaveBeenCalledWith("actor-1", "digests", 1, "ip-hash");
  });

  it("refuses digests above the size limit and refunds", async () => {
    mocks.planDigestFromIndex.mockReturnValue(
      makePlan({ files: [{ path: "huge.ts", size: 3 * 1024 * 1024, why: [], required: false }] })
    );
    const response = await call();
    expect(response.status).toBe(413);
    expect((await errorBody(response)).error.code).toBe("DIGEST_TOO_LARGE");
    expect(mocks.refundCounter).toHaveBeenCalledWith("actor-1", "digests", 1, "ip-hash");
  });

  it("renders a digest and reports the remaining allowance", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      meta: { includedCount: number; estimatedTokens: number; quota: { used: number; limit: number } };
      files: Array<{ path: string; tokens: number; why: string[] }>;
      text: string;
    };
    expect(body.text).toContain("Repository: acme/project");
    expect(body.text).toContain("README.md");
    expect(body.text).toContain("# Project");
    expect(body.files[0]).toMatchObject({ path: "README.md", why: ["readme"] });
    expect(body.meta.includedCount).toBe(1);
    expect(body.meta.quota).toEqual({ used: 1, limit: 10 });
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(mocks.redisIncrby).toHaveBeenCalled();
  });

  it("refunds and maps REPO_TOO_LARGE to 422", async () => {
    mocks.getOrBuildRepoIndex.mockRejectedValue(new Error("REPO_TOO_LARGE: 400000 files"));
    const response = await call();
    expect(response.status).toBe(422);
    const body = await errorBody(response);
    expect(body.error.code).toBe("REPO_TOO_LARGE");
    expect(body.error.message).toContain("too large");
    expect(mocks.refundCounter).toHaveBeenCalledWith("actor-1", "digests", 1, "ip-hash");
  });

  it("refunds on archive failures", async () => {
    mocks.streamRepoTarball.mockRejectedValue(new Error("ARCHIVE_TOO_LARGE"));
    const response = await call();
    expect(response.status).toBe(413);
    expect((await errorBody(response)).error.code).toBe("DIGEST_TOO_LARGE");
    expect(mocks.refundCounter).toHaveBeenCalled();
  });
});
