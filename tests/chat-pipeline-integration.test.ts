import { describe, it, expect, vi, beforeEach } from "vitest";
import type { RepoIndex } from "../src/core/indexer/index-repo";
import type { ChatEvent } from "../src/core/chat/events";

const mocks = vi.hoisted(() => ({
  getIndex: vi.fn(),
  generateCandidates: vi.fn(),
  selectFiles: vi.fn(),
  fetchHistoryMeta: vi.fn(),
  isHistoryIntent: vi.fn(),
  streamText: vi.fn(),
  getBlobContent: vi.fn(),
  getRepo: vi.fn(),
  resolveCommitSha: vi.fn(),
  reserveCacheBytes: vi.fn(),
  reserveGitHubOperation: vi.fn(),
  redisGet: vi.fn(),
  redisSet: vi.fn(),
  dbSelect: vi.fn(),
  dbInsert: vi.fn(),
}));

vi.mock("../src/core/indexer/index-repo", () => ({
  getOrBuildRepoIndex: mocks.getIndex,
}));
vi.mock("../src/core/chat/candidates", () => ({
  generateCandidates: mocks.generateCandidates,
}));
vi.mock("../src/core/chat/select-files", () => ({
  selectFilesForQuery: mocks.selectFiles,
}));
vi.mock("../src/core/chat/history-meta", () => ({
  isHistoryIntent: mocks.isHistoryIntent,
  fetchHistoryMeta: mocks.fetchHistoryMeta,
}));
vi.mock("../src/core/llm/router", () => ({
  llmRouter: { streamText: mocks.streamText },
}));
vi.mock("../src/core/github/tree", () => ({
  getBlobContent: mocks.getBlobContent,
}));
vi.mock("../src/core/github/repo", () => ({
  getRepo: mocks.getRepo,
  resolveCommitSha: mocks.resolveCommitSha,
}));
vi.mock("../src/core/quota/quota", () => ({
  reserveCacheBytes: mocks.reserveCacheBytes,
}));
vi.mock("../src/core/github/budget", () => ({
  reserveGitHubOperation: mocks.reserveGitHubOperation,
}));
vi.mock("../src/core/redis/client", () => ({
  redis: { get: mocks.redisGet, set: mocks.redisSet },
}));
vi.mock("../src/core/db/client", () => ({
  db: { select: mocks.dbSelect, insert: mocks.dbInsert },
}));

import {
  runChatPipeline,
  reportsMissingEvidence,
  type PipelineStage,
} from "../src/core/chat/pipeline";

function makeIndex(overrides: Partial<RepoIndex> = {}): RepoIndex {
  const tree = overrides.tree ?? [
    { path: "src/a.ts", blobSha: "blob-a", size: 100 },
    { path: "README.md", blobSha: "blob-readme", size: 50 },
  ];
  return {
    owner: "acme",
    repo: "project",
    commitSha: "commit-sha-test",
    mode: "full",
    indexVersion: 5,
    tree,
    parsedFiles: overrides.parsedFiles ?? [
      {
        path: "src/a.ts",
        language: "TypeScript",
        symbols: [{ name: "parseString", kind: "function", startLine: 1, endLine: 5 }],
        imports: [],
        lineCount: 20,
      },
    ],
    metaFiles: overrides.metaFiles ?? { "README.md": "# Project" },
    languages: { TypeScript: 1 },
    loc: null,
    totalLines: 20,
    dirCount: 1,
    sourceBytes: 100,
    structure: [],
    fileMap: new Map(),
    workspacePackages: {},
    stack: null,
    entryPoints: null,
    graph: null,
    stats: null,
    cpuMs: 0,
    createdAt: 0,
    ...overrides,
  };
}

