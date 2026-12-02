/**
 * Visitor-facing error copy. Every API ErrorCode maps to a friendly sentence;
 * internal environment variable names and raw provider messages never surface.
 */

export const ERROR_CODES = [
  "INVALID_INPUT",
  "INVALID_REQUEST",
  "VALIDATION_ERROR",
  "BAD_REQUEST",
  "REPO_NOT_FOUND",
  "REPO_PRIVATE_UNSUPPORTED",
  "REPO_TOO_LARGE",
  "ARCHIVE_TOO_LARGE",
  "ARCHIVE_FAILED",
  "DIGEST_TOO_LARGE",
  "INDEX_REQUIRED",
  "INDEX_FAILED",
  "FILE_NOT_FOUND",
  "FILE_LOAD_FAILED",
  "TREE_FAILED",
  "DIAGRAM_FAILED",
  "QUOTA_REPOS_EXHAUSTED",
  "QUOTA_QUESTIONS_EXHAUSTED",
  "QUOTA_AI_EXTRAS_EXHAUSTED",
  "QUOTA_DIGESTS_EXHAUSTED",
  "QUOTA_BACKEND_DOWN",
  "GLOBAL_LLM_BUSY",
  "GLOBAL_CPU_BUSY",
  "GITHUB_BUSY",
  "GITHUB_RATE_LIMITED",
  "LLM_UNAVAILABLE",
  "LLM_INVALID_OUTPUT",
  "BURST_LIMIT_EXCEEDED",
  "LLM_TIMEOUT",
  "LLM_ERROR",
  "LLM_STREAM_ERROR",
  "CLIENT_ABORTED",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "INTERNAL",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorCopyOptions {
  resetAt?: string;
  limit?: number;
  now?: Date;
}

/** Formats a quota reset instant in the visitor's local timezone. */
export function formatResetTimeLocal(resetAt: string | undefined, now = new Date()): string {
  const resolved = resetAt ? new Date(resetAt) : nextUtcMidnight(now);
  if (Number.isNaN(resolved.getTime())) return "shortly";
  const sameDay = resolved.toDateString() === now.toDateString();
  const time = resolved.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return sameDay ? `${time} local time` : `${resolved.toLocaleDateString([], {
    month: "short",
    day: "numeric",
  })} at ${time} local time`;
}

function nextUtcMidnight(now: Date): Date {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next;
}

const QUOTA_COPY: Record<
  "QUOTA_REPOS_EXHAUSTED" | "QUOTA_QUESTIONS_EXHAUSTED" | "QUOTA_AI_EXTRAS_EXHAUSTED" | "QUOTA_DIGESTS_EXHAUSTED",
  (options: ErrorCopyOptions) => string
> = {
  QUOTA_REPOS_EXHAUSTED: (options) =>
    `You have opened every repository allowed today${options.limit ? ` (${options.limit})` : ""}. Quota resets ${formatResetTimeLocal(options.resetAt, options.now)}. Limits are per browser and per network.`,
  QUOTA_QUESTIONS_EXHAUSTED: (options) =>
    `You have used all ${options.limit ?? "available"} chat questions for today. They reset ${formatResetTimeLocal(options.resetAt, options.now)}. Limits are per browser and per network.`,
  QUOTA_AI_EXTRAS_EXHAUSTED: (options) =>
    `You have used all ${options.limit ?? "available"} AI summaries today. They reset ${formatResetTimeLocal(options.resetAt, options.now)}. Limits are per browser and per network.`,
  QUOTA_DIGESTS_EXHAUSTED: (options) =>
    `You have used all ${options.limit ?? "available"} digests for today. They reset ${formatResetTimeLocal(options.resetAt, options.now)}. Limits are per browser and per network.`,
};

/** Returns friendly visitor copy for any API error code. */
export function friendlyErrorMessage(
  code: string,
  options: ErrorCopyOptions = {}
): string {
  if (code in QUOTA_COPY) {
    return QUOTA_COPY[code as keyof typeof QUOTA_COPY](options);
  }

  switch (code) {
    case "INVALID_INPUT":
      return "That repository name or URL is not valid. Use owner/repo, for example colinhacks/zod.";
    case "INVALID_REQUEST":
    case "VALIDATION_ERROR":
    case "BAD_REQUEST":
      return "That request was not valid. Check the repository name and try again.";
    case "FILE_NOT_FOUND":
      return "That file is not part of this repository's prepared index. Pick another path.";
    case "FILE_LOAD_FAILED":
    case "TREE_FAILED":
      return "We could not read that part of the repository. Try again in a moment.";
    case "DIAGRAM_FAILED":
      return "The diagram could not be prepared this time. Your AI allowance was not used.";
    case "ARCHIVE_TOO_LARGE":
      return "This repository archive is larger than the free tier allows. Try a smaller repository.";
    case "ARCHIVE_FAILED":
      return "The repository download did not complete. Please try again.";
    case "UNAUTHORIZED":
      return "This action needs a valid session. Reload the page and try again.";
    case "FORBIDDEN":
      return "This action is not available for this request.";
    case "REPO_NOT_FOUND":
      return "We could not find that public repository on GitHub. Check the spelling and try again.";
    case "REPO_PRIVATE_UNSUPPORTED":
      return "Replore supports public repositories only. Private repositories cannot be opened.";
    case "REPO_TOO_LARGE":
      return "This repository is too large to analyze on the free tier. Try a smaller repository.";
    case "DIGEST_TOO_LARGE":
      return "This digest would be too large to download. Use token-budget mode or exclude more files.";
    case "INDEX_REQUIRED":
      return "This repository has not been prepared yet. Open it once to build its index.";
    case "INDEX_FAILED":
      return "We could not prepare this repository. Please try again in a moment.";
    case "QUOTA_BACKEND_DOWN":
      return "The usage service is waking up or briefly unavailable. Your quota was not charged — try again shortly.";
    case "GLOBAL_LLM_BUSY":
      return `The shared AI budget is fully used right now. It refreshes ${formatResetTimeLocal(options.resetAt, options.now)}.`;
    case "GLOBAL_CPU_BUSY":
      return "Replore is at its shared processing limit right now. Please try again shortly or explore a smaller repository.";
    case "GITHUB_BUSY":
      return `The shared GitHub request budget is used up. It refreshes ${formatResetTimeLocal(options.resetAt, options.now)}.`;
    case "GITHUB_RATE_LIMITED":
      return "GitHub is asking us to slow down. Try again shortly, or add a personal GitHub token in Settings.";
    case "LLM_UNAVAILABLE":
      return "The AI service is temporarily unavailable. Deterministic repository facts still work.";
    case "LLM_INVALID_OUTPUT":
      return "The AI returned an answer we could not verify. Please ask again.";
    case "BURST_LIMIT_EXCEEDED":
      return "You are sending questions faster than the free tier allows. Wait a few seconds and try again.";
    case "LLM_TIMEOUT":
      return "The answer took too long to finish. Please try again.";
    case "LLM_ERROR":
    case "LLM_STREAM_ERROR":
      return "The AI service stopped before finishing the answer. Please try again.";
    case "CLIENT_ABORTED":
      return "The answer was stopped.";
    case "INTERNAL":
    case "INTERNAL_ERROR":
      return "Something went wrong on our side. Please try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}
