import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  getHistoryMeta: vi.fn(),
}));

vi.mock("../src/core/github/history", () => ({
  getHistoryMeta: mocks.getHistoryMeta,
}));

import {
  fetchHistoryMeta,
  findMentionedFilePath,
  isHistoryIntent,
} from "../src/core/chat/history-meta";

const tree = [
  { path: "src/index.ts", blobSha: "blob-1", size: 10 },
  { path: "README.md", blobSha: "blob-2", size: 20 },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("isHistoryIntent", () => {
  it("matches history keywords on word boundaries", () => {
    expect(isHistoryIntent("Who wrote the latest commit?")).toBe(true);
    expect(isHistoryIntent("When was this released?")).toBe(true);
    expect(isHistoryIntent("What does the parser do?")).toBe(false);
  });
});

describe("findMentionedFilePath", () => {
  it("resolves exact and suffix path mentions", () => {
    expect(findMentionedFilePath("What changed in src/index.ts recently?", tree)).toBe(
      "src/index.ts"
    );
    expect(findMentionedFilePath("Any edits to README.md", tree)).toBe("README.md");
    expect(findMentionedFilePath("Nothing to see here", tree)).toBeUndefined();
  });
});

describe("fetchHistoryMeta", () => {
  it("returns no blocks and makes no GitHub call for unrelated questions", async () => {
    const blocks = await fetchHistoryMeta("acme", "project", "How does parsing work?", tree);
    expect(blocks).toEqual([]);
    expect(mocks.getHistoryMeta).not.toHaveBeenCalled();
  });

  it("formats capped history blocks facts as prompt metadata", async () => {
    mocks.getHistoryMeta.mockResolvedValueOnce({
      commits: Array.from({ length: 12 }, (_, index) => ({
        sha: `sha-${index}`,
        message: `commit ${index}`,
        authoredAt: "2026-11-01T00:00:00Z",
      })),
      contributors: [{ login: "octocat", contributions: 5 }],
      releases: [{ tagName: "v1.0.0", name: "First", publishedAt: "2026-10-01T00:00:00Z" }],
      fileHistory: [
        { sha: "file-sha", message: "edit parser", authoredAt: "2026-11-02T00:00:00Z" },
      ],
    });

    const blocks = await fetchHistoryMeta(
      "acme",
      "project",
      "What changed in src/index.ts recently?",
      tree
    );

    expect(mocks.getHistoryMeta).toHaveBeenCalledWith("acme", "project", "src/index.ts", undefined);
    const recent = blocks.find((block) => block.title === "recent_commits");
    expect(recent?.content.split("\n")).toHaveLength(8);
    expect(recent?.content).toContain("sha-0 (2026-11-01): commit 0");
    expect(blocks.some((block) => block.title === "top_contributors")).toBe(true);
    expect(blocks.some((block) => block.title === "recent_releases")).toBe(true);
    expect(blocks.some((block) => block.title === "file_history (src/index.ts)")).toBe(true);
  });

  it("fails soft when the GitHub history call throws", async () => {
    mocks.getHistoryMeta.mockRejectedValueOnce(new Error("GITHUB_BUSY"));

    await expect(
      fetchHistoryMeta("acme", "project", "Who wrote the latest commit?", tree)
    ).resolves.toEqual([]);
  });
});
