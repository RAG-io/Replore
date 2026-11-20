import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { ChatEvent } from "../src/core/chat/events";

const mocks = vi.hoisted(() => ({
  runChatPipeline: vi.fn(),
  resolveActor: vi.fn(),
  checkBurstLimit: vi.fn(),
  reserveQuestionQuota: vi.fn(),
  refundCounter: vi.fn(),
  getActorQuotaUsage: vi.fn(),
}));

vi.mock("../src/core/chat/pipeline", () => ({
  runChatPipeline: mocks.runChatPipeline,
}));
vi.mock("../src/core/quota/actor", () => ({
  resolveActor: mocks.resolveActor,
}));
vi.mock("../src/core/quota/burst", () => ({
  checkBurstLimit: mocks.checkBurstLimit,
}));
vi.mock("../src/core/quota/quota", () => ({
  reserveQuestionQuota: mocks.reserveQuestionQuota,
  refundCounter: mocks.refundCounter,
  getActorQuotaUsage: mocks.getActorQuotaUsage,
}));

import { POST } from "../src/app/api/chat/route";

function request(
  body: Record<string, unknown> = { owner: "acme", repo: "project", message: "How does it work?" },
  init: { headers?: Record<string, string>; signal?: AbortSignal } = {}
): NextRequest {
  return new NextRequest("http://localhost:3000/api/chat", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...init.headers },
    signal: init.signal,
  });
}

async function readEvents(response: Response): Promise<ChatEvent[]> {
  const text = await response.text();
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ChatEvent);
}

function streamOf(events: ChatEvent[]) {
  return async function* () {
    for (const event of events) yield event;
  };
}

const metaEvent: ChatEvent = {
  type: "meta",
  messageId: "msg_1",
  cached: false,
  provider: "gemini",
  model: "model",
  commitSha: "commit-sha",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveActor.mockResolvedValue({ id: "actor-1", ipHash: "ip-hash" });
  mocks.checkBurstLimit.mockResolvedValue({ allowed: true, remaining: 29, resetSec: 60 });
  mocks.reserveQuestionQuota.mockResolvedValue({ allowed: true });
  mocks.refundCounter.mockResolvedValue(undefined);
  mocks.getActorQuotaUsage.mockResolvedValue({
    questionsUsed: 1,
    questionsLimit: 15,
    resetAt: "2026-11-18T00:00:00.000Z",
  });
  mocks.runChatPipeline.mockImplementation(
    streamOf([{ type: "delta", text: "Answer" }, metaEvent, { type: "done" }])
  );
});

describe("chat route terminal sequencing", () => {
  it("emits the quota snapshot before done", async () => {
    const response = await POST(request());
    const events = await readEvents(response);

    expect(response.status).toBe(200);
    expect(events.map((event) => event.type)).toEqual(["delta", "meta", "quota", "done"]);
  });

  it("emits quota before done for a cached replay", async () => {
    mocks.runChatPipeline.mockImplementation(
      streamOf([
        { type: "citations", items: [] },
        { ...metaEvent, cached: true, provider: "cache", model: "cache" },
        { type: "done" },
      ])
    );

    const events = await readEvents(await POST(request()));
    const types = events.map((event) => event.type);

    expect(types.indexOf("quota")).toBeLessThan(types.indexOf("done"));
    expect(mocks.refundCounter).toHaveBeenCalledWith("actor-1", "questions", 1, "ip-hash");
  });

  it("does not refund a fully streamed, uncached answer", async () => {
    await readEvents(await POST(request()));

    expect(mocks.reserveQuestionQuota).toHaveBeenCalledTimes(1);
    expect(mocks.refundCounter).not.toHaveBeenCalled();
  });
});

describe("chat route refunds", () => {
  it("refunds when the pipeline fails before any delta", async () => {
    mocks.runChatPipeline.mockImplementation(async function* () {
      throw new Error("boom");
    });

    const events = await readEvents(await POST(request()));

    expect(events.some((event) => event.type === "error")).toBe(true);
    expect(mocks.refundCounter).toHaveBeenCalledWith("actor-1", "questions", 1, "ip-hash");
  });

  it("refunds when the client aborts before the first delta", async () => {
    const controller = new AbortController();
    let release: (() => void) | undefined;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });

    mocks.runChatPipeline.mockImplementation(async function* () {
      yield { type: "status", stage: "indexing" };
      await blocked;
      yield { type: "delta", text: "late" };
      yield { type: "done" };
    });

    const response = await POST(request(undefined, { signal: controller.signal }));
    controller.abort();
    release?.();

    const events = await readEvents(response);
    expect(events.some((event) => event.type === "delta")).toBe(false);
    expect(mocks.refundCounter).toHaveBeenCalledWith("actor-1", "questions", 1, "ip-hash");
  });
});

describe("chat route quota guards", () => {
  it("returns 503 QUOTA_BACKEND_DOWN without touching the pipeline when quota storage fails", async () => {
    mocks.reserveQuestionQuota.mockRejectedValueOnce(
      new Error("QUOTA_BACKEND_DOWN: Redis unavailable")
    );

    const response = await POST(request());
    const body = (await response.json()) as { error: { code: string } };

    expect(response.status).toBe(503);
    expect(body.error.code).toBe("QUOTA_BACKEND_DOWN");
    expect(mocks.runChatPipeline).not.toHaveBeenCalled();
  });

  it("returns 429 when the question quota is exhausted", async () => {
    mocks.reserveQuestionQuota.mockResolvedValueOnce({ allowed: false });

    const response = await POST(request());
    const body = (await response.json()) as { error: { code: string } };

    expect(response.status).toBe(429);
    expect(body.error.code).toBe("QUOTA_QUESTIONS_EXHAUSTED");
    expect(mocks.runChatPipeline).not.toHaveBeenCalled();
    expect(mocks.refundCounter).not.toHaveBeenCalled();
  });

  it("does not reserve quota for zero-charge deterministic chips", async () => {
    mocks.runChatPipeline.mockImplementation(
      streamOf([
        { type: "block", block: { type: "start_reading", data: { items: [] } } },
        { type: "meta", messageId: "m", cached: false, provider: "deterministic", model: "none", commitSha: "c" },
        { type: "done" },
      ])
    );

    await readEvents(await POST(request({ owner: "acme", repo: "project", message: "", action: "start_reading" })));

    expect(mocks.reserveQuestionQuota).not.toHaveBeenCalled();
    expect(mocks.refundCounter).not.toHaveBeenCalled();
  });

  it("bypasses quota for BYOK requests and forwards the key to the pipeline", async () => {
    const key = "AIza_route_test_key_1234567890";

    await readEvents(
      await POST(request(undefined, { headers: { "x-replore-gemini-key": key } }))
    );

    expect(mocks.reserveQuestionQuota).not.toHaveBeenCalled();
    expect(mocks.refundCounter).not.toHaveBeenCalled();
    expect(mocks.runChatPipeline).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: key })
    );
  });

  it("rejects an empty message without an action", async () => {
    const response = await POST(request({ owner: "acme", repo: "project", message: "   " }));
    const body = (await response.json()) as { error: { code: string } };

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("INVALID_INPUT");
  });
});
