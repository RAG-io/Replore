import { createPermalink } from "../github/validate";

export interface CitationItem {
  raw: string;
  path: string;
  start: number;
  end: number;
  valid: boolean;
  permalink: string;
}

const CITATION_REGEX = /\[\[([a-zA-Z0-9_.\-\\/]+):(\d+)(?:-(\d+))?\]\]/g;

export function extractAndValidateCitations(
  text: string,
  owner: string,
  repo: string,
  commitSha: string,
  loadedFiles: Map<string, { lineCount: number }>
): { citations: CitationItem[]; sanitizedText: string } {
  const citations: CitationItem[] = [];
  const matches = Array.from(text.matchAll(CITATION_REGEX));

  for (const match of matches) {
    const raw = match[0];
    const path = match[1];
    const startStr = match[2];
    if (!path || !startStr) continue;

    const start = parseInt(startStr, 10);
    const end = match[3] ? parseInt(match[3], 10) : start;

    const fileInfo = loadedFiles.get(path);
    const isValid = Boolean(
      fileInfo &&
        start >= 1 &&
        end >= start &&
        start <= fileInfo.lineCount &&
        end <= fileInfo.lineCount
    );

    const permalink = isValid
      ? createPermalink(owner, repo, commitSha, path, start, end)
      : "";

    citations.push({
      raw,
      path,
      start,
      end,
      valid: isValid,
      permalink,
    });
  }

  return {
    citations,
    sanitizedText: text,
  };
}
