import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { visit } from "unist-util-visit";
import type { TreeFileEntry } from "../github/tree";

export interface ExtractedEvidence {
  paths: { path: string; matchType: "explicit_path" | "stack_frame" | "identifier" }[];
  codeBlocks: string[];
  errorMessages: string[];
  stackFrames: { file: string; line?: number }[];
  identifiers: string[];
}

// Regex patterns
const PATH_REGEX = /(?:^|[\s"'`([<{])([a-zA-Z0-9_.\-\\/]+\.[a-zA-Z0-9]{1,8})(?::(\d+))?/g;
const JS_STACK_REGEX = /at\s+(?:[\w$.<>]+)?\s*\(?(?:.*[\\/])?([^:()\s]+\.[a-zA-Z0-9]+):(\d+):(\d+)\)?/g;
const PYTHON_STACK_REGEX = /File\s+["'](?:.*[\\/])?([^"']+\.py)["'],\s+line\s+(\d+)/g;
const ERROR_MSG_REGEX = /(?:Error|Exception|Failed|Panic|Crash):\s*([^\n\r]+)/gi;
const IDENTIFIER_REGEX = /\b[a-zA-Z_$][a-zA-Z0-9_$]{2,40}\b/g;

export function extractEvidenceFromIssue(
  title: string,
  body: string | null,
  validTreeFiles: TreeFileEntry[] = []
): ExtractedEvidence {
  const fullText = `${title}\n\n${body || ""}`;
  const codeBlocks: string[] = [];
  const errorMessages: string[] = [];
  const stackFrames: { file: string; line?: number }[] = [];
  const identifierSet = new Set<string>();

  // Set of valid file paths for O(1) lookup
  const treePathSet = new Set(validTreeFiles.map((f) => f.path));

  // 1. Parse markdown AST using unified & remark
  try {
    const processor = unified().use(remarkParse).use(remarkGfm);
    const tree = processor.parse(fullText);

    visit(tree, "code", (node: { value?: string }) => {
      if (node.value) {
        codeBlocks.push(node.value);
      }
    });

    visit(tree, "inlineCode", (node: { value?: string }) => {
      if (node.value && node.value.length < 60) {
        identifierSet.add(node.value);
      }
    });
  } catch {
    // Fallback to text scanning if markdown parsing fails
  }

  // 2. Stack traces extraction
  let match: RegExpExecArray | null;
  while ((match = JS_STACK_REGEX.exec(fullText)) !== null) {
    const file = match[1];
    const line = match[2] ? parseInt(match[2], 10) : undefined;
    if (file) {
      stackFrames.push({ file, line });
    }
  }

  while ((match = PYTHON_STACK_REGEX.exec(fullText)) !== null) {
    const file = match[1];
    const line = match[2] ? parseInt(match[2], 10) : undefined;
    if (file) {
      stackFrames.push({ file, line });
    }
  }

  // 3. Error messages
  while ((match = ERROR_MSG_REGEX.exec(fullText)) !== null) {
    if (match[1] && match[1].trim()) {
      errorMessages.push(match[1].trim().slice(0, 150));
    }
  }

  // 4. File paths extraction matched against tree
  const matchedPaths: { path: string; matchType: "explicit_path" | "stack_frame" | "identifier" }[] = [];
  const recordedPathSet = new Set<string>();

  // Stack frame paths
  for (const sf of stackFrames) {
    // Check if filename matches any repo file ending with sf.file
    for (const treeFile of validTreeFiles) {
      if (treeFile.path === sf.file || treeFile.path.endsWith("/" + sf.file)) {
        if (!recordedPathSet.has(treeFile.path)) {
          recordedPathSet.add(treeFile.path);
          matchedPaths.push({ path: treeFile.path, matchType: "stack_frame" });
        }
      }
    }
  }

  // Explicit path regex in text
  while ((match = PATH_REGEX.exec(fullText)) !== null) {
    const candidatePath = match[1]?.replace(/^[\/.]*/, "");
    if (!candidatePath) continue;

    if (treePathSet.has(candidatePath)) {
      if (!recordedPathSet.has(candidatePath)) {
        recordedPathSet.add(candidatePath);
        matchedPaths.push({ path: candidatePath, matchType: "explicit_path" });
      }
    } else {
      // Suffix check: e.g. "src/index.ts" matching "packages/core/src/index.ts"
      for (const treeFile of validTreeFiles) {
        if (treeFile.path.endsWith("/" + candidatePath)) {
          if (!recordedPathSet.has(treeFile.path)) {
            recordedPathSet.add(treeFile.path);
            matchedPaths.push({ path: treeFile.path, matchType: "explicit_path" });
          }
        }
      }
    }
  }

  // 5. Generic identifiers
  const idMatches = fullText.match(IDENTIFIER_REGEX);
  if (idMatches) {
    for (const id of idMatches.slice(0, 200)) {
      if (id.length >= 4 && !id.startsWith("__")) {
        identifierSet.add(id);
      }
    }
  }

  return {
    paths: matchedPaths,
    codeBlocks: codeBlocks.slice(0, 5),
    errorMessages: errorMessages.slice(0, 5),
    stackFrames: stackFrames.slice(0, 10),
    identifiers: Array.from(identifierSet).slice(0, 50),
  };
}
