import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import Parser from "web-tree-sitter";
import { getLanguageForPath, detectLanguageName } from "./languages";

const cjsRequire = createRequire(process.cwd() + "/package.json");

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
    try {
      const treeSitterWasm = cjsRequire.resolve("web-tree-sitter/tree-sitter.wasm");
      await Parser.init({
        locateFile: () => treeSitterWasm,
      });
    } catch {
      await Parser.init();
    }
    isInitialized = true;
  }
}

/**
 * Read the WASM binary as a Buffer from disk.
 * Statically traceable with createRequire.resolve(), bypassing Turbopack virtual modules.
 */
function loadWasmBuffer(grammarName: string): Buffer {
  try {
    const wasmPath = cjsRequire.resolve(`tree-sitter-wasms/out/tree-sitter-${grammarName}.wasm`);
    return fs.readFileSync(/*turbopackIgnore: true*/ wasmPath);
  } catch {
    const candidatePaths = [
      path.join(process.cwd(), "node_modules", "tree-sitter-wasms", "out", `tree-sitter-${grammarName}.wasm`),
      path.join(process.cwd(), "node_modules", ".pnpm", `tree-sitter-wasms@0.1.13`, "node_modules", "tree-sitter-wasms", "out", `tree-sitter-${grammarName}.wasm`),
      path.join(process.cwd(), "..", "node_modules", "tree-sitter-wasms", "out", `tree-sitter-${grammarName}.wasm`),
    ];

    for (const c of candidatePaths) {
      if (fs.existsSync(/*turbopackIgnore: true*/ c)) {
        return fs.readFileSync(/*turbopackIgnore: true*/ c);
      }
    }

    throw new Error(`Cannot locate tree-sitter-${grammarName}.wasm on disk. Searched:\n  ${candidatePaths.join("\n  ")}`);
  }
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
    const detected = detectLanguageName(filePath) || "unknown";
    return {
      path: filePath,
      language: detected,
      symbols: [],
      imports: [],
      lineCount,
    };
  }

  let wasmGrammar = langConfig.wasmGrammar;
  // If JS/JSX contains Flow types or @flow, use tsx grammar so Flow types parse cleanly
  if (wasmGrammar === "javascript" && (/@flow\b/.test(content) || /:\s*(string|number|boolean|any|void|\w+)\b/.test(content.slice(0, 1500)))) {
    wasmGrammar = "tsx";
  }

  const lang = await getLanguage(wasmGrammar);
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
    // 1. Functions & Methods
    // TS/JS: function_declaration, function_definition, method_definition
    // Rust: function_item
    // Go: function_declaration, method_declaration
    // Python: function_definition
    if (
      node.type === "function_declaration" ||
      node.type === "function_definition" ||
      node.type === "method_definition" ||
      node.type === "function_item" ||
      node.type === "method_declaration"
    ) {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        symbols.push({
          name: nameNode.text,
          kind: node.type.includes("method") ? "method" : "function",
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    }
    // 2. Classes & Structs
    // TS/JS/Python: class_declaration, class_definition
    // Rust: struct_item
    // C/C++: struct_specifier, class_specifier
    else if (
      node.type === "class_declaration" ||
      node.type === "class_definition" ||
      node.type === "struct_item" ||
      node.type === "struct_specifier" ||
      node.type === "class_specifier"
    ) {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        symbols.push({
          name: nameNode.text,
          kind: "class",
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    }
    // 3. Interfaces & Traits
    // TS: interface_declaration
    // Rust: trait_item
    else if (node.type === "interface_declaration" || node.type === "trait_item") {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        symbols.push({
          name: nameNode.text,
          kind: "interface",
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    }
    // 4. Types & Enums
    // TS: type_alias_declaration, enum_declaration
    // Rust: enum_item
    // Go: type_spec, type_declaration
    else if (
      node.type === "type_alias_declaration" ||
      node.type === "enum_declaration" ||
      node.type === "enum_item" ||
      node.type === "type_spec"
    ) {
      const nameNode = node.childForFieldName("name");
      if (nameNode) {
        symbols.push({
          name: nameNode.text,
          kind: "type",
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    }
    // 5. Variable declarators for arrow functions & function expressions
    else if (node.type === "variable_declarator") {
      const nameNode = node.childForFieldName("name");
      const valueNode = node.childForFieldName("value");
      if (
        nameNode &&
        valueNode &&
        (valueNode.type === "arrow_function" ||
          valueNode.type === "function_expression" ||
          valueNode.type === "function")
      ) {
        symbols.push({
          name: nameNode.text,
          kind: "function",
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    }
    // 6. Imports & Dependencies
    // TS/JS/Python: import_statement, import_from_statement
    // Rust: use_declaration
    // Go: import_spec
    else if (node.type === "import_statement") {
      const sourceNode = node.childForFieldName("source");
      if (sourceNode) {
        imports.push(sourceNode.text.replace(/['"]/g, ""));
      } else {
        // Python import: import os, sys, foo as bar
        for (let i = 0; i < node.namedChildCount; i++) {
          const child = node.namedChild(i);
          if (child && (child.type === "dotted_name" || child.type === "aliased_import")) {
            const nameNode = child.type === "aliased_import" ? child.childForFieldName("name") : child;
            if (nameNode) imports.push(nameNode.text);
          }
        }
      }
    } else if (node.type === "import_from_statement") {
      const moduleNode = node.childForFieldName("module_name");
      if (moduleNode) {
        imports.push(moduleNode.text);
      } else {
        const sourceNode = node.childForFieldName("source");
        if (sourceNode) {
          imports.push(sourceNode.text.replace(/['"]/g, ""));
        } else {
          imports.push(node.text);
        }
      }
    } else if (node.type === "call_expression") {
      // require('...') calls in TS/JS
      const fnNode = node.childForFieldName("function");
      if (fnNode && fnNode.text === "require") {
        const argsNode = node.childForFieldName("arguments");
        if (argsNode && argsNode.namedChildCount > 0) {
          const firstArg = argsNode.namedChild(0);
          if (firstArg) {
            const raw = firstArg.text.replace(/['"`]/g, "");
            if (raw && !raw.includes("\n") && !raw.includes(" ")) {
              imports.push(raw);
            }
          }
        }
      }
    } else if (node.type === "use_declaration") {
      const argNode = node.childForFieldName("argument");
      if (argNode) {
        imports.push(argNode.text);
      }
    } else if (node.type === "import_spec") {
      const pathNode = node.childForFieldName("path");
      if (pathNode) {
        imports.push(pathNode.text.replace(/['"]/g, ""));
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
