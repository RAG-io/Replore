import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RepoIndex } from "../src/core/indexer/index-repo";

const mocks = vi.hoisted(() => ({
  selectLimit: vi.fn(),
  insertValues: vi.fn(),
  generateJson: vi.fn(),
  reserveAiExtraQuota: vi.fn(),
  refundCounter: vi.fn(),
}));

vi.mock("../src/core/db/client", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({ limit: mocks.selectLimit })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({ onConflictDoUpdate: mocks.insertValues })),
    })),
  },
}));

vi.mock("../src/core/llm/router", () => ({
  llmRouter: { generateJson: mocks.generateJson },
}));

vi.mock("../src/core/quota/quota", () => ({
  reserveAiExtraQuota: mocks.reserveAiExtraQuota,
  refundCounter: mocks.refundCounter,
}));

import {
  getOrGenerateSystemDiagram,
  readSystemDiagramRaw,
} from "../src/core/analysis/system-diagram-store";
import type { SystemDiagramOutput } from "../src/core/analysis/system-diagram";
import { SYSTEM_DESIGN_PROMPT_VERSION } from "../src/core/llm/prompts/system-design";

const raw: SystemDiagramOutput = {
  title: "Project design",
  summary: "A UI and an API.",
  components: [
    { id: "src/ui", name: "Web UI", role: "Renders pages", kind: "ui", paths: ["src/ui/App.tsx"] },
    { id: "src/api", name: "API", role: "Serves requests", kind: "api", paths: ["src/api/server.ts"] },
  ],
  edges: [{ from: "src/ui", to: "src/api", label: "calls", kind: "calls" }],
};

const cachedRaw: SystemDiagramOutput = {
  ...raw,
  version: SYSTEM_DESIGN_PROMPT_VERSION,
};

const index = {
  owner: "acme",
  repo: "project",
  commitSha: "abcdef123456",
  mode: "full",
  indexVersion: 5,
  tree: [
    { path: "README.md", blobSha: "b1", size: 10 },
    { path: "src/ui/App.tsx", blobSha: "b2", size: 20 },
    { path: "src/api/server.ts", blobSha: "b3", size: 30 },
    { path: "src/data/db.ts", blobSha: "b4", size: 30 },
    { path: "src/util/a.ts", blobSha: "b5", size: 30 },
    { path: "src/util/b.ts", blobSha: "b6", size: 30 },
    { path: "src/util/c.ts", blobSha: "b7", size: 30 },
    { path: "src/util/d.ts", blobSha: "b8", size: 30 },
  ],
  parsedFiles: [
    { path: "src/ui/App.tsx", language: "TypeScript", imports: [{ spec: "../api/server" }] },
    { path: "src/api/server.ts", language: "TypeScript", imports: [] },
  ],
  metaFiles: { "README.md": "# Project" },
  languages: { TypeScript: 50 },
  loc: null,
  totalLines: 5,
  dirCount: 2,
  sourceBytes: 50,
  structure: [
    { directory: "src", fileCount: 2, moduleCount: 2, dominantLanguage: "TypeScript" },
  ],
  fileMap: new Map(),
  workspacePackages: {},
  stack: null,
  entryPoints: null,
  graph: {
    depth: 1,
    mode: "directory",
    nodes: [
      { id: "src/ui", fileCount: 1, dominantLanguage: "TypeScript", inWeight: 0, outWeight: 1, topFiles: ["src/ui/App.tsx"] },
      { id: "src/api", fileCount: 1, dominantLanguage: "TypeScript", inWeight: 1, outWeight: 0, topFiles: ["src/api/server.ts"] },
      { id: "src/data", fileCount: 1, dominantLanguage: "TypeScript", inWeight: 1, outWeight: 0, topFiles: ["src/data/db.ts"] },
      { id: "src/util", fileCount: 4, dominantLanguage: "TypeScript", inWeight: 0, outWeight: 0, topFiles: ["src/util/a.ts"] },
    ],
    edges: [
      { from: "src/ui", to: "src/api", weight: 1, samples: [{ from: "src/ui/App.tsx", to: "src/api/server.ts" }] },
      { from: "src/ui", to: "src/data", weight: 1, samples: [] },
      { from: "src/api", to: "src/data", weight: 1, samples: [] },
      { from: "src/util", to: "src/api", weight: 1, samples: [] },
      { from: "src/util", to: "src/data", weight: 1, samples: [] },
      { from: "src/util", to: "src/ui", weight: 1, samples: [] },
    ],
    edgeCount: 6,
    unresolvedCount: 0,
  },
  stats: null,
  cpuMs: 1,
  createdAt: Date.now(),
} as unknown as RepoIndex;

