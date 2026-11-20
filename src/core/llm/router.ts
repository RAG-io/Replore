import { GeminiProvider } from "./gemini";
import { OpenAiCompatProvider } from "./openai-compat";
import { JsonGenerateRequest, LlmPurpose, StreamTextRequest, Usage } from "./types";
import { env } from "../config/env";
import { redis } from "../redis/client";
import { RESERVE_COUNTER_LUA } from "../quota/lua";
import { logLlmCall } from "./telemetry";
import { sanitizeErrorMessage } from "./redact";

function getUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function getSecondsToUtcMidnight(): number {
  const now = new Date();
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return Math.max(60, Math.floor((midnight.getTime() - now.getTime()) / 1000));
}

function parseRetryAfter(err: unknown): number {
  const e = err as Record<string, unknown> | null | undefined;
  const resObj = e?.response as Record<string, unknown> | undefined;
  const resHeaders = resObj?.headers as { get?: (k: string) => string } | undefined;
  const retryHeader =
    typeof resHeaders?.get === "function"
      ? resHeaders.get("retry-after")
      : (e?.headers as Record<string, string> | undefined)?.["retry-after"];

  if (retryHeader) {
    const seconds = parseInt(retryHeader, 10);
    if (!isNaN(seconds) && seconds > 0) {
      return Math.min(seconds, 300);
    }
  }
  return 60;
}

function shouldTripBreaker(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("LLM_INVALID_OUTPUT") || msg.includes("ABORTED")) {
    return false;
  }
  const lower = msg.toLowerCase();
  return (
    lower.includes("429") ||
    lower.includes("rate limit") ||
    lower.includes("resource_exhausted") ||
    lower.includes("500") ||
    lower.includes("502") ||
    lower.includes("503") ||
    lower.includes("504") ||
    lower.includes("timeout") ||
    lower.includes("llm_timeout") ||
    lower.includes("econnreset") ||
    lower.includes("econnrefused") ||
    lower.includes("overloaded")
  );
}

const FIRST_TOKEN_TIMEOUT_MS = 15000;
const GENERATION_TIMEOUT_MS = 90_000;
const BREAKER_MAX_WAIT_MS = 20_000;
const GENERATION_PURPOSES = new Set<LlmPurpose>(["system_design", "overview_ai"]);

/**
 * Non-interactive generation gets a longer budget than chat. A request-level
 * override wins over both, so callers can tune a single call without changing
 * the interactive defaults.
 */
