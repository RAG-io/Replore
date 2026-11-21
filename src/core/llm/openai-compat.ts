import OpenAI from "openai";
import { env } from "../config/env";
import { JsonGenerateRequest, LlmAttempt, LlmProvider, StreamTextRequest, Usage } from "./types";
import { sanitizeErrorMessage } from "./redact";

function isContextLengthError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("context length") ||
    lower.includes("maximum context") ||
    lower.includes("token limit") ||
    lower.includes("too many tokens") ||
    lower.includes("exceeds the limit") ||
    lower.includes("prompt is too long") ||
    lower.includes("request too large") ||
    lower.includes("tokens per minute") ||
    lower.includes("tpm")
  );
}

function reduceContext(userPrompt: string, ratio = 0.6): string {
  const targetLen = Math.floor(userPrompt.length * ratio);
  return userPrompt.slice(0, targetLen) + "\n\n[Context truncated due to model length limit]";
}

export class OpenAiCompatProvider implements LlmProvider {
  name = "fallback" as const;
  private client: OpenAI | null = null;

  public getClient(): OpenAI {
    const apiKey = env.FALLBACK_API_KEY || process.env["FALLBACK_API_KEY"];
    if (!apiKey) {
      throw new Error("LLM_PROVIDER_DISABLED: FALLBACK_API_KEY is not configured.");
    }
    if (!this.client) {
      this.client = new OpenAI({
        apiKey,
        baseURL: env.FALLBACK_BASE_URL || "https://api.groq.com/openai/v1",
      });
    }
    return this.client;
  }

  async generateJson<T>(req: JsonGenerateRequest<T>): Promise<{ data: T; usage?: Usage }> {
    if (req.signal?.aborted) {
      throw new Error("ABORTED: Request was aborted before execution.");
    }

    const openai = this.getClient();
    const model = req.model || env.FALLBACK_MODEL;
    let userPrompt = req.user;

    const callApi = async (
      uPrompt: string,
      forcePromptJson = false,
      temp?: number,
      allowReasoning = true
    ): Promise<OpenAI.Chat.Completions.ChatCompletion> => {
      const systemMessage = forcePromptJson
        ? `${req.system}\n\nIMPORTANT: Return ONLY a valid JSON object matching the requested schema. Do not enclose in markdown code fences. No other text.`
        : req.system;

      let responseFormat: Parameters<typeof openai.chat.completions.create>[0]["response_format"] =
        forcePromptJson ? undefined : { type: "json_object" };

      if (!forcePromptJson && req.purpose === "system_design") {
        responseFormat = {
          type: "json_schema",
          json_schema: {
            name: "system_design",
            strict: true,
            schema: {
              type: "object",
              properties: {
                title: { type: "string" },
                summary: { type: "string" },
                components: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      name: { type: "string" },
                      role: { type: "string" },
                      kind: {
                        type: "string",
                        enum: [
                          "ui",
                          "api",
                          "service",
                          "data",
                          "infra",
                          "library",
                          "cli",
                          "external",
                          "other",
                        ],
                      },
                      paths: { type: "array", items: { type: "string" } },
                    },
                    required: ["id", "name", "role", "kind", "paths"],
                    additionalProperties: false,
                  },
                },
                edges: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      from: { type: "string" },
                      to: { type: "string" },
                      kind: {
                        type: "string",
                        enum: [
                          "calls",
                          "imports",
                          "reads",
                          "writes",
                          "renders",
                          "configures",
                          "other",
                        ],
                      },
                      label: { type: "string" },
                    },
                    required: ["from", "to", "kind", "label"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["title", "summary", "components", "edges"],
              additionalProperties: false,
            },
          },
        } as Parameters<typeof openai.chat.completions.create>[0]["response_format"];
      }

      const params: Parameters<typeof openai.chat.completions.create>[0] = {
        model,
        messages: [
          { role: "system", content: systemMessage },
          { role: "user", content: uPrompt },
        ],
        response_format: responseFormat,
        temperature: temp ?? req.temperature ?? 0.2,
        max_tokens: req.maxOutputTokens,
      };

      if (allowReasoning) {
        // Pass low-reasoning setting for reasoning models
        (params as unknown as Record<string, unknown>).reasoning_effort = "low";
      }

