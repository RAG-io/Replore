import { describe, it, expect } from "vitest";
import { extractAndValidateCitations, LoadedFileInfo } from "@/core/chat/citations";

const OWNER = "owner";
const REPO = "repo";
const SHA = "abc1234";

function run(text: string, files: Map<string, LoadedFileInfo>) {
  return extractAndValidateCitations(text, OWNER, REPO, SHA, files);
}

describe("extractAndValidateCitations", () => {
  // 1. Reversed range → invalid
  it("reversed range [[path:25-10]] is invalid", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/foo.ts", { lineCount: 50 }],
    ]);
    const { citations, sanitizedText } = run("See [[src/foo.ts:25-10]].", files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.valid).toBe(false);
    expect(citations[0]!.permalink).toBe("");
    expect(sanitizedText).toContain("src/foo.ts:25-10 (could not verify citation)");
  });

  // 2. Out of bounds → invalid
  it("out-of-bounds range [[path:1-999]] where lineCount=10 is invalid", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/small.ts", { lineCount: 10 }],
    ]);
    const { citations, sanitizedText } = run("See [[src/small.ts:1-999]].", files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.valid).toBe(false);
    expect(sanitizedText).toContain("(could not verify citation)");
  });

  // 3. Path not loaded → invalid
  it("path not in loadedFiles is invalid", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/other.ts", { lineCount: 100 }],
    ]);
    const { citations, sanitizedText } = run("See [[src/missing.ts:1-5]].", files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.valid).toBe(false);
    expect(sanitizedText).toContain("src/missing.ts:1-5 (could not verify citation)");
  });

  // 4. OUTLINE_ONLY file, citation within symbol range → valid
  it("OUTLINE_ONLY file citation within symbol range is valid", () => {
    const files = new Map<string, LoadedFileInfo>([
      [
        "src/big.ts",
        {
          lineCount: 500,
          isOutlineOnly: true,
          symbolRanges: [
            { start: 10, end: 50 },
            { start: 100, end: 200 },
          ],
        },
      ],
    ]);
    const { citations } = run("See [[src/big.ts:20-40]].", files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.valid).toBe(true);
    expect(citations[0]!.permalink).toContain("#L20-L40");
  });

  // 5. OUTLINE_ONLY file, citation outside symbol ranges → invalid
  it("OUTLINE_ONLY file citation outside symbol ranges is invalid", () => {
    const files = new Map<string, LoadedFileInfo>([
      [
        "src/big.ts",
        {
          lineCount: 500,
          isOutlineOnly: true,
          symbolRanges: [
            { start: 10, end: 50 },
            { start: 100, end: 200 },
          ],
        },
      ],
    ]);
    const { citations, sanitizedText } = run("See [[src/big.ts:60-80]].", files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.valid).toBe(false);
    expect(sanitizedText).toContain("src/big.ts:60-80 (could not verify citation)");
  });

  // 6. Duplicate citations deduplicated → appears once
  it("duplicate citations deduplicated, appears once", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/index.ts", { lineCount: 100 }],
    ]);
    const { citations } = run(
      "First [[src/index.ts:10-20]] and again [[src/index.ts:10-20]].",
      files
    );
    expect(citations).toHaveLength(1);
    expect(citations[0]!.start).toBe(10);
    expect(citations[0]!.end).toBe(20);
  });

  // 7. Citations inside code fences → ignored
  it("citations inside code fences are ignored", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/index.ts", { lineCount: 100 }],
    ]);
    const text = `
Real citation [[src/index.ts:1-5]].

\`\`\`ts
// ignored [[src/index.ts:10-20]]
\`\`\`
`;
    const { citations } = run(text, files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.start).toBe(1);
    expect(citations[0]!.end).toBe(5);
  });

  // 8. L-prefix [[path:L10-L25]] → valid when in range
  it("L-prefix citation [[path:L10-L25]] is valid when in range", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/index.ts", { lineCount: 100 }],
    ]);
    const { citations } = run("See [[src/index.ts:L10-L25]].", files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.valid).toBe(true);
    expect(citations[0]!.start).toBe(10);
    expect(citations[0]!.end).toBe(25);
    expect(citations[0]!.permalink).toContain("#L10-L25");
  });

  // 9. Single line [[path:12]] → valid when in range
  it("single-line citation [[path:12]] is valid when in range", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/index.ts", { lineCount: 100 }],
    ]);
    const { citations } = run("See [[src/index.ts:12]].", files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.valid).toBe(true);
    expect(citations[0]!.start).toBe(12);
    expect(citations[0]!.end).toBe(12);
    expect(citations[0]!.permalink).toContain("#L12");
  });

  // 10. En-dash [[path:10–25]] → valid when in range
  it("en-dash citation [[path:10–25]] is valid when in range", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/utils.ts", { lineCount: 100 }],
    ]);
    const { citations } = run("See [[src/utils.ts:10–25]].", files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.valid).toBe(true);
    expect(citations[0]!.start).toBe(10);
    expect(citations[0]!.end).toBe(25);
  });

  // 11. Citation from path not in loaded files returns valid:false
  it("citation from path not in loaded files returns valid:false", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/known.ts", { lineCount: 50 }],
    ]);
    const { citations } = run("See [[src/unknown.ts:1-10]].", files);
    expect(citations).toHaveLength(1);
    expect(citations[0]!.valid).toBe(false);
    expect(citations[0]!.path).toBe("src/unknown.ts");
  });

  // 12. sanitizedText replaces invalid citations with plain text + "(could not verify citation)"
  it("sanitizedText replaces invalid citations with plain text + (could not verify citation)", () => {
    const files = new Map<string, LoadedFileInfo>([
      ["src/index.ts", { lineCount: 50 }],
    ]);
    // Out-of-bounds, so invalid
    const { sanitizedText } = run("Bad ref [[src/index.ts:100-200]] here.", files);
    expect(sanitizedText).not.toContain("[[src/index.ts:100-200]]");
    expect(sanitizedText).toContain("src/index.ts:100-200 (could not verify citation)");
  });
});