const options = {
  owner: "acme",
  repo: "project",
  commitSha: "abcdef123456",
  index,
  actorId: "actor-1",
  ipHash: "ip-hash",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.selectLimit.mockResolvedValue([]);
  mocks.insertValues.mockResolvedValue(undefined);
  mocks.generateJson.mockResolvedValue({ data: raw });
  mocks.reserveAiExtraQuota.mockResolvedValue({
    allowed: true,
    used: 1,
    limit: 6,
    charged: true,
  });
  mocks.refundCounter.mockResolvedValue(undefined);
});

describe("getOrGenerateSystemDiagram", () => {
  it("charges one AI extra on a cache miss", async () => {
    const outcome = await getOrGenerateSystemDiagram(options);

    expect(outcome.status).toBe("ok");
    if (outcome.status !== "ok") return;
    expect(outcome.cached).toBe(false);
    expect(outcome.diagram.components.length).toBeGreaterThanOrEqual(2);
    expect(mocks.reserveAiExtraQuota).toHaveBeenCalledWith("actor-1", "ip-hash", 1);
    expect(mocks.insertValues).toHaveBeenCalled();
  });

  it("does not charge when a shared design already exists", async () => {
    mocks.selectLimit.mockResolvedValue([{ payload: cachedRaw }]);

    const outcome = await getOrGenerateSystemDiagram(options);

    expect(outcome.status).toBe("ok");
    if (outcome.status !== "ok") return;
    expect(outcome.cached).toBe(true);
    expect(mocks.reserveAiExtraQuota).not.toHaveBeenCalled();
    expect(mocks.generateJson).not.toHaveBeenCalled();
  });

  it("treats old rows without a version or with mismatched version as a cache miss", async () => {
    mocks.selectLimit.mockResolvedValue([{ payload: raw }]);

    const outcome = await getOrGenerateSystemDiagram(options);

    expect(outcome.status).toBe("ok");
    if (outcome.status !== "ok") return;
    expect(outcome.cached).toBe(false);
    expect(mocks.generateJson).toHaveBeenCalled();
  });

  it("recomputes edge support from the current index when reading the cache", async () => {
    mocks.selectLimit.mockResolvedValue([{ payload: cachedRaw }]);

    const outcome = await getOrGenerateSystemDiagram(options);

    expect(outcome.status).toBe("ok");
    if (outcome.status !== "ok") return;
    expect(outcome.diagram.edges[0]?.support).toBe("verified");
    expect(outcome.diagram.edges[0]?.evidenceCount).toBe(1);
  });

  it("treats an invalid cache payload as a miss", async () => {
    mocks.selectLimit.mockResolvedValue([{ payload: { title: 42 } }]);

    const outcome = await getOrGenerateSystemDiagram(options);

    expect(outcome.status).toBe("ok");
    expect(mocks.generateJson).toHaveBeenCalled();
  });

  it("skips the AI extra charge for a visitor key", async () => {
    const outcome = await getOrGenerateSystemDiagram({ ...options, apiKey: "visitor-key" });

    expect(outcome.status).toBe("ok");
    expect(mocks.reserveAiExtraQuota).not.toHaveBeenCalled();
    expect(mocks.generateJson).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: "visitor-key",
        purpose: "system_design",
        maxOutputTokens: 4500,
      })
    );
  });

  it("reports quota without calling the model", async () => {
    mocks.reserveAiExtraQuota.mockResolvedValue({
      allowed: false,
      used: 20,
      limit: 20,
      scope: "network",
    });

    const outcome = await getOrGenerateSystemDiagram(options);

    expect(outcome.status).toBe("quota");
    if (outcome.status !== "quota") return;
    expect(outcome.reservation.scope).toBe("network");
    expect(mocks.generateJson).not.toHaveBeenCalled();
  });

  it("reports a backend failure without calling the model", async () => {
    mocks.reserveAiExtraQuota.mockRejectedValue(new Error("down"));

    const outcome = await getOrGenerateSystemDiagram(options);

    expect(outcome.status).toBe("backend");
    expect(mocks.generateJson).not.toHaveBeenCalled();
  });

  it("refunds both counters when generation fails", async () => {
    mocks.generateJson.mockRejectedValue(new Error("LLM timeout"));

    const outcome = await getOrGenerateSystemDiagram(options);

    expect(outcome.status).toBe("failed");
    expect(mocks.refundCounter).toHaveBeenCalledWith("actor-1", "aiextras", 1, "ip-hash");
  });

  it("does not refund a visitor-key generation", async () => {
    mocks.generateJson.mockRejectedValue(new Error("LLM timeout"));

    const outcome = await getOrGenerateSystemDiagram({ ...options, apiKey: "visitor-key" });

    expect(outcome.status).toBe("failed");
    expect(mocks.refundCounter).not.toHaveBeenCalled();
  });

  it("rejects outputs that do not produce a usable diagram", async () => {
    mocks.generateJson.mockResolvedValue({
      data: {
        title: "Too small",
        summary: "One component.",
        components: [
          { id: "ui", name: "UI", role: "Renders", kind: "ui", paths: ["src/ui/App.tsx"] },
        ],
        edges: [],
      },
    });

    const outcome = await getOrGenerateSystemDiagram({ ...options, index: { ...options.index, graph: null, parsedFiles: [] } });

    expect(outcome.status).toBe("failed");
    expect(mocks.refundCounter).toHaveBeenCalled();
  });
});

