import { describe, it, expect } from "vitest";
import { extractAndValidateCitations } from "../src/core/chat/citations";

describe("extractAndValidateCitations", () => {
  const loadedFiles = new Map([
    ["src/index.ts", { lineCount: 100 }],
    ["src/utils.ts", { lineCount: 50 }],
  ]);

  it("marks citations valid when lines exist within loaded files", () => {
    const text = "Look at the handler in [[src/index.ts:10-25]] for request processing.";
    const { citations } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(1);
    expect(citations[0]?.valid).toBe(true);
    expect(citations[0]?.path).toBe("src/index.ts");
    expect(citations[0]?.start).toBe(10);
    expect(citations[0]?.end).toBe(25);
    expect(citations[0]?.permalink).toContain("#L10-L25");
  });

  it("marks citations invalid when line range exceeds file line count", () => {
    const text = "See line [[src/utils.ts:60-80]] for details.";
    const { citations } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(1);
    expect(citations[0]?.valid).toBe(false);
    expect(citations[0]?.permalink).toBe("");
  });

  it("marks citations invalid when file was not loaded", () => {
    const text = "See [[src/unloaded.ts:1-10]].";
    const { citations } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(1);
    expect(citations[0]?.valid).toBe(false);
  });
});
