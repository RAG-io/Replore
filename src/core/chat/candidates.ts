import type { RepoIndex } from "../indexer/index-repo";
import { buildMiniSearchIndex, searchLexical } from "../indexer/lexical";

export function generateCandidates(
  question: string,
  index: RepoIndex,
  pinnedFiles: string[] = []
): string[] {
  const candidateSet = new Set<string>();

  // 1. Always add pinned files first
  for (const pinned of pinnedFiles) {
    if (index.tree.some((f) => f.path === pinned)) {
      candidateSet.add(pinned);
    }
  }

  // 2. Direct path mentions in question
  const tokens = question.split(/[\s,()"'`]+/);
  for (const token of tokens) {
    if (token.includes(".") || token.includes("/")) {
      for (const entry of index.tree) {
        if (entry.path === token || entry.path.endsWith("/" + token)) {
          candidateSet.add(entry.path);
        }
      }
    }
  }

  // 3. MiniSearch lexical search
  if (index.parsedFiles.length > 0) {
    const searchIdx = buildMiniSearchIndex(index.parsedFiles);
    const searchHits = searchLexical(searchIdx, question, 30);
    for (const hit of searchHits) {
      candidateSet.add(hit);
    }
  }

  // 4. Meta files if question mentions setup/build/install/how to
  const lowerQ = question.toLowerCase();
  if (
    lowerQ.includes("setup") ||
    lowerQ.includes("install") ||
    lowerQ.includes("contribute") ||
    lowerQ.includes("test") ||
    lowerQ.includes("build")
  ) {
    for (const metaPath of Object.keys(index.metaFiles)) {
      candidateSet.add(metaPath);
    }
  }

  // If still fewer than 5 candidates, add top repository files
  if (candidateSet.size < 5) {
    for (const entry of index.parsedFiles.slice(0, 10)) {
      candidateSet.add(entry.path);
    }
  }

  return Array.from(candidateSet);
}
