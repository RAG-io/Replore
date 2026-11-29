/**
 * Replore — Deterministic directory/workspace import graph.
 *
 * Node selection:
 *   (a) workspace mode: ≥ 2 workspace packages → one node per package + (other).
 *       A package holding > 60% of source files is replaced by its own
 *       children (up to 3 levels below its source root) while its siblings
 *       stay, so one giant package cannot swallow the diagram.
 *   (b) directory mode: depth 1 dirs with parsed source files, fold < 1% into (other),
 *       dominant-directory descent (> 60% at depth < 4), stop at ≥ MIN_GRAPH_NODES
 *       AND ≥ MIN_GRAPH_EDGES, or depth 4.
 *   (c) Cap at MAX_GRAPH_NODES; fold remainder into (other).
 */

import { FileEdge, PythonRelativeStats } from "./import-resolver";
import { ParsedFileResult } from "../indexer/parser";
import { TreeFileEntry } from "../github/tree";
import { isTestPath } from "../indexer/filters";
import { env } from "../config/env";

export interface GraphNode {
  id: string;
  fileCount: number;
  dominantLanguage: string | null;
  inWeight: number;
  outWeight: number;
  topFiles: string[];
}

export interface GraphEdge {
  from: string;
  to: string;
  weight: number;
  samples: Array<{ from: string; to: string }>;
}

export interface PersistedGraph {
  depth: number;
  mode: "workspace" | "directory";
  nodes: GraphNode[];
  edges: GraphEdge[];
  edgeCount: number;
  unresolvedCount: number;
  totalResolvedEdges?: number;
  unresolvedPrefixes?: Record<string, number>;
  pythonRelativeStats?: PythonRelativeStats;
  /** Package ids expanded into directory children by workspace descent. */
  expandedPackages?: string[];
  /** Human-readable reason for the expansion decision. */
  descentReason?: string;
  /** File counts for each candidate node before aggregation. */
  descentCounts?: Record<string, number>;
}

const OTHER_NODE = "(other)";
const DEVTOOLS_FAMILY_NODE = "react-devtools";

/** A package above this share of all source files is expanded into children. */
const DOMINANT_SHARE = 0.4;
/** Minimum lead the largest package needs over the next one to be expanded. */
const DOMINANT_LEAD = 1.5;
/** Maximum directory levels added below an expanded package's source root. */
const WORKSPACE_DESCENT_LEVELS = 3;
/** Directory names that are never treated as a package's source root. */
const WORKSPACE_DESCENT_SKIP = new Set([
  "bench",
  "benchmarks",
  "docs",
  "docs-v3",
  "examples",
  "example",
  "integration",
  "resolution",
  "scripts",
  "test",
  "tests",
  "treeshake",
]);

/**
 * Test packages excluded from graph nodes.
 * Matches internal-test-utils, *-test-utils, jest-*, *-testing-library, react-suspense-test-utils.
 * Note: react-test-renderer is explicitly NOT excluded.
 */
export function isTestPackageName(name: string): boolean {
  if (name === "react-test-renderer") return false;
  if (name === "internal-test-utils" || name === "react-suspense-test-utils") return true;
  if (name.endsWith("-test-utils")) return true;
  if (name.startsWith("jest-")) return true;
  if (name.endsWith("-testing-library")) return true;
  return false;
}

/** Get the containing directory for a file at a given depth. */
function dirAtDepth(filePath: string, depth: number): string {
  const parts = filePath.split("/");
  if (parts.length <= depth) return "(root)";
  return parts.slice(0, depth).join("/");
}

/** Dominant language for a set of file paths. */
function dominantLang(paths: string[], langMap: Map<string, string>): string | null {
  const counts = new Map<string, number>();
  for (const p of paths) {
    const l = langMap.get(p);
    if (l) counts.set(l, (counts.get(l) ?? 0) + 1);
  }
  if (counts.size === 0) return null;
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}

/**
 * Build the directory import graph, persisted at index time.
 */
