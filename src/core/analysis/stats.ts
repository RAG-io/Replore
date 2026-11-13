/**
 * Replore — Deterministic index-time stats (Phase 4 / 4.1, spec 8.1/8.2).
 * largestFiles, mostImported, externalTop, and parse plan coverage stats.
 */

import { ResolvedImports } from "./import-resolver";
import { ParsedFileResult } from "../indexer/parser";
import { TreeFileEntry } from "../github/tree";
import { shouldIgnorePath, isTestPath } from "../indexer/filters";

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
  parsedFiles?: number;
  eligibleFiles?: number;
  parseTruncated?: boolean;
  filesWithParseErrors?: number;
  skipReasons?: Record<string, number>;
}

export function computeStats(
  tree: TreeFileEntry[],
  parsedFiles: ParsedFileResult[],
  resolved: ResolvedImports,
  parseStats?: {
    parsedFiles: number;
    eligibleFiles: number;
    parseTruncated: boolean;
    filesWithParseErrors?: number;
    skipReasons?: Record<string, number>;
  }
): IndexStats {
  const parsedPathSet = new Set(parsedFiles.map((f) => f.path));

  // Largest source files (by size in tree, excluding tests)
  const largestFiles: FileStat[] = tree
    .filter(
      (e) =>
        parsedPathSet.has(e.path) &&
        !shouldIgnorePath(e.path) &&
        !isTestPath(e.path)
    )
    .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
    .slice(0, 10)
    .map((e) => ({ path: e.path, size: e.size ?? 0 }));

  // Most imported (by in-degree from resolved edges, excluding tests)
  const inDegree = new Map<string, number>();
  for (const { toPath } of resolved.edges) {
    inDegree.set(toPath, (inDegree.get(toPath) ?? 0) + 1);
  }

  const mostImported: ImportedFileStat[] = [...inDegree.entries()]
    .filter(([p]) => parsedPathSet.has(p) && !isTestPath(p))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([path, deg]) => ({ path, inDegree: deg }));

  // External top modules
  const externalTop: ExternalModuleStat[] = [...resolved.externalModules.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, importingFiles]) => ({ name, importingFiles }));

  const filesWithParseErrors =
    parseStats?.filesWithParseErrors ??
    parsedFiles.filter((f) => f.hasParseErrors).length;

  return {
    largestFiles,
    mostImported,
    externalTop,
    parsedFiles: parseStats?.parsedFiles ?? parsedFiles.length,
    eligibleFiles: parseStats?.eligibleFiles ?? parsedFiles.length,
    parseTruncated: parseStats?.parseTruncated ?? false,
    filesWithParseErrors,
    skipReasons: parseStats?.skipReasons,
  };
}
