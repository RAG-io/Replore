/**
 * Replore — Stack detection (Phase 4, spec 8.2).
 * Deterministic, no LLM. Reuses dependency names from workspace-packages.ts
 * and file-presence signals from meta_files.
 */

import { DEPENDENCY_STACK_MAP, FILE_PRESENCE_MAP, StackCategory } from "./stack-map";
import { extractDependencies } from "./dependencies";

export interface StackChip {
  label: string;
  category: StackCategory;
  evidence: string; // file name that produced this chip
}

/** Deduplicate by label (first occurrence wins). */
function dedup(chips: StackChip[]): StackChip[] {
  const seen = new Set<string>();
  return chips.filter((c) => {
    if (seen.has(c.label)) return false;
    seen.add(c.label);
    return true;
  });
}

/**
 * Detect tech-stack chips from meta_files and workspace dependency names.
 *
 * @param metaFiles  - path → content map (from indexer meta-file capture)
 * @param workspaceDepNames - flat list of all dependency names (from all package.jsons)
 */
export function detectStack(
  metaFiles: Record<string, string>,
  workspaceDepNames: string[]
): StackChip[] {
  const chips: StackChip[] = [];

  // 1. Dependency names from every collected manifest (npm, Python, Rust, Go…)
  const extractedDeps = extractDependencies(metaFiles);
  const depNames = new Set([
    ...extractedDeps.map((d) => d.name.toLowerCase()),
    ...workspaceDepNames.map((n) => n.toLowerCase()),
  ]);

  for (const [rawName, entry] of Object.entries(DEPENDENCY_STACK_MAP)) {
    const lc = rawName.toLowerCase();
    if (depNames.has(lc)) {
      // Find evidence file: prefer package.json, then pyproject.toml, etc.
      let evidence = "package.json";
      if (metaFiles["pyproject.toml"] && ["ai/ml", "testing", "framework"].includes(entry.category)) {
        const depsInPy = extractedDeps.filter(
          (d) => d.ecosystem === "PyPI" && d.name.toLowerCase() === lc
        );
        if (depsInPy.length > 0) evidence = "pyproject.toml";
      }
      if (metaFiles["Cargo.toml"]) {
        const depsInCargo = extractedDeps.filter(
          (d) => d.ecosystem === "crates.io" && d.name.toLowerCase() === lc
        );
        if (depsInCargo.length > 0) evidence = "Cargo.toml";
      }
      if (metaFiles["go.mod"]) {
        const depsInGo = extractedDeps.filter(
          (d) => d.ecosystem === "Go" && d.name.toLowerCase() === lc
        );
        if (depsInGo.length > 0) evidence = "go.mod";
      }
      chips.push({ label: entry.label, category: entry.category, evidence });
    }
  }

  // 2. File-presence signals
  for (const [pattern, entry] of Object.entries(FILE_PRESENCE_MAP)) {
    const matchedPath = Object.keys(metaFiles).find((p) => {
      if (pattern.includes("/")) return p.startsWith(pattern) || p === pattern;
      return p === pattern || p.endsWith("/" + pattern);
    });
    if (matchedPath) {
      chips.push({ label: entry.label, category: entry.category, evidence: matchedPath });
    }
  }

  // 3. requirements*.txt presence signals Python
  if (Object.keys(metaFiles).some((p) => /^requirements([\w.-]*)\.txt$/i.test(p))) {
    const reqFile = Object.keys(metaFiles).find((p) => /^requirements([\w.-]*)\.txt$/i.test(p))!;
    chips.push({ label: "Python", category: "language/runtime", evidence: reqFile });
  }

  return dedup(chips);
}

