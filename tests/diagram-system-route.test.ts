import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { EnrichedSystemDiagram } from "../src/core/analysis/system-diagram";

const mocks = vi.hoisted(() => ({
  resolveActor: vi.fn(),
  getActorQuotaUsage: vi.fn(),
  getGeminiByokKey: vi.fn(),
  getGitHubByokToken: vi.fn(),
  getLatestReadyIndexRef: vi.fn(),
  getReadyIndexVersion: vi.fn(),
  getOrBuildRepoIndex: vi.fn(),
  readSystemDiagramRaw: vi.fn(),
  buildDeterministicSystemDiagram: vi.fn(),
  enrichSystemDiagram: vi.fn(),
  getOrGenerateSystemDiagram: vi.fn(),
}));

vi.mock("../src/core/quota/actor", () => ({ resolveActor: mocks.resolveActor }));
vi.mock("../src/core/quota/quota", () => ({ getActorQuotaUsage: mocks.getActorQuotaUsage }));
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
vi.mock("../src/core/analysis/system-diagram-store", () => ({
  readSystemDiagramRaw: mocks.readSystemDiagramRaw,
  buildDeterministicSystemDiagram: mocks.buildDeterministicSystemDiagram,
  enrichSystemDiagram: mocks.enrichSystemDiagram,
  getOrGenerateSystemDiagram: mocks.getOrGenerateSystemDiagram,
}));

import { GET, POST } from "../src/app/api/repos/[owner]/[repo]/diagram/system/route";

const diagram: EnrichedSystemDiagram = {
  title: "Project design",
  summary: "UI and API.",
  components: [
    { id: "ui", name: "Web UI", role: "Renders", kind: "ui", paths: ["src/ui"] },
    { id: "api", name: "API", role: "Serves", kind: "api", paths: ["src/api"] },
  ],
  edges: [
    {
      from: "ui",
      to: "api",
      label: "calls",
      kind: "calls",
      support: "verified",
      evidenceCount: 1,
      samples: [{ from: "src/ui/App.tsx", to: "src/api/server.ts" }],
    },
  ],
  meta: {
    lightMode: false,
    verifiedEdges: 1,
    inferredEdges: 0,
    droppedPaths: 0,
    droppedComponents: 0,
    droppedEdges: 0,
  },
};

const quotaSnapshot = {
  repos: { used: 1, limit: 3, remaining: 2 },
  questions: { used: 0, limit: 15, remaining: 15 },
  aiExtras: { used: 1, limit: 6, remaining: 5 },
  digests: { used: 0, limit: 10, remaining: 10 },
  cacheBytes: { used: 0, limit: 1000, remaining: 1000 },
  resetAt: "2026-11-20T00:00:00.000Z",
};

const params = { params: Promise.resolve({ owner: "acme", repo: "project" }) };

function getRequest(): NextRequest {
  return new NextRequest("http://localhost:3000/api/repos/acme/project/diagram/system");
}

function postRequest(): NextRequest {
  return new NextRequest("http://localhost:3000/api/repos/acme/project/diagram/system", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveActor.mockResolvedValue({ id: "actor-1", ipHash: "ip-hash" });
  mocks.getActorQuotaUsage.mockResolvedValue(quotaSnapshot);
  mocks.getGeminiByokKey.mockReturnValue(undefined);
  mocks.getLatestReadyIndexRef.mockResolvedValue({ commitSha: "abcdef123456" });
  mocks.getReadyIndexVersion.mockResolvedValue(5);
  mocks.getOrBuildRepoIndex.mockResolvedValue({
    owner: "acme",
    repo: "project",
    commitSha: "abcdef123456",
    tree: [],
    parsedFiles: [],
    metaFiles: {},
    workspacePackages: {},
  });
  mocks.readSystemDiagramRaw.mockResolvedValue(null);
  mocks.buildDeterministicSystemDiagram.mockReturnValue(diagram);
  mocks.enrichSystemDiagram.mockReturnValue(diagram);
  mocks.getOrGenerateSystemDiagram.mockResolvedValue({
    status: "ok",
    diagram,
    cached: false,
  });
});

