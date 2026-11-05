import { detectLanguageName } from "./languages";

export interface TextFileForLoc {
  path: string;
  content: string;
}

export interface LocSummary {
  byLanguage: Record<string, number>;
  totalLines: number;
}

/** Counts physical text lines; an ending newline does not create a phantom line. */
export function countPhysicalLines(content: string): number {
  if (!content) return 0;
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n").length;
  return normalized.endsWith("\n") ? lines - 1 : lines;
}

/** Aggregate LOC for text files the archive reader has already accepted. */
export function summarizeLoc(files: readonly TextFileForLoc[]): LocSummary {
  const byLanguage: Record<string, number> = {};
  let totalLines = 0;
  for (const file of files) {
    const language = detectLanguageName(file.path);
    if (!language) continue;
    const lines = countPhysicalLines(file.content);
    byLanguage[language] = (byLanguage[language] ?? 0) + lines;
    totalLines += lines;
  }
  return { byLanguage, totalLines };
}
