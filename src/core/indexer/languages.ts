import { TreeFileEntry } from "../github/tree";
import { shouldIgnorePath } from "./filters";

export interface LanguageConfig {
  name: string;
  wasmGrammar: string;
}

// Tree-sitter WASM grammars supported by tree-sitter-wasms
const WASM_EXTENSION_MAP: Record<string, LanguageConfig> = {
  ts: { name: "TypeScript", wasmGrammar: "typescript" },
  tsx: { name: "TypeScript", wasmGrammar: "tsx" },
  mts: { name: "TypeScript", wasmGrammar: "typescript" },
  cts: { name: "TypeScript", wasmGrammar: "typescript" },
  js: { name: "JavaScript", wasmGrammar: "javascript" },
  jsx: { name: "JavaScript", wasmGrammar: "javascript" },
  mjs: { name: "JavaScript", wasmGrammar: "javascript" },
  cjs: { name: "JavaScript", wasmGrammar: "javascript" },
  py: { name: "Python", wasmGrammar: "python" },
  pyi: { name: "Python", wasmGrammar: "python" },
  go: { name: "Go", wasmGrammar: "go" },
  rs: { name: "Rust", wasmGrammar: "rust" },
  c: { name: "C", wasmGrammar: "c" },
  h: { name: "C", wasmGrammar: "c" },
  cpp: { name: "C++", wasmGrammar: "cpp" },
  hpp: { name: "C++", wasmGrammar: "cpp" },
  cc: { name: "C++", wasmGrammar: "cpp" },
  cxx: { name: "C++", wasmGrammar: "cpp" },
  java: { name: "Java", wasmGrammar: "java" },
  rb: { name: "Ruby", wasmGrammar: "ruby" },
  php: { name: "PHP", wasmGrammar: "php" },
  cs: { name: "C#", wasmGrammar: "c_sharp" },
};

// Comprehensive Linguist extension mapping for programming & markup languages
const LINGUIST_EXT_MAP: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript",
  mts: "TypeScript",
  cts: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  rs: "Rust",
  py: "Python",
  pyi: "Python",
  go: "Go",
  c: "C",
  h: "C",
  cpp: "C++",
  hpp: "C++",
  cc: "C++",
  cxx: "C++",
  java: "Java",
  rb: "Ruby",
  php: "PHP",
  cs: "C#",
  swift: "Swift",
  kt: "Kotlin",
  kts: "Kotlin",
  dart: "Dart",
  css: "CSS",
  scss: "SCSS",
  sass: "Sass",
  less: "Less",
  html: "HTML",
  htm: "HTML",
  vue: "Vue",
  svelte: "Svelte",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  sql: "SQL",
  lua: "Lua",
  haml: "Haml",
  r: "R",
  scala: "Scala",
  zig: "Zig",
  json: "JSON",
  json5: "JSON",
  jsonc: "JSON",
  yaml: "YAML",
  yml: "YAML",
  toml: "TOML",
  md: "Markdown",
  markdown: "Markdown",
  mdx: "MDX",
};

// Files that should be excluded from programming language breakdown (docs, lockfiles, snaps)
const NON_CODE_EXTENSIONS = new Set([
  "snap",
  "lock",
  "map",
  "log",
  "txt",
  "svg",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "ico",
  "wasm",
  "bin",
  "pdf",
]);

export function getLanguageForPath(filePath: string): LanguageConfig | null {
  const ext = filePath.split(".").pop()?.toLowerCase();
  if (!ext) return null;
  return WASM_EXTENSION_MAP[ext] || null;
}

export function detectLanguageName(filePath: string): string | null {
  const filename = filePath.split("/").pop() || "";

  if (/^dockerfile(\..+)?$/i.test(filename)) return "Dockerfile";
  if (/^makefile$/i.test(filename)) return "Makefile";

  const ext = filename.split(".").pop()?.toLowerCase();
  if (!ext) return null;

  return LINGUIST_EXT_MAP[ext] || null;
}

/**
 * Calculates language distribution across the entire repository tree.
 * Mirrors GitHub Linguist by focusing on programming, stylesheet, and markup source files.
 */
export function detectLanguagesFromTree(tree: TreeFileEntry[]): Record<string, number> {
  const languageBytes: Record<string, number> = {};

  for (const entry of tree) {
    if (shouldIgnorePath(entry.path)) continue;

    const ext = entry.path.split(".").pop()?.toLowerCase();
    if (ext && NON_CODE_EXTENSIONS.has(ext)) continue;

    const lang = detectLanguageName(entry.path);
    if (lang) {
      // Exclude JSON/Markdown from primary programming breakdown if code languages exist
      languageBytes[lang] = (languageBytes[lang] || 0) + (entry.size || 100);
    }
  }

  // If we have actual programming languages, filter out pure documentation/configs
  // so the percentages reflect GitHub's repository languages
  const programmingLangs = Object.keys(languageBytes).filter(
    (l) => !["Markdown", "JSON", "YAML", "TOML"].includes(l)
  );

  if (programmingLangs.length > 0) {
    const result: Record<string, number> = {};
    for (const lang of programmingLangs) {
      result[lang] = languageBytes[lang]!;
    }
    return result;
  }

  return languageBytes;
}
