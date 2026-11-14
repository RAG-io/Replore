import { GeminiProvider } from "./gemini";
import { OpenAiCompatProvider } from "./openai-compat";
import { JsonGenerateRequest, StreamTextRequest, Usage } from "./types";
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
    lower.includes("econnreset") ||
    lower.includes("econnrefused") ||
    lower.includes("overloaded")
  );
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

  async generateJson<T>(req: JsonGenerateRequest<T>): Promise<{ data: T; usage?: Usage }> {
    const purpose = req.purpose || "other";

    // ── 1. BYOK Mode (Visitor Gemini Key) ──────────────────────────────────
    if (req.apiKey) {
      const start = Date.now();
      const model = req.model || env.GEMINI_MODEL;
      try {
        const result = await this.gemini.generateJson(req);
        logLlmCall({
          provider: "gemini",
          model,
          purpose,
          tokensIn: result.usage?.promptTokens,
          tokensOut: result.usage?.completionTokens,
          latencyMs: Date.now() - start,
          status: "success",
        });
        return result;
      } catch (err: unknown) {
        logLlmCall({
          provider: "gemini",
          model,
          purpose,
          latencyMs: Date.now() - start,
          status: "error",
        });
        // With BYOK, use visitor key directly without fallback provider, surfacing provider error.
        throw new Error(sanitizeErrorMessage(err, req.apiKey));
      }
    }

    // ── 2. Primary Provider: Google Gemini ────────────────────────────────
    const geminiConfigured = !!(env.GEMINI_API_KEY || process.env["GEMINI_API_KEY"]);
    const geminiBroken = await this.isProviderBroken("gemini");

    if (geminiConfigured && !geminiBroken) {
      const cap = await this.reserveGlobalCap("gemini");
      if (cap.allowed) {
        const start = Date.now();
        const model = req.model || env.GEMINI_MODEL;
        try {
          const result = await this.gemini.generateJson(req);
          logLlmCall({
            provider: "gemini",
            model,
            purpose,
            tokensIn: result.usage?.promptTokens,
            tokensOut: result.usage?.completionTokens,
            latencyMs: Date.now() - start,
            status: "success",
          });
          return result;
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
        }
      }
    }

    // ── 3. Fallback Provider: OpenAI-Compatible (Groq / OpenRouter) ────────
    const fallbackConfigured = !!(env.FALLBACK_API_KEY || process.env["FALLBACK_API_KEY"]);
    const fallbackBroken = await this.isProviderBroken("fallback");

    if (fallbackConfigured && !fallbackBroken) {
      const cap = await this.reserveGlobalCap("fallback");
      if (!cap.allowed) {
        throw new Error("GLOBAL_LLM_BUSY: Global daily LLM limit reached for fallback provider.");
      }

      const start = Date.now();
      const model = req.model || env.FALLBACK_MODEL;
      try {
        const result = await this.fallback.generateJson(req);
        logLlmCall({
          provider: "fallback",
          model,
          purpose,
          tokensIn: result.usage?.promptTokens,
          tokensOut: result.usage?.completionTokens,
          latencyMs: Date.now() - start,
          status: "success",
        });
        return result;
      } catch (err: unknown) {
        await this.refundGlobalCap(cap.key);
        const duration = parseRetryAfter(err);
        if (shouldTripBreaker(err)) {
          await this.tripBreaker("fallback", duration);
        }
        logLlmCall({
          provider: "fallback",
          model,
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

    // ── 1. BYOK Mode (Visitor Gemini Key) ──────────────────────────────────
    if (req.apiKey) {
      const start = Date.now();
      const model = req.model || env.GEMINI_MODEL;
      let totalTokensIn: number | undefined;
      let totalTokensOut: number | undefined;

      try {
        const stream = this.gemini.streamText(req);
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
        });
        return;
      } catch (err: unknown) {
        logLlmCall({
          provider: "gemini",
          model,
          purpose,
          latencyMs: Date.now() - start,
          status: "error",
        });
        // With BYOK, use visitor key directly without fallback provider, surfacing provider error.
        throw new Error(sanitizeErrorMessage(err, req.apiKey));
      }
    }

    // ── 2. Primary Provider: Google Gemini ────────────────────────────────
    const geminiConfigured = !!(env.GEMINI_API_KEY || process.env["GEMINI_API_KEY"]);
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
          const stream = this.gemini.streamText(req);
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
    const fallbackConfigured = !!(env.FALLBACK_API_KEY || process.env["FALLBACK_API_KEY"]);
    const fallbackBroken = await this.isProviderBroken("fallback");

    if (fallbackConfigured && !fallbackBroken) {
      const cap = await this.reserveGlobalCap("fallback");
      if (!cap.allowed) {
        throw new Error("GLOBAL_LLM_BUSY: Global daily LLM limit reached for fallback provider.");
      }

      const start = Date.now();
      const model = req.model || env.FALLBACK_MODEL;
      let emittedAnyText = false;
      let totalTokensIn: number | undefined;
      let totalTokensOut: number | undefined;

      try {
        const stream = this.fallback.streamText(req);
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
          model,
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
          model,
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
