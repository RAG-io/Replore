import OpenAI from "openai";
import { env } from "../config/env";
import { JsonGenerateRequest, LlmProvider, StreamTextRequest, Usage } from "./types";

export class OpenAiCompatProvider implements LlmProvider {
  name = "fallback" as const;
  private client: OpenAI | null = null;

  private getClient(): OpenAI {
    if (!this.client) {
      const apiKey = env.FALLBACK_API_KEY || process.env["FALLBACK_API_KEY"] || "dummy";
      this.client = new OpenAI({
        apiKey,
        baseURL: env.FALLBACK_BASE_URL || "https://api.groq.com/openai/v1",
      });
    }
    return this.client;
  }

  async generateJson<T>(req: JsonGenerateRequest<T>): Promise<{ data: T; usage?: Usage }> {
    const openai = this.getClient();
    const model = req.model || env.FALLBACK_MODEL;

    const completion = await openai.chat.completions.create({
      model,
      messages: [
        { role: "system", content: `${req.system}\n\nIMPORTANT: Return ONLY a valid JSON object matching the requested schema. No introductory preamble or markdown code blocks.` },
        { role: "user", content: req.user },
      ],
      response_format: { type: "json_object" },
      temperature: req.temperature ?? 0.2,
    });

    const raw = completion.choices[0]?.message?.content || "{}";
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("LLM_INVALID_OUTPUT: Fallback model output could not be parsed as JSON");
    }

    const validation = req.schema.safeParse(parsed);
    if (!validation.success) {
      throw new Error("LLM_INVALID_OUTPUT: Schema validation failed: " + JSON.stringify(validation.error.issues));
    }

    return {
      data: validation.data,
      usage: completion.usage
        ? {
            promptTokens: completion.usage.prompt_tokens,
            completionTokens: completion.usage.completion_tokens,
            totalTokens: completion.usage.total_tokens,
          }
        : undefined,
    };
  }

  async *streamText(req: StreamTextRequest): AsyncIterable<{ text: string } | { usage: Usage }> {
    const openai = this.getClient();
    const model = req.model || env.FALLBACK_MODEL;

    const stream = await openai.chat.completions.create({
      model,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.user },
      ],
      stream: true,
      temperature: req.temperature ?? 0.3,
    });

    for await (const chunk of stream) {
      if (req.signal?.aborted) break;
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        yield { text: content };
      }
    }
  }
}
