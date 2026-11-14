import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";
import { GeminiProvider } from "../src/core/llm/gemini";
import { OpenAiCompatProvider } from "../src/core/llm/openai-compat";

describe("LLM Providers — Structured Output & Error Handling (§10.1 / Phase 5)", () => {
  const TestSchema = z.object({
    name: z.string(),
    tags: z.array(z.string()),
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GEMINI_API_KEY", "mock-gemini-key");
    vi.stubEnv("FALLBACK_API_KEY", "mock-fallback-key");
    vi.stubEnv("GEMINI_MODEL", "gemini-2.5-flash");
    vi.stubEnv("FALLBACK_MODEL", "llama-3.3-70b-versatile");
  });

  describe("GeminiProvider", () => {
    it("handles valid JSON response directly", async () => {
      const provider = new GeminiProvider();
      const mockGenerate = vi.fn().mockResolvedValue({
        text: JSON.stringify({ name: "replore", tags: ["ast", "indexer"] }),
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 20, totalTokenCount: 70 },
      });
      vi.spyOn(provider, "getClient").mockReturnValue({
        models: { generateContent: mockGenerate },
      } as unknown as ReturnType<typeof provider.getClient>);

      const result = await provider.generateJson({
        system: "sys",
        user: "prompt",
        schema: TestSchema,
      });

      expect(result.data.name).toBe("replore");
      expect(result.data.tags).toEqual(["ast", "indexer"]);
      expect(result.usage?.totalTokens).toBe(70);
      expect(mockGenerate).toHaveBeenCalledTimes(1);
    });

    it("executes exactly ONE repair retry on schema mismatch then succeeds", async () => {
      const provider = new GeminiProvider();
      // First attempt returns invalid schema ({ wrong: 123 })
      // Second attempt returns valid schema
      const mockGenerate = vi
        .fn()
        .mockResolvedValueOnce({
          text: JSON.stringify({ wrong: 123 }),
        })
        .mockResolvedValueOnce({
          text: JSON.stringify({ name: "repaired", tags: ["fixed"] }),
          usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 25, totalTokenCount: 105 },
        });

      vi.spyOn(provider, "getClient").mockReturnValue({
        models: { generateContent: mockGenerate },
      } as unknown as ReturnType<typeof provider.getClient>);

      const result = await provider.generateJson({
        system: "sys",
        user: "prompt",
        schema: TestSchema,
      });

      expect(result.data.name).toBe("repaired");
      expect(mockGenerate).toHaveBeenCalledTimes(2); // Initial + 1 repair
    });

    it("throws LLM_INVALID_OUTPUT when repair retry also fails validation", async () => {
      const provider = new GeminiProvider();
      const mockGenerate = vi.fn().mockResolvedValue({
        text: JSON.stringify({ still_wrong: true }),
      });

      vi.spyOn(provider, "getClient").mockReturnValue({
        models: { generateContent: mockGenerate },
      } as unknown as ReturnType<typeof provider.getClient>);

      await expect(
        provider.generateJson({
          system: "sys",
          user: "prompt",
          schema: TestSchema,
        })
      ).rejects.toThrow("LLM_INVALID_OUTPUT");

      expect(mockGenerate).toHaveBeenCalledTimes(2); // Exactly 1 repair retry
    });

    it("retries with ~60% context when model rejects for context length", async () => {
      const provider = new GeminiProvider();
      const longPrompt = "A".repeat(1000);

      const mockGenerate = vi
        .fn()
        .mockRejectedValueOnce(new Error("Resource has been exhausted (context length limit exceeded)"))
        .mockResolvedValueOnce({
          text: JSON.stringify({ name: "truncated-ok", tags: ["reduced"] }),
        });

      vi.spyOn(provider, "getClient").mockReturnValue({
        models: { generateContent: mockGenerate },
      } as unknown as ReturnType<typeof provider.getClient>);

      const result = await provider.generateJson({
        system: "sys",
        user: longPrompt,
        schema: TestSchema,
      });

      expect(result.data.name).toBe("truncated-ok");
      expect(mockGenerate).toHaveBeenCalledTimes(2);

      // Verify the second call prompt was reduced to ~60%
      const secondCallContent =
        (mockGenerate.mock.calls[1]?.[0] as { contents: Array<{ parts: Array<{ text: string }> }> })
          ?.contents[0]?.parts[0]?.text ?? "";
      expect(secondCallContent.length).toBeLessThan(longPrompt.length);
      expect(secondCallContent).toContain("[Context truncated due to model length limit]");
    });

    it("cancels execution when signal is already aborted", async () => {
      const provider = new GeminiProvider();
      const controller = new AbortController();
      controller.abort();

      await expect(
        provider.generateJson({
          system: "sys",
          user: "prompt",
          schema: TestSchema,
          signal: controller.signal,
        })
      ).rejects.toThrow("ABORTED");
    });
  });

  describe("OpenAiCompatProvider", () => {
    it("handles valid JSON response directly", async () => {
      const provider = new OpenAiCompatProvider();
      const mockCreate = vi.fn().mockResolvedValue({
        choices: [{ message: { content: JSON.stringify({ name: "openai-ok", tags: ["groq"] }) } }],
        usage: { prompt_tokens: 30, completion_tokens: 15, total_tokens: 45 },
      });

      vi.spyOn(provider, "getClient").mockReturnValue({
        chat: { completions: { create: mockCreate } },
      } as unknown as ReturnType<typeof provider.getClient>);

      const result = await provider.generateJson({
        system: "sys",
        user: "prompt",
        schema: TestSchema,
      });

      expect(result.data.name).toBe("openai-ok");
      expect(result.usage?.totalTokens).toBe(45);
      expect(mockCreate).toHaveBeenCalledTimes(1);
    });

    it("executes exactly ONE repair retry on schema mismatch", async () => {
      const provider = new OpenAiCompatProvider();
      const mockCreate = vi
        .fn()
        .mockResolvedValueOnce({
          choices: [{ message: { content: JSON.stringify({ bad: 1 }) } }],
        })
        .mockResolvedValueOnce({
          choices: [{ message: { content: JSON.stringify({ name: "repaired-fallback", tags: ["fixed"] }) } }],
        });

      vi.spyOn(provider, "getClient").mockReturnValue({
        chat: { completions: { create: mockCreate } },
      } as unknown as ReturnType<typeof provider.getClient>);

      const result = await provider.generateJson({
        system: "sys",
        user: "prompt",
        schema: TestSchema,
      });

      expect(result.data.name).toBe("repaired-fallback");
      expect(mockCreate).toHaveBeenCalledTimes(2);
    });

    it("retries with prompt-based JSON when model rejects response_format", async () => {
      const provider = new OpenAiCompatProvider();
      const mockCreate = vi
        .fn()
        .mockRejectedValueOnce(new Error("400: response_format is not supported by this model"))
        .mockResolvedValueOnce({
          choices: [{ message: { content: JSON.stringify({ name: "fallback-prompt", tags: ["pjson"] }) } }],
        });

      vi.spyOn(provider, "getClient").mockReturnValue({
        chat: { completions: { create: mockCreate } },
      } as unknown as ReturnType<typeof provider.getClient>);

      const result = await provider.generateJson({
        system: "sys",
        user: "prompt",
        schema: TestSchema,
      });

      expect(result.data.name).toBe("fallback-prompt");
      expect(mockCreate).toHaveBeenCalledTimes(2);
      // The second call must not specify response_format
      const secondCallArgs = mockCreate.mock.calls[1]?.[0] as { response_format?: unknown } | undefined;
      expect(secondCallArgs?.response_format).toBeUndefined();
    });
  });
});
