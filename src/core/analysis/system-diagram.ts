import { z } from "zod";
import type { RepoIndex } from "../indexer/index-repo";
import {
  buildResolverContext,
  resolveAllImports,
  type FileEdge,
} from "./import-resolver";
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

// Tolerant component preprocessor: coerces model variants to our schema.
// Some models output `path` (string) instead of `paths` (array), and may
// omit `name` or `role`. We normalise silently before Zod validation.
export function coerceComponent(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const c = raw as Record<string, unknown>;
  // path → paths coercion
  if (!Array.isArray(c["paths"])) {
    if (typeof c["path"] === "string") {
      c["paths"] = [c["path"]];
    } else if (typeof c["paths"] === "string") {
      c["paths"] = [c["paths"]];
    } else {
      c["paths"] = [];
    }
  }
  // name defaults to id when absent
  if (!c["name"] && typeof c["id"] === "string") {
    c["name"] = c["id"];
  }
  // role defaults to empty string when absent
  if (c["role"] === undefined || c["role"] === null) {
    c["role"] = "";
  }
  if (typeof c["name"] === "string" && c["name"].length > 80) {
    c["name"] = c["name"].slice(0, 80);
  }
  if (typeof c["role"] === "string" && c["role"].length > 120) {
    c["role"] = c["role"].slice(0, 120);
  }
  return c;
}

/**
 * Coerce edge property aliases to `from` and `to`.
 * Aliases for from: source, src, from_id, fromId, start, origin
 * Aliases for to: target, dst, to_id, toId, end, destination
 * Also maps component name to component id when nameToId mapping is supplied.
 */
export function coerceEdge(
  raw: unknown,
  nameToId?: Map<string, string>
): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const edge = raw as Record<string, unknown>;

  const rawFrom =
    edge["from"] ??
    edge["source"] ??
    edge["src"] ??
    edge["from_id"] ??
    edge["fromId"] ??
    edge["start"] ??
    edge["origin"];

  if (typeof rawFrom === "string") {
    const trimmed = rawFrom.trim();
    edge["from"] = nameToId?.get(trimmed.toLowerCase()) ?? trimmed;
  }

  const rawTo =
    edge["to"] ??
    edge["target"] ??
    edge["dst"] ??
    edge["to_id"] ??
    edge["toId"] ??
    edge["end"] ??
    edge["destination"];

  if (typeof rawTo === "string") {
    const trimmed = rawTo.trim();
    edge["to"] = nameToId?.get(trimmed.toLowerCase()) ?? trimmed;
  }

  if (typeof edge["label"] === "string" && edge["label"].length > 40) {
    edge["label"] = edge["label"].slice(0, 40);
  }

  return edge;
}

// Tolerant diagram preprocessor: coerces model variants to our schema.
export function coerceDiagram(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const d = raw as Record<string, unknown>;
  if (!d["title"] || typeof d["title"] !== "string") {
    d["title"] = (typeof d["name"] === "string" && d["name"]) || "System Architecture";
  }
  if (!d["summary"] || typeof d["summary"] !== "string") {
    d["summary"] = (typeof d["description"] === "string" && d["description"]) || "";
  }

  // Pre-process components and build name-to-id mapping
  const nameToId = new Map<string, string>();
  if (Array.isArray(d["components"])) {
    for (const c of d["components"]) {
      if (c && typeof c === "object") {
        coerceComponent(c);
        const comp = c as Record<string, unknown>;
        const id = typeof comp["id"] === "string" ? comp["id"].trim() : "";
        const name = typeof comp["name"] === "string" ? comp["name"].trim() : "";
        if (id) {
          nameToId.set(id.toLowerCase(), id);
          if (name) {
            nameToId.set(name.toLowerCase(), id);
          }
        } else if (name) {
          nameToId.set(name.toLowerCase(), name);
        }
      }
    }
  }

  // Coerce edge aliases and map component names to ids
  if (Array.isArray(d["edges"])) {
    for (const e of d["edges"]) {
      if (e && typeof e === "object") {
        coerceEdge(e as Record<string, unknown>, nameToId);
      }
    }
  }

  return d;
}