export function buildGraph(
  tree: TreeFileEntry[],
  parsedFiles: ParsedFileResult[],
  resolvedEdges: FileEdge[],
  unresolvedCount: number,
  workspacePackages: Record<string, string>,
  logWhy?: (msg: string) => void,
  graphMeta?: {
    unresolvedPrefixes?: Record<string, number>;
    pythonRelativeStats?: PythonRelativeStats;
    totalResolvedEdges?: number;
  }
): PersistedGraph {
  const MAX_GRAPH_NODES = env.MAX_GRAPH_NODES;
  const MIN_GRAPH_NODES = env.MIN_GRAPH_NODES;
  const MIN_GRAPH_EDGES = env.MIN_GRAPH_EDGES;

  const parsedPathSet = new Set(parsedFiles.map((f) => f.path));
  const langMap = new Map<string, string>(parsedFiles.map((f) => [f.path, f.language]));

  // Workspace mode?
  // Filter out test-only packages from graph nodes
  const activeWorkspacePackages: Record<string, string> = {};
  for (const [name, dir] of Object.entries(workspacePackages)) {
    if (!isTestPackageName(name)) {
      activeWorkspacePackages[name] = dir;
    }
  }

  const pkgEntries = Object.entries(activeWorkspacePackages);
  if (pkgEntries.length >= 2) {
    return buildWorkspaceGraph(
      parsedFiles,
      resolvedEdges,
      unresolvedCount,
      activeWorkspacePackages,
      langMap,
      MAX_GRAPH_NODES,
      logWhy,
      workspacePackages,
      graphMeta
    );
  }

  // Directory mode
  return buildDirectoryGraph(
    tree,
    parsedFiles,
    parsedPathSet,
    resolvedEdges,
    unresolvedCount,
    langMap,
    MAX_GRAPH_NODES,
    MIN_GRAPH_NODES,
    MIN_GRAPH_EDGES,
    logWhy,
    graphMeta
  );
}

