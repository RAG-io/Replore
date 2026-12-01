import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GEMINI_BYOK_HEADER,
  GEMINI_KEY_STORAGE_KEY,
  GITHUB_BYOK_HEADER,
  GITHUB_TOKEN_STORAGE_KEY,
  geminiByokHeaders,
  githubByokHeaders,
} from "../src/lib/byok";
import {
  GEMINI_BYOK_HEADER as SERVER_GEMINI_BYOK_HEADER,
  GITHUB_BYOK_HEADER as SERVER_GITHUB_BYOK_HEADER,
} from "../src/core/github/byok";

function stubStorage(values: Record<string, string>): void {
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => values[key] ?? null,
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("browser BYOK headers", () => {
  it("uses the same header names as the server", () => {
    expect(GITHUB_BYOK_HEADER).toBe(SERVER_GITHUB_BYOK_HEADER);
    expect(GEMINI_BYOK_HEADER).toBe(SERVER_GEMINI_BYOK_HEADER);
  });

  it("forwards the stored GitHub token on GitHub-backed requests", () => {
    stubStorage({ [GITHUB_TOKEN_STORAGE_KEY]: "  ghp_visitor  " });
    expect(githubByokHeaders()).toEqual({ [GITHUB_BYOK_HEADER]: "ghp_visitor" });
    expect(geminiByokHeaders()).toEqual({});
  });

  it("forwards the stored Gemini key only to LLM-backed requests", () => {
    stubStorage({ [GEMINI_KEY_STORAGE_KEY]: "AIza-visitor" });
    expect(geminiByokHeaders()).toEqual({ [GEMINI_BYOK_HEADER]: "AIza-visitor" });
    expect(githubByokHeaders()).toEqual({});
  });

  it("omits empty keys and is safe during server rendering", () => {
    stubStorage({ [GITHUB_TOKEN_STORAGE_KEY]: "   ", [GEMINI_KEY_STORAGE_KEY]: "" });
    expect(githubByokHeaders()).toEqual({});
    expect(geminiByokHeaders()).toEqual({});

    vi.unstubAllGlobals();
    expect(githubByokHeaders()).toEqual({});
    expect(geminiByokHeaders()).toEqual({});
  });
});
