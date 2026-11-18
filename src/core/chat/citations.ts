import { createPermalink } from "../github/validate";

export interface LoadedFileInfo {
  lineCount: number;
  isOutlineOnly?: boolean;
  symbolRanges?: Array<{ start: number; end: number }>;
}

export interface CitationItem {
  raw: string;
  path: string;
  start: number;
  end: number;
  valid: boolean;
  permalink: string;
}

/**
 * Regex matching citation patterns with optional 'L' prefix, single line or range,
 * and standard hyphen, en-dash, or em-dash with optional spaces.
 * Example matches:
 *   [[src/index.ts:10-25]]
 *   [[src/index.ts:L10-L25]]
 *   [[src/index.ts:12]]
 *   [[src/index.ts:10 – 25]]
 */
const CITATION_REGEX = /\[\[([a-zA-Z0-9_.\-\\/]+):L?(\d+)(?:\s*(?:-|–|—)\s*L?(\d+))?\]\]/g;

/**
 * Extract, normalize and validate citations from streamed markdown text.
 * - Citations inside code blocks or inline code spans are ignored.
 * - Accept and normalize L prefix, single line, en-dash/space variants.
 * - Valid only if path was loaded and 1 <= start <= end <= lineCount.
 * - If file is OUTLINE_ONLY, valid only if range is within known symbol ranges.
 * - Invalid citations are replaced with plain text + "(could not verify citation)".
 * - Deduplicates items by path and range.
 */
export function extractAndValidateCitations(
  text: string,
  owner: string,
  repo: string,
  commitSha: string,
  loadedFiles: Map<string, LoadedFileInfo>
): { citations: CitationItem[]; sanitizedText: string } {
  // Step 1: Identify and mask code fence regions and inline code spans
  const codeMaskRanges: Array<{ start: number; end: number }> = [];

  // Match fenced blocks (``` ... ``` or ~~~ ... ~~~)
  const fenceRegex = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(text)) !== null) {
    codeMaskRanges.push({ start: match.index, end: match.index + match[0].length });
  }

  // Match inline backticks (`...`)
  const inlineCodeRegex = /`[^`\n]+`/g;
  while ((match = inlineCodeRegex.exec(text)) !== null) {
    codeMaskRanges.push({ start: match.index, end: match.index + match[0].length });
  }

  const isInsideCode = (index: number): boolean => {
    return codeMaskRanges.some((r) => index >= r.start && index < r.end);
  };

  const citations: CitationItem[] = [];
  const seenCitations = new Set<string>();
  const invalidReplacements: Array<{ index: number; length: number; replacement: string }> = [];

  const citationMatches = Array.from(text.matchAll(CITATION_REGEX));

  for (const cMatch of citationMatches) {
    const raw = cMatch[0];
    const matchIndex = cMatch.index ?? 0;

    // Ignore citations placed inside code fences or inline backticks
    if (isInsideCode(matchIndex)) {
      continue;
    }

    const path = cMatch[1];
    const startStr = cMatch[2];
    if (!path || !startStr) continue;

    const start = parseInt(startStr, 10);
    const end = cMatch[3] ? parseInt(cMatch[3], 10) : start;

    const fileInfo = loadedFiles.get(path);

    let isValid = false;
    if (fileInfo && start >= 1 && end >= start && start <= fileInfo.lineCount && end <= fileInfo.lineCount) {
      if (fileInfo.isOutlineOnly) {
        // Must be within one of the symbol ranges
        if (fileInfo.symbolRanges && fileInfo.symbolRanges.length > 0) {
          const withinSymbol = fileInfo.symbolRanges.some(
            (r) => start >= r.start && end <= r.end
          );
          isValid = withinSymbol;
        } else {
          isValid = false;
        }
      } else {
        isValid = true;
      }
    }

    const permalink = isValid
      ? createPermalink(owner, repo, commitSha, path, start, end)
      : "";

    const dedupKey = `${path}:${start}-${end}`;
    if (!seenCitations.has(dedupKey)) {
      seenCitations.add(dedupKey);
      citations.push({
        raw,
        path,
        start,
        end,
        valid: isValid,
        permalink,
      });
    }

    if (!isValid) {
      invalidReplacements.push({
        index: matchIndex,
        length: raw.length,
        replacement: `${path}:${start === end ? start : `${start}-${end}`} (could not verify citation)`,
      });
    }
  }

  // Replace only the exact invalid occurrences that were outside code fences.
  let sanitizedText = text;
  for (const { index, length, replacement } of [...invalidReplacements].sort(
    (a, b) => b.index - a.index
  )) {
    sanitizedText =
      sanitizedText.slice(0, index) + replacement + sanitizedText.slice(index + length);
  }

  return {
    citations,
    sanitizedText,
  };
}
