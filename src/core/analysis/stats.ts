/**
 * Replore — Deterministic index-time stats (Phase 4, spec 8.2).
 * largestFiles, mostImported, externalTop — no LLM.
 */

import { ResolvedImports } from "./import-resolver";
import { ParsedFileResult } from "../indexer/parser";
import { TreeFileEntry } from "../github/tree";
import { shouldIgnorePath } from "../indexer/filters";

export interface FileStat {
  path: string;
  size: number;
}

export interface ImportedFileStat {
  path: string;
  inDegree: number;
}

export interface ExternalModuleStat {
  name: string;
  importingFiles: number;
}

export interface IndexStats {
  largestFiles: FileStat[];         // top 10 source files by size
  mostImported: ImportedFileStat[]; // top 10 by in-degree
  externalTop: ExternalModuleStat[]; // top 10 external/unresolved modules
}

const TEST_PATTERN = /\.(test|spec)\.|__tests__|\/tests?\/|test_|_test\./;

export function computeStats(
  tree: TreeFileEntry[],
  parsedFiles: ParsedFileResult[],
  resolved: ResolvedImports
): IndexStats {
  const parsedPathSet = new Set(parsedFiles.map((f) => f.path));

  // Largest source files (by size in tree)
  const largestFiles: FileStat[] = tree
    .filter(
      (e) =>
        parsedPathSet.has(e.path) &&
        !shouldIgnorePath(e.path) &&
        !TEST_PATTERN.test(e.path)
    )
    .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
    .slice(0, 10)
    .map((e) => ({ path: e.path, size: e.size ?? 0 }));

  // Most imported (by in-degree from resolved edges)
  const inDegree = new Map<string, number>();
  for (const { toPath } of resolved.edges) {
    inDegree.set(toPath, (inDegree.get(toPath) ?? 0) + 1);
  }

  const mostImported: ImportedFileStat[] = [...inDegree.entries()]
    .filter(([p]) => parsedPathSet.has(p) && !TEST_PATTERN.test(p))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([path, inDegree]) => ({ path, inDegree }));

  // External top modules
  const externalTop: ExternalModuleStat[] = [...resolved.externalModules.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, importingFiles]) => ({ name, importingFiles }));

  return { largestFiles, mostImported, externalTop };
}

