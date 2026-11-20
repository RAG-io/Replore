import { GoogleGenAI } from "@google/genai";
import { env } from "../config/env";
import { JsonGenerateRequest, LlmProvider, StreamTextRequest, Usage } from "./types";
import { sanitizeErrorMessage } from "./redact";

function isContextLengthError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("context length") ||
    lower.includes("maximum context") ||
    lower.includes("token limit") ||
    lower.includes("too many tokens") ||
    lower.includes("exceeds the limit") ||
    lower.includes("prompt is too long")
  );
}

function reduceContext(userPrompt: string, ratio = 0.6): string {
  const targetLen = Math.floor(userPrompt.length * ratio);
  return userPrompt.slice(0, targetLen) + "\n\n[Context truncated due to model length limit]";
}

export class GeminiProvider implements LlmProvider {
  name = "gemini" as const;
  private client: GoogleGenAI | null = null;

  public getClient(customKey?: string): GoogleGenAI {
    const apiKey = customKey || env.GEMINI_API_KEY || process.env["GEMINI_API_KEY"];
    if (!apiKey) {
      throw new Error("LLM_PROVIDER_DISABLED: GEMINI_API_KEY is not configured.");
    }
    if (customKey) {
      return new GoogleGenAI({ apiKey: customKey });
    }
    if (!this.client) {
      this.client = new GoogleGenAI({ apiKey });
    }
    return this.client;
  }

  async generateJson<T>(req: JsonGenerateRequest<T>): Promise<{ data: T; usage?: Usage }> {
    if (req.signal?.aborted) {
      throw new Error("ABORTED: Request was aborted before execution.");
    }

    const ai = this.getClient(req.apiKey);
    const model = req.model || env.GEMINI_MODEL;
    let userPrompt = req.user;

    const callApi = async (uPrompt: string, temp?: number) => {
      try {
        return await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [{ text: uPrompt }] }],
          config: {
            systemInstruction: { parts: [{ text: req.system }] },
            responseMimeType: "application/json",
            temperature: temp ?? req.temperature ?? 0.2,
            maxOutputTokens: req.maxOutputTokens,
            abortSignal: req.signal,
          },
        });
      } catch (err: unknown) {
        throw new Error(sanitizeErrorMessage(err, req.apiKey));
      }
    };

    let response: Awaited<ReturnType<typeof callApi>>;
    try {
      response = await callApi(userPrompt);
    } catch (err: unknown) {
      const errMsg = (err as Error).message;
      if (isContextLengthError(errMsg)) {
        // Retry once with ~60% of context
        userPrompt = reduceContext(userPrompt, 0.6);
        response = await callApi(userPrompt);
      } else {
        throw err;
      }
    }

    const extractUsage = (res: typeof response): Usage | undefined => {
      const meta = res?.usageMetadata;
      if (!meta) return undefined;
      return {
        promptTokens: meta.promptTokenCount ?? 0,
        completionTokens: meta.candidatesTokenCount ?? 0,
        totalTokens: meta.totalTokenCount ?? 0,
      };
    };

    const rawText = response.text || "";
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (parseErr: unknown) {
      // Exactly ONE repair retry if initial JSON parse fails
      const repairPrompt = `The previous response was not valid JSON:\n${rawText}\n\nParse error: ${(parseErr as Error).message}\n\nPlease output ONLY valid JSON matching the requested schema.`;
      const retryResponse = await callApi(repairPrompt, 0.1);
      try {
        parsed = JSON.parse(retryResponse.text || "{}");
      } catch {
        throw new Error("LLM_INVALID_OUTPUT: Model output could not be parsed as JSON after repair retry.");
      }
    }

    const validation = req.schema.safeParse(parsed);
    if (!validation.success) {
      // Exactly ONE repair retry with zod validation error details
      const repairPrompt = `JSON validation failed with errors:\n${JSON.stringify(
        validation.error.issues,
        null,
        2
      )}\n\nPrevious invalid JSON:\n${JSON.stringify(parsed, null, 2)}\n\nPlease correct it to strictly match the schema. Output JSON only.`;

      const retryResponse = await callApi(repairPrompt, 0.1);
      let fixedParsed: unknown;
      try {
        fixedParsed = JSON.parse(retryResponse.text || "{}");
      } catch {
        throw new Error("LLM_INVALID_OUTPUT: Repair response was not valid JSON.");
      }

      const secondValidation = req.schema.safeParse(fixedParsed);
      if (!secondValidation.success) {
        throw new Error(
          "LLM_INVALID_OUTPUT: Schema validation failed after repair retry: " +
            JSON.stringify(secondValidation.error.issues)
        );
      }

      return {
        data: secondValidation.data,
        usage: extractUsage(retryResponse),
      };
    }

    return {
      data: validation.data,
      usage: extractUsage(response),
    };
  }

  async *streamText(req: StreamTextRequest): AsyncIterable<{ text: string } | { usage: Usage }> {
    if (req.signal?.aborted) {
      return;
    }

    const ai = this.getClient(req.apiKey);
    const model = req.model || env.GEMINI_MODEL;
    let userPrompt = req.user;

    const startStream = async (uPrompt: string) => {
      try {
        return await ai.models.generateContentStream({
          model,
          contents: [{ role: "user", parts: [{ text: uPrompt }] }],
          config: {
            systemInstruction: { parts: [{ text: req.system }] },
            temperature: req.temperature ?? 0.3,
            abortSignal: req.signal,
          },
        });
      } catch (err: unknown) {
        throw new Error(sanitizeErrorMessage(err, req.apiKey));
      }
    };

    let stream: Awaited<ReturnType<typeof startStream>>;
    try {
      stream = await startStream(userPrompt);
    } catch (err: unknown) {
      const errMsg = (err as Error).message;
      if (isContextLengthError(errMsg)) {
        userPrompt = reduceContext(userPrompt, 0.6);
        stream = await startStream(userPrompt);
      } else {
        throw err;
      }
    }

    let lastUsage: Usage | undefined;
    try {
      for await (const chunk of stream) {
        if (req.signal?.aborted) {
          break;
        }
        if (chunk.usageMetadata) {
          lastUsage = {
            promptTokens: chunk.usageMetadata.promptTokenCount ?? 0,
            completionTokens: chunk.usageMetadata.candidatesTokenCount ?? 0,
            totalTokens: chunk.usageMetadata.totalTokenCount ?? 0,
          };
        }
        if (chunk.text) {
          yield { text: chunk.text };
        }
      }
    } catch (err: unknown) {
      throw new Error(sanitizeErrorMessage(err, req.apiKey));
    }

    if (lastUsage) {
      yield { usage: lastUsage };
    }
  }
}
