export interface FileSymbol {
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  exported?: boolean;
}

export interface LoadedFile {
  path: string;
  content: string | null;
  lines: number;
  size: number;
  symbols: FileSymbol[];
  language: string | null;
  binary: boolean;
  tooLarge: boolean;
  highlightedLines?: string[] | null;
  commitSha?: string;
  defaultBranch?: string;
  permalink?: string | null;
}
