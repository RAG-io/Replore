import { describe, expect, it } from "vitest";

import type { CitationItem } from "../src/core/chat/events";
import {
  answerToMarkdown,
  githubPermalink,
  parseCitationTokens,
  resolveCitation,
  segmentAnswer,
} from "../src/lib/citation-tokens";

const validItem: CitationItem = {
  path: "src/index.ts",
  start: 10,
  end: 12,
  valid: true,
  permalink: "https://github.com/acme/project/blob/abcdef123456/src/index.ts#L10-L12",
};

const invalidItem: CitationItem = {
  path: "src/missing.ts",
  start: 4,
  end: 6,
  valid: false,
  permalink: "",
};

describe("citation rendering rules", () => {
  it("recognizes canonical and L-prefixed tokens", () => {
    const tokens = parseCitationTokens("A [[src/a.ts:1-2]] and B [[src/b.ts:L7-L9]]");

    expect(tokens).toHaveLength(2);
    expect(tokens[0]).toMatchObject({ path: "src/a.ts", start: 1, end: 2 });
    expect(tokens[1]).toMatchObject({ path: "src/b.ts", start: 7, end: 9 });
  });

  it("marks a token as a link only when the event verifies the exact range", () => {
    const [token] = parseCitationTokens("See [[src/index.ts:10-12]]");

    expect(resolveCitation(token!, [validItem])).toMatchObject({
      valid: true,
      permalink: validItem.permalink,
      label: "src/index.ts:10-12",
    });

    expect(resolveCitation(token!, [invalidItem])).toMatchObject({
      valid: false,
      permalink: null,
    });
  });

  it("treats an unlisted citation as unverifiable", () => {
    const [token] = parseCitationTokens("See [[src/other.ts:1-2]]");
    const resolved = resolveCitation(token!, [validItem]);

    expect(resolved.valid).toBe(false);
    expect(resolved.permalink).toBeNull();
  });

  it("splits answer text into text and citation segments", () => {
    const segments = segmentAnswer(
      "The entry point is [[src/index.ts:10-12]] today.",
      [validItem]
    );

    expect(segments.map((segment) => segment.kind)).toEqual(["text", "citation", "text"]);
    expect(segments[1]).toMatchObject({
      kind: "citation",
      citation: { valid: true, path: "src/index.ts" },
    });
  });

  it("exports verified citations as Markdown links and invalid ones as plain text", () => {
    const markdown = answerToMarkdown(
      "Good [[src/index.ts:10-12]] and bad [[src/missing.ts:4-6]]",
      [validItem, invalidItem]
    );

    expect(markdown).toContain(`[src/index.ts:10-12](${validItem.permalink})`);
    expect(markdown).toContain("src/missing.ts:4-6 (couldn't verify)");
    expect(markdown).not.toContain("[src/missing.ts:4-6](");
  });

  it("pins GitHub permalinks to a commit SHA", () => {
    const link = githubPermalink("acme", "project", "abcdef123456", "src/index.ts", 10, 12);

    expect(link).toBe(
      "https://github.com/acme/project/blob/abcdef123456/src/index.ts#L10-L12"
    );
    expect(githubPermalink("acme", "project", undefined, "src/index.ts")).toBeNull();
  });
});
