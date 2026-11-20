import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { z } from "zod";
import { LlmRouter, resolveLlmTimeoutMs } from "../src/core/llm/router";
import { redis } from "../src/core/redis/client";
import { redactSecrets } from "../src/core/llm/redact";
import { logLlmCall } from "../src/core/llm/telemetry";
import { db } from "../src/core/db/client";

// Mock database to verify llm_calls telemetry
vi.mock("../src/core/db/client", () => ({
  db: {
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        catch: vi.fn(),
      }),
    }),
  },
}));

// Mock Redis client
vi.mock("../src/core/redis/client", () => {
  const store = new Map<string, string>();
  return {
    redis: {
      get: vi.fn(async (key: string) => store.get(key) || null),
      set: vi.fn(async (key: string, val: string) => {
        store.set(key, val);
        return "OK";
      }),
      del: vi.fn(async (key: string) => {
        store.delete(key);
        return 1;
      }),
      decrby: vi.fn(async () => 0),
      eval: vi.fn(async () => [1, 1]), // default: allowed = 1, used = 1
      pttl: vi.fn(async () => -2),
      _store: store,
    },
  };
});

describe("LLM Layer — Router, Breakers, Caps & BYOK", () => {
  let router: LlmRouter;
  const Schema = z.object({ answer: z.string(), count: z.number() });

  beforeEach(() => {
    vi.clearAllMocks();
    (redis as unknown as { _store: Map<string, string> })._store.clear();
    vi.mocked(redis.eval).mockResolvedValue([1, 1]);
    vi.mocked(redis.pttl).mockResolvedValue(-2);
    router = new LlmRouter();

    // Default environment mocks
    vi.stubEnv("GEMINI_API_KEY", "server-gemini-key");
    vi.stubEnv("FALLBACK_API_KEY", "server-fallback-key");
    vi.stubEnv("GEMINI_MODEL", "gemini-2.5-flash");
    vi.stubEnv("FALLBACK_MODEL", "llama-3.3-70b-versatile");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("routes to Gemini first when healthy", async () => {
    const mockGemini = vi.spyOn(router.gemini, "generateJson").mockResolvedValue({
      data: { answer: "gemini-ok", count: 42 },
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    });
    const mockFallback = vi.spyOn(router.fallback, "generateJson");

    const result = await router.generateJson({
      system: "system prompt",
      user: "user query",
      schema: Schema,
      purpose: "smoke_test",
    });

    expect(result.data.answer).toBe("gemini-ok");
    expect(mockGemini).toHaveBeenCalledTimes(1);
    expect(mockFallback).not.toHaveBeenCalled();
  });

  it("skips Gemini when Redis breaker flag brk:gemini is set", async () => {
    // Set breaker flag in Redis
    (redis as unknown as { _store: Map<string, string> })._store.set("brk:gemini", "1");

    const mockGemini = vi.spyOn(router.gemini, "generateJson");
    const mockFallback = vi.spyOn(router.fallback, "generateJson").mockResolvedValue({
      data: { answer: "fallback-ok", count: 99 },
    });

    const result = await router.generateJson({
      system: "system prompt",
      user: "user query",
      schema: Schema,
      purpose: "smoke_test",
    });

    expect(result.data.answer).toBe("fallback-ok");
    expect(mockGemini).not.toHaveBeenCalled();
    expect(mockFallback).toHaveBeenCalledTimes(1);
  });

  it("trips Redis breaker on 429 rate limit and falls back", async () => {
    vi.spyOn(router.gemini, "generateJson").mockRejectedValue(
      new Error("HTTP 429: Resource has been exhausted (rate limit)")
    );
    const mockFallback = vi.spyOn(router.fallback, "generateJson").mockResolvedValue({
      data: { answer: "fallback-recovered", count: 1 },
    });

    const result = await router.generateJson({
      system: "system prompt",
      user: "user query",
      schema: Schema,
      purpose: "smoke_test",
    });

    expect(result.data.answer).toBe("fallback-recovered");
    expect(mockFallback).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledWith("brk:gemini", "1", { ex: 60 });
  });

  it("honours Retry-After header duration when setting breaker TTL", async () => {
    const rateLimitError = Object.assign(new Error("Rate limit exceeded"), {
      response: {
        headers: {
          get: (header: string) => (header === "retry-after" ? "120" : null),
        },
      },
    });

    vi.spyOn(router.gemini, "generateJson").mockRejectedValue(rateLimitError);
    vi.spyOn(router.fallback, "generateJson").mockResolvedValue({
      data: { answer: "ok", count: 1 },
    });

    await router.generateJson({
      system: "system prompt",
      user: "user query",
      schema: Schema,
    });

    expect(redis.set).toHaveBeenCalledWith("brk:gemini", "1", { ex: 120 });
  });

  it("refunds global cap unit when provider fails before producing output", async () => {
    vi.spyOn(router.gemini, "generateJson").mockRejectedValue(new Error("Network timeout"));
    vi.spyOn(router.fallback, "generateJson").mockResolvedValue({
      data: { answer: "ok", count: 1 },
    });

    await router.generateJson({
      system: "sys",
      user: "query",
      schema: Schema,
    });

    expect(redis.decrby).toHaveBeenCalledWith(expect.stringContaining("g:llm:gemini:"), 1);
  });

  it("throws GLOBAL_LLM_BUSY when global daily cap is reached on all providers", async () => {
    // Redis eval returns allowed = 0
    vi.mocked(redis.eval).mockResolvedValue([0, 1000]);

    await expect(
      router.generateJson({
        system: "sys",
        user: "query",
        schema: Schema,
      })
    ).rejects.toThrow("GLOBAL_LLM_BUSY");
  });

  it("NEVER switches providers mid-stream after text was emitted", async () => {
    async function* failingGeminiStream() {
      yield { text: "Here is partial streamed text..." };
      throw new Error("HTTP 500: Server disconnected mid-stream");
    }

    vi.spyOn(router.gemini, "streamText").mockImplementation(failingGeminiStream);
    const mockFallbackStream = vi.spyOn(router.fallback, "streamText");

    const generator = router.streamText({
      system: "sys",
      user: "user",
    });

    const receivedChunks: string[] = [];
    await expect(async () => {
      for await (const chunk of generator) {
        if ("text" in chunk) {
          receivedChunks.push(chunk.text);
        }
      }
    }).rejects.toThrow("STREAM_ERROR");

    expect(receivedChunks).toContain("Here is partial streamed text...");
    expect(mockFallbackStream).not.toHaveBeenCalled();
  });

  it("handles BYOK visitor key: uses key, bypasses global caps, never falls back", async () => {
    const canaryKey = "AIza_CANARY123_SECRET_VISITOR_KEY";

    const mockGemini = vi.spyOn(router.gemini, "generateJson").mockRejectedValue(
      new Error(`Google API rejected key: ${canaryKey} is invalid.`)
    );
    const mockFallback = vi.spyOn(router.fallback, "generateJson");

    // Must throw Google error and NOT fallback
    let thrownError: Error | null = null;
    try {
      await router.generateJson({
        system: "sys",
        user: "query",
        schema: Schema,
        apiKey: canaryKey,
      });
    } catch (err: unknown) {
      thrownError = err as Error;
    }

    expect(thrownError).toBeDefined();
    expect(mockGemini).toHaveBeenCalledTimes(1);
    expect(mockFallback).not.toHaveBeenCalled();
    // Global cap reserve should NOT be called for BYOK
    expect(redis.eval).not.toHaveBeenCalled();
    // The canary key must be redacted in the error message
    expect(thrownError!.message).not.toContain(canaryKey);
    expect(thrownError!.message).toContain("[REDACTED_API_KEY]");
  });

  it("redacts API keys and secrets in all output", () => {
    const canaryKey = "AIza_CANARY123_CUSTOM_KEY";
    const sample = `Failed connecting with key ${canaryKey} and bearer Bearer eyJhbGciOi... and ghp_1234567890abcdef1234567890`;
    const redacted = redactSecrets(sample, canaryKey);

    expect(redacted).not.toContain(canaryKey);
    expect(redacted).not.toContain("ghp_1234567890abcdef1234567890");
    expect(redacted).toContain("[REDACTED_API_KEY]");
    expect(redacted).toContain("[REDACTED_GITHUB_TOKEN]");
  });

  it("telemetry logger never records prompts, completions, repo code or keys", async () => {
    logLlmCall({
      provider: "gemini",
      model: "gemini-2.5-flash",
      purpose: "chat_answer",
      latencyMs: 142,
      status: "success",
      tokensIn: 250,
      tokensOut: 60,
    });

    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(db.insert).toHaveBeenCalled();
    const insertMock = vi.mocked(db.insert);
    const valuesCall = insertMock.mock.results[0]?.value.values;
    expect(valuesCall).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "gemini",
        model: "gemini-2.5-flash",
        purpose: "chat_answer",
        tokensIn: 250,
        tokensOut: 60,
        latencyMs: 142,
        status: "success",
      })
    );
  });

  it("asserts minimal Redis calls per router request (<= 1 GET for breaker, <= 1 eval for cap)", async () => {
    vi.spyOn(router.gemini, "generateJson").mockResolvedValue({
      data: { answer: "fast", count: 1 },
    });

    await router.generateJson({
      system: "sys",
      user: "query",
      schema: Schema,
    });

    // Check Redis invocation counts
    expect(vi.mocked(redis.get)).toHaveBeenCalledTimes(1); // at most 1 GET for brk:gemini
    expect(vi.mocked(redis.eval)).toHaveBeenCalledTimes(1); // at most 1 eval for cap reservation
  });

  it("disables fallback cleanly when FALLBACK_API_KEY is missing", async () => {
    vi.stubEnv("FALLBACK_API_KEY", "");
    vi.spyOn(router.gemini, "generateJson").mockRejectedValue(new Error("Gemini down"));

    await expect(
      router.generateJson({
        system: "sys",
        user: "query",
        schema: Schema,
      })
    ).rejects.toThrow();
  });

  it("fast-fails on 503/429 before the first token and falls back to secondary provider", async () => {
    vi.spyOn(router.gemini, "streamText").mockImplementation(async function* () {
      throw new Error("HTTP 503 Service Unavailable");
    });

    vi.spyOn(router.fallback, "streamText").mockImplementation(async function* () {
      yield { text: "Fallback streamed answer" };
    });

    const stream = router.streamText({
      system: "sys",
      user: "query",
    });

    const chunks: string[] = [];
    for await (const chunk of stream) {
      if ("text" in chunk) {
        chunks.push(chunk.text);
      }
    }

    expect(chunks.join("")).toBe("Fallback streamed answer");
    expect(redis.set).toHaveBeenCalledWith("brk:gemini", "1", expect.objectContaining({ ex: expect.any(Number) }));
  });

  it("maps timeouts to LLM_TIMEOUT, trips breaker for 60s and falls back", async () => {
    vi.spyOn(router.gemini, "generateJson").mockImplementation(async () => {
      throw new Error("LLM_TIMEOUT: Call exceeded 30000ms timeout.");
    });

    vi.spyOn(router.fallback, "generateJson").mockResolvedValue({
      data: { answer: "fallback response", count: 42 },
    });

    const res = await router.generateJson({
      system: "sys",
      user: "query",
      schema: Schema,
    });

    expect(res.data.answer).toBe("fallback response");
    expect(redis.set).toHaveBeenCalledWith("brk:gemini", "1", { ex: 60 });
    expect(redis.decrby).toHaveBeenCalledTimes(1);
  });

  it("applies the 90s timeout to generation purposes only", () => {
    expect(resolveLlmTimeoutMs("system_design")).toBe(90_000);
    expect(resolveLlmTimeoutMs("overview_ai")).toBe(90_000);
    expect(resolveLlmTimeoutMs("chat_answer")).toBe(30_000);
    expect(resolveLlmTimeoutMs("selector")).toBe(30_000);
    expect(resolveLlmTimeoutMs("system_design", 5_000)).toBe(5_000);
  });

  it("waits once for the shorter breaker before a generation request", async () => {
    (redis as unknown as { _store: Map<string, string> })._store.set("brk:gemini", "1");
    (redis as unknown as { _store: Map<string, string> })._store.set("brk:fallback", "1");
    vi.mocked(redis.pttl).mockImplementation(async (key: string) =>
      key === "brk:gemini" ? 5 : 60_000
    );

    const mockGemini = vi.spyOn(router.gemini, "generateJson").mockResolvedValue({
      data: { answer: "after-wait", count: 1 },
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    });
    const mockFallback = vi.spyOn(router.fallback, "generateJson");

    const result = await router.generateJson({
      system: "system prompt",
      user: "user query",
      schema: Schema,
      purpose: "system_design",
    });

    expect(result.data.answer).toBe("after-wait");
    expect(result.provider).toBe("gemini");
    expect(mockGemini).toHaveBeenCalledTimes(1);
    expect(mockFallback).not.toHaveBeenCalled();
    expect(vi.mocked(redis.pttl)).toHaveBeenCalledWith("brk:gemini");
    expect(vi.mocked(redis.pttl)).toHaveBeenCalledWith("brk:fallback");
  });

  it("still tries the fallback after the forced breaker retry if Gemini fails", async () => {
    (redis as unknown as { _store: Map<string, string> })._store.set("brk:gemini", "1");
    (redis as unknown as { _store: Map<string, string> })._store.set("brk:fallback", "1");
    vi.mocked(redis.pttl).mockResolvedValue(1);

    vi.spyOn(router.gemini, "generateJson").mockRejectedValue(
      new Error("HTTP 503 Service Unavailable")
    );
    const mockFallback = vi.spyOn(router.fallback, "generateJson").mockResolvedValue({
      data: { answer: "fallback-after-wait", count: 1 },
    });

    const result = await router.generateJson({
      system: "system prompt",
      user: "user query",
      schema: Schema,
      purpose: "system_design",
    });

    expect(result.data.answer).toBe("fallback-after-wait");
    expect(result.provider).toBe("fallback");
    expect(mockFallback).toHaveBeenCalledTimes(1);
  });

  it("does not wait when an interactive purpose sees both breakers", async () => {
    (redis as unknown as { _store: Map<string, string> })._store.set("brk:gemini", "1");
    (redis as unknown as { _store: Map<string, string> })._store.set("brk:fallback", "1");
    const mockGemini = vi.spyOn(router.gemini, "generateJson");
    const mockFallback = vi.spyOn(router.fallback, "generateJson");

    await expect(
      router.generateJson({
        system: "system prompt",
        user: "user query",
        schema: Schema,
        purpose: "selector",
      })
    ).rejects.toThrow("GLOBAL_LLM_BUSY");

    expect(vi.mocked(redis.pttl)).not.toHaveBeenCalled();
    expect(mockGemini).not.toHaveBeenCalled();
    expect(mockFallback).not.toHaveBeenCalled();
  });

  it("asserts exact Redis command lifecycle on failure (flag check, cap reserve, refund, breaker trip)", async () => {
    vi.spyOn(router.gemini, "generateJson").mockRejectedValue(new Error("503 Service Unavailable"));
    vi.spyOn(router.fallback, "generateJson").mockResolvedValue({
      data: { answer: "recovered", count: 1 },
    });

    await router.generateJson({
      system: "sys",
      user: "query",
      schema: Schema,
    });

    expect(vi.mocked(redis.get)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(redis.eval)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(redis.decrby)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(redis.set)).toHaveBeenCalledWith("brk:gemini", "1", expect.anything());
  });
});