      try {
        return await openai.chat.completions.create(params, { signal: req.signal }) as OpenAI.Chat.Completions.ChatCompletion;
      } catch (err: unknown) {
        const errMsg = (err as Error).message;
        // If reasoning_effort is unsupported by the model, retry without it
        if (
          allowReasoning &&
          (errMsg.includes("reasoning_effort") || errMsg.includes("unrecognized request argument"))
        ) {
          return await callApi(uPrompt, forcePromptJson, temp, false);
        }
        // If response_format is unsupported by the fallback model, retry without it using prompt-based JSON
        if (!forcePromptJson && (errMsg.includes("response_format") || errMsg.includes("400"))) {
          return await callApi(uPrompt, true, temp, false);
        }
        throw new Error(sanitizeErrorMessage(err));
      }
    };

    let completion: Awaited<ReturnType<typeof callApi>>;
    try {
      completion = await callApi(userPrompt);
    } catch (err: unknown) {
      const errMsg = (err as Error).message;
      if (isContextLengthError(errMsg)) {
        userPrompt = reduceContext(userPrompt, 0.6);
        completion = await callApi(userPrompt);
      } else {
        throw err;
      }
    }

    const extractUsage = (comp: typeof completion): Usage | undefined => {
      if (!comp.usage) return undefined;
      return {
        promptTokens: comp.usage.prompt_tokens,
        completionTokens: comp.usage.completion_tokens,
        totalTokens: comp.usage.total_tokens,
      };
    };

    const firstFinishReason = completion.choices[0]?.finish_reason ?? undefined;
    const firstTokens = completion.usage?.completion_tokens ?? undefined;
    const firstAttempt: LlmAttempt = {
      attempt: 1,
      finishReason: firstFinishReason,
      outputTokens: firstTokens,
      promptTokens: completion.usage?.prompt_tokens,
    };
    const attempts: LlmAttempt[] = [firstAttempt];

    // If finish reason is length, retry once with a smaller component limit (<= 10 components, <= 16 edges) instead of a plain repair
    if (firstFinishReason === "length") {
      firstAttempt.error = "Truncated output (length)";
      const shrinkPrompt = `${userPrompt}\n\nIMPORTANT: The previous output exceeded the token budget and was cut off. Re-generate the system design with a strictly smaller limit: use AT MOST 10 components and AT MOST 16 edges. Output ONLY valid JSON matching the schema.`;
      const retryCompletion = await callApi(shrinkPrompt, false, 0.1);
      const secondFinishReason = retryCompletion.choices[0]?.finish_reason ?? undefined;
      const secondTokens = retryCompletion.usage?.completion_tokens ?? undefined;
      attempts.push({
        attempt: 2,
        finishReason: secondFinishReason,
        outputTokens: secondTokens,
        promptTokens: retryCompletion.usage?.prompt_tokens,
      });

      let retryRaw = retryCompletion.choices[0]?.message?.content || "{}";
      retryRaw = retryRaw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

      let shrunkParsed: unknown;
      try {
        shrunkParsed = JSON.parse(retryRaw);
      } catch {
        throw new Error("LLM_INVALID_OUTPUT: Fallback model output could not be parsed as JSON after length-retry.");
      }

      const shrunkValidation = req.schema.safeParse(shrunkParsed);
      if (!shrunkValidation.success) {
        throw new Error(
          "LLM_INVALID_OUTPUT: Fallback schema validation failed after length-retry: " +
            JSON.stringify(shrunkValidation.error.issues)
        );
      }

      return {
        data: shrunkValidation.data,
        usage: {
          promptTokens: retryCompletion.usage?.prompt_tokens ?? 0,
          completionTokens: retryCompletion.usage?.completion_tokens ?? 0,
          totalTokens: retryCompletion.usage?.total_tokens ?? 0,
          finishReason: secondFinishReason,
          attempts,
        },
      };
    }

    let raw = completion.choices[0]?.message?.content || "{}";
    // Strip optional markdown fences if model returned them
    raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (parseErr: unknown) {
      firstAttempt.error = `Invalid JSON: ${(parseErr as Error).message}`;
      // Exactly ONE repair retry if initial JSON parse fails
      const repairPrompt = `The previous response was not valid JSON:\n${raw}\n\nParse error: ${(parseErr as Error).message}\n\nPlease output ONLY valid JSON matching the requested schema.`;
      const retryCompletion = await callApi(repairPrompt, true, 0.1, false);
      const secondFinishReason = retryCompletion.choices[0]?.finish_reason ?? undefined;
      const secondTokens = retryCompletion.usage?.completion_tokens ?? undefined;
      attempts.push({
        attempt: 2,
        finishReason: secondFinishReason,
        outputTokens: secondTokens,
        promptTokens: retryCompletion.usage?.prompt_tokens,
      });
      let retryRaw = retryCompletion.choices[0]?.message?.content || "{}";
      retryRaw = retryRaw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
      try {
        parsed = JSON.parse(retryRaw);
      } catch {
        throw new Error("LLM_INVALID_OUTPUT: Fallback model output could not be parsed as JSON after repair retry.");
      }
    }

    const validation = req.schema.safeParse(parsed);
    if (!validation.success) {
      let rawEdgeKeys = "";
      if (parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>).edges)) {
        const rawEdges = (parsed as Record<string, unknown>).edges as unknown[];
        if (rawEdges.length > 0 && rawEdges[0] && typeof rawEdges[0] === "object") {
          rawEdgeKeys = ` [raw edge keys: ${Object.keys(rawEdges[0] as object).join(", ")}]`;
        }
      }
      const issueMessages = validation.error.issues
        .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
        .join("; ");
      firstAttempt.error = `Schema validation failed: ${issueMessages}${rawEdgeKeys}`;
      // Exactly ONE repair retry with zod validation error details
      const repairPrompt = `JSON validation failed with errors:\n${JSON.stringify(
        validation.error.issues,
        null,
        2
      )}\n\nPrevious invalid JSON:\n${JSON.stringify(parsed, null, 2)}\n\nPlease correct it to strictly match the schema. Output JSON only.`;

      const retryCompletion = await callApi(repairPrompt, true, 0.1, false);
      const secondFinishReason = retryCompletion.choices[0]?.finish_reason ?? undefined;
      const secondTokens = retryCompletion.usage?.completion_tokens ?? undefined;
      attempts.push({
        attempt: 2,
        finishReason: secondFinishReason,
        outputTokens: secondTokens,
        promptTokens: retryCompletion.usage?.prompt_tokens,
      });
      let retryRaw = retryCompletion.choices[0]?.message?.content || "{}";
      retryRaw = retryRaw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

      let fixedParsed: unknown;
      try {
        fixedParsed = JSON.parse(retryRaw);
      } catch {
        throw new Error("LLM_INVALID_OUTPUT: Repair response was not valid JSON.");
      }

      const secondValidation = req.schema.safeParse(fixedParsed);
      if (!secondValidation.success) {
        throw new Error(
          "LLM_INVALID_OUTPUT: Fallback schema validation failed after repair retry: " +
            JSON.stringify(secondValidation.error.issues)
        );
      }

      return {
        data: secondValidation.data,
        usage: {
          ...(extractUsage(retryCompletion) ?? { promptTokens: 0, completionTokens: 0, totalTokens: 0 }),
          finishReason: secondFinishReason,
          attempts,
        },
      };
    }

    return {
      data: validation.data,
      usage: {
        ...(extractUsage(completion) ?? { promptTokens: 0, completionTokens: 0, totalTokens: 0 }),
        finishReason: firstFinishReason,
        attempts,
      },
    };
  }

  async *streamText(req: StreamTextRequest): AsyncIterable<{ text: string } | { usage: Usage }> {
    if (req.signal?.aborted) {
      return;
    }

    const openai = this.getClient();
    const model = req.model || env.FALLBACK_MODEL;
    let userPrompt = req.user;

    const startStream = async (uPrompt: string) => {
      try {
        return await openai.chat.completions.create(
          {
            model,
            messages: [
              { role: "system", content: req.system },
              { role: "user", content: uPrompt },
            ],
            stream: true,
            temperature: req.temperature ?? 0.3,
          },
          { signal: req.signal }
        );
      } catch (err: unknown) {
        throw new Error(sanitizeErrorMessage(err));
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

    for await (const chunk of stream) {
      if (req.signal?.aborted) {
        break;
      }
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        yield { text: content };
      }
    }
  }
}
