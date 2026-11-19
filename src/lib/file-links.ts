export interface LineRange {
  start: number;
  end: number;
}

/** Parses a deep-link line selector such as "10-24", "10", or "24-10". */
export function parseLineRange(input: string | null | undefined): LineRange | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parts = trimmed.split("-").map((part) => Number.parseInt(part.trim(), 10));
  if (parts.some((part) => !Number.isFinite(part) || part < 1)) return null;
  if (parts.length === 1) return { start: parts[0]!, end: parts[0]! };
  if (parts.length !== 2) return null;
  return { start: Math.min(parts[0]!, parts[1]!), end: Math.max(parts[0]!, parts[1]!) };
}

export interface FileDeepLink {
  path: string | null;
  range: LineRange | null;
}

/** Reads the path and line selector used by file deep links. */
export function parseFileDeepLink(params: {
  path?: string | null;
  lines?: string | null;
}): FileDeepLink {
  const path = params.path?.trim() || null;
  return { path, range: path ? parseLineRange(params.lines) : null };
}

export function formatLineRange(range: LineRange | null): string | undefined {
  if (!range) return undefined;
  return range.start === range.end ? String(range.start) : `${range.start}-${range.end}`;
}
