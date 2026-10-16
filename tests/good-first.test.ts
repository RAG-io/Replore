import { describe, it, expect } from "vitest";
import { scoreGoodFirstIssue, rankGoodFirstIssues } from "../src/core/issues/good-first";
import { GitHubIssueSummary } from "../src/core/github/issues";

describe("scoreGoodFirstIssue", () => {
  it("rewards beginner label matches, unassigned status, and low comments", () => {
    const issue: GitHubIssueSummary = {
      number: 1,
      title: "Docs typo in guide",
      body: "This is a detailed description explaining the typo and why it needs fixing in the documentation files.".repeat(3),
      state: "open",
      htmlUrl: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      closedAt: null,
      user: { login: "dev", avatarUrl: "" },
      assignees: [],
      labels: [{ name: "good first issue", color: "7057ff", description: null }],
      commentsCount: 2,
    };

    const scored = scoreGoodFirstIssue(issue, false);
    // unassigned (+3) + label (+3) + few comments (+1) + recent (+2) + desc (+1) + no linked PR (+2) = 12
    expect(scored.score).toBeGreaterThanOrEqual(10);
    expect(scored.isExplicitLabelMatch).toBe(true);
  });

  it("ranks higher-scoring beginner issues above assigned or complex ones", () => {
    const easyIssue: GitHubIssueSummary = {
      number: 1,
      title: "Easy beginner task",
      body: "Lots of details here to satisfy length requirement.".repeat(5),
      state: "open",
      htmlUrl: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      closedAt: null,
      user: { login: "a", avatarUrl: "" },
      assignees: [],
      labels: [{ name: "good first issue", color: "111", description: null }],
      commentsCount: 1,
    };

    const hardIssue: GitHubIssueSummary = {
      number: 2,
      title: "Complex deadlock",
      body: "Brief",
      state: "open",
      htmlUrl: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      closedAt: null,
      user: { login: "b", avatarUrl: "" },
      assignees: [{ login: "c", avatarUrl: "" }],
      labels: [{ name: "bug", color: "222", description: null }],
      commentsCount: 45,
    };

    const ranked = rankGoodFirstIssues([hardIssue, easyIssue]);
    expect(ranked[0]?.issue.number).toBe(1);
  });
});
