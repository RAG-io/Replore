import { describe, it, expect } from "vitest";
import { extractAndValidateCitations, LoadedFileInfo } from "../src/core/chat/citations";

describe("extractAndValidateCitations", () => {
  const loadedFiles = new Map<string, LoadedFileInfo>([
    ["src/index.ts", { lineCount: 100 }],
    ["src/utils.ts", { lineCount: 50 }],
    [
      "src/big.ts",
      {
        lineCount: 1000,
        isOutlineOnly: true,
        symbolRanges: [
          { start: 10, end: 30 },
          { start: 150, end: 200 },
        ],
      },
    ],
  ]);

  it("marks citations valid when lines exist within loaded files", () => {
    const text = "Look at the handler in [[src/index.ts:10-25]] for request processing.";
    const { citations, sanitizedText } = extractAndValidateCitations(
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
    expect(sanitizedText).toContain("[[src/index.ts:10-25]]");
  });

  it("normalizes L prefix, single-line citations, and en-dash variants", () => {
    const text = "Check [[src/index.ts:L15-L35]], single [[src/index.ts:42]], and dash [[src/utils.ts:5 – 15]].";
    const { citations } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(3);

    expect(citations[0]?.start).toBe(15);
    expect(citations[0]?.end).toBe(35);
    expect(citations[0]?.valid).toBe(true);

    expect(citations[1]?.start).toBe(42);
    expect(citations[1]?.end).toBe(42);
    expect(citations[1]?.valid).toBe(true);
    expect(citations[1]?.permalink).toContain("#L42");

    expect(citations[2]?.start).toBe(5);
    expect(citations[2]?.end).toBe(15);
    expect(citations[2]?.valid).toBe(true);
  });

  it("marks citations invalid when line range exceeds file line count (out of bounds)", () => {
    const text = "See line [[src/utils.ts:60-80]] for details.";
    const { citations, sanitizedText } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(1);
    expect(citations[0]?.valid).toBe(false);
    expect(citations[0]?.permalink).toBe("");
    expect(sanitizedText).toContain("src/utils.ts:60-80 (could not verify citation)");
  });

  it("marks reversed ranges as invalid", () => {
    const text = "See [[src/index.ts:40-20]].";
    const { citations, sanitizedText } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(1);
    expect(citations[0]?.valid).toBe(false);
    expect(citations[0]?.permalink).toBe("");
    expect(sanitizedText).toContain("src/index.ts:40-20 (could not verify citation)");
  });

  it("marks citations invalid when file was not loaded", () => {
    const text = "See [[src/unloaded.ts:1-10]].";
    const { citations, sanitizedText } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(1);
    expect(citations[0]?.valid).toBe(false);
    expect(sanitizedText).toContain("src/unloaded.ts:1-10 (could not verify citation)");
  });

  it("validates citations in OUTLINE_ONLY files strictly against symbol ranges", () => {
    const text = "Valid outline [[src/big.ts:15-25]], but invalid outline [[src/big.ts:50-70]].";
    const { citations, sanitizedText } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(2);
    const validOne = citations.find((c) => c.start === 15);
    const invalidOne = citations.find((c) => c.start === 50);

    expect(validOne?.valid).toBe(true);
    expect(validOne?.permalink).toContain("#L15-L25");

    expect(invalidOne?.valid).toBe(false);
    expect(invalidOne?.permalink).toBe("");
    expect(sanitizedText).toContain("src/big.ts:50-70 (could not verify citation)");
  });

  it("deduplicates identical citations", () => {
    const text = "Reference [[src/index.ts:10-20]] and again [[src/index.ts:10-20]].";
    const { citations } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(1);
  });

  it("ignores citations inside markdown code fences and inline backticks", () => {
    const text = `
Here is real prose referencing [[src/index.ts:10-20]].

\`\`\`ts
// This citation should be ignored: [[src/index.ts:30-40]]
const a = 1;
\`\`\`

Also ignore \`[[src/index.ts:50-60]]\` inside backticks.
`;
    const { citations } = extractAndValidateCitations(
      text,
      "owner",
      "repo",
      "sha123",
      loadedFiles
    );

    expect(citations).toHaveLength(1);
    expect(citations[0]?.start).toBe(10);
    expect(citations[0]?.end).toBe(20);
  });
});
