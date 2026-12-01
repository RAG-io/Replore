import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { RepoIndex } from "../src/core/indexer/index-repo";

const mocks = vi.hoisted(() => ({
  resolveActor: vi.fn(),
  getActorQuotaUsage: vi.fn(),
  reserveAiExtraQuota: vi.fn(),
  refundCounter: vi.fn(),
  getGeminiByokKey: vi.fn(),
  getGitHubByokToken: vi.fn(),
  getLatestReadyIndexRef: vi.fn(),
  getReadyIndexVersion: vi.fn(),
  getOrBuildRepoIndex: vi.fn(),
  readOverviewAiCache: vi.fn(),
  generateOverviewAiUncached: vi.fn(),
}));

vi.mock("../src/core/quota/actor", () => ({ resolveActor: mocks.resolveActor }));
vi.mock("../src/core/quota/quota", () => ({
  getActorQuotaUsage: mocks.getActorQuotaUsage,
  reserveAiExtraQuota: mocks.reserveAiExtraQuota,
  refundCounter: mocks.refundCounter,
}));
vi.mock("../src/core/github/byok", () => ({
  getGeminiByokKey: mocks.getGeminiByokKey,
  getGitHubByokToken: mocks.getGitHubByokToken,
}));
vi.mock("../src/core/indexer/index-repo", () => ({
  INDEX_VERSION: 5,
  getLatestReadyIndexRef: mocks.getLatestReadyIndexRef,
  getReadyIndexVersion: mocks.getReadyIndexVersion,
  getOrBuildRepoIndex: mocks.getOrBuildRepoIndex,
}));
vi.mock("../src/core/analysis/overview-ai", () => ({
  readOverviewAiCache: mocks.readOverviewAiCache,
  generateOverviewAiUncached: mocks.generateOverviewAiUncached,
}));

import { POST } from "../src/app/api/repos/[owner]/[repo]/overview/ai/route";

const quotaSnapshot = {
  repos: { used: 1, limit: 3, remaining: 2 },
  questions: { used: 0, limit: 10, remaining: 10 },
  aiExtras: { used: 1, limit: 3, remaining: 2 },
  digests: { used: 0, limit: 1, remaining: 1 },
  cacheBytes: { used: 0, limit: 1000, remaining: 1000 },
  resetAt: "2026-11-19T00:00:00.000Z",
};

function makeIndex(): RepoIndex {
  return {
    owner: "acme",
    repo: "project",
    commitSha: "abcdef1",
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

function request(): NextRequest {
  return new NextRequest("http://localhost:3000/api/repos/acme/project/overview/ai", {
    method: "POST",
    body: JSON.stringify({ sha: "abcdef1" }),
    headers: { "content-type": "application/json" },
  });
}

const generated = {
  summary: "A compact TypeScript project.",
  keyAreas: [{ path: "src/index.ts", description: "Entry point" }],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveActor.mockResolvedValue({ id: "actor-1", ipHash: "ip-hash" });
  mocks.getActorQuotaUsage.mockResolvedValue(quotaSnapshot);
  mocks.reserveAiExtraQuota.mockResolvedValue({ allowed: true, used: 1, limit: 3, charged: true });
  mocks.refundCounter.mockResolvedValue(undefined);
  mocks.getGeminiByokKey.mockReturnValue(undefined);
  mocks.getLatestReadyIndexRef.mockResolvedValue({ commitSha: "abcdef1", indexVersion: 5 });
  mocks.getReadyIndexVersion.mockResolvedValue(5);
  mocks.getOrBuildRepoIndex.mockResolvedValue(makeIndex());
  mocks.readOverviewAiCache.mockResolvedValue(null);
  mocks.generateOverviewAiUncached.mockResolvedValue(generated);
});

describe("POST /overview/ai", () => {
  it("charges exactly one AI extra on a cache miss", async () => {
    const response = await POST(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ available: true, cached: false, summary: generated.summary });
    expect(mocks.reserveAiExtraQuota).toHaveBeenCalledTimes(1);
    expect(mocks.reserveAiExtraQuota).toHaveBeenCalledWith("actor-1", "ip-hash", 1);
    expect(mocks.generateOverviewAiUncached).toHaveBeenCalledWith(
      expect.objectContaining({ commitSha: "abcdef1", fallbackOnError: false })
    );
  });

  it("serves a cached summary without charging or calling the model", async () => {
    mocks.readOverviewAiCache.mockResolvedValue(generated);
    const response = await POST(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ available: true, cached: true, summary: generated.summary });
    expect(mocks.reserveAiExtraQuota).not.toHaveBeenCalled();
    expect(mocks.generateOverviewAiUncached).not.toHaveBeenCalled();
  });

  it("soft-fails when the visitor is out of AI extras", async () => {
    mocks.reserveAiExtraQuota.mockResolvedValue({ allowed: false, used: 3, limit: 3, charged: false });
    const response = await POST(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ available: false, cached: false, reason: "quota" });
    expect(body.resetAt).toBe(quotaSnapshot.resetAt);
    expect(mocks.generateOverviewAiUncached).not.toHaveBeenCalled();
    expect(mocks.refundCounter).not.toHaveBeenCalled();
  });

  it("refunds the reserved AI extra when generation fails", async () => {
    mocks.generateOverviewAiUncached.mockResolvedValue(null);
    const response = await POST(request(), {
      params: Promise.resolve({ owner: "acme", repo: "project" }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ available: false, cached: false, reason: "llm" });
    expect(mocks.refundCounter).toHaveBeenCalledWith("actor-1", "aiextras", 1, "ip-hash");
  });
});
