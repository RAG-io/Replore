import { z } from "zod";
import type { RepoIndex } from "../indexer/index-repo";
import type { FileEdge } from "./import-resolver";
import type { PersistedGraph } from "./graph-builder";

/**
 * Schema, server-side validation and text exports for the AI system design.
 * Everything here is pure; persistence and LLM calls live in the store module.
 */

const COMPONENT_KINDS = [
  "ui",
  "api",
  "service",
  "data",
  "infra",
  "library",
  "cli",
  "external",
  "other",
] as const;

const EDGE_KINDS = [
  "calls",
  "imports",
  "reads",
  "writes",
  "renders",
  "configures",
  "other",
] as const;

const COMPONENT_KIND_ALIASES: Record<string, (typeof COMPONENT_KINDS)[number]> = {
  frontend: "ui",
  client: "ui",
  web: "ui",
  backend: "api",
  server: "api",
  route: "api",
  handler: "api",
  database: "data",
  storage: "data",
  persistence: "data",
  queue: "infra",
  infrastructure: "infra",
  config: "infra",
  package: "library",
  module: "library",
  script: "cli",
  command: "cli",
  third_party: "external",
  thirdparty: "external",
  external_service: "external",
};

const EDGE_KIND_ALIASES: Record<string, (typeof EDGE_KINDS)[number]> = {
  call: "calls",
  invoke: "calls",
  uses: "calls",
  import: "imports",
  depends: "imports",
  dependency: "imports",
  read: "reads",
  write: "writes",
  render: "renders",
  configure: "configures",
  config: "configures",
  depends_on: "imports",
  imports_from: "imports",
};

function normaliseKind<T extends string>(
  value: unknown,
  allowed: readonly T[],
  aliases: Record<string, T>
): T {
  if (typeof value !== "string") return "other" as T;
  const normalised = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if ((allowed as readonly string[]).includes(normalised)) return normalised as T;
  return aliases[normalised] ?? ("other" as T);
}

export const ComponentKindSchema = z.preprocess(
  (value) => normaliseKind(value, COMPONENT_KINDS, COMPONENT_KIND_ALIASES),
  z.enum(COMPONENT_KINDS)
);

export const EdgeKindSchema = z.preprocess(
  (value) => normaliseKind(value, EDGE_KINDS, EDGE_KIND_ALIASES),
  z.enum(EDGE_KINDS)
);

export const SystemDiagramSchema = z.object({
  title: z.string().max(120),
  summary: z.string().max(400),
  components: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        name: z.string().min(1).max(80),
        role: z.string().max(120),
        kind: ComponentKindSchema,
        paths: z.array(z.string().max(300)).max(20),
        tech: z.array(z.string().max(40)).max(8).optional(),
      })
    )
    .max(14),
  edges: z
    .array(
      z.object({
        from: z.string().min(1).max(60),
        to: z.string().min(1).max(60),
        label: z.string().max(40).optional(),
        kind: EdgeKindSchema,
      })
    )
    .max(25),
  groups: z
    .array(
      z.object({
        name: z.string().min(1).max(60),
        componentIds: z.array(z.string().max(60)).max(14),
      })
    )
    .max(8)
    .optional(),
});

export type SystemDiagramOutput = z.infer<typeof SystemDiagramSchema>;
export type SystemComponent = SystemDiagramOutput["components"][number];
export type SystemEdge = SystemDiagramOutput["edges"][number];
export type SystemDiagramEdgeKind = z.infer<typeof EdgeKindSchema>;

export type EdgeSupport = "verified" | "inferred";

export interface EnrichedSystemEdge extends SystemEdge {
  support: EdgeSupport;
  evidenceCount: number;
  samples: Array<{ from: string; to: string }>;
  note?: string;
}

export interface EnrichedSystemComponent extends SystemComponent {
  paths: string[];
}

export interface EnrichedSystemDiagram {
  title: string;
  summary: string;
  components: EnrichedSystemComponent[];
  edges: EnrichedSystemEdge[];
  groups?: Array<{ name: string; componentIds: string[] }>;
  meta: {
    lightMode: boolean;
    verifiedEdges: number;
    inferredEdges: number;
    droppedPaths: number;
    droppedComponents: number;
    droppedEdges: number;
  };
}

