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
  /** First source line of the declaration, trimmed to 100 characters. */
  signature?: string;
}

function firstSourceLine(content: string, lineNumber: number): string {
  return (content.split(/\r?\n/)[lineNumber - 1] ?? "").trim().slice(0, 100);
}

export interface ParsedFileResult {
  path: string;
  language: string;
  symbols: SymbolInfo[];
  imports: string[];
  lineCount: number;
  hasParseErrors?: boolean;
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

/** Strip single-line and multi-line comments from source code. */
export function stripComments(content: string): string {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\r\n]*/g, "$1");
}

/** Conservative regex-based import extraction over comment-stripped text. */
export function extractRegexImports(content: string, languageName?: string): string[] {
  const stripped = stripComments(content);
  const results = new Set<string>();

  // 1. Side-effect import: import "foo"
  const sideEffectRegex = /\bimport\s+["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = sideEffectRegex.exec(stripped)) !== null) {
    if (m[1] && !m[1].includes("\n")) results.add(m[1].trim());
  }

  // 2. Named / default / type / typeof import: import ... from "foo"
  const importFromRegex =
    /\bimport\s+(?:type\s+|typeof\s+)?(?:[\w*\s{},$]+|[\w$]+\s*,\s*\{[\w\s{},$]+\})\s+from\s+["']([^"']+)["']/g;
  while ((m = importFromRegex.exec(stripped)) !== null) {
    if (m[1] && !m[1].includes("\n")) results.add(m[1].trim());
  }

  // 3. export ... from "foo"
  const exportFromRegex =
    /\bexport\s+(?:type\s+|typeof\s+)?(?:[\w*\s{},$]+)\s+from\s+["']([^"']+)["']/g;
  while ((m = exportFromRegex.exec(stripped)) !== null) {
    if (m[1] && !m[1].includes("\n")) results.add(m[1].trim());
  }

  // 4. require("foo")
  const requireRegex = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;
  while ((m = requireRegex.exec(stripped)) !== null) {
    if (m[1] && !m[1].includes("\n")) results.add(m[1].trim());
  }

  // 5. dynamic import("foo")
  const dynamicImportRegex = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  while ((m = dynamicImportRegex.exec(stripped)) !== null) {
    if (m[1] && !m[1].includes("\n")) results.add(m[1].trim());
  }

  // 6. Python imports
  if (languageName === "Python") {
    const pyImport = /^\s*import\s+([\w, ]+)/gm;
    while ((m = pyImport.exec(stripped)) !== null) {
      if (m[1]) {
        for (const item of m[1].split(",")) {
          const mod = item.trim().split(/\s+as\s+/)[0]?.trim();
          if (mod) results.add(mod);
        }
      }
    }
    const pyFrom = /^\s*from\s+([.\w]+)\s+import\s+([^\r\n#]+)/gm;
    while ((m = pyFrom.exec(stripped)) !== null) {
      const mod = m[1]?.trim();
      const names = m[2]?.trim();
      if (mod) {
        if (/^\.+$/.test(mod) && names) {
          for (const item of names.split(",")) {
            const cleanName = item.trim().split(/\s+as\s+/)[0]?.trim();
            if (cleanName && !cleanName.includes("(") && !cleanName.includes(")")) {
              results.add(`${mod}${cleanName}`);
            }
          }
        } else {
          results.add(mod);
        }
      }
    }
  }

  return [...results];
}

/** Fallback regex-based symbol extraction for Flow components or parse-error fallbacks. */
export function extractRegexSymbols(content: string): SymbolInfo[] {
  const symbols: SymbolInfo[] = [];

  // Flow component syntax: component Foo(...)
  const componentRegex = /\bcomponent\s+([A-Za-z0-9_$]+)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = componentRegex.exec(content)) !== null) {
    const name = m[1]!;
    const charIndex = m.index;
    const lineNumber = content.slice(0, charIndex).split("\n").length;
    symbols.push({
      name,
      kind: "function",
      startLine: lineNumber,
      endLine: lineNumber,
      exported: true,
      signature: firstSourceLine(content, lineNumber),
    });
  }

  // Function regex fallback: function foo(...)
  const fnRegex = /\b(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/g;
  while ((m = fnRegex.exec(content)) !== null) {
    const name = m[1]!;
    const charIndex = m.index;
    const lineNumber = content.slice(0, charIndex).split("\n").length;
    if (!symbols.some((s) => s.name === name && s.startLine === lineNumber)) {
      symbols.push({
        name,
        kind: "function",
        startLine: lineNumber,
        endLine: lineNumber,
        signature: firstSourceLine(content, lineNumber),
      });
    }
  }

  // Class regex fallback: class Foo
  const classRegex = /\b(?:export\s+)?class\s+([A-Za-z0-9_$]+)/g;
  while ((m = classRegex.exec(content)) !== null) {
    const name = m[1]!;
    const charIndex = m.index;
    const lineNumber = content.slice(0, charIndex).split("\n").length;
    symbols.push({
      name,
      kind: "class",
      startLine: lineNumber,
      endLine: lineNumber,
      signature: firstSourceLine(content, lineNumber),
    });
  }

  // Type alias fallback: type Foo =
  const typeRegex = /\b(?:export\s+)?(?:opaque\s+)?type\s+([A-Za-z0-9_$]+)\s*=/g;
  while ((m = typeRegex.exec(content)) !== null) {
    const name = m[1]!;
    const charIndex = m.index;
    const lineNumber = content.slice(0, charIndex).split("\n").length;
    symbols.push({
      name,
      kind: "type",
      startLine: lineNumber,
      endLine: lineNumber,
      signature: firstSourceLine(content, lineNumber),
    });
  }

  return symbols;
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

  try {
    let wasmGrammar = langConfig.wasmGrammar;
    // If JS/JSX contains Flow types or @flow, use tsx grammar so Flow types parse cleanly
    if (
      wasmGrammar === "javascript" &&
      (/@flow\b/.test(content) ||
        /:\s*(string|number|boolean|any|void|\w+)\b/.test(content.slice(0, 1500)) ||
        /\b(?:component|opaque\s+type)\b/.test(content.slice(0, 1500)))
    ) {
      wasmGrammar = "tsx";
    }

    const lang = await getLanguage(wasmGrammar);
    if (!lang) {
      return {
        path: filePath,
        language: langConfig.name,
        symbols: extractRegexSymbols(content),
        imports: extractRegexImports(content, langConfig.name),
        lineCount,
        hasParseErrors: true,
      };
    }

    const parser = new Parser();
    parser.setLanguage(lang);

    const tree = parser.parse(content);
    const symbols: SymbolInfo[] = [];
    const imports: string[] = [];
    const hasError = tree.rootNode.hasError();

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
            signature: (node.text.split(/\r?\n/)[0] ?? "").trim().slice(0, 100),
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
            signature: (node.text.split(/\r?\n/)[0] ?? "").trim().slice(0, 100),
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
            signature: (node.text.split(/\r?\n/)[0] ?? "").trim().slice(0, 100),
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
            signature: (node.text.split(/\r?\n/)[0] ?? "").trim().slice(0, 100),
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
            signature: (node.text.split(/\r?\n/)[0] ?? "").trim().slice(0, 100),
          });
        }
      }
      // 6. Imports & Dependencies
      // TS/JS/Python: import_statement, import_from_statement, export_statement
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
      } else if (node.type === "export_statement") {
        // export { x } from "foo" or export * from "bar"
        const sourceNode = node.childForFieldName("source");
        if (sourceNode) {
          imports.push(sourceNode.text.replace(/['"]/g, ""));
        }
      } else if (node.type === "import_from_statement") {
        const moduleNode = node.childForFieldName("module_name");
        if (moduleNode) {
          const modText = moduleNode.text;
          if (/^\.+$/.test(modText)) {
            let foundNames = false;
            for (let i = 0; i < node.namedChildCount; i++) {
              const child = node.namedChild(i);
              if (
                child &&
                child !== moduleNode &&
                (child.type === "dotted_name" || child.type === "aliased_import" || child.type === "identifier")
              ) {
                const nameNode = child.type === "aliased_import" ? child.childForFieldName("name") : child;
                if (nameNode) {
                  imports.push(`${modText}${nameNode.text}`);
                  foundNames = true;
                }
              }
            }
            if (!foundNames) {
              imports.push(modText);
            }
          } else {
            imports.push(modText);
          }
        } else {
          const sourceNode = node.childForFieldName("source");
          if (sourceNode) {
            imports.push(sourceNode.text.replace(/['"]/g, ""));
          } else {
            imports.push(node.text);
          }
        }
      } else if (node.type === "call_expression") {
        // require('...') or dynamic import('...') calls in TS/JS
        const fnNode = node.childForFieldName("function");
        if (fnNode && (fnNode.text === "require" || fnNode.text === "import" || fnNode.type === "import")) {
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

    // Error tolerance and coverage:
    // If the tree contains ERROR nodes or misses imports, fall back to conservative regex
    if (hasError || imports.length === 0) {
      const regexImports = extractRegexImports(content, langConfig.name);
      for (const imp of regexImports) {
        if (!imports.includes(imp)) {
          imports.push(imp);
        }
      }

      // Check for Flow components or missing symbols if errors occurred
      const regexSymbols = extractRegexSymbols(content);
      for (const sym of regexSymbols) {
        if (!symbols.some((s) => s.name === sym.name && s.startLine === sym.startLine)) {
          symbols.push(sym);
        }
      }
    }

    return {
      path: filePath,
      language: langConfig.name,
      symbols,
      imports,
      lineCount,
      hasParseErrors: hasError,
    };
  } catch {
    // Fall back to regex symbol and import extraction if parser fails.
    return {
      path: filePath,
      language: langConfig.name,
      symbols: extractRegexSymbols(content),
      imports: extractRegexImports(content, langConfig.name),
      lineCount,
      hasParseErrors: true,
    };
  }
}
