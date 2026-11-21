import { z } from "zod";

export type LlmPurpose =
  | "chat_answer"
  | "selector"
  | "overview_ai"
  | "system_design"
  | "smoke_test"
  | "other";

export interface LlmAttempt {
  attempt: number;
  finishReason?: string;
  outputTokens?: number;
  promptTokens?: number;
  error?: string;
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  finishReason?: string;
  attempts?: LlmAttempt[];
}

export interface JsonGenerateRequest<T> {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  model?: string;
  temperature?: number; // default 0.2
  signal?: AbortSignal;
  purpose?: LlmPurpose;
  apiKey?: string; // BYOK visitor key
  /** Maximum completion tokens. Omitted when the provider default is desired. */
  maxOutputTokens?: number;
  /** Explicit per-call timeout. Falls back to the purpose default. */
  timeoutMs?: number;
}

export interface StreamTextRequest {
  system: string;
  user: string;
  model?: string;
  temperature?: number; // default 0.3
  signal?: AbortSignal;
  purpose?: LlmPurpose;
  apiKey?: string; // BYOK visitor key
}

export interface LlmProvider {
  name: "gemini" | "fallback";
  generateJson<T>(req: JsonGenerateRequest<T>): Promise<{ data: T; usage?: Usage }>;
  streamText(req: StreamTextRequest): AsyncIterable<{ text: string } | { usage: Usage }>;
}
