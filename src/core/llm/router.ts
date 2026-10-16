import { GeminiProvider } from "./gemini";
import { OpenAiCompatProvider } from "./openai-compat";
import { JsonGenerateRequest, StreamTextRequest, Usage } from "./types";
import { env } from "../config/env";

export class LlmRouter {
  private gemini = new GeminiProvider();
  private fallback = new OpenAiCompatProvider();
  private breaker: { [provider: string]: number } = {};

  private isBroken(provider: string): boolean {
    const expiresAt = this.breaker[provider];
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
      delete this.breaker[provider];
      return false;
    }
    return true;
  }

  private tripBreaker(provider: string, durationSec = 60) {
    this.breaker[provider] = Date.now() + durationSec * 1000;
  }

  async generateJson<T>(req: JsonGenerateRequest<T>): Promise<{ data: T; usage?: Usage }> {
    // Try primary if key available and breaker not tripped
    const geminiKey = req.apiKey || env.GEMINI_API_KEY || process.env["GEMINI_API_KEY"];
    if (geminiKey && !this.isBroken("gemini")) {
      try {
        return await this.gemini.generateJson(req);
      } catch (err: unknown) {
        console.warn("Primary LLM (Gemini) failed, trying fallback:", (err as Error).message);
        this.tripBreaker("gemini", 60);
      }
    }

    // Try fallback
    const fallbackKey = env.FALLBACK_API_KEY || process.env["FALLBACK_API_KEY"];
    if (fallbackKey && !this.isBroken("fallback")) {
      try {
        return await this.fallback.generateJson(req);
      } catch (err: unknown) {
        this.tripBreaker("fallback", 60);
        throw err;
      }
    }

    // If no keys configured or both failed
    throw new Error(
      "LLM_UNAVAILABLE: No available LLM provider could fulfill the request. Please configure GEMINI_API_KEY or FALLBACK_API_KEY."
    );
  }

  async *streamText(req: StreamTextRequest): AsyncIterable<{ text: string } | { usage: Usage }> {
    const geminiKey = req.apiKey || env.GEMINI_API_KEY || process.env["GEMINI_API_KEY"];
    let primaryFailed = false;

    if (geminiKey && !this.isBroken("gemini")) {
      try {
        const stream = this.gemini.streamText(req);
        for await (const chunk of stream) {
          yield chunk;
        }
        return;
      } catch (err: unknown) {
        console.warn("Primary LLM stream failed:", (err as Error).message);
        this.tripBreaker("gemini", 60);
        primaryFailed = true;
      }
    } else {
      primaryFailed = true;
    }

    if (primaryFailed) {
      const fallbackKey = env.FALLBACK_API_KEY || process.env["FALLBACK_API_KEY"];
      if (fallbackKey && !this.isBroken("fallback")) {
        const stream = this.fallback.streamText(req);
        for await (const chunk of stream) {
          yield chunk;
        }
        return;
      }
      throw new Error(
        "LLM_UNAVAILABLE: No LLM provider is currently available to stream text. Please provide GEMINI_API_KEY or FALLBACK_API_KEY."
      );
    }
  }
}

export const llmRouter = new LlmRouter();
