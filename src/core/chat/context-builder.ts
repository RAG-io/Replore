export interface LoadedFileContext {
  path: string;
  blobSha: string;
  content: string;
  lineCount: number;
}

export function formatFileWithLineNumbers(
  path: string,
  blobSha: string,
  content: string
): { formatted: string; lineCount: number } {
  const lines = content.split("\n");
  const lineCount = lines.length;
  const numberedLines = lines.map((line, idx) => `${idx + 1}| ${line}`).join("\n");

  const formatted = `=== FILE: ${path} (blob ${blobSha.slice(0, 7)}, ${lineCount} lines) ===\n${numberedLines}\n`;
  return { formatted, lineCount };
}

export function buildPromptContext(
  files: LoadedFileContext[],
  metaBlocks: { title: string; content: string }[] = [],
  maxChars = 120000
): { contextText: string; loadedFilesMap: Map<string, { lineCount: number }> } {
  const loadedFilesMap = new Map<string, { lineCount: number }>();
  let totalChars = 0;
  const sections: string[] = [];

  // 1. Meta blocks first
  for (const meta of metaBlocks) {
    const blockText = `=== META: ${meta.title} ===\n${meta.content}\n`;
    if (totalChars + blockText.length < maxChars) {
      sections.push(blockText);
      totalChars += blockText.length;
    }
  }

  // 2. Formatted file blocks
  for (const file of files) {
    const { formatted, lineCount } = formatFileWithLineNumbers(file.path, file.blobSha, file.content);
    if (totalChars + formatted.length < maxChars) {
      sections.push(formatted);
      totalChars += formatted.length;
      loadedFilesMap.set(file.path, { lineCount });
    } else {
      break;
    }
  }

  return {
    contextText: sections.join("\n"),
    loadedFilesMap,
  };
}