async function collect(events: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const out: ChatEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

function answerStream(text: string) {
  return async function* () {
    yield { text };
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getIndex.mockResolvedValue(makeIndex());
  mocks.getRepo.mockResolvedValue({
    owner: "acme",
    repo: "project",
    defaultBranch: "main",
    stars: 42,
    forks: 7,
    openIssuesCount: 0,
    description: "Project",
    language: "TypeScript",
    archived: false,
    isFork: false,
    sizeKb: 10,
    license: "MIT",
    topics: [],
    homepage: null,
    createdAt: "2024-01-01T00:00:00Z",
    pushedAt: null,
  });
  mocks.resolveCommitSha.mockResolvedValue("commit-sha-test");
  mocks.generateCandidates.mockReturnValue(["src/a.ts"]);
  mocks.selectFiles.mockResolvedValue({ files: ["src/a.ts"], intent: "code_logic" });
  mocks.fetchHistoryMeta.mockResolvedValue([]);
  mocks.isHistoryIntent.mockReturnValue(false);
  mocks.getBlobContent.mockResolvedValue(
    Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join("\n")
  );
  mocks.reserveCacheBytes.mockResolvedValue({ allowed: true });
  mocks.reserveGitHubOperation.mockResolvedValue({
    reserved: 1,
    bypassed: false,
    refundUnused: async () => {},
  });
  mocks.redisGet.mockResolvedValue(null);
  mocks.redisSet.mockResolvedValue("OK");
  mocks.dbSelect.mockReturnValue({
    from: () => ({
      where: () => ({
        limit: async () => [],
      }),
    }),
  });
  mocks.dbInsert.mockReturnValue({
    values: () => ({
      onConflictDoNothing: () => Promise.resolve(),
    }),
  });
  mocks.streamText.mockImplementation(answerStream("Answer [[src/a.ts:1-2]]"));
});

describe("chat pipeline integration", () => {
  it("emits status, files, deltas, citations, meta and done in order", async () => {
    const events = await collect(
      runChatPipeline({ owner: "acme", repo: "project", message: "How does parseString work?" })
    );

    const types = events.map((event) => event.type);
    expect(types[0]).toBe("status");
    expect(types).toContain("files");
    expect(types).toContain("delta");
    expect(types.indexOf("citations")).toBeLessThan(types.indexOf("meta"));
    expect(types.indexOf("meta")).toBeLessThan(types.indexOf("done"));

    const citations = events.find((event) => event.type === "citations");
    expect(citations && citations.type === "citations" ? citations.items[0]?.valid : false).toBe(true);

    // Fully verified, evidence-present answers are cached.
    expect(mocks.redisSet).toHaveBeenCalledTimes(1);
  });

  it("replays a cached answer with cached:true and zero LLM calls", async () => {
    mocks.redisGet.mockResolvedValue({
      files: [{ path: "src/a.ts", lines: 20 }],
      text: "Cached answer",
      citations: [
        {
          raw: "[[src/a.ts:1-2]]",
          path: "src/a.ts",
          start: 1,
          end: 2,
          valid: true,
          permalink: "https://github.com/acme/project/blob/commit-sha-test/src/a.ts#L1-L2",
        },
      ],
      suggestDiagram: false,
    });

    const events = await collect(
      runChatPipeline({ owner: "acme", repo: "project", message: "How does parseString work?" })
    );

    const meta = events.find((event) => event.type === "meta");
    expect(meta && meta.type === "meta" ? meta.cached : false).toBe(true);
    expect(mocks.streamText).not.toHaveBeenCalled();
    expect(events.map((event) => event.type)).toContain("citations");
  });

  it("does not cache an answer with an unverified citation", async () => {
    mocks.streamText.mockImplementation(answerStream("Answer [[src/a.ts:99-120]]"));

    const events = await collect(
      runChatPipeline({ owner: "acme", repo: "project", message: "How does parseString work?" })
    );

    const citations = events.find((event) => event.type === "citations");
    expect(citations && citations.type === "citations" ? citations.items[0]?.valid : true).toBe(false);
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it("does not cache an answer that reports missing evidence", async () => {
    mocks.selectFiles.mockResolvedValue({ files: [], intent: "code_logic" });
    mocks.streamText.mockImplementation(
      answerStream("The evidence is missing: the repository does not contain a payment provider.")
    );

    const events = await collect(
      runChatPipeline({ owner: "acme", repo: "project", message: "Which payment provider is used?" })
    );

    expect(events.some((event) => event.type === "done")).toBe(true);
    expect(mocks.redisSet).not.toHaveBeenCalled();
    expect(reportsMissingEvidence("The evidence is missing.")).toBe(true);
  });

  it("adds the light-mode evidence note to the prompt", async () => {
    mocks.getIndex.mockResolvedValue(makeIndex({ mode: "light", parsedFiles: [], fileMap: new Map() }));
    mocks.selectFiles.mockResolvedValue({ files: ["src/a.ts"], intent: "code_logic" });

    let capturedUser = "";
    mocks.streamText.mockImplementation((request: { user: string }) => {
      capturedUser = request.user;
      return (async function* () {
        yield { text: "Light mode answer." };
      })();
    });

    await collect(
      runChatPipeline({ owner: "acme", repo: "project", message: "How does parseString work?" })
    );

    expect(capturedUser).toContain("=== EVIDENCE_NOTE ===");
    expect(capturedUser).toContain("light mode");
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it("passes the abort signal to the upstream stream and observes cancellation", async () => {
    const controller = new AbortController();
    let observedSignal: AbortSignal | undefined;
    let release: (() => void) | undefined;
    const waitForAbort = new Promise<void>((resolve) => {
      release = resolve;
    });

    mocks.streamText.mockImplementation((request: { signal?: AbortSignal }) => {
      observedSignal = request.signal;
      return (async function* () {
        yield { text: "First chunk " };
        request.signal?.addEventListener("abort", () => release?.(), { once: true });
        await waitForAbort;
        if (request.signal?.aborted) throw new Error("ABORTED");
        yield { text: "second chunk" };
      })();
    });

    const iterator = runChatPipeline({
      owner: "acme",
      repo: "project",
      message: "How does parseString work?",
      signal: controller.signal,
    })[Symbol.asyncIterator]();

    // Advance until the pipeline is suspended inside the upstream stream.
    while (!observedSignal) {
      const step = await iterator.next();
      if (step.done) break;
    }

    controller.abort();
    release?.();
    await expect(iterator.next()).resolves.toBeDefined();

    expect(observedSignal?.aborted).toBe(true);
  });

  it("keeps the BYOK canary out of events and cache keys", async () => {
    const canary = "AIza_CANARY123";
    mocks.streamText.mockImplementation(answerStream("Answer [[src/a.ts:1-2]]"));

    const events = await collect(
      runChatPipeline({
        owner: "acme",
        repo: "project",
        message: "How does parseString work?",
        apiKey: canary,
      })
    );

    expect(JSON.stringify(events)).not.toContain(canary);
    expect(JSON.stringify(mocks.redisSet.mock.calls)).not.toContain(canary);
    expect(mocks.streamText).toHaveBeenCalledWith(expect.objectContaining({ apiKey: canary }));
  });

  it("reports per-stage timings for the CLI", async () => {
    const timings: PipelineStage[] = [];
    await collect(
      runChatPipeline({
        owner: "acme",
        repo: "project",
        message: "How does parseString work?",
        onStageTiming: (stage) => timings.push(stage),
      })
    );

    expect(timings).toEqual(
      expect.arrayContaining([
        "index_lookup",
        "cache_lookup",
        "candidate_generation",
        "file_selection",
        "file_loading",
        "llm_first_token",
        "llm_generation",
        "verification",
      ])
    );
  });

  it("indexes and cites the resolved commit SHA rather than HEAD", async () => {
    mocks.resolveCommitSha.mockResolvedValue("9f3c2a1b8e7d6c5f4a3b2c1d0e9f8a7b6c5d4e3f");
    mocks.getIndex.mockResolvedValue(makeIndex({ commitSha: "9f3c2a1b8e7d6c5f4a3b2c1d0e9f8a7b6c5d4e3f" }));
    mocks.streamText.mockImplementation(
      answerStream("The parser lives here [[src/a.ts:1-5]].")
    );

    const events = await collect(
      runChatPipeline({ owner: "acme", repo: "project", message: "How does parseString work?" })
    );

    expect(mocks.getIndex).toHaveBeenCalledWith(
      "acme",
      "project",
      "9f3c2a1b8e7d6c5f4a3b2c1d0e9f8a7b6c5d4e3f",
      undefined
    );
    const citations = events.find((event) => event.type === "citations");
    expect(citations).toBeDefined();
    if (citations?.type !== "citations") throw new Error("missing citations event");
    expect(citations.items[0]?.permalink).toContain(
      "/blob/9f3c2a1b8e7d6c5f4a3b2c1d0e9f8a7b6c5d4e3f/"
    );
    expect(citations.items[0]?.permalink).not.toContain("/blob/HEAD/");
    const meta = events.find((event) => event.type === "meta");
    expect(meta?.type === "meta" ? meta.commitSha : null).toBe(
      "9f3c2a1b8e7d6c5f4a3b2c1d0e9f8a7b6c5d4e3f"
    );
  });
});
