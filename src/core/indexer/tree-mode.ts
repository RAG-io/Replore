import { INDEXING_LIMITS } from "../config/limits";

/**
 * Decides how a repository tree should be indexed.
 *
 * - Up to LIGHT_MODE_PATH_THRESHOLD paths: full indexing.
 * - Above the threshold, up to the configured maximum: light mode.
 * - Above the maximum, or a truncated GitHub tree: too large to support.
 */
export const LIGHT_MODE_PATH_THRESHOLD = 20_000;

export type TreeModeDecision =
  | { kind: "full"; lightMode: false }
  | { kind: "light"; lightMode: true }
  | { kind: "facts_only"; lightMode: true }
  | { kind: "too_large"; lightMode: false };

export function decideTreeMode(
  pathCount: number,
  truncated: boolean,
  maxPaths: number = INDEXING_LIMITS.maxTreePaths
): TreeModeDecision {
  if (truncated) {
    return { kind: "facts_only", lightMode: true };
  }
  if (pathCount > maxPaths) {
    return { kind: "too_large", lightMode: false };
  }
  if (pathCount >= LIGHT_MODE_PATH_THRESHOLD) {
    return { kind: "light", lightMode: true };
  }
  return { kind: "full", lightMode: false };
}
