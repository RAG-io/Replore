import { describe, expect, it } from "vitest";
import {
  CHAT_ANSWER_PROVENANCE,
  CHAT_CHIP_PROVENANCE,
  DIAGRAM_SURFACES,
  DIGEST_SURFACE,
  DIGEST_TREE_SURFACE,
  FILES_SURFACE,
  OVERVIEW_SURFACES,
  PROVENANCE_META,
} from "../src/lib/provenance";

describe("provenance mapping", () => {
  it("marks repository facts as deterministic and the overview summary as AI-generated", () => {
    expect(OVERVIEW_SURFACES).toEqual({
      stats: "deterministic",
      languages: "deterministic",
      stack: "deterministic",
      structure: "deterministic",
      readingList: "deterministic",
      howToRun: "deterministic",
      summary: "ai-generated",
    });
  });

  it("marks files, trees and digests deterministic", () => {
    expect(FILES_SURFACE).toBe("deterministic");
    expect(DIGEST_SURFACE).toBe("deterministic");
    expect(DIGEST_TREE_SURFACE).toBe("deterministic");
  });

  it("marks dependencies deterministic and system design AI-assisted", () => {
    expect(DIAGRAM_SURFACES).toEqual({
      dependencies: "deterministic",
      system: "ai-assisted",
    });
  });

  it("keeps chat answers AI-generated and deterministic chips deterministic", () => {
    expect(CHAT_ANSWER_PROVENANCE).toBe("ai-generated");
    expect(CHAT_CHIP_PROVENANCE).toBe("deterministic");
  });

  it("gives every label a visible name and a tooltip explanation", () => {
    const values = Object.values(PROVENANCE_META);
    expect(values.map((meta) => meta.label)).toEqual([
      "Deterministic",
      "AI-assisted",
      "AI-generated",
    ]);
    for (const meta of values) {
      expect(meta.description.length).toBeGreaterThan(40);
      expect(meta.description).toContain(".");
    }
  });
});