function buildWorkspaceGraph(
  parsedFiles: ParsedFileResult[],
  resolvedEdges: FileEdge[],
  unresolvedCount: number,
  workspacePackages: Record<string, string>,
  langMap: Map<string, string>,
  maxNodes: number,
  logWhy?: (msg: string) => void,
  allWorkspacePackages?: Record<string, string>,
  graphMeta?: {
    unresolvedPrefixes?: Record<string, number>;
    pythonRelativeStats?: PythonRelativeStats;
    totalResolvedEdges?: number;
  }
): PersistedGraph {
  // Map file → package id
  const fileToNode = new Map<string, string>();

  // Any packages in allWorkspacePackages that were filtered out (test-only packages)
  const testPackageDirs: string[] = [];
  if (allWorkspacePackages) {
    for (const [name, dir] of Object.entries(allWorkspacePackages)) {
      if (isTestPackageName(name) && dir) {
        testPackageDirs.push(dir);
      }
    }
  }

  // Sort packages by dir length descending so deeper dirs match first
  const pkgsSorted = Object.entries(workspacePackages).sort(
    (a, b) => b[1].length - a[1].length
  );

  for (const file of parsedFiles) {
    // Files inside test-only packages are excluded from graph nodes
    if (testPackageDirs.some((dir) => file.path.startsWith(dir + "/") || file.path === dir)) {
      continue;
    }

    let assigned = false;
    for (const [name, dir] of pkgsSorted) {
      const matches = dir
        ? file.path.startsWith(dir + "/") || file.path === dir
        : !file.path.includes("/");
      if (matches) {
        fileToNode.set(file.path, name);
        assigned = true;
        break;
      }
    }
    if (!assigned) fileToNode.set(file.path, OTHER_NODE);
  }

  const assignedFiles = fileToNode.size;
  const expanded: string[] = [];
  let depth = 1;

  // Dominant-package descent: a single package holding > 60% of source files
  // is replaced by its own directory children while its siblings are kept.
  const packageCounts = Object.entries(workspacePackages)
    .map(([name, dir]) => {
      const files = parsedFiles
        .filter((file) => fileToNode.get(file.path) === name)
        .map((file) => file.path);
      return { name, dir: dir.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/+$/, ""), files };
    })
    .filter((entry) => entry.files.length > 0 && !isTestPackageName(entry.name))
    .sort((a, b) => b.files.length - a.files.length);
  const descentCounts = Object.fromEntries(packageCounts.map((entry) => [entry.name, entry.files.length]));
  const dominantEntry = packageCounts[0];
  const secondCount = packageCounts[1]?.files.length ?? 0;
  const dominantShare = dominantEntry ? dominantEntry.files.length / Math.max(1, assignedFiles) : 0;
  const hasLead = !dominantEntry || secondCount === 0 || dominantEntry.files.length >= secondCount * DOMINANT_LEAD;
  let descentReason = dominantEntry
    ? `Largest package ${dominantEntry.name} holds ${dominantEntry.files.length}/${assignedFiles} source files (${(dominantShare * 100).toFixed(1)}%); `
    : "No package holds parsed source files; ";
  if (!dominantEntry) descentReason += "nothing to expand.";
  else if (dominantShare <= DOMINANT_SHARE) descentReason += `below the ${(DOMINANT_SHARE * 100).toFixed(0)}% expansion threshold.`;
  else if (!hasLead) descentReason += `lead over ${packageCounts[1]!.name} is below ${DOMINANT_LEAD}x.`;
  else descentReason += "expanding into its source subdirectories.";

  if (dominantEntry && dominantShare > DOMINANT_SHARE && hasLead) {
    const expandedPackage = expandDominantPackage(
      dominantEntry.dir,
      dominantEntry.files,
      Math.max(1, dominantEntry.files.length)
    );
    if (expandedPackage && expandedPackage.groups.size > 1) {
      for (const file of dominantEntry.files) fileToNode.delete(file);
      for (const [dir, files] of expandedPackage.groups) {
        if (dir === dominantEntry.dir) {
          for (const file of files) fileToNode.set(file, dominantEntry.name);
          continue;
        }
        for (const file of files) fileToNode.set(file, dir);
      }
      // Fold tiny expanded directories into (other).
      const tinyThreshold = Math.max(1, Math.round(assignedFiles * 0.01));
      const nodeCounts = new Map<string, number>();
      for (const nodeId of fileToNode.values()) {
        nodeCounts.set(nodeId, (nodeCounts.get(nodeId) ?? 0) + 1);
      }
      for (const [filePath, nodeId] of [...fileToNode.entries()]) {
        if (nodeId === OTHER_NODE) continue;
        if (
          (nodeCounts.get(nodeId) ?? 0) < tinyThreshold &&
          nodeId.startsWith(`${dominantEntry.dir}/`)
        ) {
          fileToNode.set(filePath, OTHER_NODE);
        }
      }
      expanded.push(dominantEntry.name);
      depth = Math.max(1, expandedPackage.depth - dominantEntry.dir.split("/").length + 1);
      logWhy?.(
        `Workspace package ${dominantEntry.name} held ${dominantEntry.files.length} of ${assignedFiles} source files; expanded into ${expandedPackage.groups.size - 1} children.`
      );
    }
  }

  // Collapse the react-devtools-* family into one node for centrality. Imports
  // inside the family therefore never count as cross-package edges.
  for (const [file, node] of [...fileToNode.entries()]) {
    if (
      /^react-devtools(?:-|$)/i.test(node) ||
      /(^|\/)react-devtools(?:-|\/|$)/i.test(file)
    ) {
      fileToNode.set(file, DEVTOOLS_FAMILY_NODE);
    }
  }

  return aggregateGraph(
    parsedFiles,
    resolvedEdges,
    unresolvedCount,
    fileToNode,
    langMap,
    "workspace",
    depth,
    maxNodes,
    logWhy,
    graphMeta,
    expanded,
    descentReason,
    descentCounts
  );
}

