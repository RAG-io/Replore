import { z } from "zod";
import type { RepoIndex } from "../indexer/index-repo";
import { isHistoryIntent } from "./history-meta";

export const SelectorOutputSchema = z.object({
  files: z.array(z.string()),
  intent: z.enum(["code_logic", "architecture", "setup_usage", "history_meta", "other"]),
});

export type SelectorOutput = z.infer<typeof SelectorOutputSchema>;

export function detectIntent(
  question: string
): "code_logic" | "architecture" | "setup_usage" | "history_meta" | "other" {
  const q = question.toLowerCase();
  if (isHistoryIntent(question)) {
    return "history_meta";
  }
  if (
    q.includes("architecture") ||
    q.includes("diagram") ||
    q.includes("design") ||
    q.includes("structure") ||
    q.includes("components") ||
    q.includes("subsystems")
  ) {
    return "architecture";
  }
  if (
    q.includes("setup") ||
    q.includes("install") ||
    q.includes("how to run") ||
    q.includes("build") ||
    q.includes("deploy") ||
    q.includes("test")
  ) {
    return "setup_usage";
  }
  return "code_logic";
}

/**
 * Deterministically select up to 25 relevant files for the query.
 * Combines pinned files, direct matches, MiniSearch BM25 results, and import neighbours.
 * Enforces tree path validation and keeps pipeline at <= 1 LLM call on a cache miss.
 */
export async function selectFilesForQuery(
  question: string,
  candidates: string[],
  index: RepoIndex,
  limit = 25
): Promise<SelectorOutput> {
  const treePathSet = new Set(index.tree.map((f) => f.path));
  const validCandidates = candidates.filter((p) => treePathSet.has(p));
  const intent = detectIntent(question);

  return {
    files: validCandidates.slice(0, limit),
    intent,
  };
}
