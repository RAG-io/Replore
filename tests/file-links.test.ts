import { describe, expect, it } from "vitest";

import { formatLineRange, parseFileDeepLink, parseLineRange } from "../src/lib/file-links";

describe("file deep-link parsing", () => {
  it("parses single and ranged line selectors", () => {
    expect(parseLineRange("10-24")).toEqual({ start: 10, end: 24 });
    expect(parseLineRange("10")).toEqual({ start: 10, end: 10 });
    expect(parseLineRange("24-10")).toEqual({ start: 10, end: 24 });
    expect(parseLineRange("L10-L24")).toBeNull();
  });

  it("rejects missing, zero, negative, and multi-part ranges", () => {
    expect(parseLineRange(null)).toBeNull();
    expect(parseLineRange("")).toBeNull();
    expect(parseLineRange("0-5")).toBeNull();
    expect(parseLineRange("-5")).toBeNull();
    expect(parseLineRange("1-2-3")).toBeNull();
    expect(parseLineRange("abc")).toBeNull();
  });

  it("requires a path before accepting a line range", () => {
    expect(parseFileDeepLink({ path: "src/index.ts", lines: "10-24" })).toEqual({
      path: "src/index.ts",
      range: { start: 10, end: 24 },
    });
    expect(parseFileDeepLink({ path: "  src/index.ts  ", lines: null })).toEqual({
      path: "src/index.ts",
      range: null,
    });
    expect(parseFileDeepLink({ path: "", lines: "10-24" })).toEqual({
      path: null,
      range: null,
    });
  });

  it("formats ranges for URLs", () => {
    expect(formatLineRange({ start: 10, end: 24 })).toBe("10-24");
    expect(formatLineRange({ start: 7, end: 7 })).toBe("7");
    expect(formatLineRange(null)).toBeUndefined();
  });
});
