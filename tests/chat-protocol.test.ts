import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { ChatEvent } from "../src/core/chat/events";
import {
  MAX_HISTORY_CHARS,
  MAX_HISTORY_MESSAGES,
  buildChatHeaders,
  buildChatRequest,
  parseNdjsonChunks,
  readChatEvents,
  requestChatStream,
  trimChatHistory,
} from "../src/lib/chat-client";

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/chat/${name}.ndjson`, import.meta.url), "utf8");
}

async function collect(chunks: Iterable<string>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of parseNdjsonChunks(chunks)) events.push(event);
  return events;
}

describe("NDJSON protocol fixtures", () => {
  it("parses a complete answer in protocol order", async () => {
    const events = await collect([fixture("full-answer")]);

    expect(events.map((event) => event.type)).toEqual([
      "status",
      "files",
      "status",
      "status",
      "delta",
      "delta",
      "citations",
      "meta",
      "quota",
      "done",
    ]);

    const text = events
      .filter((event): event is Extract<ChatEvent, { type: "delta" }> => event.type === "delta")
      .map((event) => event.text)
      .join("");
    expect(text).toContain("[[src/index.ts:1-5]]");

    const citations = events.find((event) => event.type === "citations");
    expect(citations).toMatchObject({
      type: "citations",
      items: [{ path: "src/index.ts", start: 1, end: 5, valid: true }],
    });
  });

  it("parses a cached replay with authoritative metadata", async () => {
    const events = await collect([fixture("cached-replay")]);
    const meta = events.find((event) => event.type === "meta");

    expect(events.map((event) => event.type)).toEqual([
      "files",
      "citations",
      "meta",
      "quota",
      "done",
    ]);
    expect(meta).toMatchObject({ type: "meta", cached: true, provider: "cache" });
  });

  it("parses a deterministic chip block", async () => {
    const events = await collect([fixture("chip-block")]);
    const block = events.find((event) => event.type === "block");

    expect(block).toMatchObject({
      type: "block",
      block: { type: "start_reading" },
    });
    if (block?.type === "block" && block.block.type === "start_reading") {
      expect(block.block.data.items[0]).toMatchObject({
        path: "src/index.ts",
        kind: "entry",
      });
      expect(block.block.data.items).toHaveLength(2);
    }
  });

  it("keeps the error event when the stream fails mid-answer", async () => {
    const events = await collect([fixture("error-mid-stream")]);

    expect(events.map((event) => event.type)).toEqual(["status", "delta", "error"]);
    expect(events.at(-1)).toMatchObject({ type: "error", code: "LLM_TIMEOUT" });
  });

  it("parses events split across arbitrary transport chunks", async () => {
    const raw = fixture("full-answer");
    const chunks: string[] = [];
    for (let index = 0; index < raw.length; index += 7) {
      chunks.push(raw.slice(index, index + 7));
    }

    const events = await collect(chunks);
    expect(events.map((event) => event.type).at(-1)).toBe("done");
    expect(events).toHaveLength(10);
  });

  it("returns the partial answer without a done event when the stream stops", async () => {
    const events = await collect([fixture("abort")]);

    expect(events.map((event) => event.type)).toEqual(["status", "delta"]);
    expect(events.some((event) => event.type === "done")).toBe(false);
  });

  it("throws an abort error when the signal is already aborted", async () => {
    const response = new Response(fixture("abort"));
    const controller = new AbortController();
    controller.abort();

    await expect(async () => {
      for await (const event of readChatEvents(response.body!, controller.signal)) {
        void event;
      }
    }).rejects.toThrow(/abort/i);
  });
});

describe("chat request construction", () => {
  it("keeps the BYOK key out of the request body and in its header only", async () => {
    let captured: RequestInit | undefined;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      captured = init;
      return new Response(fixture("full-answer"), {
        status: 200,
        headers: { "content-type": "application/x-ndjson" },
      });
    }) as unknown as typeof fetch;

    for await (const event of requestChatStream(
      { owner: "acme", repo: "project", message: "Summarize this repository" },
      { apiKey: "byok-secret", fetchImpl }
    )) {
      void event;
    }

    expect(captured).toBeDefined();
    const headers = captured?.headers as Record<string, string>;
    expect(headers["x-replore-gemini-key"]).toBe("byok-secret");
    const body = JSON.parse(String(captured?.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("apiKey");
    expect(body).not.toHaveProperty("key");
    expect(JSON.stringify(body)).not.toContain("byok-secret");
  });

  it("omits the BYOK header when no key is supplied", () => {
    const headers = buildChatHeaders("   ");
    expect(headers).not.toHaveProperty("x-replore-gemini-key");
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("trims history to the message and character limits while keeping the newest turns", () => {
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `${index}:`.padEnd(2000, "x"),
    }));

    const trimmed = trimChatHistory(history);
    const total = trimmed.reduce((sum, turn) => sum + turn.content.length, 0);

    expect(trimmed.length).toBeLessThanOrEqual(MAX_HISTORY_MESSAGES);
    expect(total).toBeLessThanOrEqual(MAX_HISTORY_CHARS);
    expect(trimmed.at(-1)?.content.startsWith("7:")).toBe(true);
    expect(trimmed[0]?.content.startsWith("5:")).toBe(true);
  });

  it("builds a schema-valid body and caps message, pins, and history", () => {
    const body = buildChatRequest({
      owner: "acme",
      repo: "project",
      message: "x".repeat(5000),
      action: "overview",
      pinnedFiles: ["a", "b", "c", "d", "e", "f"],
      history: Array.from({ length: 9 }, () => ({
        role: "user" as const,
        content: "y".repeat(900),
      })),
    });

    expect(body.message).toHaveLength(4000);
    expect(body.pinnedFiles).toEqual(["a", "b", "c", "d", "e"]);
    expect(body.history?.length).toBeLessThanOrEqual(6);
    expect(body.history?.reduce((sum, turn) => sum + turn.content.length, 0)).toBeLessThanOrEqual(
      6000
    );
  });

  it("rejects an empty message without an action", () => {
    expect(() =>
      buildChatRequest({ owner: "acme", repo: "project", message: "   " })
    ).toThrow();
  });
});
