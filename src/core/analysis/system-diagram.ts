import { z } from "zod";
import type { RepoIndex } from "../indexer/index-repo";
import { env } from "../config/env";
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
  "tooling",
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
  tooling: "tooling",
  tool: "tooling",
  tests: "tooling",
  test: "tooling",
  benchmark: "tooling",
  benchmarks: "tooling",
  bench: "tooling",
  docs: "tooling",
  documentation: "tooling",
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

export const SystemDiagramObjectSchema = z.object({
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
            group: z.string().max(60).optional(),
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

export const ModelOutputSchema = z.preprocess(
  coerceDiagram,
  SystemDiagramObjectSchema.extend({
  howItWorks: z.string().max(600).optional(),
  entryPoints: z.array(z.string().max(300)).max(8).optional(),
  extraEdges: z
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
    .max(8)
    .optional(),
  })
);

export const SystemDiagramSchema = z.preprocess(coerceDiagram, SystemDiagramObjectSchema);

export type SystemDiagramOutput = z.infer<typeof SystemDiagramSchema>;
export type SystemModelOutput = z.infer<typeof ModelOutputSchema>;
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
  group?: string;
  /** Member ids when sibling variants were merged into one component. */
  members?: string[];
  /** Number of source files behind this component, when known. */
  fileCount?: number;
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

import { TOOLING_DIR_NAMES, isToolingPath } from "./tooling-paths";
export { TOOLING_DIR_NAMES };

function isToolingComponent(c: EnrichedSystemComponent): boolean {
  if (c.kind === "external") return false;
  const idTokens = c.id.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const nameTokens = c.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (idTokens.some((token) => TOOLING_DIR_NAMES.has(token))) return true;
  if (nameTokens.some((token) => TOOLING_DIR_NAMES.has(token))) return true;
  if (
    c.paths.length > 0 &&
    c.paths.every((p) => {
      const segments = p
        .replace(/\\/g, "/")
        .replace(/^\.?\//, "")
        .split("/")
        .map((segment) => segment.toLowerCase());
      return segments.some((segment) => TOOLING_DIR_NAMES.has(segment));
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
      fileCount: validPaths.length,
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
      kind: "tooling",
      paths: mergedPaths.slice(0, 20),
      fileCount: toolingComps.reduce((total, component) => total + (component.fileCount ?? component.paths.length), 0),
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
    toolingComps[0].kind = "tooling";
    toolingComps[0].name = "Tooling and tests";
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

/** Caps for the deterministic skeleton handed to the model. */
export const SYSTEM_DIAGRAM_SKELETON_LIMITS = {
  components: 14,
  edges: 60,
  entryPoints: 8,
  topFiles: 3,
  topSymbols: 4,
  readmeChars: 3_000,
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
  skeletonComponents: number;
  skeletonEdges: number;
}

export interface SystemDiagramPromptInput {
  text: string;
  chars: number;
  estimatedTokens: number;
  stats: SystemDiagramPromptStats;
  skeleton: SystemDiagramSkeleton;
}

export interface SystemDiagramSkeletonComponent {
  id: string;
  paths: string[];
  topFiles: string[];
  topSymbols: string[];
  fileCount: number;
  /** Display name for a merged family of sibling variants. */
  name?: string;
  members?: string[];
}

export interface SystemDiagramSkeletonEdge {
  from: string;
  to: string;
  weight: number;
  samples: Array<{ from: string; to: string }>;
}

export interface SystemDiagramSkeleton {
  components: SystemDiagramSkeletonComponent[];
  edges: SystemDiagramSkeletonEdge[];
  entryPoints: string[];
  readmeChars: number;
}

function skeletonTopSymbols(index: RepoIndex, path: string, limit = 4): string[] {
  const symbols = (index.parsedFiles ?? []).find((file) => file.path === path)?.symbols ?? [];
  return symbols
    .filter((symbol) => symbol.exported !== false)
    .slice(0, limit)
    .map((symbol) => `${symbol.kind} ${symbol.name}`);
}

/**
 * Deterministic component skeleton: one entry per persisted graph node plus one
 * for test/bench/docs directories that the graph folded away. The skeleton is
 * the only set of component ids the model may name.
 */
/** True when an id or its paths clearly belong to tooling, tests or docs. */
export function isToolingNode(id: string, paths: string[]): boolean {
  return isToolingPath(id, paths);
}

interface KindHintRule {
  kind: (typeof COMPONENT_KINDS)[number];
  tokens: string[];
}

const KIND_HINT_RULES: KindHintRule[] = [
  {
    kind: "ui",
    tokens: [
      "ui", "ux", "view", "views", "page", "pages", "screen", "screens",
      "component", "components", "widget", "widgets", "frontend", "client",
      "web", "app", "layout", "layouts", "style", "styles", "css",
    ],
  },
  {
    kind: "api",
    tokens: [
      "api", "apis", "route", "routes", "router", "routers", "controller",
      "controllers", "handler", "handlers", "endpoint", "endpoints",
      "middleware", "graphql", "rpc", "http", "server", "servers",
    ],
  },
  {
    kind: "data",
    tokens: [
      "data", "db", "database", "databases", "model", "models", "schema",
      "schemas", "migration", "migrations", "storage", "store", "stores",
      "repository", "repositories", "orm", "prisma", "sql", "persistence",
    ],
  },
  {
    kind: "infra",
    tokens: [
      "infra", "infrastructure", "deploy", "deployment", "docker",
      "kubernetes", "k8s", "terraform", "config", "configs", "ci", "cd",
      "workflow", "workflows", "build", "builds",
    ],
  },
  {
    kind: "cli",
    tokens: ["cli", "cmd", "command", "commands", "bin", "console", "terminal"],
  },
  {
    kind: "service",
    tokens: [
      "service", "services", "domain", "worker", "workers", "job", "jobs",
      "queue", "queues", "processor", "processors", "engine", "runtime",
      "scheduler", "business", "logic",
    ],
  },
  {
    kind: "library",
    tokens: [
      "lib", "libs", "library", "libraries", "util", "utils", "utility",
      "utilities", "shared", "common", "helper", "helpers", "sdk", "package",
      "packages", "module", "modules", "core", "locales", "locale", "i18n",
      "l10n", "lang", "translations",
    ],
  },
];

/** Integration adapters are libraries, not deployment infrastructure. */
const INTEGRATION_LIBRARY_TOKENS = new Set([
  "vite",
  "webpack",
  "turbopack",
  "browser",
  "postcss",
  "rollup",
  "esbuild",
  "parcel",
]);

function isIntegrationLibraryName(id: string, name?: string): boolean {
  const tokens = new Set(
    `${id} ${name ?? ""}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
  );
  if (tokens.has("playground") || tokens.has("fixture")) return false;
  return [...tokens].some((token) => INTEGRATION_LIBRARY_TOKENS.has(token));
}

/** Deterministic kind suggestion used as a hint in the prompt. */
export function inferKindHint(id: string, paths: string[]): string {
  if (isIntegrationLibraryName(id)) return "library";
  if (isToolingNode(id, paths)) return "tooling";
  const tokens = new Set(
    [id, ...paths]
      .join("/")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
  );
  for (const rule of KIND_HINT_RULES) {
    if (rule.tokens.some((token) => tokens.has(token))) return rule.kind;
  }
  return "library";
}

const VARIANT_SEGMENT = /^(?:v|version[-_]?)\d+(?:[._-].*)?$/i;
const VARIANT_LEAF_SUFFIX =
  /(?:[-_.](?:v|version[-_]?)?\d+(?:[._-].*)?|[-_.](?:classic|mini|next|canary|legacy|compat|modern|esm|cjs|umd|beta|alpha|rc|webpack|turbopack|parcel))$/i;

/** Collapses version and edition path segments to a stable sibling key. */
function variantKey(id: string): string {
  const kept = id.split("/").filter((segment) => !VARIANT_SEGMENT.test(segment));
  if (kept.length === 0) return id;
  const leaf = kept[kept.length - 1]!;
  const stripped = leaf.replace(VARIANT_LEAF_SUFFIX, "");
  if (stripped && stripped !== leaf) kept[kept.length - 1] = stripped;
  return kept.join("/") || id;
}

interface VariantMergeResult {
  components: SystemDiagramSkeletonComponent[];
  remap: Map<string, string>;
}

/**
 * Merges sibling variants such as `v3/core` and `v4/core`, or `ui` and
 * `ui-next`, into one component. Only groups with at least two siblings are
 * renamed, so ordinary paths keep their original id.
 */
function mergeVariantSiblings(
  components: SystemDiagramSkeletonComponent[]
): VariantMergeResult {
  const groups = new Map<string, SystemDiagramSkeletonComponent[]>();
  for (const component of components) {
    const key = variantKey(component.id);
    const list = groups.get(key) ?? [];
    list.push(component);
    groups.set(key, list);
  }

  const merged: SystemDiagramSkeletonComponent[] = [];
  const remap = new Map<string, string>();
  for (const [key, group] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (group.length < 2) {
      merged.push(group[0]!);
      continue;
    }
    merged.push({
      id: key,
      name: key.startsWith("react-server-dom")
        ? `Server DOM bundlers (x${group.length})`
        : `${humanizeComponentName(key)} (x${group.length})`,
      members: group.map((component) => component.id),
      paths: [...new Set(group.flatMap((component) => component.paths))].slice(0, 20),
      topFiles: [...new Set(group.flatMap((component) => component.topFiles))].slice(0, 3),
      topSymbols: [...new Set(group.flatMap((component) => component.topSymbols))].slice(0, 6),
      fileCount: group.reduce((total, component) => total + component.fileCount, 0),
    });
    for (const component of group) remap.set(component.id, key);
  }
  return { components: merged, remap };
}

/** Merges duplicate from/to pairs (summed weight, first samples) after remapping. */
function aggregateSkeletonEdges(edges: SystemDiagramSkeletonEdge[]): SystemDiagramSkeletonEdge[] {
  const byPair = new Map<string, SystemDiagramSkeletonEdge>();
  for (const edge of edges) {
    if (edge.from === edge.to) continue;
    const key = `${edge.from}->${edge.to}`;
    const existing = byPair.get(key);
    if (existing) {
      existing.weight += edge.weight;
      for (const sample of edge.samples) {
        if (existing.samples.length >= 3) break;
        existing.samples.push(sample);
      }
      continue;
    }
    byPair.set(key, { from: edge.from, to: edge.to, weight: edge.weight, samples: [...edge.samples] });
  }
  return [...byPair.values()];
}

function resolvedFileEdgesForSkeleton(index: RepoIndex): FileEdge[] {
  const context = buildResolverContext(
    new Set(index.tree.map((entry) => entry.path)),
    index.workspacePackages ?? {},
    index.metaFiles ?? {}
  );
  return resolveAllImports(
    (index.parsedFiles ?? []).map((file) => ({
      path: file.path,
      language: file.language,
      imports: file.imports ?? [],
    })),
    context
  ).edges;
}

/** File-level skeleton used when the module graph has too few cross-node edges. */
function buildFileSkeleton(index: RepoIndex): SystemDiagramSkeleton {
  const parsed = index.parsedFiles ?? [];
  const inDegree = new Map<string, number>();
  const fileEdges = resolvedFileEdgesForSkeleton(index);
  for (const edge of fileEdges) {
    inDegree.set(edge.toPath, (inDegree.get(edge.toPath) ?? 0) + 1);
  }

  const groups = new Map<string, number>();
  for (const file of parsed) {
    const dir = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
    groups.set(dir, (groups.get(dir) ?? 0) + 1);
  }
  const mainRoot = [...groups.entries()]
    .filter(([dir]) => /(^|\/)(src|lib|source)$/.test(dir) || dir === "")
    .sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";

  const files = parsed
    .filter((file) => !mainRoot || file.path.startsWith(`${mainRoot}/`))
    .sort((a, b) => (inDegree.get(b.path) ?? 0) - (inDegree.get(a.path) ?? 0) || a.path.localeCompare(b.path))
    .slice(0, SYSTEM_DIAGRAM_SKELETON_LIMITS.components);

  const chosen = new Set(files.map((file) => file.path));
  const components = files.map((file) => ({
    id: file.path,
    paths: [file.path],
    topFiles: [file.path],
    topSymbols: (file.symbols ?? [])
      .filter((symbol) => symbol.exported !== false)
      .slice(0, 4)
      .map((symbol) => `${symbol.kind} ${symbol.name}`),
    fileCount: 1,
  }));

  const pairs = new Map<string, { weight: number; samples: Array<{ from: string; to: string }> }>();
  for (const edge of fileEdges) {
    if (!chosen.has(edge.fromPath) || !chosen.has(edge.toPath) || edge.fromPath === edge.toPath) continue;
    const key = `${edge.fromPath}->${edge.toPath}`;
    const entry = pairs.get(key) ?? { weight: 0, samples: [] };
    entry.weight++;
    if (entry.samples.length < 3) entry.samples.push({ from: edge.fromPath, to: edge.toPath });
    pairs.set(key, entry);
  }
  const edges = [...pairs.entries()]
    .map(([key, value]) => {
      const [from, to] = key.split("->");
      return { from: from!, to: to!, weight: value.weight, samples: value.samples };
    })
    .sort((a, b) => b.weight - a.weight || a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
    .slice(0, 24);

  const entryPointsRaw = index.entryPoints as
    | { startReading?: Array<{ path: string }>; detected?: Array<{ path: string }> }
    | Array<{ path: string }>
    | null;
  const treePaths = new Set(index.tree.map((entry) => entry.path));
  const entryPoints = (Array.isArray(entryPointsRaw)
    ? entryPointsRaw.map((item) => item.path)
    : (entryPointsRaw?.startReading ?? entryPointsRaw?.detected ?? []).map((item) => item.path)
  )
    .filter((path) => treePaths.has(path))
    .slice(0, 8);

  return { components, edges, entryPoints, readmeChars: 0 };
}

/**
 * Deterministic component skeleton: graph nodes (or file-level nodes for flat
 * repositories) plus their resolved cross-node edges. Every skeleton edge is
 * import-backed by construction; the model only names and groups them.
 */
export function buildSystemDiagramSkeleton(index: RepoIndex): SystemDiagramSkeleton {
  const persisted = index.graph as PersistedGraph | null;
  const graphEdges = persisted?.edges ?? [];
  const useFiles =
    !persisted ||
    (persisted.nodes.length < 2 && parsedCount(index) > 0) ||
    graphEdges.length < Math.max(env.MIN_GRAPH_EDGES, 6);
  if (useFiles) return buildFileSkeleton(index);

  const treePaths = new Set((index.tree ?? []).map((entry) => entry.path));
  const parsedPaths = new Set((index.parsedFiles ?? []).map((file) => file.path));

  const candidates: SystemDiagramSkeletonComponent[] = persisted.nodes
    .filter((node) => node.id !== "(other)")
    .map((node) => {
      const workspaceDir = (index.workspacePackages ?? {})[node.id];
      const paths = [
        ...(node.topFiles ?? []).filter((path) => treePaths.has(path)),
        ...(workspaceDir && treePaths.has(workspaceDir) ? [workspaceDir] : []),
        ...(treePaths.has(node.id) ? [node.id] : []),
        ...[...treePaths].filter((path) => path.startsWith(`${node.id}/`)).slice(0, 3),
      ].filter((path, i, all) => all.indexOf(path) === i).slice(0, 3);
      return {
        id: node.id,
        paths,
        topFiles: paths.slice(0, 3),
        topSymbols: paths.slice(0, 2).flatMap((path) => skeletonTopSymbols(index, path, 3)),
        fileCount: node.fileCount,
      };
    })
    .filter((component) => component.paths.length > 0)
    .sort((a, b) => b.fileCount - a.fileCount || a.id.localeCompare(b.id));

  // Collapse version/edition siblings before ranking so `v3/core` and `v4/core`
  // are counted once instead of crowding out unrelated subsystems.
  const variant = mergeVariantSiblings(candidates);
  const variantEdges = aggregateSkeletonEdges(
    graphEdges.map((edge) => ({
      from: variant.remap.get(edge.from) ?? edge.from,
      to: variant.remap.get(edge.to) ?? edge.to,
      weight: edge.weight,
      samples: edge.samples ?? [],
    }))
  );

  // Rank by size plus weighted degree so hubs that hold few files but connect
  // many modules survive the component cap.
  const degree = new Map<string, number>();
  for (const edge of variantEdges) {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + edge.weight);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + edge.weight);
  }

  // Merge every tooling node into one deterministic component.
  const tooling = variant.components.filter((component) =>
    isToolingNode(component.id, component.paths)
  );
  const toolingIds = new Set(tooling.map((component) => component.id));
  const budget =
    SYSTEM_DIAGRAM_SKELETON_LIMITS.components - (tooling.length > 0 ? 1 : 0);
  const components = variant.components
    .filter((component) => !toolingIds.has(component.id))
    .map((component) => ({
      component,
      score: component.fileCount + (degree.get(component.id) ?? 0),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.component.fileCount - a.component.fileCount ||
        a.component.id.localeCompare(b.component.id)
    )
    .slice(0, Math.max(0, budget))
    .map((entry) => entry.component);

  if (tooling.length > 0) {
    const toolingPaths = [...new Set(tooling.flatMap((component) => component.paths))].slice(0, 20);
    components.push({
      id: "tooling",
      paths: toolingPaths,
      topFiles: toolingPaths.slice(0, 3),
      topSymbols: [],
      fileCount: tooling.reduce((total, component) => total + component.fileCount, 0),
    });
  }

  const keptIds = new Set(components.map((component) => component.id));
  const remap = new Map<string, string>(variant.remap);
  for (const component of tooling) remap.set(component.id, "tooling");
  const edges = aggregateSkeletonEdges(
    graphEdges.map((edge) => ({
      from: remap.get(edge.from) ?? edge.from,
      to: remap.get(edge.to) ?? edge.to,
      weight: edge.weight,
      samples: edge.samples ?? [],
    }))
  ).filter((edge) => keptIds.has(edge.from) && keptIds.has(edge.to) && edge.from !== edge.to);
  edges.sort((a, b) => b.weight - a.weight || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  const entryPointsRaw = index.entryPoints as
    | { startReading?: Array<{ path: string }>; detected?: Array<{ path: string }> }
    | Array<{ path: string }>
    | null;
  const entryPoints = (Array.isArray(entryPointsRaw)
    ? entryPointsRaw.map((item) => item.path)
    : (entryPointsRaw?.startReading ?? entryPointsRaw?.detected ?? []).map((item) => item.path)
  )
    .filter((path) => treePaths.has(path))
    .slice(0, SYSTEM_DIAGRAM_SKELETON_LIMITS.entryPoints);

  // Paths of graph nodes that are not in the tree are dropped above; this keeps
  // the parsed-path set referenced for future diagnostics.
  void parsedPaths;
  return { components, edges: edges.slice(0, 24), entryPoints, readmeChars: 0 };
}

function parsedCount(index: RepoIndex): number {
  return (index.parsedFiles ?? []).length;
}


/**
 * Builds the bounded prompt input. Sections are capped so the whole input fits
 * the fallback provider's per-minute token budget with room for the response.
 */
/** Cuts text at a paragraph or code-fence boundary near the requested cap. */
function clipAtBoundary(text: string, cap: number): string {
  if (text.length <= cap) return text;
  const window = text.slice(0, cap);
  const fence = window.lastIndexOf("\n```");
  const suffix = "\n... truncated";
  if (fence > cap * 0.5) return `${text.slice(0, fence + 1)}${suffix}`.slice(0, cap);
  const paragraph = window.lastIndexOf("\n\n");
  if (paragraph > cap * 0.5) return `${text.slice(0, paragraph)}${suffix}`.slice(0, cap);
  return `${window}${suffix}`.slice(0, cap);
}

export function buildSystemDiagramPromptInput(index: RepoIndex): SystemDiagramPromptInput {
  const limits = SYSTEM_DIAGRAM_PROMPT_LIMITS;
  const skeleton = buildSystemDiagramSkeleton(index);

  const readmeEntry = Object.entries(index.metaFiles ?? {})
    .filter(([path]) => /^readme(\.[^.]+)?$/i.test(path.split("/").pop() ?? ""))
    .sort(([a], [b]) => a.split("/").length - b.split("/").length || a.localeCompare(b))[0];
  const fullReadme = readmeEntry?.[1] ?? "";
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

  const componentLines = skeleton.components
    .map((component) => {
      const files = component.topFiles.join(", ") || "none";
      const symbols = component.topSymbols.join(", ") || "none";
      const hint = inferKindHint(component.id, component.paths);
      const members = component.paths.slice(0, 3).join(", ") || "none";
      return `${component.id} | ${component.fileCount} files | kind hint: ${hint} | members: ${members} | top files: ${files} | top symbols: ${symbols}`;
    })
    .join("\n");

  const edgeLines = skeleton.edges
    .map((edge) => `${edge.from} -> ${edge.to} (${edge.weight})`)
    .join("\n");

  const buildText = (readme: string): string =>
    `Repository: ${index.owner}/${index.repo}
Mode: ${index.mode}
Languages: ${languages || "unknown"}
Top-level structure: ${structure || "unknown"}
Entry points: ${skeleton.entryPoints.join(", ") || "unknown"}

COMPONENTS (id | source files | kind hint | member paths | top files | top exported symbols) — the only ids you may use:
${componentLines || "none"}

IMPORT-BACKED CONNECTIONS (from -> to (weight)) — verified by the index:
${edgeLines || "none"}

README excerpt:
${readme || "none"}

Reply with a single JSON object and nothing else. Use ONLY the component ids above.
Rules:
- Emit one entry per component id in "components", with keys id, name (<= 28 chars), role (<= 120 chars, read as two short lines of <= 28 chars), kind, group (one of 3-5 layer names).
- Use the provided "kind hint" as the starting point for "kind"; only change it when the member paths clearly contradict it.
- kind must be one of: ui, api, service, data, infra, tooling, library, cli, external, other.
- groups: give each component a group from a small set of 3-5 layer names (e.g. "Public API", "Core", "Support"). Use "Tooling and tests" for the tooling component.
- edges: label each listed connection with a short verb phrase (<= 40 chars) in "label".
- extraEdges: OPTIONAL. Only add edges between EXISTING ids where the code structure implies a dependency that imports do not prove (max 8). Same keys as edges. They are stored as inferred/dashed.
- howItWorks: one paragraph, <= 600 chars, describing the architecture from the components above.
- Never invent component ids. Never claim an extra edge is verified.`;

  const readmeCap = 3000;
  let readmeSnippet = clipAtBoundary(fullReadme, readmeCap);
  let text = buildText(readmeSnippet);
  let readmeTruncated = fullReadme.length > readmeCap;

  if (text.length > limits.promptChars) {
    const excess = text.length - limits.promptChars;
    const nextLength = Math.max(0, readmeSnippet.length - excess - 64);
    readmeSnippet = clipAtBoundary(fullReadme, nextLength);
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
    directoriesIncluded: Math.min((index.structure ?? []).length, limits.structureRows),
    directoriesTotal: (index.structure ?? []).length,
    directoriesTruncated: (index.structure ?? []).length > limits.structureRows,
    graphNodes: skeleton.components.length,
    graphEdgesIncluded: skeleton.edges.length,
    graphEdgesTotal: (index.graph as PersistedGraph | null)?.edges.length ?? 0,
    graphEdgesTruncated:
      ((index.graph as PersistedGraph | null)?.edges.length ?? 0) > skeleton.edges.length,
    skeletonComponents: skeleton.components.length,
    skeletonEdges: skeleton.edges.length,
  };

  return {
    text,
    chars: text.length,
    estimatedTokens: estimatePromptTokens(text),
    stats,
    skeleton,
  };
}

/** Text prompt input assembled from persisted index facts. */
export function buildSystemDiagramPromptContext(index: RepoIndex): string {
  return buildSystemDiagramPromptInput(index).text;
}

export interface HybridSystemDiagram {
  title: string;
  summary: string;
  howItWorks?: string;
  entryPoints: string[];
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

/**
 * Deterministic display name for a path-based skeleton id. The last meaningful
 * path segment is used so deep package paths produce short, readable cards.
 */
export function humanizeComponentName(id: string): string {
  const segments = id.split("/").filter((segment) => segment && !segment.startsWith("@"));
  const last = segments[segments.length - 1] ?? id;
  const words = last
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return id;
  if (!id.includes("/") && /^[a-z0-9._-]+$/.test(id) && words.length === 1) {
    const single = words[0]!;
    return single.charAt(0).toUpperCase() + single.slice(1);
  }
  return words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export interface BuildHybridSystemDiagramOptions {
  model: SystemDiagramOutput | null;
  skeleton: SystemDiagramSkeleton;
  treePaths: Set<string>;
  resolvedEdges: FileEdge[];
  lightMode: boolean;
  extraEdges?: SystemDiagramOutput["edges"];
  howItWorks?: string;
  entryPoints?: string[];
}

/**
 * Builds the shipped diagram: a deterministic component/edge skeleton from the
 * persisted graph, enriched with the model's names, roles, kinds, groups and
 * optional inferred edges. Model output can never add or drop a component and
 * can never downgrade a verified edge.
 */
export function buildHybridSystemDiagram(
  options: BuildHybridSystemDiagramOptions
): HybridSystemDiagram {
  const { model, skeleton, treePaths, resolvedEdges, lightMode } = options;
  const modelById = new Map((model?.components ?? []).map((component) => [component.id, component]));

  const components: EnrichedSystemComponent[] = skeleton.components
    .map((component) => {
      const enriched = modelById.get(component.id);
      const paths = component.paths.filter((path) => pathExistsInTree(path, treePaths));
      return {
        id: component.id,
        name: component.name || enriched?.name?.slice(0, 80) || humanizeComponentName(component.id),
        role: enriched?.role?.slice(0, 120) ?? "",
        kind: isIntegrationLibraryName(component.id, component.name || enriched?.name)
          ? "library"
          : isToolingNode(component.id, component.paths)
            ? "tooling"
            : enriched?.kind ?? "library",
        group: enriched?.group?.slice(0, 60) || undefined,
        paths,
        members: component.members,
        tech: enriched?.tech?.slice(0, 8),
        fileCount: component.fileCount,
      };
    });

  const componentIds = new Set(components.map((component) => component.id));
  const pathToComponent = new Map<string, string>();
  for (const component of components) {
    for (const pathname of component.paths) pathToComponent.set(pathname, component.id);
  }
  /** Fills up to three concrete import pairs for an import-backed edge. */
  const samplesFor = (
    from: string,
    to: string,
    seed: Array<{ from: string; to: string }>
  ): Array<{ from: string; to: string }> => {
    const samples = [...seed.slice(0, 3)];
    const seen = new Set(samples.map((sample) => `${sample.from}|${sample.to}`));
    for (const edge of options.resolvedEdges) {
      if (samples.length >= 3) break;
      if (pathToComponent.get(edge.fromPath) !== from) continue;
      if (pathToComponent.get(edge.toPath) !== to) continue;
      const key = `${edge.fromPath}|${edge.toPath}`;
      if (seen.has(key)) continue;
      seen.add(key);
      samples.push({ from: edge.fromPath, to: edge.toPath });
    }
    return samples.slice(0, 3);
  };
  const modelLabels = new Map(
    (model?.edges ?? []).map((edge) => [`${edge.from}->${edge.to}`, edge])
  );
  const edges: EnrichedSystemEdge[] = [];
  const seenPairs = new Set<string>();

  // Skeleton edges are import-backed by construction and are always SOLID.
  for (const edge of skeleton.edges.slice(0, 24)) {
    if (!componentIds.has(edge.from) || !componentIds.has(edge.to) || edge.from === edge.to) continue;
    const key = `${edge.from}->${edge.to}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    const label = modelLabels.get(key);
    edges.push({
      from: edge.from,
      to: edge.to,
      label: label?.label?.slice(0, 40),
      kind: label?.kind ?? "imports",
      support: lightMode ? "inferred" : "verified",
      evidenceCount: lightMode ? 0 : Math.max(1, edge.weight),
      samples: lightMode ? [] : samplesFor(edge.from, edge.to, edge.samples),
    });
  }

  // The model may only add DASHED edges between existing component ids.
  for (const edge of options.extraEdges ?? []) {
    if (!componentIds.has(edge.from) || !componentIds.has(edge.to) || edge.from === edge.to) continue;
    const key = `${edge.from}->${edge.to}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    edges.push({
      from: edge.from,
      to: edge.to,
      label: edge.label?.slice(0, 40),
      kind: edge.kind,
      support: "inferred",
      evidenceCount: 0,
      samples: [],
      note: "model-proposed connection",
    });
  }

  const groups = (model?.groups ?? [])
    .map((group) => ({
      name: group.name.slice(0, 60),
      componentIds: group.componentIds.filter((id) => componentIds.has(id)),
    }))
    .filter((group) => group.componentIds.length > 0);

  const verifiedEdges = edges.filter((edge) => edge.support === "verified").length;
  const resolvedSet = new Set(resolvedEdges.map((edge) => `${edge.fromPath}|${edge.toPath}`));
  void resolvedSet;

  return {
    title: model?.title.slice(0, 120) || "System architecture",
    summary: model?.summary.slice(0, 600) || "Component graph with import-backed connections.",
    howItWorks: options.howItWorks?.slice(0, 600) || undefined,
    entryPoints: (options.entryPoints ?? skeleton.entryPoints).slice(0, 8),
    components,
    edges,
    groups: groups.length > 0 ? groups : undefined,
    meta: {
      lightMode,
      verifiedEdges,
      inferredEdges: edges.length - verifiedEdges,
      droppedPaths: 0,
      droppedComponents: Math.max(0, skeleton.components.length - components.length),
      droppedEdges: 0,
    },
  };
}
