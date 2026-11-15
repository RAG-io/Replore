import { getHistoryMeta } from "../github/history";
import type { TreeFileEntry } from "../github/tree";

export interface MetaBlock {
  title: string;
  content: string;
}

const HISTORY_KEYWORDS = [
  "commit",
  "commits",
  "changed",
  "changes",
  "history",
  "who wrote",
  "author",
  "contributor",
  "contributors",
  "release",
  "releases",
  "version",
  "versions",
  "when",
  "recent",
  "changelog",
];

export function isHistoryIntent(message: string): boolean {
  const lower = message.toLowerCase();
  return HISTORY_KEYWORDS.some((kw) => {
    const regex = new RegExp(`\\b${kw}\\b`, "i");
    return regex.test(lower);
  });
}

/**
 * Detect if any specific file path from the repository tree is mentioned in the query.
 */
export function findMentionedFilePath(message: string, tree: TreeFileEntry[]): string | undefined {
  const tokens = message.split(/[\s,()"'`]+/);
  for (const token of tokens) {
    if (token.includes(".") || token.includes("/")) {
      const match = tree.find((f) => f.path === token || f.path.endsWith("/" + token));
      if (match) return match.path;
    }
  }
  return undefined;
}

/**
 * Deterministically fetch GitHub history facts (commits, contributors, releases)
 * at most 3 GitHub calls, counted in g:gh. Fail-soft if GitHub is busy.
 */
export async function fetchHistoryMeta(
  owner: string,
  repo: string,
  message: string,
  tree: TreeFileEntry[],
  token?: string
): Promise<MetaBlock[]> {
  if (!isHistoryIntent(message)) {
    return [];
  }

  const filePath = findMentionedFilePath(message, tree);

  try {
    const data = await getHistoryMeta(owner, repo, filePath, token);
    const blocks: MetaBlock[] = [];

    if (data.commits && data.commits.length > 0) {
      const lines = data.commits.slice(0, 8).map((c) => {
        const dateStr = c.authoredAt ? c.authoredAt.split("T")[0] : "unknown date";
        return `- ${c.sha.slice(0, 7)} (${dateStr}): ${c.message}`;
      });
      blocks.push({
        title: "recent_commits",
        content: lines.join("\n"),
      });
    }

    if (data.contributors && data.contributors.length > 0) {
      const lines = data.contributors.slice(0, 8).map((c) => {
        return `- ${c.login}: ${c.contributions} contributions`;
      });
      blocks.push({
        title: "top_contributors",
        content: lines.join("\n"),
      });
    }

    if (data.releases && data.releases.length > 0) {
      const lines = data.releases.slice(0, 5).map((r) => {
        const dateStr = r.publishedAt ? r.publishedAt.split("T")[0] : "unknown date";
        return `- ${r.tagName} (${dateStr}): ${r.name || r.tagName}`;
      });
      blocks.push({
        title: "recent_releases",
        content: lines.join("\n"),
      });
    }

    if (data.fileHistory && data.fileHistory.length > 0 && filePath) {
      const lines = data.fileHistory.slice(0, 5).map((h) => {
        const dateStr = h.authoredAt ? h.authoredAt.split("T")[0] : "unknown date";
        return `- ${h.sha.slice(0, 7)} (${dateStr}): ${h.message}`;
      });
      blocks.push({
        title: `file_history (${filePath})`,
        content: lines.join("\n"),
      });
    }

    return blocks;
  } catch {
    // Fail soft: return empty list on rate limit or network error
    return [];
  }
}

