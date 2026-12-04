import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearStarPrompt,
  dismissStarPrompt,
  isStarPromptSuppressed,
  markStarPromptStarred,
  readStarPromptState,
} from "../src/lib/star-prompt";

const store = new Map<string, string>();

const localStorageMock = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, value);
  },
  removeItem: (key: string) => {
    store.delete(key);
  },
};

beforeEach(() => {
  store.clear();
  vi.stubGlobal("window", { localStorage: localStorageMock });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("star prompt state", () => {
  it("allows the prompt before any interaction", () => {
    expect(isStarPromptSuppressed(readStarPromptState())).toBe(false);
  });

  it("suppresses the prompt after it is dismissed", () => {
    dismissStarPrompt();
    expect(readStarPromptState()?.dismissedAt).toBeTypeOf("number");
    expect(isStarPromptSuppressed(readStarPromptState())).toBe(true);
  });

  it("suppresses the prompt after the visitor opens GitHub", () => {
    markStarPromptStarred();
    expect(readStarPromptState()?.starredAt).toBeTypeOf("number");
    expect(isStarPromptSuppressed(readStarPromptState())).toBe(true);
  });

  it("suppresses the prompt when storage is blocked", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("blocked");
        },
        removeItem: () => {
          throw new Error("blocked");
        },
      },
    });

    expect(readStarPromptState()).toBeNull();
    expect(isStarPromptSuppressed(readStarPromptState())).toBe(true);
  });

  it("clears remembered state", () => {
    dismissStarPrompt();
    clearStarPrompt();
    expect(readStarPromptState()).toEqual({});
    expect(isStarPromptSuppressed(readStarPromptState())).toBe(false);
  });
});
