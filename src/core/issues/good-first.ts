import { GitHubIssueSummary } from "../github/issues";

export const GOOD_FIRST_LABEL_REGEX = /good first|first[- ]timer|beginner|starter|easy|help wanted/i;

export interface ScoredIssue {
  issue: GitHubIssueSummary;
  score: number;
  reasons: string[];
  isExplicitLabelMatch: boolean;
}

export function scoreGoodFirstIssue(issue: GitHubIssueSummary, hasLinkedPr = false): ScoredIssue {
  let score = 0;
  const reasons: string[] = [];
  let isExplicitLabelMatch = false;

  // Unassigned (+3)
  if (!issue.assignees || issue.assignees.length === 0) {
    score += 3;
    reasons.push("Unassigned (+3)");
  }

  // Label matches beginner tags (+3)
  const matchingLabel = issue.labels.find((l) => GOOD_FIRST_LABEL_REGEX.test(l.name));
  if (matchingLabel) {
    score += 3;
    isExplicitLabelMatch = true;
    reasons.push(`Tagged '${matchingLabel.name}' (+3)`);
  }

  // Few comments <= 5 (+1)
  if (issue.commentsCount <= 5) {
    score += 1;
    reasons.push("Few comments <= 5 (+1)");
  }

  // Updated <= 90 days (+2)
  const ninetyDaysAgo = Date.now() - 90 * 24 * 60 * 60 * 1000;
  if (new Date(issue.updatedAt).getTime() >= ninetyDaysAgo) {
    score += 2;
    reasons.push("Recently active (+2)");
  }

  // Substantial description >= 200 chars (+1)
  if ((issue.body?.length || 0) >= 200) {
    score += 1;
    reasons.push("Detailed description (+1)");
  }

  // No linked open PR (+2)
  if (!hasLinkedPr) {
    score += 2;
    reasons.push("No linked open PR (+2)");
  }

  return {
    issue,
    score,
    reasons,
    isExplicitLabelMatch,
  };
}

export function rankGoodFirstIssues(issues: GitHubIssueSummary[]): ScoredIssue[] {
  const scored = issues.map((iss) => scoreGoodFirstIssue(iss, false));
  scored.sort((a, b) => b.score - a.score);
  return scored;
}