function buildDirectoryGraph(
  tree: TreeFileEntry[],
  parsedFiles: ParsedFileResult[],
  parsedPathSet: Set<string>,
  resolvedEdges: FileEdge[],
  unresolvedCount: number,
  langMap: Map<string, string>,
  maxNodes: number,
  minNodes: number,
  minEdges: number,
  logWhy?: (msg: string) => void,
  graphMeta?: {
    unresolvedPrefixes?: Record<string, number>;
    pythonRelativeStats?: PythonRelativeStats;
    totalResolvedEdges?: number;
  }
): PersistedGraph {
  const totalSourceFiles = parsedFiles.length;
  if (totalSourceFiles === 0) {
    logWhy?.("No parsed source files found — empty graph.");
    return {
      depth: 0,
      mode: "directory",
      nodes: [],
      edges: [],
      edgeCount: 0,
      unresolvedCount,
      totalResolvedEdges: graphMeta?.totalResolvedEdges ?? 0,
      unresolvedPrefixes: graphMeta?.unresolvedPrefixes,
      pythonRelativeStats: graphMeta?.pythonRelativeStats,
    };
  }

  let depth = 1;
  let currentGroups: Map<string, string[]> = groupByDir(parsedFiles.map((f) => f.path), depth);

  // Remove groups that have no parsed source files and fold < 1% into (other)
  function filterAndFold(groups: Map<string, string[]>): Map<string, string[]> {
    const filtered = new Map<string, string[]>();
    const otherFiles: string[] = [];
    const threshold = Math.max(1, Math.round(totalSourceFiles * 0.01));

    for (const [dir, files] of groups) {
      if (files.length < threshold && dir !== OTHER_NODE) {
        otherFiles.push(...files);
      } else {
        filtered.set(dir, files);
      }
    }

    if (otherFiles.length > 0) {
      const existing = filtered.get(OTHER_NODE) ?? [];
      filtered.set(OTHER_NODE, [...existing, ...otherFiles]);
    }

    return filtered;
  }

  currentGroups = filterAndFold(currentGroups);

  // Dominant-directory descent
  for (; depth < 4; depth++) {
    const edgeCount = countCrossEdges(currentGroups, resolvedEdges);
    if (currentGroups.size >= minNodes && edgeCount >= minEdges) break;

    // Find dominant node (> 60% of files)
    const domEntry = [...currentGroups.entries()].find(
      ([dir, files]) => dir !== OTHER_NODE && files.length / totalSourceFiles > 0.6
    );
    if (!domEntry) break;

    // Expand the dominant node one level deeper
    const [domDir, domFiles] = domEntry;
    const nextDepth = depth + 1;
    const childGroups = groupByDir(domFiles, nextDepth);
    if (childGroups.size <= 1) break; // can't expand further

    currentGroups.delete(domDir);
    for (const [child, files] of childGroups) {
      const existing = currentGroups.get(child) ?? [];
      currentGroups.set(child, [...existing, ...files]);
    }

    currentGroups = filterAndFold(currentGroups);
  }

  // Check min edges
  const finalEdgeCount = countCrossEdges(currentGroups, resolvedEdges);
  if (finalEdgeCount < minEdges) {
    logWhy?.(
      `Graph has only ${finalEdgeCount} cross-node edge(s) (< MIN_GRAPH_EDGES=${minEdges}). ` +
      `Possible causes: unsupported language, unresolved workspace packages, ` +
      `bundler aliases. Parsed ${parsedFiles.length} files.`
    );
  }

  // Build file→node map
  const fileToNode = new Map<string, string>();
  for (const [dir, files] of currentGroups) {
    for (const f of files) fileToNode.set(f, dir);
  }

  return aggregateGraph(
    parsedFiles,
    resolvedEdges,
    unresolvedCount,
    fileToNode,
    langMap,
    "directory",
    depth,
    maxNodes,
    logWhy,
    graphMeta
  );
}

/** Picks the directory that holds most of a package's files (e.g. packages/zod/src). */
function sourceRootOf(pkgDir: string, files: string[]): string | null {
  if (!pkgDir) return null;
  const counts = new Map<string, number>();
  for (const file of files) {
    if (file === pkgDir || file.startsWith(`${pkgDir}/`)) {
      counts.set(pkgDir, (counts.get(pkgDir) ?? 0) + 1);
    }
    if (!file.startsWith(`${pkgDir}/`)) continue;
    const rest = file.slice(pkgDir.length + 1);
    const first = rest.split("/")[0];
    if (!first || !rest.includes("/")) continue;
    if (first.includes(".") || isTestPath(file)) continue;
    if (WORKSPACE_DESCENT_SKIP.has(first.toLowerCase())) continue;
    const root = `${pkgDir}/${first}`;
    counts.set(root, (counts.get(root) ?? 0) + 1);
  }
  const ranked = [...counts.entries()]
    .filter(([path]) => path !== pkgDir)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return ranked[0]?.[0] ?? null;
}

/**
 * Groups the files of one workspace package by directories below its source
 * root. Returns one level, or several levels when a child is itself dominant.
 */
