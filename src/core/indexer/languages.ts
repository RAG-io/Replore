export interface LanguageConfig {
  name: string;
  wasmGrammar: string;
}

const EXTENSION_MAP: Record<string, LanguageConfig> = {
  ts: { name: "TypeScript", wasmGrammar: "typescript" },
  tsx: { name: "TSX", wasmGrammar: "tsx" },
  js: { name: "JavaScript", wasmGrammar: "javascript" },
  jsx: { name: "JavaScript", wasmGrammar: "javascript" },
  mjs: { name: "JavaScript", wasmGrammar: "javascript" },
  cjs: { name: "JavaScript", wasmGrammar: "javascript" },
  py: { name: "Python", wasmGrammar: "python" },
  go: { name: "Go", wasmGrammar: "go" },
  rs: { name: "Rust", wasmGrammar: "rust" },
  c: { name: "C", wasmGrammar: "c" },
  h: { name: "C", wasmGrammar: "c" },
  cpp: { name: "C++", wasmGrammar: "cpp" },
  hpp: { name: "C++", wasmGrammar: "cpp" },
  java: { name: "Java", wasmGrammar: "java" },
  rb: { name: "Ruby", wasmGrammar: "ruby" },
  php: { name: "PHP", wasmGrammar: "php" },
  cs: { name: "C#", wasmGrammar: "c_sharp" },
};

export function getLanguageForPath(filePath: string): LanguageConfig | null {
  const ext = filePath.split(".").pop()?.toLowerCase();
  if (!ext) return null;
  return EXTENSION_MAP[ext] || null;
}
