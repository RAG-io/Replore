import { describe, it, expect } from "vitest";
import { evaluateClaimSignals } from "../src/core/issues/signals";
import { GitHubIssueSummary } from "../src/core/github/issues";

describe("evaluateClaimSignals", () => {
  const baseIssue: GitHubIssueSummary = {
    number: 101,
    title: "Bug in parser",
    body: "Something fails",
    state: "open",
    htmlUrl: "https://github.com/o/r/issues/101",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    closedAt: null,
    user: { login: "alice", avatarUrl: "" },
    assignees: [],
    labels: [],
    commentsCount: 0,
  };

  it("identifies unclaimed issues", () => {
    const signals = evaluateClaimSignals(baseIssue, [], []);
    expect(signals.some((s) => s.type === "unclaimed")).toBe(true);
  });

  it("identifies assigned issues", () => {
    const assignedIssue = {
      ...baseIssue,
      assignees: [{ login: "bob", avatarUrl: "" }],
    };
    const signals = evaluateClaimSignals(assignedIssue, [], []);
    expect(signals.some((s) => s.type === "assigned")).toBe(true);
  });

  it("identifies comment claim intent with regex", () => {
    const comments = [
      {
        id: 1,
        user: { login: "charlie", avatarUrl: "" },
        body: "Can I work on this issue?",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
    const signals = evaluateClaimSignals(baseIssue, comments, []);
    expect(signals.some((s) => s.type === "comment_claim")).toBe(true);
  });

  it("identifies linked open PRs in timeline", () => {
    const timeline = [
      {
        event: "cross-referenced",
        source: {
          issue: {
            pull_request: {},
            state: "open",
          },
        },
      },
    ];
    const signals = evaluateClaimSignals(baseIssue, [], timeline);
    expect(signals.some((s) => s.type === "has_pr")).toBe(true);
  });
});
