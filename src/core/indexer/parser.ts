import path from "node:path";
import fs from "node:fs";
import Parser from "web-tree-sitter";
import { getLanguageForPath } from "./languages";

export interface SymbolInfo {
  name: string;
  kind: "function" | "class" | "interface" | "method" | "type" | "variable";
  startLine: number;
  endLine: number;
  exported?: boolean;
}

export interface ParsedFileResult {
  path: string;
  language: string;
  symbols: SymbolInfo[];
  imports: string[];
  lineCount: number;
}

let isInitialized = false;
const loadedLanguages: Map<string, Parser.Language> = new Map();

export async function initParser(): Promise<void> {
  if (!isInitialized) {
    await Parser.init();
    isInitialized = true;
  }
}

/**
 * Read the WASM binary as a Buffer from disk.
 * We intentionally avoid passing a file-path string to Parser.Language.load()
 * because Turbopack (Next.js dev bundler) intercepts string paths and transforms
 * them into virtual module identifiers like `[externals]/...` that do not exist
 * on the filesystem. By reading the bytes ourselves with fs.readFileSync and
 * handing Parser.Language.load() a Buffer, we bypass Turbopack entirely.
 */
function loadWasmBuffer(grammarName: string): Buffer {
  const candidatePaths = [
    path.join(process.cwd(), "node_modules", "tree-sitter-wasms", "out", `tree-sitter-${grammarName}.wasm`),
    path.join(process.cwd(), "node_modules", ".pnpm", `tree-sitter-wasms@0.1.13`, "node_modules", "tree-sitter-wasms", "out", `tree-sitter-${grammarName}.wasm`),
    path.join(process.cwd(), "..", "node_modules", "tree-sitter-wasms", "out", `tree-sitter-${grammarName}.wasm`),
  ];

  for (const c of candidatePaths) {
    if (fs.existsSync(c)) {
      return fs.readFileSync(c);
    }
  }

  throw new Error(`Cannot locate tree-sitter-${grammarName}.wasm on disk. Searched:\n  ${candidatePaths.join("\n  ")}`);
}

async function getLanguage(grammarName: string): Promise<Parser.Language | null> {
  await initParser();
  if (loadedLanguages.has(grammarName)) {
    return loadedLanguages.get(grammarName)!;
  }

  try {
    const wasmBuf = loadWasmBuffer(grammarName);
    const lang = await Parser.Language.load(wasmBuf);
    loadedLanguages.set(grammarName, lang);
    return lang;
  } catch (err) {
    console.warn(`Could not load tree-sitter wasm for ${grammarName}:`, (err as Error).message);
    return null;
  }
}

export async function parseSourceFile(filePath: string, content: string): Promise<ParsedFileResult> {
  const langConfig = getLanguageForPath(filePath);
  const lines = content.split("\n");
  const lineCount = lines.length;

  if (!langConfig) {
    return {
      path: filePath,
      language: "unknown",
      symbols: [],
      imports: [],
      lineCount,
    };
  }

  const lang = await getLanguage(langConfig.wasmGrammar);
  if (!lang) {
    return {
      path: filePath,
      language: langConfig.name,
      symbols: [],
      imports: [],
      lineCount,
    };
  }

  const parser = new Parser();
  parser.setLanguage(lang);

  const tree = parser.parse(content);
  const symbols: SymbolInfo[] = [];
  const imports: string[] = [];

  function traverse(node: Parser.SyntaxNode) {
    // TypeScript / JavaScript
    if (
      node.type === "function_declaration" ||
      node.type === "function_definition" ||
      node.type === "method_definition"
    ) {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        symbols.push({
          name: nameNode.text,
          kind: node.type === "method_definition" ? "method" : "function",
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    } else if (node.type === "class_declaration" || node.type === "class_definition") {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        symbols.push({
          name: nameNode.text,
          kind: "class",
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    } else if (node.type === "interface_declaration") {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        symbols.push({
          name: nameNode.text,
          kind: "interface",
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    } else if (node.type === "type_alias_declaration") {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        symbols.push({
          name: nameNode.text,
          kind: "type",
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    } else if (node.type === "import_statement" || node.type === "import_from_statement") {
      const sourceNode = node.childForFieldName("source");
      if (sourceNode) {
        imports.push(sourceNode.text.replace(/['"]/g, ""));
      } else {
        imports.push(node.text);
      }
    }

    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i);
      if (child) traverse(child);
    }
  }

  try {
    traverse(tree.rootNode);
  } finally {
    tree.delete();
  }

  return {
    path: filePath,
    language: langConfig.name,
    symbols,
    imports,
    lineCount,
  };
}