export interface ValidateSystemDiagramOptions {
  treePaths: Set<string>;
  resolvedEdges: FileEdge[];
  lightMode: boolean;
}

function pathExistsInTree(path: string, treePaths: Set<string>): boolean {
  if (!path) return false;
  const normalised = path.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/+$/, "");
  if (!normalised) return false;
  if (treePaths.has(normalised)) return true;
  const prefix = `${normalised}/`;
  for (const candidate of treePaths) {
    if (candidate.startsWith(prefix)) return true;
  }
  return false;
}

function underPath(filePath: string, componentPath: string): boolean {
  const normalised = componentPath.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/+$/, "");
  if (!normalised) return false;
  return filePath === normalised || filePath.startsWith(`${normalised}/`);
}

function edgeSupport(
  edge: SystemEdge,
  componentsById: Map<string, EnrichedSystemComponent>,
  resolvedEdges: FileEdge[]
): { support: EdgeSupport; evidenceCount: number; samples: Array<{ from: string; to: string }>; note?: string } {
  const from = componentsById.get(edge.from);
  const to = componentsById.get(edge.to);
  if (!from || !to) {
    return { support: "inferred", evidenceCount: 0, samples: [] };
  }

  const samples: Array<{ from: string; to: string }> = [];
  let evidenceCount = 0;
  let reverseExists = false;

  for (const edgePair of resolvedEdges) {
    const fromMatches = from.paths.some((path) => underPath(edgePair.fromPath, path));
    const toMatches = to.paths.some((path) => underPath(edgePair.toPath, path));
    if (fromMatches && toMatches && edgePair.fromPath !== edgePair.toPath) {
      evidenceCount++;
      if (samples.length < 3) samples.push({ from: edgePair.fromPath, to: edgePair.toPath });
    }
    if (!reverseExists) {
      const reverseFrom = to.paths.some((path) => underPath(edgePair.fromPath, path));
      const reverseTo = from.paths.some((path) => underPath(edgePair.toPath, path));
      reverseExists = reverseFrom && reverseTo;
    }
  }

  if (evidenceCount > 0) {
    return { support: "verified", evidenceCount, samples };
  }
  return {
    support: "inferred",
    evidenceCount: 0,
    samples: [],
    note: reverseExists ? "reverse import exists" : undefined,
  };
}

/**
 * Sanitises the model output against the real tree and import graph.
 * Invalid paths/components/edges are dropped rather than repaired with guesses.
 */
export function validateSystemDiagram(
  raw: SystemDiagramOutput,
  options: ValidateSystemDiagramOptions
): EnrichedSystemDiagram {
  let droppedPaths = 0;
  let droppedComponents = 0;
  let droppedEdges = 0;

  const seenIds = new Set<string>();
  const components: EnrichedSystemComponent[] = [];

  for (const component of raw.components) {
    const id = component.id.trim();
    if (!id || seenIds.has(id)) {
      droppedComponents++;
      continue;
    }

    const validPaths = component.paths.filter((path) => {
      if (component.kind === "external") return true;
      const valid = pathExistsInTree(path, options.treePaths);
      if (!valid) droppedPaths++;
      return valid;
    });

    if (component.kind !== "external" && validPaths.length === 0) {
      droppedComponents++;
      continue;
    }

    seenIds.add(id);
    components.push({
      ...component,
      id,
      name: component.name.slice(0, 80),
      role: component.role.slice(0, 120),
      paths: validPaths.slice(0, 20),
      tech: component.tech?.slice(0, 8),
    });
  }

  const componentsById = new Map(components.map((component) => [component.id, component]));
  const edges: EnrichedSystemEdge[] = [];

  for (const edge of raw.edges) {
    if (!componentsById.has(edge.from) || !componentsById.has(edge.to) || edge.from === edge.to) {
      droppedEdges++;
      continue;
    }
    const support = options.lightMode
      ? { support: "inferred" as const, evidenceCount: 0, samples: [], note: "light mode" }
      : edgeSupport(edge, componentsById, options.resolvedEdges);
    edges.push({
      ...edge,
      label: edge.label?.slice(0, 40),
      support: support.support,
      evidenceCount: support.evidenceCount,
      samples: support.samples,
      note: support.note,
    });
  }

  const groups = (raw.groups ?? [])
    .map((group) => ({
      name: group.name.slice(0, 60),
      componentIds: group.componentIds.filter((id) => componentsById.has(id)),
    }))
    .filter((group) => group.componentIds.length > 0);

  return {
    title: raw.title.slice(0, 120),
    summary: raw.summary.slice(0, 400),
    components,
    edges,
    groups: groups.length > 0 ? groups : undefined,
    meta: {
      lightMode: options.lightMode,
      verifiedEdges: edges.filter((edge) => edge.support === "verified").length,
      inferredEdges: edges.filter((edge) => edge.support === "inferred").length,
      droppedPaths,
      droppedComponents,
      droppedEdges,
    },
  };
}

