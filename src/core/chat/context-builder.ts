export interface LoadedFileContext {
  path: string;
  blobSha: string;
  content: string;
  lineCount: number;
  isOutlineOnly?: boolean;
  symbolRanges?: { start: number; end: number }[];
}

/**
 * Format file with 1-indexed line numbers and delimiter injection protection.
 */
export function formatFileWithLineNumbers(
  path: string,
  blobSha: string,
  content: string,
  isOutlineOnly = false
): { formatted: string; lineCount: number } {
  const lines = content.split("\n");
  const lineCount = lines.length;

  // Delimiter injection protection: neutralize any line starting with === FILE: or === META:
  const numberedLines = lines
    .map((line, idx) => {
      const sanitized = line.replace(/^(\s*===\s*(?:FILE|META|EVIDENCE_NOTE):)/i, " $1");
      return `${idx + 1}| ${sanitized}`;
    })
    .join("\n");

  const tag = isOutlineOnly ? ", OUTLINE_ONLY" : "";
  const formatted = `=== FILE: ${path} (blob ${blobSha.slice(0, 7)}${tag}, ${lineCount} lines) ===\n${numberedLines}\n`;
  return { formatted, lineCount };
}

export interface BuildPromptContextOptions {
  files: LoadedFileContext[];
  metaBlocks?: { title: string; content: string }[];
  evidenceNote?: string;
  maxChars?: number;
}

export function buildPromptContext(
  files: LoadedFileContext[],
  metaBlocks: { title: string; content: string }[] = [],
  evidenceNote?: string,
  maxChars = 120000
): {
  contextText: string;
  loadedFilesMap: Map<string, { lineCount: number; isOutlineOnly?: boolean; symbolRanges?: { start: number; end: number }[] }>;
} {
  const loadedFilesMap = new Map<
    string,
    { lineCount: number; isOutlineOnly?: boolean; symbolRanges?: { start: number; end: number }[] }
  >();
  let totalChars = 0;
  const sections: string[] = [];

  // 1. Evidence note first if present
  if (evidenceNote) {
    const noteText = `=== EVIDENCE_NOTE ===\n${evidenceNote}\n`;
    sections.push(noteText);
    totalChars += noteText.length;
  }

  // 2. Meta blocks
  for (const meta of metaBlocks) {
    const sanitizedContent = meta.content
      .split("\n")
      .map((line) => line.replace(/^(\s*===\s*(?:FILE|META|EVIDENCE_NOTE):)/i, " $1"))
      .join("\n");
    const blockText = `=== META: ${meta.title} ===\n${sanitizedContent}\n`;
    if (totalChars + blockText.length < maxChars) {
      sections.push(blockText);
      totalChars += blockText.length;
    }
  }

  // 3. Formatted file blocks
  for (const file of files) {
    const { formatted, lineCount } = formatFileWithLineNumbers(
      file.path,
      file.blobSha,
      file.content,
      file.isOutlineOnly
    );
    if (totalChars + formatted.length < maxChars) {
      sections.push(formatted);
      totalChars += formatted.length;
      loadedFilesMap.set(file.path, {
        lineCount,
        isOutlineOnly: file.isOutlineOnly,
        symbolRanges: file.symbolRanges,
      });
    } else {
      // Skip files that do not fit instead of abandoning the remaining list:
      // one very large file must not starve smaller or outline-only evidence.
      continue;
    }
  }

  return {
    contextText: sections.join("\n"),
    loadedFilesMap,
  };
}