describe("readSystemDiagramRaw", () => {
  it("returns null for an invalid payload", async () => {
    mocks.selectLimit.mockResolvedValue([{ payload: { nope: true } }]);
    await expect(readSystemDiagramRaw("acme", "project", "abcdef123456")).resolves.toBeNull();
  });

  it("returns null for an old payload without version or with mismatched version", async () => {
    mocks.selectLimit.mockResolvedValue([{ payload: raw }]);
    await expect(readSystemDiagramRaw("acme", "project", "abcdef123456")).resolves.toBeNull();
  });

  it("returns the parsed payload", async () => {
    mocks.selectLimit.mockResolvedValue([{ payload: cachedRaw }]);
    await expect(readSystemDiagramRaw("acme", "project", "abcdef123456")).resolves.toEqual(cachedRaw);
  });

  it("treats a stored structure-only view as a cache miss", async () => {
    mocks.selectLimit.mockResolvedValue([{ payload: { ...cachedRaw, deterministic: true } }]);
    await expect(readSystemDiagramRaw("acme", "project", "abcdef123456")).resolves.toBeNull();
  });

  it("treats a payload with ids outside the current skeleton as a cache miss", async () => {
    mocks.selectLimit.mockResolvedValue([
      {
        payload: {
          ...cachedRaw,
          components: cachedRaw.components.map((component) => ({ ...component, id: `${component.id}-old` })),
        },
      },
    ]);
    await expect(
      readSystemDiagramRaw("acme", "project", "abcdef123456", index as unknown as RepoIndex)
    ).resolves.toBeNull();
  });
});