function groupPackageChildren(
  sourceRoot: string,
  pkgFiles: string[],
  depth: number
): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const file of pkgFiles) {
    const rel = file.startsWith(`${sourceRoot}/`)
      ? file.slice(sourceRoot.length + 1)
      : file;
    if (!rel || !rel.includes("/")) {
      const list = groups.get(sourceRoot) ?? [];
      list.push(file);
      groups.set(sourceRoot, list);
      continue;
    }
    const segments = rel.split("/");
    const levels = Math.min(depth, Math.max(1, segments.length - 1));
    const dir = [sourceRoot, ...segments.slice(0, levels)].filter(Boolean).join("/");
    const list = groups.get(dir) ?? [];
    list.push(file);
    groups.set(dir, list);
  }
  return groups;
}

/**
 * Dominant-directory descent inside one oversized workspace package. Children
 * are grouped below the package's own source root (packages/zod/src for zod),
 * so the expansion never escapes the package boundary.
 */
function expandDominantPackage(
  pkgDir: string,
  pkgFiles: string[],
  allFilesCount: number
): { groups: Map<string, string[]>; depth: number } | null {
  const sourceRoot = sourceRootOf(pkgDir, pkgFiles);
  if (!sourceRoot) return null;

  const rootDepth = sourceRoot.split("/").length;
  const current = groupPackageChildren(sourceRoot, pkgFiles, rootDepth);
  let reached = rootDepth;

  for (let level = 0; level < WORKSPACE_DESCENT_LEVELS; level++) {
    const dominant = [...current.entries()]
      .filter(([, files]) => files.length / allFilesCount > 0.6)
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0];
    if (!dominant) break;

    const nextDepth = reached + 1;
    const children = groupByDir(dominant[1], nextDepth);
    if (children.size <= 1) break;

    current.delete(dominant[0]);
    for (const [child, files] of children) {
      const list = current.get(child) ?? [];
      current.set(child, [...list, ...files]);
    }
    reached = nextDepth;
  }

  return { groups: current, depth: reached };
}
function groupByDir(paths: string[], depth: number): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const p of paths) {
    const dir = dirAtDepth(p, depth);
    const list = groups.get(dir) ?? [];
    list.push(p);
    groups.set(dir, list);
  }
  return groups;
}

/** Count cross-node edges given current groups. */
function countCrossEdges(groups: Map<string, string[]>, edges: FileEdge[]): number {
  const fileToNode = new Map<string, string>();
  for (const [node, files] of groups) {
    for (const f of files) fileToNode.set(f, node);
  }
  const crossEdges = new Set<string>();
  for (const { fromPath, toPath } of edges) {
    const from = fileToNode.get(fromPath);
    const to = fileToNode.get(toPath);
    if (from && to && from !== to) crossEdges.add(`${from}→${to}`);
  }
  return crossEdges.size;
}

