import type { CitationItem } from "@/core/chat/events";

export interface CitationToken {
  raw: string;
  path: string;
  start: number;
  end: number;
  index: number;
}

export interface ResolvedCitation extends CitationToken {
  label: string;
  valid: boolean;
  permalink: string | null;
}

export type AnswerSegment =
  | { kind: "text"; text: string }
  | { kind: "citation"; citation: ResolvedCitation };

const CITATION_PATTERN = /\[\[([^[\]\n]+?):L?(\d+)-L?(\d+)\]\]/g;

/** Finds canonical and L-prefixed citation tokens in answer text. */
export function parseCitationTokens(text: string): CitationToken[] {
  const tokens: CitationToken[] = [];
  CITATION_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CITATION_PATTERN.exec(text)) !== null) {
    const path = match[1]?.trim();
    const start = Number.parseInt(match[2] ?? "", 10);
    const end = Number.parseInt(match[3] ?? "", 10);
    if (!path || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    tokens.push({ raw: match[0], path, start, end, index: match.index });
  }
  return tokens;
}

export function citationLabel(path: string, start: number, end: number): string {
  return start === end ? `${path}:${start}` : `${path}:${start}-${end}`;
}

function citationKey(path: string, start: number, end: number): string {
  return `${path}:${start}-${end}`;
}

export function findCitation(
  items: CitationItem[] | undefined,
  path: string,
  start: number,
  end: number
): CitationItem | undefined {
  if (!items) return undefined;
  const wanted = citationKey(path, start, end);
  return items.find((item) => citationKey(item.path, item.start, item.end) === wanted);
}

/**
 * A citation only becomes a link when the verification event includes a valid
 * item for exactly the same path and line range.
 */
export function resolveCitation(
  token: CitationToken,
  items: CitationItem[] | undefined
): ResolvedCitation {
  const match = findCitation(items, token.path, token.start, token.end);
  const valid = Boolean(match?.valid && match.permalink);
  return {
    ...token,
    label: citationLabel(token.path, token.start, token.end),
    valid,
    permalink: valid ? (match?.permalink ?? null) : null,
  };
}

export function segmentAnswer(text: string, items: CitationItem[] | undefined): AnswerSegment[] {
  const tokens = parseCitationTokens(text);
  if (tokens.length === 0) return text ? [{ kind: "text", text }] : [];
  const segments: AnswerSegment[] = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.index > cursor) {
      segments.push({ kind: "text", text: text.slice(cursor, token.index) });
    }
    segments.push({ kind: "citation", citation: resolveCitation(token, items) });
    cursor = token.index + token.raw.length;
  }
  if (cursor < text.length) segments.push({ kind: "text", text: text.slice(cursor) });
  return segments;
}

/** Markdown export keeps verified citations as links and leaves the rest as text. */
export function answerToMarkdown(text: string, items: CitationItem[] | undefined): string {
  return segmentAnswer(text, items)
    .map((segment) => {
      if (segment.kind === "text") return segment.text;
      const { citation } = segment;
      if (!citation.valid || !citation.permalink) {
        return `${citation.label} (couldn't verify)`;
      }
      return `[${citation.label}](${citation.permalink})`;
    })
    .join("");
}

/** GitHub permalink pinned to a commit, optionally to a line range. */
export function githubPermalink(
  owner: string,
  repo: string,
  sha: string | undefined,
  path: string,
  start?: number,
  end?: number
): string | null {
  if (!sha) return null;
  const encodedPath = path
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  const base = `https://github.com/${owner}/${repo}/blob/${sha}/${encodedPath}`;
  if (!start) return base;
  if (!end || end <= start) return `${base}#L${start}`;
  return `${base}#L${start}-L${end}`;
}
