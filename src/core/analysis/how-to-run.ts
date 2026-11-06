/**
 * Replore — How-to-run detection (Phase 4, spec 8.2).
 * Deterministic, no LLM. Hard rules:
 *   - verbatim: every command is a whitespace-normalised substring of its source file.
 *   - derived: cites the exact script/target.
 *   - conventional: states the reason (file existence).
 */

import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { visit } from "unist-util-visit";
import { toString } from "mdast-util-to-string";
import { TreeFileEntry } from "../github/tree";

interface MarkdownNode {
  type: string;
  depth?: number;
  lang?: string | null;
  value?: string;
  children?: unknown[];
}

export type HowToRunKind = "verbatim" | "derived" | "conventional";

export interface HowToRunItem {
  command: string;
  source: { path: string; hint?: string };
  kind: HowToRunKind;
}

export interface HowToRunSection {
  title: string;
  items: HowToRunItem[];
}

export interface HowToRunResult {
  sections: HowToRunSection[];
  notes: string[];
}

/** Normalise whitespace (collapse runs of whitespace to a single space). */
function normalizeWS(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Check that `cmd` (whitespace-normalised) is a substring of `source`. */
function isVerbatimSubstring(cmd: string, source: string): boolean {
  return normalizeWS(source).includes(normalizeWS(cmd));
}

const README_HEADING_PATTERN =
  /install|installation|setup|getting.?started|quick.?start|usage|run(?:ning)?|build(?:ing)?|development|test(?:ing)?/i;

const SHELL_FENCE_LANGS = new Set([
  "", "bash", "sh", "shell", "console", "zsh", "cmd", "powershell", "text",
]);

/** Parse README for fenced code blocks under matching headings. */
function extractReadmeCommands(
  readmePath: string,
  readmeContent: string
): HowToRunItem[] {
  const items: HowToRunItem[] = [];
  let insideMatchingHeading = false;
  let blockCount = 0;

  const tree = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .parse(readmeContent) as unknown as MarkdownNode;

  visit(tree as never, (node: unknown) => {
    const mdNode = node as MarkdownNode;
    if (mdNode.type === "heading") {
      const depth = mdNode.depth ?? 0;
      if (depth < 2 || depth > 3) {
        insideMatchingHeading = false;
        return;
      }
      const text = toString(mdNode);
      insideMatchingHeading = README_HEADING_PATTERN.test(text);
    } else if (mdNode.type === "code" && insideMatchingHeading) {
      const lang = (mdNode.lang ?? "").toLowerCase();
      if (!SHELL_FENCE_LANGS.has(lang)) return;
      if (blockCount >= 12) return;

      const lines = (mdNode.value ?? "").split("\n").slice(0, 20);
      const command = lines.join("\n").trim();
      if (!command) return;

      // Verify verbatim: the command (normalised) must appear in the README
      if (!isVerbatimSubstring(command, readmeContent)) return;

      items.push({
        command,
        source: { path: readmePath, hint: "README fenced code block" },
        kind: "verbatim",
      });
      blockCount++;
    }
  });

  return items;
}

/** Detect package manager from lockfiles present in the tree. */
function detectPackageManager(tree: TreeFileEntry[]): { pm: string; assumed: boolean } {
  const paths = new Set(tree.map((e) => e.path));
  if (paths.has("pnpm-lock.yaml")) return { pm: "pnpm", assumed: false };
  if (paths.has("yarn.lock")) return { pm: "yarn", assumed: false };
  if (paths.has("bun.lock") || paths.has("bun.lockb")) return { pm: "bun", assumed: false };
  if (paths.has("package-lock.json")) return { pm: "npm", assumed: false };
  return { pm: "npm", assumed: true };
}

/** Extract package.json scripts. */
function extractPackageScripts(
  pkgContent: string,
  pm: string
): HowToRunItem[] {
  const TARGET_SCRIPTS = new Set(["dev", "start", "build", "test", "lint", "format", "typecheck", "preview"]);
  const items: HowToRunItem[] = [];

  try {
    const pkg = JSON.parse(pkgContent) as Record<string, unknown>;
    const scripts = pkg.scripts;
    if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) return items;

    for (const [name, body] of Object.entries(scripts as Record<string, string>)) {
      if (!TARGET_SCRIPTS.has(name)) continue;
      items.push({
        command: `${pm} run ${name}`,
        source: { path: "package.json", hint: `scripts.${name}: ${String(body).slice(0, 100)}` },
        kind: "derived",
      });
    }
  } catch {
    // malformed package.json
  }

  return items;
}