export function resolveLlmTimeoutMs(
  purpose: LlmPurpose | undefined,
  overrideMs?: number
): number {
  if (overrideMs && overrideMs > 0) return overrideMs;
  if (purpose && GENERATION_PURPOSES.has(purpose)) return GENERATION_TIMEOUT_MS;
  return env.LLM_TIMEOUT_MS || 30000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  parentSignal?: AbortSignal
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onParentAbort = () => {
    controller.abort();
  };
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      controller.abort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }

  try {
    return await fn(controller.signal);
  } catch (err: unknown) {
    if (timedOut) {
      throw new Error(`LLM_TIMEOUT: Call exceeded ${timeoutMs}ms timeout.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (parentSignal) {
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  }
}

async function* withStreamTimeouts(
  streamFactory: (signal: AbortSignal) => AsyncIterable<{ text: string } | { usage: Usage }>,
  callTimeoutMs: number,
  firstTokenTimeoutMs: number,
  parentSignal?: AbortSignal
): AsyncIterable<{ text: string } | { usage: Usage }> {
  const controller = new AbortController();
  let callTimedOut = false;
  let firstTokenTimedOut = false;
  let hasReceivedFirstToken = false;

  const callTimer = setTimeout(() => {
    callTimedOut = true;
    controller.abort();
  }, callTimeoutMs);

  let firstTokenTimer: NodeJS.Timeout | null = setTimeout(() => {
    if (!hasReceivedFirstToken) {
      firstTokenTimedOut = true;
      controller.abort();
    }
  }, firstTokenTimeoutMs);

  const onParentAbort = () => {
    controller.abort();
  };
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(callTimer);
      if (firstTokenTimer) clearTimeout(firstTokenTimer);
      controller.abort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }

  try {
    const stream = streamFactory(controller.signal);
    for await (const chunk of stream) {
      if (!hasReceivedFirstToken && "text" in chunk && chunk.text.length > 0) {
        hasReceivedFirstToken = true;
        if (firstTokenTimer) {
          clearTimeout(firstTokenTimer);
          firstTokenTimer = null;
        }
      }
      yield chunk;
    }
  } catch (err: unknown) {
    if (firstTokenTimedOut) {
      throw new Error(`LLM_TIMEOUT: Time to first token exceeded ${firstTokenTimeoutMs}ms.`);
    }
    if (callTimedOut) {
      throw new Error(`LLM_TIMEOUT: Stream call exceeded ${callTimeoutMs}ms timeout.`);
    }
    throw err;
  } finally {
    clearTimeout(callTimer);
    if (firstTokenTimer) clearTimeout(firstTokenTimer);
    if (parentSignal) {
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  }
}

export class LlmRouter {
  public gemini = new GeminiProvider();
  public fallback = new OpenAiCompatProvider();

  /** Check if breaker flag brk:{provider} is active in Redis (max 1 Redis GET per provider) */
  private async isProviderBroken(provider: "gemini" | "fallback"): Promise<boolean> {
    try {
      const val = await redis.get(`brk:${provider}`);
      return !!val;
    } catch {
      return false;
    }
  }

  /** Remaining breaker TTL in milliseconds, or null when unavailable. */
  private async breakerRemainingMs(provider: "gemini" | "fallback"): Promise<number | null> {
    try {
      const ttl = await redis.pttl(`brk:${provider}`);
      if (typeof ttl !== "number" || ttl < 0) return null;
      return ttl;
    } catch {
      return null;
    }
  }

  /**
   * Waits once for the shorter breaker to clear when both providers are blocked.
   * The wait is capped so a generation request cannot hang indefinitely.
   */
  private async waitForBreakerRetry(): Promise<void> {
    const [geminiMs, fallbackMs] = await Promise.all([
      this.breakerRemainingMs("gemini"),
      this.breakerRemainingMs("fallback"),
    ]);
    const known = [geminiMs, fallbackMs].filter((value): value is number => value !== null);
    if (known.length === 0) return;
    const waitMs = Math.min(Math.min(...known), BREAKER_MAX_WAIT_MS);
    if (waitMs > 0) await sleep(waitMs);
  }

  /** Trip Redis breaker flag brk:{provider} for durationSec */
  private async tripBreaker(provider: "gemini" | "fallback", durationSec: number): Promise<void> {
    try {
      await redis.set(`brk:${provider}`, "1", { ex: durationSec });
    } catch {
      // non-fatal if Redis write fails
    }
  }

  /** Reserve 1 daily global cap request via RESERVE_COUNTER_LUA */
  private async reserveGlobalCap(
    provider: "gemini" | "fallback"
  ): Promise<{ allowed: boolean; key: string }> {
    const day = getUtcDay();
    const key = `g:llm:${provider}:${day}`;
    const limit =
      provider === "gemini"
        ? env.GLOBAL_LLM_DAILY_CAP_GEMINI
        : env.GLOBAL_LLM_DAILY_CAP_FALLBACK;
    const ttl = getSecondsToUtcMidnight() + 3600;

    try {
      const res = (await redis.eval(
        RESERVE_COUNTER_LUA,
        [key],
        [1, limit, ttl]
      )) as [number, number];

      const allowed = res[0] === 1;
      return { allowed, key };
    } catch {
      // Fail closed for global caps if Redis unavailable per degradation matrix
      return { allowed: false, key };
    }
  }

  /** Refund 1 reserved global cap request if provider fails before producing output */
  private async refundGlobalCap(key: string): Promise<void> {
    try {
      await redis.decrby(key, 1);
    } catch {
      // best-effort refund
    }
  }

  async generateJson<T>(
    req: JsonGenerateRequest<T>
  ): Promise<{ data: T; usage?: Usage; provider: "gemini" | "fallback" }> {
    const purpose = req.purpose || "other";
    const callTimeoutMs = resolveLlmTimeoutMs(purpose, req.timeoutMs);

    // ── 1. BYOK Mode (Visitor Gemini Key) ──────────────────────────────────

    if (req.apiKey) {
      const start = Date.now();
      const model = req.model || env.GEMINI_MODEL;
      try {
        const result = await withTimeout(
          (sig) => this.gemini.generateJson({ ...req, signal: sig }),
          callTimeoutMs,
          req.signal
        );
        logLlmCall({
          provider: "gemini",
          model,
          purpose,
          tokensIn: result.usage?.promptTokens,
          tokensOut: result.usage?.completionTokens,
          latencyMs: Date.now() - start,
          status: "success",
          byok: true,
        });
        return { ...result, provider: "gemini" };
      } catch (err: unknown) {
        logLlmCall({
          provider: "gemini",
          model,
          purpose,
          latencyMs: Date.now() - start,
          status: "error",
          byok: true,
        });
        // With BYOK, use visitor key directly without fallback provider, surfacing provider error.
        throw new Error(sanitizeErrorMessage(err, req.apiKey));
      }
    }

    // ── 2. Primary Provider: Google Gemini ────────────────────────────────
    const geminiConfigured = !!(process.env["GEMINI_API_KEY"] ?? env.GEMINI_API_KEY);
    const fallbackConfigured = !!(process.env["FALLBACK_API_KEY"] ?? env.FALLBACK_API_KEY);
    let geminiBroken = await this.isProviderBroken("gemini");
    let fallbackBroken = geminiBroken ? await this.isProviderBroken("fallback") : false;
    let forcedBreakerRetry = false;

    if (
      geminiConfigured &&
      fallbackConfigured &&
      geminiBroken &&
      fallbackBroken &&
      GENERATION_PURPOSES.has(purpose)
    ) {
      await this.waitForBreakerRetry();
      geminiBroken = false;
      fallbackBroken = false;
      forcedBreakerRetry = true;
    }

    if (geminiConfigured && !geminiBroken) {
      const cap = await this.reserveGlobalCap("gemini");
      if (cap.allowed) {
        const start = Date.now();
        const model = req.model || env.GEMINI_MODEL;
        try {
          const result = await withTimeout(
            (sig) => this.gemini.generateJson({ ...req, signal: sig }),
            callTimeoutMs,
            req.signal
          );
          logLlmCall({
            provider: "gemini",
            model,
            purpose,
            tokensIn: result.usage?.promptTokens,
            tokensOut: result.usage?.completionTokens,
            latencyMs: Date.now() - start,
            status: "success",
          });
          return { ...result, provider: "gemini" };
        } catch (err: unknown) {
          await this.refundGlobalCap(cap.key);
          const duration = parseRetryAfter(err);
          if (shouldTripBreaker(err)) {
            await this.tripBreaker("gemini", duration);
          }
          logLlmCall({
            provider: "gemini",
            model,
            purpose,
            latencyMs: Date.now() - start,
            status: shouldTripBreaker(err) ? "rate_limited" : "error",
          });
          if (!forcedBreakerRetry) {
            fallbackBroken = await this.isProviderBroken("fallback");
          }
        }
      }
    }

    // ── 3. Fallback Provider: OpenAI-Compatible (Groq / OpenRouter) ────────
    if (fallbackConfigured && !fallbackBroken) {
      const cap = await this.reserveGlobalCap("fallback");
      if (!cap.allowed) {
        throw new Error("GLOBAL_LLM_BUSY: Global daily LLM limit reached for fallback provider.");
      }

      const start = Date.now();
      const fallbackModel = env.FALLBACK_MODEL;
      try {
        const result = await withTimeout(
          (sig) => this.fallback.generateJson({ ...req, model: fallbackModel, signal: sig }),
          callTimeoutMs,
          req.signal
        );
        logLlmCall({
          provider: "fallback",
          model: fallbackModel,
          purpose,
          tokensIn: result.usage?.promptTokens,
          tokensOut: result.usage?.completionTokens,
          latencyMs: Date.now() - start,
          status: "success",
        });
        return { ...result, provider: "fallback" };
      } catch (err: unknown) {
        await this.refundGlobalCap(cap.key);
        const duration = parseRetryAfter(err);
        if (shouldTripBreaker(err)) {
          await this.tripBreaker("fallback", duration);
        }
        logLlmCall({
          provider: "fallback",
          model: fallbackModel,
          purpose,
          latencyMs: Date.now() - start,
          status: shouldTripBreaker(err) ? "rate_limited" : "error",
        });
        throw new Error(sanitizeErrorMessage(err));
      }
    }

    // If both providers are broken / unconfigured / over cap
    if (!geminiConfigured && !fallbackConfigured) {
      throw new Error(
        "LLM_UNAVAILABLE: No LLM provider is configured. Please configure GEMINI_API_KEY or FALLBACK_API_KEY."
      );
    }

    throw new Error(
      "GLOBAL_LLM_BUSY: All configured LLM providers are currently busy or rate-limited. Please try again later."
    );
  }

  async *streamText(req: StreamTextRequest): AsyncIterable<{ text: string } | { usage: Usage }> {
    const purpose = req.purpose || "other";
    const callTimeoutMs = resolveLlmTimeoutMs(purpose);

    // ── 1. BYOK Mode (Visitor Gemini Key) ──────────────────────────────────
    if (req.apiKey) {
      const start = Date.now();
      const model = req.model || env.GEMINI_MODEL;
      let totalTokensIn: number | undefined;
      let totalTokensOut: number | undefined;

      try {
        const stream = withStreamTimeouts(
          (sig) => this.gemini.streamText({ ...req, signal: sig }),
          callTimeoutMs,
          FIRST_TOKEN_TIMEOUT_MS,
          req.signal
        );
        for await (const chunk of stream) {
          if ("usage" in chunk) {
            totalTokensIn = chunk.usage.promptTokens;
            totalTokensOut = chunk.usage.completionTokens;
          }
          yield chunk;
        }
        logLlmCall({
          provider: "gemini",
          model,
          purpose,
          tokensIn: totalTokensIn,
          tokensOut: totalTokensOut,
          latencyMs: Date.now() - start,
          status: "success",
          byok: true,
        });
        return;
      } catch (err: unknown) {
        logLlmCall({
          provider: "gemini",
          model,
          purpose,
          latencyMs: Date.now() - start,
          status: "error",
          byok: true,
        });
        // With BYOK, use visitor key directly without fallback provider, surfacing provider error.
        throw new Error(sanitizeErrorMessage(err, req.apiKey));
      }
    }

    // ── 2. Primary Provider: Google Gemini ────────────────────────────────
    const geminiConfigured = !!(process.env["GEMINI_API_KEY"] ?? env.GEMINI_API_KEY);
    const geminiBroken = await this.isProviderBroken("gemini");

    if (geminiConfigured && !geminiBroken) {
      const cap = await this.reserveGlobalCap("gemini");
      if (cap.allowed) {
        const start = Date.now();
        const model = req.model || env.GEMINI_MODEL;
        let emittedAnyText = false;
        let totalTokensIn: number | undefined;
        let totalTokensOut: number | undefined;

        try {
          const stream = withStreamTimeouts(
            (sig) => this.gemini.streamText({ ...req, signal: sig }),
            callTimeoutMs,
            FIRST_TOKEN_TIMEOUT_MS,
            req.signal
          );
          for await (const chunk of stream) {
            if ("text" in chunk && chunk.text.length > 0) {
              emittedAnyText = true;
            }
            if ("usage" in chunk) {
              totalTokensIn = chunk.usage.promptTokens;
              totalTokensOut = chunk.usage.completionTokens;
            }
            yield chunk;
          }

          logLlmCall({
            provider: "gemini",
            model,
            purpose,
            tokensIn: totalTokensIn,
            tokensOut: totalTokensOut,
            latencyMs: Date.now() - start,
            status: "success",
          });
          return;
        } catch (err: unknown) {
          // Never switch providers mid-stream after text was emitted to avoid corrupted output.
          if (emittedAnyText) {
            logLlmCall({
              provider: "gemini",
              model,
              purpose,
              latencyMs: Date.now() - start,
              status: "error",
            });
            throw new Error(
              "STREAM_ERROR: LLM generation was interrupted after partial output was produced. Please retry."
            );
          }

          // If no text was emitted yet, refund global cap and fall back
          await this.refundGlobalCap(cap.key);
          const duration = parseRetryAfter(err);
          if (shouldTripBreaker(err)) {
            await this.tripBreaker("gemini", duration);
          }
          logLlmCall({
            provider: "gemini",
            model,
            purpose,
            latencyMs: Date.now() - start,
            status: shouldTripBreaker(err) ? "rate_limited" : "error",
          });
        }
      }
    }

    // ── 3. Fallback Provider: OpenAI-Compatible ───────────────────────────
    const fallbackConfigured = !!(process.env["FALLBACK_API_KEY"] ?? env.FALLBACK_API_KEY);
    const fallbackBroken = await this.isProviderBroken("fallback");

    if (fallbackConfigured && !fallbackBroken) {
      const cap = await this.reserveGlobalCap("fallback");
      if (!cap.allowed) {
        throw new Error("GLOBAL_LLM_BUSY: Global daily LLM limit reached for fallback provider.");
      }

      const start = Date.now();
      const fallbackModel = env.FALLBACK_MODEL;
      let emittedAnyText = false;
      let totalTokensIn: number | undefined;
      let totalTokensOut: number | undefined;

      try {
        const stream = withStreamTimeouts(
          (sig) => this.fallback.streamText({ ...req, model: fallbackModel, signal: sig }),
          callTimeoutMs,
          FIRST_TOKEN_TIMEOUT_MS,
          req.signal
        );
        for await (const chunk of stream) {
          if ("text" in chunk && chunk.text.length > 0) {
            emittedAnyText = true;
          }
          if ("usage" in chunk) {
            totalTokensIn = chunk.usage.promptTokens;
            totalTokensOut = chunk.usage.completionTokens;
          }
          yield chunk;
        }

        logLlmCall({
          provider: "fallback",
          model: fallbackModel,
          purpose,
          tokensIn: totalTokensIn,
          tokensOut: totalTokensOut,
          latencyMs: Date.now() - start,
          status: "success",
        });
        return;
      } catch (err: unknown) {
        if (!emittedAnyText) {
          await this.refundGlobalCap(cap.key);
        }
        const duration = parseRetryAfter(err);
        if (shouldTripBreaker(err)) {
          await this.tripBreaker("fallback", duration);
        }
        logLlmCall({
          provider: "fallback",
          model: fallbackModel,
          purpose,
          latencyMs: Date.now() - start,
          status: shouldTripBreaker(err) ? "rate_limited" : "error",
        });
        throw new Error(sanitizeErrorMessage(err));
      }
    }

    if (!geminiConfigured && !fallbackConfigured) {
      throw new Error(
        "LLM_UNAVAILABLE: No LLM provider is currently available to stream text. Please provide GEMINI_API_KEY or FALLBACK_API_KEY."
      );
    }

    throw new Error(
      "GLOBAL_LLM_BUSY: All configured LLM providers are currently busy or rate-limited. Please try again later."
    );
  }
}

export const llmRouter = new LlmRouter();
