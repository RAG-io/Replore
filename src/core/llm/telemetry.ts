/**
 * Replore — LLM Call Telemetry.
 *
 * Asynchronously logs metadata to `llm_calls` table without delaying client responses.
 * STRICT PRIVACY: NEVER stores prompt text, completion text, repository code, or API keys.
 */

import { db } from "../db/client";
import { llmCalls } from "../db/schema";
import { redactSecrets } from "./redact";

export interface LogLlmCallParams {
  provider: "gemini" | "fallback";
  model: string;
  purpose: string;
  tokensIn?: number;
  tokensOut?: number;
  latencyMs: number;
  status: "success" | "error" | "rate_limited" | "invalid_output" | "aborted" | "context_length";
  /**
   * Visitor-supplied key was used. The table has no dedicated column, so the
   * flag is carried in the purpose value (e.g. "byok:chat_answer"). The key
   * itself is never stored.
   */
  byok?: boolean;
}

function purposeWithByokFlag(purpose: string, byok?: boolean): string {
  return byok ? `byok:${purpose}` : purpose;
}

export function logLlmCall(params: LogLlmCallParams): void {
  // Fire-and-forget asynchronous insert. Must never throw or block callers.
  Promise.resolve().then(async () => {
    try {
      await db.insert(llmCalls).values({
        provider: redactSecrets(params.provider),
        model: redactSecrets(params.model),
        purpose: redactSecrets(purposeWithByokFlag(params.purpose, params.byok)),
        tokensIn: params.tokensIn ?? null,
        tokensOut: params.tokensOut ?? null,
        latencyMs: Math.max(0, Math.round(params.latencyMs)),
        status: params.status,
      });
    } catch (err: unknown) {
      if (process.env.NODE_ENV !== "test") {
        console.warn("[telemetry] llm_calls insert skipped:", (err as Error).message);
      }
    }
  });
}