describe("GET /diagram/system", () => {
  it("returns an unpersisted structure view when no design has been generated", async () => {
    const response = await GET(getRequest(), params);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      available: boolean;
      cached: boolean;
      deterministic: boolean;
      message: string;
    };
    expect(body.available).toBe(false);
    expect(body.cached).toBe(false);
    expect(body.deterministic).toBe(true);
    expect(body.message).toBe("AI summary unavailable, showing file structure only");
  });

  it("passes a visitor GitHub token to an index rebuild", async () => {
    mocks.getGitHubByokToken.mockReturnValue("ghp_visitor");
    const response = await GET(getRequest(), params);
    expect(response.status).toBe(200);
    expect(mocks.getOrBuildRepoIndex).toHaveBeenCalledWith(
      "acme",
      "project",
      "abcdef123456",
      "ghp_visitor"
    );
  });

  it("returns the cached design with Mermaid text", async () => {
    mocks.readSystemDiagramRaw.mockResolvedValue({ title: "Project design" });
    const response = await GET(getRequest(), params);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      available: boolean;
      cached: boolean;
      diagram: EnrichedSystemDiagram;
      mermaid: string;
    };
    expect(body.available).toBe(true);
    expect(body.cached).toBe(true);
    expect(body.diagram.title).toBe("Project design");
    expect(body.mermaid).toContain("graph LR");
    expect(mocks.enrichSystemDiagram).toHaveBeenCalled();
  });

  it("requires a ready index", async () => {
    mocks.getLatestReadyIndexRef.mockResolvedValue(null);
    const response = await GET(getRequest(), params);
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "INDEX_REQUIRED"
    );
  });
});

describe("POST /diagram/system", () => {
  it("generates on a cache miss and passes the actor and network", async () => {
    const response = await POST(postRequest(), params);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      available: boolean;
      cached: boolean;
      diagram: EnrichedSystemDiagram;
      mermaid: string;
    };
    expect(body.available).toBe(true);
    expect(body.cached).toBe(false);
    expect(body.mermaid).toContain("graph LR");
    expect(mocks.getOrGenerateSystemDiagram).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: "actor-1", ipHash: "ip-hash", apiKey: undefined })
    );
  });

  it("passes a visitor key so AI extras are not charged", async () => {
    mocks.getGeminiByokKey.mockReturnValue("visitor-key");
    await POST(postRequest(), params);
    expect(mocks.getOrGenerateSystemDiagram).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: "visitor-key" })
    );
  });

  it("returns a typed quota error", async () => {
    mocks.getOrGenerateSystemDiagram.mockResolvedValue({
      status: "quota",
      reservation: { allowed: false, used: 20, limit: 20, scope: "network" },
    });
    const response = await POST(postRequest(), params);
    expect(response.status).toBe(429);
    const body = (await response.json()) as {
      error: { code: string; scope?: string; message: string };
    };
    expect(body.error.code).toBe("QUOTA_AI_EXTRAS_EXHAUSTED");
    expect(body.error.scope).toBe("network");
    expect(body.error.message).toContain("per browser and per network");
  });

  it("soft-fails when generation fails after being charged", async () => {
    mocks.getOrGenerateSystemDiagram.mockResolvedValue({ status: "failed", reason: "llm" });
    const response = await POST(postRequest(), params);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      available: boolean;
      reason: string;
      message: string;
    };
    expect(body.available).toBe(false);
    expect(body.reason).toBe("llm");
    expect(body.message).toContain("not used");
  });

  it("reports a backend failure without charging", async () => {
    mocks.getOrGenerateSystemDiagram.mockResolvedValue({ status: "backend" });
    const response = await POST(postRequest(), params);
    expect(response.status).toBe(503);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "QUOTA_BACKEND_DOWN"
    );
  });

  it("maps REPO_TOO_LARGE to 422", async () => {
    mocks.getOrBuildRepoIndex.mockRejectedValue(new Error("REPO_TOO_LARGE"));
    const response = await POST(postRequest(), params);
    expect(response.status).toBe(422);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "REPO_TOO_LARGE"
    );
  });
});
