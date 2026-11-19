/**
 * Server-side syntax highlighting for the file viewer and source drawer.
 * Output lines contain only escaped source text wrapped in Shiki spans.
 */

import { codeToHtml } from "shiki";

export const MAX_HIGHLIGHT_CHARS = 180_000;
export const MAX_HIGHLIGHT_LINES = 4_000;

const LANGUAGE_IDS: Record<string, string> = {
  TypeScript: "typescript",
  JavaScript: "javascript",
  Python: "python",
  Go: "go",
  Rust: "rust",
  C: "c",
  "C++": "cpp",
  "C#": "csharp",
  Java: "java",
  Ruby: "ruby",
  PHP: "php",
  Kotlin: "kotlin",
  Swift: "swift",
  Dart: "dart",
  Shell: "shellscript",
  HTML: "html",
  CSS: "css",
  SCSS: "scss",
  JSON: "json",
  YAML: "yaml",
  TOML: "toml",
  Markdown: "markdown",
  MDX: "mdx",
  SQL: "sql",
  Lua: "lua",
  Scala: "scala",
  Zig: "zig",
  Dockerfile: "dockerfile",
  Makefile: "makefile",
};

export function shikiLanguageId(language: string | null | undefined): string {
  if (!language) return "text";
  return LANGUAGE_IDS[language] ?? "text";
}

/** Returns one HTML fragment per source line, or null when highlighting is skipped. */
export async function highlightToLines(
  code: string,
  language: string | null | undefined
): Promise<string[] | null> {
  if (code.length === 0 || code.length > MAX_HIGHLIGHT_CHARS) return null;
  if (code.split("\n").length > MAX_HIGHLIGHT_LINES) return null;

  try {
    const html = await codeToHtml(code, {
      lang: shikiLanguageId(language),
      theme: "github-dark",
    });
    const codeStart = html.indexOf("<code");
    const codeOpenEnd = html.indexOf(">", codeStart);
    const codeClose = html.lastIndexOf("</code>");
    if (codeStart < 0 || codeOpenEnd < 0 || codeClose < 0) return null;
    const inner = html.slice(codeOpenEnd + 1, codeClose);
    return inner.split("\n");
  } catch {
    return null;
  }
}