function escapeMermaidLabel(value: string): string {
  return value
    .replace(/"/g, "#quot;")
    .replace(/\|/g, "#124;")
    .replace(/\[/g, "#91;")
    .replace(/\]/g, "#93;")
    .replace(/[\r\n]+/g, " ")
    .trim();
}

function mermaidId(id: string): string {
  const cleaned = id.replace(/[^A-Za-z0-9_]/g, "_");
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `n_${cleaned}`;
}

/** Plain Mermaid text. The app never renders Mermaid itself. */
export function buildSystemDiagramMermaid(diagram: EnrichedSystemDiagram): string {
  const lines: string[] = ["graph LR"];
  for (const component of diagram.components) {
    const label = escapeMermaidLabel(`${component.name} (${component.kind})`);
    lines.push(`  ${mermaidId(component.id)}["${label}"]`);
  }
  for (const edge of diagram.edges) {
    const label = edge.label ? `|${escapeMermaidLabel(edge.label)}|` : "";
    const arrow = edge.support === "verified" ? "-->" : "-.->";
    lines.push(`  ${mermaidId(edge.from)} ${arrow}${label} ${mermaidId(edge.to)}`);
  }
  return `${lines.join("\n")}\n`;
}

export const SYSTEM_DIAGRAM_PROMPT_LIMITS = {
  readmeChars: 3_000,
  structureRows: 12,
  directories: 60,
  graphNodes: 20,
  graphEdges: 30,
  nodeFiles: 3,
  promptChars: 14_000,
} as const;

/** Rough token estimate used by the input measurement script (characters / 4). */
export function estimatePromptTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface SystemDiagramPromptStats {
  readmeChars: number;
  readmeTruncated: boolean;
  structureRows: number;
  directoriesIncluded: number;
  directoriesTotal: number;
  directoriesTruncated: boolean;
  graphNodes: number;
  graphEdgesIncluded: number;
  graphEdgesTotal: number;
  graphEdgesTruncated: boolean;
}

export interface SystemDiagramPromptInput {
  text: string;
  chars: number;
  estimatedTokens: number;
  stats: SystemDiagramPromptStats;
}

function directoryPaths(tree: RepoIndex["tree"]): string[] {
  const paths = new Set<string>();
  for (const entry of tree ?? []) {
    const parts = entry.path.split("/");
    if (parts.length < 2) continue;
    paths.add(parts[0]!);
    if (parts.length >= 3) paths.add(`${parts[0]}/${parts[1]}`);
  }
  return [...paths].sort((a, b) => {
    const depth = a.split("/").length - b.split("/").length;
    return depth || a.localeCompare(b);
  });
}

/**
 * Builds the bounded prompt input. Sections are capped so the whole input fits
 * the fallback provider's per-minute token budget with room for the response.
 */
export function buildSystemDiagramPromptInput(index: RepoIndex): SystemDiagramPromptInput {
  const limits = SYSTEM_DIAGRAM_PROMPT_LIMITS;
  const readmeEntry = Object.entries(index.metaFiles ?? {})
    .filter(([path]) => /^readme(\..+)?$/i.test(path.split("/").pop() ?? ""))
    .sort(([a], [b]) => a.split("/").length - b.split("/").length || a.localeCompare(b))[0];
  const fullReadme = readmeEntry?.[1] ?? "";
  const stack = Array.isArray(index.stack)
    ? (index.stack as Array<{ label?: string }>).map((chip) => chip.label).filter(Boolean)
    : [];
  const languages = Object.entries(index.languages ?? {})
    .slice(0, 8)
    .map(([name, bytes]) => `${name} (${bytes} bytes)`)
    .join(", ");
  const structureRows = (index.structure ?? []).slice(0, limits.structureRows);
  const structure = structureRows
    .map((item) => `${item.directory} (${item.fileCount} files)`)
    .join(", ");
  const entryPointsRaw = index.entryPoints as
    | { startReading?: Array<{ path: string; reason?: string }> }
    | null;
  const entryPoints = (entryPointsRaw?.startReading ?? [])
    .slice(0, 8)
    .map((item) => `${item.path}${item.reason ? ` (${item.reason})` : ""}`)
    .join(", ");

  const allDirectories = directoryPaths(index.tree);
  const directoryList = allDirectories.slice(0, limits.directories).join(", ");

  const persisted = index.graph as PersistedGraph | null;
  const allNodes = persisted?.nodes ?? [];
  const graphNodes = allNodes
    .slice(0, limits.graphNodes)
    .map((node) => {
      const files = (node.topFiles ?? [])
        .slice(0, limits.nodeFiles)
        .map((path) => path.slice(0, 100))
        .join(", ");
      const language = node.dominantLanguage ?? "unknown";
      return `${node.id} (${node.fileCount} files; ${language}; top: ${files || "none"})`;
    })
    .join("\n");

  const allEdges = [...(persisted?.edges ?? [])].sort(
    (a, b) => b.weight - a.weight || a.from.localeCompare(b.from) || a.to.localeCompare(b.to)
  );
  const graphEdges = allEdges
    .slice(0, limits.graphEdges)
    .map((edge) => `${edge.from} -> ${edge.to} (weight ${edge.weight})`)
    .join("\n");

  let readmeSnippet = fullReadme.slice(0, limits.readmeChars);
  const buildText = (readme: string): string =>
    `Repository: ${index.owner}/${index.repo}
Mode: ${index.mode}
Languages: ${languages || "unknown"}
Stack: ${stack.join(", ") || "unknown"}
Structure (top ${limits.structureRows} rows): ${structure || "unknown"}
Entry points: ${entryPoints || "unknown"}
Directories (depth <= 2, up to ${limits.directories}): ${directoryList || "unknown"}

Directory graph nodes (id, files, language, top ${limits.nodeFiles} files; up to ${limits.graphNodes}):
${graphNodes || "none"}

Directory graph edges (top ${limits.graphEdges} by weight):
${graphEdges || "none"}

README (first ${limits.readmeChars} chars):
${readme || "none"}

Return a JSON system design with at most 14 components and 25 edges.
Every non-external component needs at least one path that exists in the tree.
Keep the JSON response under 2,000 output tokens.`;

  let text = buildText(readmeSnippet);
  let readmeTruncated = fullReadme.length > limits.readmeChars;

  if (text.length > limits.promptChars) {
    const excess = text.length - limits.promptChars;
    const nextLength = Math.max(0, readmeSnippet.length - excess - 64);
    readmeSnippet = fullReadme.slice(0, nextLength);
    readmeTruncated = true;
    text = buildText(readmeSnippet);
    if (text.length > limits.promptChars) {
      text = `${text.slice(0, limits.promptChars)}\n[prompt truncated to fit the input budget]`;
    }
  }

  const stats: SystemDiagramPromptStats = {
    readmeChars: readmeSnippet.length,
    readmeTruncated,
    structureRows: structureRows.length,
    directoriesIncluded: Math.min(allDirectories.length, limits.directories),
    directoriesTotal: allDirectories.length,
    directoriesTruncated: allDirectories.length > limits.directories,
    graphNodes: Math.min(allNodes.length, limits.graphNodes),
    graphEdgesIncluded: Math.min(allEdges.length, limits.graphEdges),
    graphEdgesTotal: allEdges.length,
    graphEdgesTruncated: allEdges.length > limits.graphEdges,
  };

  return {
    text,
    chars: text.length,
    estimatedTokens: estimatePromptTokens(text),
    stats,
  };
}

/** Text prompt input assembled from persisted index facts. */
export function buildSystemDiagramPromptContext(index: RepoIndex): string {
  return buildSystemDiagramPromptInput(index).text;
}
