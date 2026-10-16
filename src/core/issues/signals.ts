import { GitHubIssueSummary, IssueComment } from "../github/issues";

export interface ClaimSignal {
  type: "assigned" | "has_pr" | "comment_claim" | "stale" | "unclaimed";
  label: string;
  isHeuristic: boolean;
  confidence: number;
  detail?: string;
}

const CLAIM_INTENT_REGEX = /(i'?ll|i will|i can|can i|let me)\s+(work on|take|pick|fix)|assign\s+(it\s+)?to me|working on\s+(this|it)/i;

export function evaluateClaimSignals(
  issue: GitHubIssueSummary,
  comments: IssueComment[] = [],
  timeline: unknown[] = []
): ClaimSignal[] {
  const signals: ClaimSignal[] = [];

  // 1. Direct Assignee
  if (issue.assignees && issue.assignees.length > 0) {
    signals.push({
      type: "assigned",
      label: `Assigned to @${issue.assignees.map((a) => a.login).join(", @")}`,
      isHeuristic: false,
      confidence: 1.0,
    });
  }

  // 2. Linked / Cross-referenced PR in timeline
  let hasLinkedPr = false;
  for (const event of timeline) {
    const ev = event as {
      event?: string;
      source?: { issue?: { pull_request?: unknown; state?: string } };
    };
    if (ev.event === "cross-referenced" && ev.source?.issue?.pull_request) {
      if (ev.source.issue.state !== "closed") {
        hasLinkedPr = true;
        break;
      }
    }
  }

  if (hasLinkedPr) {
    signals.push({
      type: "has_pr",
      label: "Linked open PR in timeline",
      isHeuristic: true,
      confidence: 0.85,
    });
  }

  // 3. Comment claim heuristics
  for (const comment of comments) {
    if (CLAIM_INTENT_REGEX.test(comment.body)) {
      signals.push({
        type: "comment_claim",
        label: "Possibly claimed (heuristic from comments)",
        isHeuristic: true,
        confidence: 0.65,
        detail: `User @${comment.user.login} asked or offered to work on this`,
      });
      break;
    }
  }

  // 4. Staleness (> 12 months without update)
  const lastUpdate = new Date(issue.updatedAt).getTime();
  const twelveMonthsAgo = Date.now() - 365 * 24 * 60 * 60 * 1000;
  if (lastUpdate < twelveMonthsAgo && issue.state === "open") {
    signals.push({
      type: "stale",
      label: "Stale (> 1 year inactivity)",
      isHeuristic: false,
      confidence: 1.0,
    });
  }

  // 5. Unclaimed marker if no signals triggered
  if (signals.length === 0) {
    signals.push({
      type: "unclaimed",
      label: "Likely unclaimed",
      isHeuristic: true,
      confidence: 0.8,
    });
  }

  return signals;
}