/** Extract Makefile targets. */
function extractMakefileTargets(makefileContent: string): HowToRunItem[] {
  const items: HowToRunItem[] = [];
  const lines = makefileContent.split("\n");

  for (const line of lines) {
    const m = line.match(/^([a-zA-Z][a-zA-Z0-9_-]*)(\s*:(?!:))/);
    if (!m || !m[1]) continue;
    const name = m[1];
    if (!/^(build|test|lint|run|dev|install|setup|check)$/i.test(name)) continue;
    items.push({
      command: `make ${name}`,
      source: { path: "Makefile", hint: `target: ${name}` },
      kind: "derived",
    });
  }

  return items;
}

/**
 * Build the "How to run it" result from meta files and tree.
 */
export function buildHowToRun(
  metaFiles: Record<string, string>,
  tree: TreeFileEntry[]
): HowToRunResult {
  const sections: HowToRunSection[] = [];
  const notes: string[] = [];

  // 1. README verbatim commands
  const readmePath = Object.keys(metaFiles).find((p) => /^README(\..+)?$/i.test(p));
  if (readmePath && metaFiles[readmePath]) {
    const readmeItems = extractReadmeCommands(readmePath, metaFiles[readmePath]!);
    if (readmeItems.length > 0) {
      sections.push({ title: "From README", items: readmeItems });
    }
  }

  // 2. package.json scripts
  if (metaFiles["package.json"]) {
    const { pm, assumed } = detectPackageManager(tree);
    const pkgItems = extractPackageScripts(metaFiles["package.json"], pm);
    if (pkgItems.length > 0) {
      sections.push({ title: "npm scripts", items: pkgItems });
    }
    if (assumed) notes.push("Package manager assumed to be npm (no lockfile found).");

    // Node version note
    try {
      const pkg = JSON.parse(metaFiles["package.json"]) as Record<string, unknown>;
      const nodeVer = (pkg.engines as Record<string, string> | undefined)?.node;
      if (nodeVer) notes.push(`Node.js ${nodeVer} required (from package.json engines.node).`);
    } catch { /* ignore */ }
  }

  // .nvmrc
  if (metaFiles[".nvmrc"]) {
    notes.push(`Node.js ${metaFiles[".nvmrc"]!.trim()} recommended (from .nvmrc).`);
  }

  // .python-version
  if (metaFiles[".python-version"]) {
    notes.push(`Python ${metaFiles[".python-version"]!.trim()} recommended (from .python-version).`);
  }

  // 3. Makefile targets
  if (metaFiles["Makefile"]) {
    const makeItems = extractMakefileTargets(metaFiles["Makefile"]);
    if (makeItems.length > 0) {
      sections.push({ title: "Makefile targets", items: makeItems });
    }
  }

  // 4. Conventional commands
  const conventionalItems: HowToRunItem[] = [];

  // Python
  const reqFile = Object.keys(metaFiles).find((p) => /^requirements\.txt$/i.test(p));
  if (reqFile) {
    conventionalItems.push({
      command: `pip install -r ${reqFile}`,
      source: { path: reqFile, hint: "requirements file present" },
      kind: "conventional",
    });
  }

  // Rust
  if (metaFiles["Cargo.toml"]) {
    conventionalItems.push(
      { command: "cargo build", source: { path: "Cargo.toml", hint: "Cargo.toml present" }, kind: "conventional" },
      { command: "cargo test", source: { path: "Cargo.toml", hint: "Cargo.toml present" }, kind: "conventional" }
    );
  }

  // Go
  if (metaFiles["go.mod"]) {
    conventionalItems.push(
      { command: "go build ./...", source: { path: "go.mod", hint: "go.mod present" }, kind: "conventional" },
      { command: "go test ./...", source: { path: "go.mod", hint: "go.mod present" }, kind: "conventional" }
    );
  }

  if (conventionalItems.length > 0) {
    sections.push({ title: "Conventional commands", items: conventionalItems });
  }

  return { sections, notes };
}