export const SystemDiagramSchema = z.preprocess(
  coerceDiagram,
  z.object({
    version: z.number().optional(),
    title: z.string().max(120),
    summary: z.string().max(400).default(""),
    components: z
      .array(
        z.preprocess(
          coerceComponent,
          z.object({
            id: z.string().min(1).max(60),
            name: z.string().min(1).max(80),
            role: z.string().max(120),
            kind: ComponentKindSchema,
            paths: z.array(z.string().max(300)).max(20),
            tech: z.array(z.string().max(40)).max(8).optional(),
          })
        )
      )
      .max(14),
    edges: z
      .array(
        z.preprocess(
          (raw) => coerceEdge(raw),
          z.object({
            from: z.string().min(1).max(60),
            to: z.string().min(1).max(60),
            label: z.string().max(40).optional(),
            kind: EdgeKindSchema,
          })
        )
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
  })
);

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

export interface DroppedItemDetails {
  components: Array<{ id: string; reason: string }>;
  edges: Array<{ from: string; to: string; reason: string }>;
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
    droppedDetails?: DroppedItemDetails;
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

export const TOOLING_DIR_NAMES = new Set([
  "bench",
  "benchmarks",
  "docs",
  "docs-v3",
  "examples",
  "example",
  "treeshake",
  "tsc",
  "integration",
  "resolution",
  "scripts",
  "test",
  "tests",
  "__tests__",
  "__testfixtures__",
  "fixtures",
  "testdata",
  "evals",
]);

function isToolingComponent(c: EnrichedSystemComponent): boolean {
  if (c.kind === "external") return false;
  const idLower = c.id.toLowerCase();
  const nameLower = c.name.toLowerCase();
  if (TOOLING_DIR_NAMES.has(idLower)) return true;
  if (
    nameLower.includes("benchmark") ||
    nameLower.includes("bench") ||
    nameLower.includes("test") ||
    nameLower.includes("fixture") ||
    nameLower === "docs"
  ) {
    return true;
  }
  if (
    c.paths.length > 0 &&
    c.paths.every((p) => {
      const seg = p.replace(/\\/g, "/").replace(/^\.?\//, "").split("/")[0]?.toLowerCase();
      return seg ? TOOLING_DIR_NAMES.has(seg) : false;
    })
  ) {
    return true;
  }
  return false;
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

  const droppedDetails: DroppedItemDetails = {
    components: [],
    edges: [],
  };

  const seenIds = new Set<string>();
  const components: EnrichedSystemComponent[] = [];

  for (const component of raw.components) {
    const id = component.id.trim();
    if (!id) {
      droppedComponents++;
      droppedDetails.components.push({ id: "(empty)", reason: "empty component id" });
      continue;
    }
    if (seenIds.has(id)) {
      droppedComponents++;
      droppedDetails.components.push({ id, reason: "duplicate component id" });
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
      droppedDetails.components.push({ id, reason: "paths not found in repository tree" });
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

  // Merge multiple tooling directories into at most one component named "Tooling and tests" with kind "other"
  const toolingComps = components.filter(isToolingComponent);
  const idRemap = new Map<string, string>();
  if (toolingComps.length > 1) {
    const mergedId = "tooling";
    const mergedPaths = Array.from(new Set(toolingComps.flatMap((c) => c.paths)));
    const mergedTooling: EnrichedSystemComponent = {
      id: mergedId,
      name: "Tooling and tests",
      role: "Development tooling, tests, benchmarks and documentation",
      kind: "other",
      paths: mergedPaths.slice(0, 20),
    };
    for (const c of toolingComps) {
      idRemap.set(c.id, mergedId);
    }
    const toolingIdSet = new Set(toolingComps.map((c) => c.id));
    const nonTooling = components.filter((c) => !toolingIdSet.has(c.id));
    nonTooling.push(mergedTooling);
    droppedComponents += toolingComps.length - 1;
    for (let i = 1; i < toolingComps.length; i++) {
      droppedDetails.components.push({
        id: toolingComps[i]!.id,
        reason: 'merged into "Tooling and tests"',
      });
    }
    components.length = 0;
    components.push(...nonTooling);
  } else if (toolingComps.length === 1 && toolingComps[0]) {
    toolingComps[0].kind = "other";
  }

  const componentsById = new Map(components.map((component) => [component.id, component]));
  const edges: EnrichedSystemEdge[] = [];
  const seenEdgePairs = new Set<string>();

  for (const rawEdge of raw.edges) {
    const fromId = idRemap.get(rawEdge.from) ?? rawEdge.from;
    const toId = idRemap.get(rawEdge.to) ?? rawEdge.to;
    if (!componentsById.has(fromId) || !componentsById.has(toId) || fromId === toId) {
      droppedEdges++;
      const reason = !componentsById.has(fromId)
        ? `from-component "${fromId}" not found or dropped`
        : !componentsById.has(toId)
          ? `to-component "${toId}" not found or dropped`
          : `self-edge "${fromId}" after tooling merge`;
      droppedDetails.edges.push({ from: rawEdge.from, to: rawEdge.to, reason });
      continue;
    }
    const pairKey = `${fromId}->${toId}`;
    if (seenEdgePairs.has(pairKey)) {
      droppedEdges++;
      droppedDetails.edges.push({ from: rawEdge.from, to: rawEdge.to, reason: `duplicate edge "${pairKey}"` });
      continue;
    }
    seenEdgePairs.add(pairKey);

    const edge: SystemEdge = {
      from: fromId,
      to: toId,
      label: rawEdge.label,
      kind: rawEdge.kind,
    };
    const support = options.lightMode
      ? { support: "inferred" as const, evidenceCount: 0, samples: [], note: "light mode" }
      : edgeSupport(edge, componentsById, options.resolvedEdges);

    // Rule: a verified edge whose import cannot be confirmed in source must be downgraded
    // to inferred by the server-side validator, never stored as verified.
    const isVerified = support.evidenceCount > 0;
    const verifiedSupport: EdgeSupport = isVerified ? "verified" : "inferred";

    edges.push({
      ...edge,
      label: edge.label?.slice(0, 40),
      support: verifiedSupport,
      evidenceCount: support.evidenceCount,
      samples: isVerified ? support.samples : [],
      note: isVerified ? support.note : (support.note ?? ((rawEdge as Record<string, unknown>).support === "verified" ? "no source import confirmed" : undefined)),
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
      droppedDetails,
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
    const top = parts[0]!.toLowerCase();
    if (TOOLING_DIR_NAMES.has(top)) continue;
    paths.add(parts[0]!);
    if (parts.length >= 3) {
      const second = parts[1]!.toLowerCase();
      if (!TOOLING_DIR_NAMES.has(second)) {
        paths.add(`${parts[0]}/${parts[1]}`);
      }
    }
  }
  return [...paths].sort((a, b) => {
    const depth = a.split("/").length - b.split("/").length;
    return depth || a.localeCompare(b);
  });
}

interface DominantPackageInfo {
  name: string;
  dir: string;
  percentage: number;
  internalDirectories: string[];
  nodes: Array<{ id: string; fileCount: number; dominantLanguage: string; topFiles: string[] }>;
  edges: Array<{ from: string; to: string; weight: number }>;
}

function findDominantWorkspacePackage(index: RepoIndex): DominantPackageInfo | null {
  const workspacePkgs = Object.entries(index.workspacePackages ?? {});
  if (workspacePkgs.length === 0) return null;

  const parsedFiles = index.parsedFiles ?? [];
  if (parsedFiles.length < 5) return null;

  for (const [name, rawDir] of workspacePkgs) {
    const pkgDir = rawDir.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/+$/, "");
    const pkgFiles = parsedFiles.filter((f) => underPath(f.path, pkgDir));
    const ratio = pkgFiles.length / parsedFiles.length;
    if (ratio > 0.6) {
      const dirMap = new Map<string, { files: string[]; langCounts: Record<string, number> }>();

      for (const file of pkgFiles) {
        const rel = file.path.startsWith(`${pkgDir}/`)
          ? file.path.slice(pkgDir.length + 1)
          : file.path;
        const segs = rel.split("/");
        if (segs.length < 2) continue;
        let subDirSegs: string[];
        if (segs.length >= 4 && !segs[2]!.includes(".")) {
          subDirSegs = [segs[0]!, segs[1]!, segs[2]!];
        } else if (segs.length >= 3 && !segs[1]!.includes(".")) {
          subDirSegs = [segs[0]!, segs[1]!];
        } else {
          subDirSegs = [segs[0]!];
        }

        if (subDirSegs.some((s) => TOOLING_DIR_NAMES.has(s.toLowerCase()))) continue;

        const subDirPath = `${pkgDir}/${subDirSegs.join("/")}`;
        let entry = dirMap.get(subDirPath);
        if (!entry) {
          entry = { files: [], langCounts: {} };
          dirMap.set(subDirPath, entry);
        }
        entry.files.push(file.path);
        const lang = file.language || "unknown";
        entry.langCounts[lang] = (entry.langCounts[lang] ?? 0) + 1;
      }

      if (dirMap.size >= 2) {
        const nodes = Array.from(dirMap.entries())
          .map(([dir, info]) => {
            const dominantLang =
              Object.entries(info.langCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "unknown";
            return {
              id: dir,
              fileCount: info.files.length,
              dominantLanguage: dominantLang,
              topFiles: info.files.slice(0, 3),
            };
          })
          .sort((a, b) => b.fileCount - a.fileCount);

        const fileToDir = new Map<string, string>();
        for (const [dir, info] of dirMap.entries()) {
          for (const f of info.files) {
            fileToDir.set(f, dir);
          }
        }

        const edgeWeights = new Map<string, number>();
        const pathSet = new Set(index.tree.map((e) => e.path));
        const resolver = buildResolverContext(pathSet, index.workspacePackages ?? {}, index.metaFiles ?? {});
        const resolved = resolveAllImports(
          pkgFiles.map((f) => ({ path: f.path, language: f.language, imports: f.imports ?? [] })),
          resolver
        );

        for (const edge of resolved.edges) {
          const fromDir = fileToDir.get(edge.fromPath);
          const toDir = fileToDir.get(edge.toPath);
          if (fromDir && toDir && fromDir !== toDir) {
            const key = `${fromDir}->${toDir}`;
            edgeWeights.set(key, (edgeWeights.get(key) ?? 0) + 1);
          }
        }

        const edges = Array.from(edgeWeights.entries())
          .map(([key, weight]) => {
            const [from, to] = key.split("->");
            return { from: from!, to: to!, weight };
          })
          .sort((a, b) => b.weight - a.weight);

        const internalDirectories = Array.from(dirMap.keys()).sort((a, b) => {
          const depth = a.split("/").length - b.split("/").length;
          return depth || a.localeCompare(b);
        });

        return {
          name,
          dir: pkgDir,
          percentage: Math.round(ratio * 100),
          internalDirectories,
          nodes,
          edges,
        };
      }
    }
  }

  return null;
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
  const structureRows = (index.structure ?? [])
    .filter((row) => {
      const top = row.directory.split("/")[0]?.toLowerCase();
      return top ? !TOOLING_DIR_NAMES.has(top) : true;
    })
    .slice(0, limits.structureRows);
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

  const dominantPkg = findDominantWorkspacePackage(index);

  let directoryList: string;
  let allDirectoriesCount: number;
  let allDirectoriesTotal: number;
  let graphNodesText: string;
  let graphNodesCount: number;
  let graphEdgesText: string;
  let graphEdgesIncluded: number;
  let graphEdgesTotal: number;
  let dominantNote = "";

  if (dominantPkg) {
    const dirList = dominantPkg.internalDirectories.slice(0, limits.directories);
    directoryList = dirList.join(", ");
    allDirectoriesCount = dirList.length;
    allDirectoriesTotal = dominantPkg.internalDirectories.length;

    const nodesSlice = dominantPkg.nodes.slice(0, limits.graphNodes);
    graphNodesText = nodesSlice
      .map((node) => {
        const files = node.topFiles.slice(0, limits.nodeFiles).join(", ");
        return `${node.id} (${node.fileCount} files; ${node.dominantLanguage}; top: ${files || "none"})`;
      })
      .join("\n");
    graphNodesCount = nodesSlice.length;

    const edgesSlice = dominantPkg.edges.slice(0, limits.graphEdges);
    graphEdgesText = edgesSlice
      .map((edge) => `${edge.from} -> ${edge.to} (weight ${edge.weight})`)
      .join("\n");
    graphEdgesIncluded = edgesSlice.length;
    graphEdgesTotal = dominantPkg.edges.length;

    dominantNote = `Architecture note: Dominant package "${dominantPkg.name}" (${dominantPkg.dir}) holds ${dominantPkg.percentage}% of source files. Focus components on its internal architecture (e.g. ${dominantPkg.nodes.slice(0, 5).map((n) => n.id.split("/").pop()).join(", ")}) rather than top-level repo wrappers.\n`;
  } else {
    const allDirectories = directoryPaths(index.tree);
    directoryList = allDirectories.slice(0, limits.directories).join(", ");
    allDirectoriesCount = Math.min(allDirectories.length, limits.directories);
    allDirectoriesTotal = allDirectories.length;

    const persisted = index.graph as PersistedGraph | null;
    const allNodes = (persisted?.nodes ?? []).filter((node) => {
      const first = node.id.split("/")[0]?.toLowerCase();
      return first ? !TOOLING_DIR_NAMES.has(first) : true;
    });
    graphNodesText = allNodes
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
    graphNodesCount = Math.min(allNodes.length, limits.graphNodes);

    const allEdges = [...(persisted?.edges ?? [])]
      .filter((e) => {
        const fromTop = e.from.split("/")[0]?.toLowerCase();
        const toTop = e.to.split("/")[0]?.toLowerCase();
        return (
          (!fromTop || !TOOLING_DIR_NAMES.has(fromTop)) &&
          (!toTop || !TOOLING_DIR_NAMES.has(toTop))
        );
      })
      .sort(
        (a, b) => b.weight - a.weight || a.from.localeCompare(b.from) || a.to.localeCompare(b.to)
      );
    graphEdgesText = allEdges
      .slice(0, limits.graphEdges)
      .map((edge) => `${edge.from} -> ${edge.to} (weight ${edge.weight})`)
      .join("\n");
    graphEdgesIncluded = Math.min(allEdges.length, limits.graphEdges);
    graphEdgesTotal = allEdges.length;
  }

  let readmeSnippet = fullReadme.slice(0, limits.readmeChars);
  const buildText = (readme: string): string =>
    `Repository: ${index.owner}/${index.repo}
Mode: ${index.mode}
Languages: ${languages || "unknown"}
Stack: ${stack.join(", ") || "unknown"}
Structure (top ${limits.structureRows} rows): ${structure || "unknown"}
Entry points: ${entryPoints || "unknown"}
Directories (depth <= 2, up to ${limits.directories}): ${directoryList || "unknown"}
${dominantNote}
Directory graph nodes (id, files, language, top ${limits.nodeFiles} files; up to ${limits.graphNodes}):
${graphNodesText || "none"}

Directory graph edges (top ${limits.graphEdges} by weight):
${graphEdgesText || "none"}

README (first ${limits.readmeChars} chars):
${readme || "none"}

Return a JSON system design with at most 14 components and 25 edges.
Every non-external component needs at least one path that exists in the tree.
Keep the JSON response under 3,500 output tokens.`;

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
    directoriesIncluded: allDirectoriesCount,
    directoriesTotal: allDirectoriesTotal,
    directoriesTruncated: allDirectoriesTotal > limits.directories,
    graphNodes: graphNodesCount,
    graphEdgesIncluded,
    graphEdgesTotal,
    graphEdgesTruncated: graphEdgesTotal > limits.graphEdges,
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