/** Aggregate file→node map into GraphNodes + GraphEdges. */
function aggregateGraph(
  parsedFiles: ParsedFileResult[],
  resolvedEdges: FileEdge[],
  unresolvedCount: number,
  fileToNode: Map<string, string>,
  langMap: Map<string, string>,
  mode: "workspace" | "directory",
  depth: number,
  maxNodes: number,
  logWhy?: (msg: string) => void,
  graphMeta?: {
    unresolvedPrefixes?: Record<string, number>;
    pythonRelativeStats?: PythonRelativeStats;
    totalResolvedEdges?: number;
  },
  expandedPackages?: string[],
  descentReason?: string,
  descentCounts?: Record<string, number>
): PersistedGraph {
  // Collect nodes
  const nodeFiles = new Map<string, string[]>();
  for (const [file, node] of fileToNode) {
    const list = nodeFiles.get(node) ?? [];
    list.push(file);
    nodeFiles.set(node, list);
  }

  // Sort by file count, cap at maxNodes
  const sortedNodes = [...nodeFiles.entries()].sort((a, b) => b[1].length - a[1].length);
  let usedNodes = sortedNodes;
  if (sortedNodes.length > maxNodes) {
    // Reserve one slot for the folded node when it is not already present;
    // otherwise the persisted graph could exceed MAX_GRAPH_NODES by one.
    const hasOtherInKeptRange = sortedNodes.slice(0, maxNodes).some(([name]) => name === OTHER_NODE);
    const keepCount = hasOtherInKeptRange ? maxNodes : Math.max(0, maxNodes - 1);
    const overflow = sortedNodes.slice(keepCount);
    usedNodes = sortedNodes.slice(0, keepCount);
    const otherFiles = overflow.flatMap(([, files]) => files);
    const existingOther = usedNodes.find(([n]) => n === OTHER_NODE);
    if (existingOther) {
      existingOther[1].push(...otherFiles);
    } else {
      usedNodes.push([OTHER_NODE, otherFiles]);
    }
    logWhy?.(`Folded ${overflow.length} node(s) into (other) to stay under MAX_GRAPH_NODES=${maxNodes}.`);
  }

  // Remap fileToNode for selected nodes
  const finalFileToNode = new Map<string, string>();
  for (const [n, files] of usedNodes) {
    for (const f of files) finalFileToNode.set(f, n);
  }

  // Build edge map keyed by distinct (fromPath, toPath) file pairs
  const edgeMap = new Map<
    string,
    { weight: number; samples: Array<{ from: string; to: string }>; seenPairs: Set<string> }
  >();
  for (const { fromPath, toPath } of resolvedEdges) {
    const from = finalFileToNode.get(fromPath);
    const to = finalFileToNode.get(toPath);
    if (!from || !to || from === to) continue;
    const key = `${from}→${to}`;
    const pairKey = `${fromPath}|${toPath}`;
    const existing = edgeMap.get(key) ?? { weight: 0, samples: [], seenPairs: new Set<string>() };
    if (!existing.seenPairs.has(pairKey)) {
      existing.seenPairs.add(pairKey);
      existing.weight++;
      if (existing.samples.length < 3) existing.samples.push({ from: fromPath, to: toPath });
    }
    edgeMap.set(key, existing);
  }

  // Build in/out weights
  const inWeights = new Map<string, number>();
  const outWeights = new Map<string, number>();
  for (const [key, { weight }] of edgeMap) {
    const [from, to] = key.split("→");
    outWeights.set(from!, (outWeights.get(from!) ?? 0) + weight);
    inWeights.set(to!, (inWeights.get(to!) ?? 0) + weight);
  }

  // Build in-degree by file using distinct importers (for topFiles)
  const fileImporters = new Map<string, Set<string>>();
  for (const { fromPath, toPath } of resolvedEdges) {
    let set = fileImporters.get(toPath);
    if (!set) {
      set = new Set<string>();
      fileImporters.set(toPath, set);
    }
    set.add(fromPath);
  }
  const fileInDegree = new Map<string, number>();
  for (const [to, set] of fileImporters) {
    fileInDegree.set(to, set.size);
  }

  const nodes: GraphNode[] = usedNodes.map(([id, files]) => ({
    id,
    fileCount: files.length,
    dominantLanguage: dominantLang(files, langMap),
    inWeight: inWeights.get(id) ?? 0,
    outWeight: outWeights.get(id) ?? 0,
    topFiles: files
      .filter((f) => !isTestPath(f))
      .sort((a, b) => (fileInDegree.get(b) ?? 0) - (fileInDegree.get(a) ?? 0))
      .slice(0, 5),
  }));

  const edges: GraphEdge[] = [...edgeMap.entries()]
    .map(([key, { weight, samples }]) => {
      const [from, to] = key.split("→");
      return { from: from!, to: to!, weight, samples };
    })
    .sort((a, b) => b.weight - a.weight);

  return {
    depth,
    mode,
    nodes,
    edges,
    edgeCount: edges.length,
    unresolvedCount,
    totalResolvedEdges: graphMeta?.totalResolvedEdges ?? resolvedEdges.length,
    unresolvedPrefixes: graphMeta?.unresolvedPrefixes,
    pythonRelativeStats: graphMeta?.pythonRelativeStats,
    expandedPackages: expandedPackages && expandedPackages.length > 0 ? expandedPackages : undefined,
    descentReason,
    descentCounts,
  };
}

/** Build an import in-degree map (path → count of distinct importing files). */
export function buildInDegreeMap(resolvedEdges: FileEdge[]): Map<string, number> {
  const map = new Map<string, Set<string>>();
  for (const { fromPath, toPath } of resolvedEdges) {
    let set = map.get(toPath);
    if (!set) {
      set = new Set<string>();
      map.set(toPath, set);
    }
    set.add(fromPath);
  }
  const result = new Map<string, number>();
  for (const [to, set] of map) {
    result.set(to, set.size);
  }
  return result;
}
