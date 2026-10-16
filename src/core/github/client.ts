import { Octokit } from "octokit";
import { env } from "../config/env";

/**
 * Replore — GitHub Octokit Client Factory.
 * Framework-independent.
 * Section 8.0: Signed-in actors use their OAuth token, anonymous actors use shared GITHUB_TOKEN or unauthenticated.
 */

export function createOctokit(token?: string): Octokit {
  const authToken = token || env.GITHUB_TOKEN || process.env["GITHUB_TOKEN"];
  return new Octokit({
    auth: authToken || undefined,
    userAgent: "Replore/1.0",
    throttle: {
      onRateLimit: () => false,
      onSecondaryRateLimit: () => false,
    },
    request: {
      timeout: 10000,
    },
  });
}

/**
 * Check if an error is a GitHub rate limit error and return a user-friendly message.
 */
export function isRateLimitError(err: unknown): boolean {
  if (!err) return false;
  const msg = (err as Error).message || "";
  const status = (err as { status?: number }).status;
  return (
    status === 403 ||
    status === 429 ||
    msg.includes("rate limit") ||
    msg.includes("Request quota exhausted") ||
    msg.includes("API rate limit exceeded") ||
    msg.includes("GITHUB_RATE_LIMITED")
  );
}

/**
 * Wrap a GitHub API error into a standardized error with a clear rate-limit message.
 */
export function wrapGitHubError(err: unknown): Error {
  if (isRateLimitError(err)) {
    const hasToken = !!(env.GITHUB_TOKEN || process.env["GITHUB_TOKEN"]);
    if (hasToken) {
      return new Error(
        "GITHUB_RATE_LIMITED: Your GitHub token's rate limit has been exceeded. Please wait a few minutes and try again."
      );
    }
    return new Error(
      "GITHUB_RATE_LIMITED: GitHub API rate limit reached (unauthenticated limit is 60 req/hr). Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr."
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}
