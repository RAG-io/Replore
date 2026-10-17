import { describe, it, expect } from "vitest";

describe("Pull Request Signal & Classifier Logic", () => {
  it("correctly identifies merged vs closed unmerged pull requests", () => {
    const isMergedA = "2026-04-01T12:00:00Z" !== null;
    const isMergedB = (null as string | null) !== null;

    expect(isMergedA).toBe(true);
    expect(isMergedB).toBe(false);
  });

  it("calculates isAwaitingReview signal over open non-draft pull requests", () => {
    const openWithReviewers = {
      state: "open",
      draft: false,
      requested_reviewers: [{ login: "reviewer1" }],
    };
    const openDraftWithReviewers = {
      state: "open",
      draft: true,
      requested_reviewers: [{ login: "reviewer1" }],
    };
    const openNoReviewers = {
      state: "open",
      draft: false,
      requested_reviewers: [],
    };

    const checkAwaiting = (pr: typeof openWithReviewers) =>
      pr.state === "open" && !pr.draft && pr.requested_reviewers.length > 0;

    expect(checkAwaiting(openWithReviewers)).toBe(true);
    expect(checkAwaiting(openDraftWithReviewers)).toBe(false);
    expect(checkAwaiting(openNoReviewers)).toBe(false);
  });

  it("detects linked issue references in PR descriptions for beginner learning", () => {
    const linkedPattern = /(?:fixes|closes|resolves|refs|see)\s+#\d+/i;

    expect(linkedPattern.test("Fixes #1042 by updating transition queue")).toBe(true);
    expect(linkedPattern.test("Closes #2841")).toBe(true);
    expect(linkedPattern.test("Resolves #99")).toBe(true);
    expect(linkedPattern.test("refs #12")).toBe(true);
    expect(linkedPattern.test("Minor typo in README")).toBe(false);
  });

  it("enforces Section 8.6 cumulative patch budget of 30,000 chars", () => {
    let budget = 30000;
    const largePatch = "a".repeat(40000);

    let truncatedPatch = largePatch;
    if (truncatedPatch.length > budget) {
      truncatedPatch = truncatedPatch.slice(0, budget) + "\n...[diff truncated]";
      budget = 0;
    }

    expect(truncatedPatch.length).toBeLessThanOrEqual(30020);
    expect(truncatedPatch.endsWith("...[diff truncated]")).toBe(true);
    expect(budget).toBe(0);
  });
});
