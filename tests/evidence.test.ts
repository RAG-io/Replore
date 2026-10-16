import { describe, it, expect } from "vitest";
import { extractEvidenceFromIssue } from "../src/core/issues/extract-evidence";

describe("extractEvidenceFromIssue", () => {
  const treeFiles = [
    { path: "src/reconciler/work.ts", blobSha: "1", size: 100 },
    { path: "src/events/bridge.js", blobSha: "2", size: 100 },
  ];

  it("extracts explicit file paths matching repo tree", () => {
    const title = "Error in work.ts";
    const body = "When calling the hook, src/reconciler/work.ts crashes.";
    const evidence = extractEvidenceFromIssue(title, body, treeFiles);

    expect(evidence.paths.some((p) => p.path === "src/reconciler/work.ts")).toBe(true);
  });

  it("extracts file paths from stack traces", () => {
    const title = "Crash report";
    const body = `
      TypeError: Cannot read property of undefined
        at dispatchEvent (src/events/bridge.js:45:12)
    `;
    const evidence = extractEvidenceFromIssue(title, body, treeFiles);

    expect(evidence.paths.some((p) => p.path === "src/events/bridge.js")).toBe(true);
  });

  it("extracts code blocks and error messages", () => {
    const title = "Syntax error on startup";
    const body = "Error: Invalid token\n```ts\nconst x = 1;\n```";
    const evidence = extractEvidenceFromIssue(title, body, treeFiles);

    expect(evidence.codeBlocks).toHaveLength(1);
    expect(evidence.errorMessages).toContain("Invalid token");
  });
});
