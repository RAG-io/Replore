import { z } from "zod";

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface JsonGenerateRequest<T> {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  model: string;
  temperature?: number;
  apiKey?: string;
  signal?: AbortSignal;
}

export interface StreamTextRequest {
  system: string;
  user: string;
  model: string;
  temperature?: number;
  apiKey?: string;
  signal?: AbortSignal;
}

export interface LlmProvider {
  name: "gemini" | "fallback";
  generateJson<T>(req: JsonGenerateRequest<T>): Promise<{ data: T; usage?: Usage }>;
  streamText(req: StreamTextRequest): AsyncIterable<{ text: string } | { usage: Usage }>;
}
