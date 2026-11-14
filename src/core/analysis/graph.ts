import { ParsedFileResult } from "../indexer/parser";
import { TreeFileEntry } from "../github/tree";
import { ArchitectureGraph, ArchitectureGraphNode, ArchitectureGraphEdge } from "./types";

export {
  buildGraph,
  buildInDegreeMap,
  isTestPackageName,
  type GraphNode,
  type GraphEdge,
  type PersistedGraph,
} from "./graph-builder";

/**
 * Builds deterministic architecture import graph from AST parsed files and repo tree.
 * Assigns responsive 2D SVG canvas coordinates for native visualization.
 */
export function buildArchitectureGraph(
  tree: TreeFileEntry[],
  parsedFiles: ParsedFileResult[],
  width = 800,
  height = 460
): ArchitectureGraph {
  const dirStats = new Map<string, { files: number; lines: number }>();

  // 1. Accumulate directory stats from tree
  for (const entry of tree) {
    const dir = getDirectoryBucket(entry.path);
    const existing = dirStats.get(dir) || { files: 0, lines: 0 };
    existing.files++;
    dirStats.set(dir, existing);
  }

  // Add line counts from parsed files
  for (const parsed of parsedFiles) {
    const dir = getDirectoryBucket(parsed.path);
    const existing = dirStats.get(dir) || { files: 0, lines: 0 };
    existing.lines += parsed.lineCount;
    dirStats.set(dir, existing);
  }

  // 2. Compute import edges between directory buckets
  const edgeWeights = new Map<string, number>();

  for (const parsed of parsedFiles) {
    const fromDir = getDirectoryBucket(parsed.path);

    for (const imp of parsed.imports) {
      const toDir = resolveImportDirectory(parsed.path, imp);
      if (toDir && toDir !== fromDir) {
        const edgeKey = `${fromDir}->${toDir}`;
        edgeWeights.set(edgeKey, (edgeWeights.get(edgeKey) || 0) + 1);
      }
    }
  }

  // 3. Select top nodes by file count and connectivity
  const sortedDirs = Array.from(dirStats.entries())
    .sort((a, b) => b[1].files - a[1].files)
    .slice(0, 14);

  const selectedNodeSet = new Set(sortedDirs.map(([d]) => d));

  // Build edges restricted to selected nodes
  const edges: ArchitectureGraphEdge[] = [];
  for (const [key, weight] of edgeWeights.entries()) {
    const [source, target] = key.split("->");
    if (source && target && selectedNodeSet.has(source) && selectedNodeSet.has(target)) {
      edges.push({ source, target, weight });
    }
  }

  // Ensure at least 1 node exists
  if (sortedDirs.length === 0) {
    sortedDirs.push(["root", { files: tree.length || 1, lines: 100 }]);
  }

  // 4. Calculate layout coordinates (Elliptical layout with core in center)
  const centerX = width / 2;
  const centerY = height / 2;
  const radiusX = width * 0.38;
  const radiusY = height * 0.38;

  const nodes: ArchitectureGraphNode[] = sortedDirs.map(([dir, stats], index) => {
    const isCore = /core|lib|api|services|models|store/i.test(dir);
    let x: number;
    let y: number;

    if (sortedDirs.length === 1) {
      x = centerX;
      y = centerY;
    } else {
      const angle = (2 * Math.PI * index) / sortedDirs.length - Math.PI / 2;
      x = Math.round(centerX + radiusX * Math.cos(angle));
      y = Math.round(centerY + radiusY * Math.sin(angle));
    }

    return {
      id: dir,
      label: dir,
      fileCount: stats.files,
      lines: stats.lines,
      isCore,
      x,
      y,
    };
  });

  return { nodes, edges };
}

function getDirectoryBucket(filePath: string): string {
  const parts = filePath.split("/").filter(Boolean);
  if (parts.length <= 1) return "root";

  // If first dir is "src", include the next level (e.g. "src/core", "src/components")
  if (parts[0] === "src" && parts.length > 2) {
    return `src/${parts[1]}`;
  }
  return parts[0]!;
}

function resolveImportDirectory(fromFile: string, imp: string): string | null {
  if (imp.startsWith(".")) {
    // Relative import
    const fromParts = fromFile.split("/").slice(0, -1);
    const impParts = imp.split("/");
    for (const part of impParts) {
      if (part === "..") {
        fromParts.pop();
      } else if (part !== ".") {
        fromParts.push(part);
      }
    }
    const resolvedPath = fromParts.join("/");
    return getDirectoryBucket(resolvedPath);
  }

  // Alias imports (@/...)
  if (imp.startsWith("@/")) {
    const withoutAt = imp.slice(2);
    return getDirectoryBucket(`src/${withoutAt}`);
  }

  // Named package or external import
  return null;
}
