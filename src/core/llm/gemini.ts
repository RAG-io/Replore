import { GoogleGenAI } from "@google/genai";
import { env } from "../config/env";
import { JsonGenerateRequest, LlmProvider, StreamTextRequest, Usage } from "./types";

export class GeminiProvider implements LlmProvider {
  name = "gemini" as const;
  private client: GoogleGenAI | null = null;

  private getClient(customKey?: string): GoogleGenAI {
    const apiKey = customKey || env.GEMINI_API_KEY || process.env["GEMINI_API_KEY"];
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not set. Please set GEMINI_API_KEY in your environment.");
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
    const ai = this.getClient(req.apiKey);
    const model = req.model || env.GEMINI_CHAT_MODEL;

    const response = await ai.models.generateContent({
      model,
      contents: [{ role: "user", parts: [{ text: req.user }] }],
      config: {
        systemInstruction: { parts: [{ text: req.system }] },
        responseMimeType: "application/json",
        temperature: req.temperature ?? 0.2,
      },
    });

    const rawText = response.text || "";
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // One repair retry if JSON parse fails
      const repairPrompt = `The previous response was not valid JSON:\n${rawText}\n\nPlease output ONLY valid JSON matching the requested schema.`;
      const retryResponse = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: repairPrompt }] }],
        config: {
          systemInstruction: { parts: [{ text: req.system }] },
          responseMimeType: "application/json",
          temperature: 0.1,
        },
      });
      parsed = JSON.parse(retryResponse.text || "{}");
    }

    const validation = req.schema.safeParse(parsed);
    if (!validation.success) {
      // One repair retry with zod validation error
      const repairPrompt = `JSON validation failed with errors:\n${JSON.stringify(
        validation.error.issues,
        null,
        2
      )}\n\nPrevious invalid JSON:\n${JSON.stringify(parsed, null, 2)}\n\nPlease correct it to strictly match the schema. Output JSON only.`;

      const retryResponse = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: repairPrompt }] }],
        config: {
          systemInstruction: { parts: [{ text: req.system }] },
          responseMimeType: "application/json",
          temperature: 0.1,
        },
      });

      const fixedParsed = JSON.parse(retryResponse.text || "{}");
      const secondValidation = req.schema.safeParse(fixedParsed);
      if (!secondValidation.success) {
        throw new Error("LLM_INVALID_OUTPUT: Schema validation failed after repair retry: " + JSON.stringify(secondValidation.error.issues));
      }
      return { data: secondValidation.data };
    }

    return { data: validation.data };
  }

  async *streamText(req: StreamTextRequest): AsyncIterable<{ text: string } | { usage: Usage }> {
    const ai = this.getClient(req.apiKey);
    const model = req.model || env.GEMINI_CHAT_MODEL;

    const stream = await ai.models.generateContentStream({
      model,
      contents: [{ role: "user", parts: [{ text: req.user }] }],
      config: {
        systemInstruction: { parts: [{ text: req.system }] },
        temperature: req.temperature ?? 0.3,
      },
    });

    for await (const chunk of stream) {
      if (req.signal?.aborted) {
        break;
      }
      if (chunk.text) {
        yield { text: chunk.text };
      }
    }
  }
}
