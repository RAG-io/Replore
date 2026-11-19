import { describe, expect, it } from "vitest";

import {
  escapeHtml,
  isBinaryFilePath,
  looksBinaryContent,
} from "../src/lib/display-safety";
import { highlightToLines } from "../src/lib/highlight";

describe("inert file rendering", () => {
  it("treats SVG and other binary assets as non-text", () => {
    expect(isBinaryFilePath("public/logo.svg")).toBe(true);
    expect(isBinaryFilePath("assets/icon.PNG")).toBe(true);
    expect(isBinaryFilePath("src/index.ts")).toBe(false);
    expect(isBinaryFilePath("README.md")).toBe(false);
  });

  it("detects NUL bytes even in an otherwise text-like file", () => {
    expect(looksBinaryContent("const a = 1;\u0000const b = 2;")).toBe(true);
    expect(looksBinaryContent("const a = 1;\nconst b = 2;")).toBe(false);
  });

  it("escapes markup in plain text output", () => {
    const escaped = escapeHtml('<script>alert("x")</script>');

    expect(escaped).not.toContain("<script>");
    expect(escaped).toContain("&lt;script&gt;");
  });

  it("escapes script markup inside highlighted source lines", async () => {
    const lines = await highlightToLines(
      '<script>alert("x")</script>\nconst a = 1;',
      "HTML"
    );

    expect(lines).not.toBeNull();
    const rendered = lines!.join("\n");
    expect(rendered).not.toContain("<script>");
    expect(rendered).toContain("&#x3C;");
  });
});
