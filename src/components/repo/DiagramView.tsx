"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  Check,
  Code2,
  Download,
  FileCode2,
  FileText,
  Layers,
  Loader2,
  Maximize2,
  MessageSquare,
  Minus,
  Network,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";

import {
  computeDependencyLayout,
  computeModuleLayeredLayout,
  computeDependencyViewport,
  layoutModuleLabels,
  MODULE_LABEL_FONT_SIZE,
  MODULE_LABEL_HEIGHT,
  type ModuleLabelBox,
} from "@/core/analysis/dependency-layout";
import { isToolingPath } from "@/core/analysis/tooling-paths";
import { findSharedSinks, primarySharedSink } from "@/core/analysis/shared-sinks";
import {
  computeLayeredLayout,
  buildLayeredSvg,
  wrapRoleLines,
  SYSTEM_MIN_SCALE,
  SYSTEM_NODE_WIDTH,
  KIND_FILL,
} from "@/core/analysis/layered-layout";
import { repoPath } from "@/lib/repo-params";
import { geminiByokHeaders, githubByokHeaders } from "@/lib/byok";
import { friendlyErrorMessage } from "@/lib/error-messages";
import { DIAGRAM_SURFACES } from "@/lib/provenance";
import { ProvenanceBadge } from "@/components/ui/ProvenanceBadge";

// ─────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────

interface DependencyNode {
  id: string;
  label: string;
  fileCount: number;
  lines: number;
  isCore: boolean;
  dominantLanguage: string | null;
  languages: Array<{ name: string; files: number }>;
  topFiles: string[];
  inWeight: number;
  outWeight: number;
}

interface DependencyEdge {
  source: string;
  target: string;
  weight: number;
  samples: Array<{ from: string; to: string }>;
}

interface GraphResponse {
  commitSha: string;
  graph: {
    nodes: DependencyNode[];
    edges: DependencyEdge[];
    depth: number;
    layout: "workspace" | "directory";
    edgeCount: number;
    unresolvedCount: number;
    totalResolvedEdges: number;
    unresolvedPrefixes: Record<string, number>;
    minEdges: number;
  };
  error?: { code: string; message: string };
}

type SystemComponentKind =
  | "ui"
  | "api"
  | "service"
  | "data"
  | "infra"
  | "library"
  | "cli"
  | "external"
  | "tooling"
  | "other";

type SystemEdgeKind =
  | "calls"
  | "imports"
  | "reads"
  | "writes"
  | "renders"
  | "configures"
  | "other";

interface SystemComponent {
  id: string;
  name: string;
  role: string;
  kind: SystemComponentKind;
  paths: string[];
  members?: string[];
  tech?: string[];
  fileCount?: number;
}

interface SystemEdge {
  from: string;
  to: string;
  label?: string;
  kind: SystemEdgeKind;
  support: "verified" | "inferred";
  evidenceCount: number;
  samples: Array<{ from: string; to: string }>;
  note?: string;
}

interface SystemDiagramPayload {
  title: string;
  summary: string;
  howItWorks?: string;
  entryPoints?: string[];
  components: SystemComponent[];
  edges: SystemEdge[];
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

interface SystemResponse {
  available?: boolean;
  cached?: boolean;
  deterministic?: boolean;
  commitSha?: string;
  diagram?: SystemDiagramPayload;
  mermaid?: string;
  message?: string;
  reason?: string;
  quota?: unknown;
  error?: { code: string; message: string; resetAt?: string; limit?: number };
}

// ─────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  TSX: "#3178c6",
  JSX: "#f1e05a",
  Python: "#3572a5",
  Go: "#00add8",
  Rust: "#dea584",
  Java: "#b07219",
  "C++": "#f34b7d",
  C: "#555555",
  "C#": "#178600",
  Ruby: "#701516",
  PHP: "#4f5d95",
  Shell: "#89e051",
  HTML: "#e34c26",
  CSS: "#563d7c",
  SCSS: "#c6538c",
  Vue: "#41b883",
  Svelte: "#ff3e00",
  Kotlin: "#a97bff",
  Swift: "#f05138",
  Dart: "#00b4ab",
  Lua: "#000080",
  Elixir: "#6e4a7e",
  Haskell: "#5e5086",
};

function languageColor(name: string | null): string {
  if (!name) return "#5d6470";
  return LANGUAGE_COLORS[name] ?? "#5d6470";
}

function truncate(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

/** Keeps a full label whenever it fits the rendered card width. */
function fitCardLabel(value: string, cardWidth: number, scale: number, fontSize: number): string {
  const available = Math.max(40, (cardWidth - 24) * scale);
  const maxChars = Math.max(6, Math.floor(available / (fontSize * 0.56)));
  return value.length <= maxChars ? value : truncate(value, maxChars);
}

/** Longest shared directory prefix across module ids, used to shorten labels. */
function commonDirectoryPrefix(ids: string[]): string {
  if (ids.length === 0) return "";
  const split = ids.map((id) => id.split("/"));
  const first = split[0]!;
  const parts: string[] = [];
  for (let index = 0; index < first.length - 1; index++) {
    const segment = first[index]!;
    if (split.every((partsOfId) => partsOfId.length > index + 1 && partsOfId[index] === segment)) {
      parts.push(segment);
    } else break;
  }
  return parts.join("/");
}

function shortModuleLabel(id: string, prefix: string): string {
  if (prefix && id.startsWith(`${prefix}/`)) return id.slice(prefix.length + 1);
  const segments = id.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? id;
}

/** Adds the nearest parent directory to labels that would otherwise repeat. */
function disambiguateModuleLabels(ids: string[], prefix: string): Map<string, string> {
  const base = new Map(ids.map((id) => [id, shortModuleLabel(id, prefix)]));
  const counts = new Map<string, number>();
  for (const label of base.values()) counts.set(label, (counts.get(label) ?? 0) + 1);
  const result = new Map(base);

  for (const [id, label] of base) {
    if ((counts.get(label) ?? 0) < 2) continue;
    const scoped = prefix && id.startsWith(`${prefix}/`) ? id.slice(prefix.length + 1) : id;
    const parent = scoped.split("/").filter(Boolean).slice(0, -1);
    for (let depth = 1; depth <= parent.length; depth++) {
      const suffix = parent.slice(-depth).join("/");
      const candidate = `${label} (${suffix})`;
      const clash = [...result.entries()].some(
        ([otherId, otherLabel]) => otherId !== id && otherLabel === candidate
      );
      if (!clash) {
        result.set(id, candidate);
        break;
      }
    }
  }
  return result;
}

/** Peripheral modules follow the shared support-path rules used by the system view. */
function isSecondaryModule(id: string): boolean {
  return isToolingPath(id);
}

/** Default graph size: enough context to read, small enough to stay legible. */
const DECLUTTER_NODE_LIMIT = 20;
const DECLUTTER_EDGE_LIMIT = 40;

function componentRoleLine(
  role: string | undefined,
  fileCount: number | undefined,
  paths: string[] | undefined
): string {
  const trimmed = role?.trim();
  if (trimmed) return truncate(trimmed, 80);
  const top = paths?.[0];
  const count = fileCount && fileCount > 0 ? fileCount : paths?.length ?? 1;
  if (!top) return `${count} files`;
  return `${count} files, top: ${top.split("/").pop() ?? top}`;
}

function formatCount(value: number): string {
  return value.toLocaleString();
}

function safeFilename(owner: string, repo: string, suffix: string): string {
  const clean = (value: string) => value.replace(/[^A-Za-z0-9._-]+/g, "-");
  return `${clean(owner)}-${clean(repo)}-${suffix}`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function downloadText(text: string, filename: string): void {
  downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), filename);
}

function directoryOf(path: string): string {
  if (!path.includes("/")) return "";
  return path.slice(0, path.lastIndexOf("/"));
}

function curvePath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  seed: number
): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.max(1, Math.hypot(dx, dy));
  const bend = Math.min(70, distance * 0.18) * (seed % 2 === 0 ? 1 : -1);
  const nx = -dy / distance;
  const ny = dx / distance;
  const cx = (from.x + to.x) / 2 + nx * bend;
  const cy = (from.y + to.y) / 2 + ny * bend;
  return `M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`;
}

function usePanZoom() {
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(
    null
  );

  const onPointerDown = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (event.button !== 0) return;
      dragRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        originX: view.x,
        originY: view.y,
      };
      (event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId);
    },
    [view.x, view.y]
  );

  const onPointerMove = useCallback((event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = 960 / Math.max(1, rect.width);
    setView((current) => ({
      ...current,
      x: drag.originX + (event.clientX - drag.startX) * ratio,
      y: drag.originY + (event.clientY - drag.startY) * ratio,
    }));
  }, []);

  const onPointerUp = useCallback((event: React.PointerEvent<SVGSVGElement>) => {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  const zoomIn = useCallback(
    () => setView((current) => ({ ...current, scale: Math.min(3, current.scale * 1.2) })),
    []
  );
  const zoomOut = useCallback(
    () => setView((current) => ({ ...current, scale: Math.max(0.5, current.scale / 1.2) })),
    []
  );
  const reset = useCallback(() => setView({ scale: 1, x: 0, y: 0 }), []);

  return { view, onPointerDown, onPointerMove, onPointerUp, zoomIn, zoomOut, reset };
}

// ─────────────────────────────────────────────────────
// Root
// ─────────────────────────────────────────────────────

export function DiagramView({ owner, repo }: { owner: string; repo: string }) {
  const searchParams = useSearchParams();
  const initialView = searchParams.get("view") === "system" ? "system" : "dependencies";
  const [tab, setTab] = useState<"dependencies" | "system">(initialView);
  const [systemProvenance, setSystemProvenance] = useState<"ai-assisted" | "deterministic">("ai-assisted");

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6">
      <div className="mb-4 flex flex-col gap-3 border-b border-[var(--border)] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-[-0.025em] text-[var(--text)]">Diagram</h1>
            <ProvenanceBadge
              kind={tab === "system" ? systemProvenance : DIAGRAM_SURFACES.dependencies}
              compact
            />
          </div>
          <p className="mt-1 text-xs text-[var(--text-subtle)]">
            {tab === "dependencies"
              ? "Module import relationships, drawn from the index."
              : "A high-level system design with verified and inferred connections."}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] p-1">
          <button
            type="button"
            onClick={() => setTab("dependencies")}
            className={`flex items-center gap-1.5 rounded-[4px] px-2.5 py-1.5 text-xs transition-colors ${
              tab === "dependencies" ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            Dependencies
          </button>
          <button
            type="button"
            onClick={() => setTab("system")}
            className={`flex items-center gap-1.5 rounded-[4px] px-2.5 py-1.5 text-xs transition-colors ${
              tab === "system" ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            System design
          </button>
        </div>
      </div>

      {tab === "dependencies" ? (
        <DependenciesPanel owner={owner} repo={repo} />
      ) : (
        <SystemDesignPanel owner={owner} repo={repo} onProvenanceChange={setSystemProvenance} />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────
// Dependencies
// ─────────────────────────────────────────────────────

function DependenciesPanel({ owner, repo }: { owner: string; repo: string }) {
  const [data, setData] = useState<GraphResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [minWeight, setMinWeight] = useState(1);
  const [hideIsolated, setHideIsolated] = useState(true);
  const [showSecondary, setShowSecondary] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [layoutMode, setLayoutMode] = useState<"layered" | "force">("layered");
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<"graph" | "list">("graph");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [showSharedEdges, setShowSharedEdges] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const { view, onPointerDown, onPointerMove, onPointerUp, zoomIn, zoomOut, reset } = usePanZoom();

  useEffect(() => {
    let ignore = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(
          `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/graph`,
          { headers: githubByokHeaders() }
        );
        const payload = (await response.json()) as GraphResponse;
        if (ignore) return;
        if (!response.ok) {
          const code = payload.error?.code ?? "INDEX_FAILED";
          setError(friendlyErrorMessage(code, {}));
          return;
        }
        setData(payload);
      } catch {
        if (!ignore) {
          setError("The dependency graph could not be loaded. Try again in a moment.");
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    }

    void load();
    return () => {
      ignore = true;
    };
  }, [owner, repo, reloadNonce]);

  const nodes = useMemo(() => data?.graph.nodes ?? [], [data]);
  const edges = useMemo(() => data?.graph.edges ?? [], [data]);
  const maxWeight = useMemo(
    () => edges.reduce((max, edge) => Math.max(max, edge.weight), 1),
    [edges]
  );

  const peripheralCount = useMemo(
    () => nodes.filter((node) => isSecondaryModule(node.id)).length,
    [nodes]
  );

  const topDegreeId = useMemo(() => {
    const degree = new Map<string, number>();
    for (const edge of edges) {
      degree.set(edge.source, (degree.get(edge.source) ?? 0) + edge.weight);
      degree.set(edge.target, (degree.get(edge.target) ?? 0) + edge.weight);
    }
    return [...degree.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  }, [edges]);

  const otherNode = nodes.find((node) => node.id === "(other)");
  const otherKept = Boolean(
    otherNode &&
      (selectedId === "(other)" || query.trim() === "(other)" || topDegreeId === "(other)")
  );
  const hideOther = Boolean(otherNode) && !otherKept;

  const baseNodes = useMemo(() => {
    const filtered = showSecondary ? nodes : nodes.filter((node) => !isSecondaryModule(node.id));
    return hideOther ? filtered.filter((node) => node.id !== "(other)") : filtered;
  }, [nodes, showSecondary, hideOther]);
  const baseNodeIds = useMemo(() => new Set(baseNodes.map((node) => node.id)), [baseNodes]);

  const baseEdges = useMemo(
    () =>
      edges.filter(
        (edge) =>
          edge.weight >= minWeight &&
          baseNodeIds.has(edge.source) &&
          baseNodeIds.has(edge.target)
      ),
    [edges, minWeight, baseNodeIds]
  );

  const declutterActive = !showAll && baseNodes.length > DECLUTTER_NODE_LIMIT;

  /**
   * The default view keeps the largest, most connected modules and the heaviest
   * edges. Every kept module is guaranteed at least one edge, so the graph never
   * shows a lone circle with no visible relationship to the rest.
   */
  const scoped = useMemo(() => {
    if (!declutterActive) return { nodes: baseNodes, edges: baseEdges };

    const degree = new Map<string, number>();
    for (const node of baseNodes) degree.set(node.id, 0);
    for (const edge of baseEdges) {
      degree.set(edge.source, (degree.get(edge.source) ?? 0) + edge.weight);
      degree.set(edge.target, (degree.get(edge.target) ?? 0) + edge.weight);
    }

    const chosenNodes = [...baseNodes]
      .sort((a, b) => {
        const scoreA = a.fileCount + (degree.get(a.id) ?? 0);
        const scoreB = b.fileCount + (degree.get(b.id) ?? 0);
        return scoreB - scoreA || a.id.localeCompare(b.id);
      })
      .slice(0, DECLUTTER_NODE_LIMIT);
    const chosenIds = new Set(chosenNodes.map((node) => node.id));

    const rankedEdges = baseEdges
      .filter((edge) => chosenIds.has(edge.source) && chosenIds.has(edge.target))
      .sort(
        (a, b) =>
          b.weight - a.weight ||
          a.source.localeCompare(b.source) ||
          a.target.localeCompare(b.target)
      );
    const chosenEdges = rankedEdges.slice(0, DECLUTTER_EDGE_LIMIT);
    const covered = new Set<string>();
    for (const edge of chosenEdges) {
      covered.add(edge.source);
      covered.add(edge.target);
    }
    for (const node of chosenNodes) {
      if (covered.has(node.id)) continue;
      const best = rankedEdges.find(
        (edge) => edge.source === node.id || edge.target === node.id
      );
      if (!best) continue;
      chosenEdges.push(best);
      covered.add(best.source);
      covered.add(best.target);
    }

    return { nodes: chosenNodes, edges: chosenEdges };
  }, [baseNodes, baseEdges, declutterActive]);

  const connectedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const edge of scoped.edges) {
      ids.add(edge.source);
      ids.add(edge.target);
    }
    return ids;
  }, [scoped.edges]);

  const visibleNodes = useMemo(
    () => (hideIsolated ? scoped.nodes.filter((node) => connectedIds.has(node.id)) : scoped.nodes),
    [scoped.nodes, hideIsolated, connectedIds]
  );
  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () =>
      scoped.edges.filter(
        (edge) => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target)
      ),
    [scoped.edges, visibleNodeIds]
  );

  // A module imported by most other visible modules would otherwise paint the
  // diagram into a starburst. Hide its incoming edges by default and expose a
  // single toggle; the node itself stays visible with a badge.
  const sharedSinks = useMemo(
    () => findSharedSinks(visibleNodes.map((node) => node.id), visibleEdges),
    [visibleNodes, visibleEdges]
  );
  const primarySink = useMemo(() => primarySharedSink(sharedSinks), [sharedSinks]);
  const displayEdges = useMemo(
    () =>
      showSharedEdges
        ? visibleEdges
        : visibleEdges.filter((edge) => !sharedSinks.has(edge.target)),
    [visibleEdges, sharedSinks, showSharedEdges]
  );

  const labelPrefix = useMemo(
    () => commonDirectoryPrefix(visibleNodes.map((node) => node.id)),
    [visibleNodes]
  );
  const labelByNode = useMemo(
    () => disambiguateModuleLabels(visibleNodes.map((node) => node.id), labelPrefix),
    [visibleNodes, labelPrefix]
  );

  const layout = useMemo(() => {
    if (layoutMode === "force") {
      const result = computeDependencyLayout(visibleNodes, displayEdges, {
        width: 960,
        height: 560,
      });
      return {
        positions: result.positions,
        radii: result.radii,
        width: result.width,
        height: result.height,
        routedEdges: null as Map<string, string> | null,
        labels: [] as ModuleLabelBox[],
      };
    }
    const labelInput = [...labelByNode.entries()].reduce<Record<string, string>>((acc, [id, label]) => {
      acc[id] = label;
      return acc;
    }, {});
    const result = computeModuleLayeredLayout(visibleNodes, displayEdges, { labels: labelInput });
    return {
      positions: result.positions,
      radii: result.radii,
      width: result.width,
      height: result.height,
      routedEdges: new Map(
        result.edges.map((edge) => [`${edge.source}->${edge.target}`, edge.path])
      ),
      labels: result.labels,
    };
  }, [visibleNodes, displayEdges, layoutMode, labelByNode]);

  const nodeLabels = useMemo(
    () =>
      layout.labels.length > 0
        ? layout.labels
        : layoutModuleLabels(
            visibleNodes.flatMap((node) => {
              const position = layout.positions.get(node.id);
              if (!position) return [];
              return [
                {
                  id: node.id,
                  x: position.x,
                  y: position.y,
                  radius: layout.radii.get(node.id) ?? 10,
                  label: labelByNode.get(node.id) ?? node.id,
                },
              ];
            })
          ),
    [layout.labels, visibleNodes, layout.positions, layout.radii, labelByNode]
  );

  const viewport = useMemo(
    () =>
      computeDependencyViewport(
        visibleNodes.flatMap((node) => {
          const position = layout.positions.get(node.id);
          const radius = layout.radii.get(node.id);
          if (!position || radius === undefined) return [];
          return [{ x: position.x, y: position.y, radius }];
        }),
        nodeLabels,
        16
      ),
    [visibleNodes, layout.positions, layout.radii, nodeLabels]
  );

  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

  const adjacency = useMemo(() => {
    const map = new Map<string, { nodes: Set<string>; edges: DependencyEdge[] }>();
    for (const node of nodes) map.set(node.id, { nodes: new Set(), edges: [] });
    for (const edge of displayEdges) {
      map.get(edge.source)?.nodes.add(edge.target);
      map.get(edge.target)?.nodes.add(edge.source);
      map.get(edge.source)?.edges.push(edge);
      if (edge.source !== edge.target) map.get(edge.target)?.edges.push(edge);
    }
    return map;
  }, [nodes, displayEdges]);

  const activeId = hoveredId ?? selectedId;
  const activeNeighbors = activeId ? adjacency.get(activeId)?.nodes ?? new Set<string>() : null;

  const trimmedQuery = query.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!trimmedQuery) return null;
    return new Set(
      nodes
        .filter((node) => node.id.toLowerCase().includes(trimmedQuery))
        .map((node) => node.id)
    );
  }, [nodes, trimmedQuery]);

  const selected = selectedId ? nodeById.get(selectedId) ?? null : null;

  const nodeOpacity = (id: string): number => {
    if (searchMatches && !searchMatches.has(id)) return 0.12;
    if (activeId && id !== activeId && !activeNeighbors?.has(id)) return 0.14;
    return 1;
  };

  const canShowGraph = (data?.graph.edgeCount ?? 0) >= (data?.graph.minEdges ?? 5) && edges.length > 0;

  if (loading) {
    return (
      <PanelState
        icon={<Loader2 className="h-5 w-5 animate-spin text-[var(--primary)]" />}
        title="Building the dependency view…"
        detail="Reading module import relationships from the index."
      />
    );
  }

  if (error) {
    return (
      <PanelState
        icon={<AlertTriangle className="h-5 w-5 text-[var(--warning)]" />}
        title="Dependency graph unavailable"
        detail={error}
        action={
          <button type="button" onClick={() => setReloadNonce((value) => value + 1)} className="btn-secondary-pill px-3 py-1.5 text-xs">
            Try again
          </button>
        }
      />
    );
  }

  if (!data) return null;

  if (!canShowGraph) {
    return <EmptyDependencies data={data} owner={owner} repo={repo} />;
  }

  return (
    <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="panel flex min-h-[520px] flex-col overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-[var(--border)] px-4 py-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-[var(--text-subtle)]">
            <span>
              <span className="text-[var(--text)]">{formatCount(nodes.length)}</span> modules
            </span>
            <span className="text-[var(--border)]">|</span>
            <span>
              <span className="text-[var(--text)]">{formatCount(edges.length)}</span> import edges
            </span>
            <span className="text-[var(--border)]">|</span>
            <span>{data.graph.depth > 0 ? `depth ${data.graph.depth}` : "workspace"}</span>
            {(declutterActive || hideOther || hideIsolated || minWeight > 1 || sharedSinks.size > 0 || (!showSecondary && peripheralCount > 0)) ? (
              <>
                <span className="text-[var(--border)]">|</span>
                <span>
                  Showing <span className="text-[var(--text)]">{formatCount(visibleNodes.length)}</span> of{" "}
                  {formatCount(nodes.length)} modules,{" "}
                  <span className="text-[var(--text)]">{formatCount(displayEdges.length)}</span> of{" "}
                  {formatCount(edges.length)} edges
                </span>
              </>
            ) : null}
            {hideOther && (
              <>
                <span className="text-[var(--border)]">|</span>
                <span>
                  (other) hidden — not selected and not the top-degree module
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Find a module"
                className="w-40 rounded-[4px] border border-[var(--border)] bg-[var(--bg-input)] py-1.5 pl-8 pr-3 text-[11px] text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)]"
              />
            </div>

            <div className="flex items-center gap-1 rounded-[4px] border border-[var(--border)] bg-[var(--bg-input)] p-1">
              <button
                type="button"
                onClick={() => setViewMode("graph")}
                className={`rounded-[4px] px-2.5 py-1 text-[10px] ${
                  viewMode === "graph" ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)]"
                }`}
              >
                Graph
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`rounded-[4px] px-2.5 py-1 text-[10px] ${
                  viewMode === "list" ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)]"
                }`}
              >
                List
              </button>
            </div>

            {viewMode === "graph" && (
              <div className="flex items-center gap-1">
                <IconButton label="Zoom out" onClick={zoomOut}>
                  <Minus className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton label="Zoom in" onClick={zoomIn}>
                  <Plus className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton label="Fit graph" onClick={reset}>
                  <Maximize2 className="h-3.5 w-3.5" />
                </IconButton>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 border-b border-[var(--border)] px-4 py-2 text-[11px] text-[var(--text-muted)]">
          <label className="flex items-center gap-2">
            <span className="whitespace-nowrap">Min weight</span>
            <input
              type="range"
              min={1}
              max={Math.max(1, maxWeight)}
              value={Math.min(minWeight, Math.max(1, maxWeight))}
              onChange={(event) => setMinWeight(Number(event.target.value))}
              className="w-24 accent-[var(--primary)]"
            />
            <span className="w-5 font-mono text-[10px] text-[var(--text)]">{minWeight}</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={hideIsolated}
              onChange={(event) => setHideIsolated(event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--primary)]"
            />
            <span>Hide isolated modules</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={showSecondary}
              onChange={(event) => setShowSecondary(event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--primary)]"
            />
            <span>Show peripheral packages ({formatCount(peripheralCount)})</span>
          </label>
          {primarySink ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-input)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-subtle)]"
                title={[...sharedSinks.values()]
                  .map((sink) => `${sink.id}: ${sink.importedBy} importers`)
                  .join(", ")}
              >
                {primarySink.id} · imported by {formatCount(primarySink.importedBy)} modules
                {sharedSinks.size > 1 ? ` +${sharedSinks.size - 1}` : ""}
              </span>
              <button
                type="button"
                aria-pressed={showSharedEdges}
                onClick={() => setShowSharedEdges((value) => !value)}
                className={`rounded-[4px] border px-2 py-0.5 text-[10px] transition-colors ${
                  showSharedEdges
                    ? "border-[var(--primary)]/35 bg-[var(--primary-soft)] text-[var(--primary-hover)]"
                    : "border-[var(--border)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {showSharedEdges ? "Hide edges to shared" : "Show edges to shared"}
              </button>
            </div>
          ) : null}
          {baseNodes.length > DECLUTTER_NODE_LIMIT ? (
            <button
              type="button"
              onClick={() => setShowAll((value) => !value)}
              className={`rounded-[4px] border px-2 py-0.5 text-[10px] transition-colors ${
                showAll
                  ? "border-[var(--primary)]/35 bg-[var(--primary-soft)] text-[var(--primary-hover)]"
                  : "border-[var(--border)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              {showAll ? `Show top ${DECLUTTER_NODE_LIMIT}` : "Show all"}
            </button>
          ) : null}
          <div className="flex items-center gap-1 rounded-[4px] border border-[var(--border)] bg-[var(--bg-input)] p-1">
            <button
              type="button"
              onClick={() => setLayoutMode("layered")}
              className={`rounded-[4px] px-2 py-0.5 text-[10px] ${
                layoutMode === "layered" ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)]"
              }`}
            >
              Layered
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode("force")}
              className={`rounded-[4px] px-2 py-0.5 text-[10px] ${
                layoutMode === "force" ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)]"
              }`}
            >
              Force
            </button>
          </div>
          {activeId && (
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setHoveredId(null);
              }}
              className="flex items-center gap-1 rounded-[4px] border border-[var(--primary)]/35 bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--primary-hover)]"
            >
              Focused: {activeId}
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {viewMode === "graph" ? (
          <div className="min-h-0 flex-1 overflow-auto bg-[var(--bg)]">
            <svg
              viewBox={`${viewport.minX} ${viewport.minY} ${viewport.width} ${viewport.height}`}
              className="h-[520px] w-full min-w-[720px] cursor-grab touch-none active:cursor-grabbing"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
              role="img"
              aria-label="Module dependency graph"
            >
              <defs>
                <pattern id="dep-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(243,240,232,0.07)" strokeWidth="1" />
                </pattern>
                <marker
                  id="dep-arrow"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="3"
                  markerWidth="8"
                  markerHeight="8"
                  markerUnits="userSpaceOnUse"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 8 3 L 0 6 z" fill="#87837a" />
                </marker>
              </defs>
              <rect
                x={viewport.minX}
                y={viewport.minY}
                width={viewport.width}
                height={viewport.height}
                fill="url(#dep-grid)"
              />

              <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
                {displayEdges.map((edge, index) => {
                  const from = layout.positions.get(edge.source);
                  const to = layout.positions.get(edge.target);
                  if (!from || !to) return null;
                  const focused =
                    !activeId || edge.source === activeId || edge.target === activeId;
                  const baseWidth = Math.min(4, 1 + Math.log2(edge.weight + 1) * 0.85);
                  const routed =
                    layout.routedEdges?.get(`${edge.source}->${edge.target}`) ??
                    curvePath(from, to, index);
                  return (
                    <path
                      key={`${edge.source}->${edge.target}`}
                      d={routed}
                      fill="none"
                      stroke={activeId ? (focused ? "var(--primary)" : "#33322d") : "#4a4841"}
                      strokeWidth={focused ? baseWidth : Math.max(0.5, baseWidth * 0.65)}
                      strokeOpacity={activeId ? (focused ? 0.82 : 0.1) : 0.55}
                      markerEnd={focused ? "url(#dep-arrow)" : undefined}
                    />
                  );
                })}

                {visibleNodes.map((node) => {
                  const position = layout.positions.get(node.id);
                  if (!position) return null;
                  const radius = layout.radii.get(node.id) ?? 10;
                  const color = languageColor(node.dominantLanguage);
                  const opacity = nodeOpacity(node.id);
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${position.x} ${position.y})`}
                      opacity={opacity}
                      onMouseEnter={() => setHoveredId(node.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() => setSelectedId((current) => (current === node.id ? null : node.id))}
                      className="cursor-pointer"
                    >
                      <title>
                        {`${labelByNode.get(node.id) ?? node.id} — ${node.id} — ${formatCount(node.fileCount)} files, ${formatCount(node.inWeight)} imports in, ${formatCount(node.outWeight)} imports out`}
                      </title>
                      <circle
                        r={radius + (selectedId === node.id ? 4 : 0)}
                        fill="var(--bg-card)"
                        fillOpacity={1}
                        stroke={selectedId === node.id ? "var(--primary)" : "var(--border-strong)"}
                        strokeWidth={selectedId === node.id ? 2 : 1.2}
                      />
                      <circle
                        cx={radius * 0.45}
                        cy={-radius * 0.45}
                        r={Math.max(2.5, radius * 0.22)}
                        fill={color}
                        stroke="var(--bg-card)"
                        strokeWidth={1}
                      />
                      {sharedSinks.has(node.id) && !showSharedEdges ? (
                        <text
                          y={radius + 13}
                          textAnchor="middle"
                          fontSize={8}
                          fill="var(--text-subtle)"
                          className="select-none"
                        >
                          imported by {sharedSinks.get(node.id)!.importedBy} modules
                        </text>
                      ) : null}
                    </g>
                  );
                })}

                <g className="pointer-events-none">
                  {nodeLabels.map((label) => (
                    <g key={label.id} opacity={nodeOpacity(label.id)}>
                      <rect
                        x={label.x}
                        y={label.y}
                        width={label.width}
                        height={MODULE_LABEL_HEIGHT}
                        rx={3}
                        fill="var(--bg-elevated)"
                        fillOpacity={1}
                        stroke="var(--border)"
                        strokeWidth={0.6}
                      />
                      <text
                        x={label.textX}
                        y={label.textY}
                        fontSize={MODULE_LABEL_FONT_SIZE}
                        fill="var(--text-muted)"
                        className="select-none"
                      >
                        {label.text}
                      </text>
                    </g>
                  ))}
                </g>
              </g>
            </svg>
          </div>
        ) : (
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 bg-[var(--bg-elevated)] font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
                <tr>
                  <th className="px-4 py-2">From</th>
                  <th className="px-4 py-2">To</th>
                  <th className="px-4 py-2 text-right">Weight</th>
                  <th className="px-4 py-2">Sample import</th>
                </tr>
              </thead>
              <tbody>
                {[...displayEdges]
                  .sort((a, b) => b.weight - a.weight || a.source.localeCompare(b.source) || a.target.localeCompare(b.target))
                  .map((edge) => (
                    <tr
                      key={`${edge.source}->${edge.target}`}
                      className="border-t border-[var(--border)] hover:bg-[var(--bg-hover)]"
                      onClick={() => setSelectedId(edge.source)}
                    >
                      <td className="max-w-[200px] truncate px-4 py-1.5 font-mono text-[var(--text-muted)]">
                        {edge.source}
                      </td>
                      <td className="max-w-[200px] truncate px-4 py-1.5 font-mono text-[var(--text-muted)]">
                        {edge.target}
                      </td>
                      <td className="px-4 py-1.5 text-right font-mono text-[var(--text)]">{edge.weight}</td>
                      <td className="max-w-[280px] truncate px-4 py-1.5 font-mono text-[10px] text-[var(--text-subtle)]">
                        {edge.samples[0] ? `${edge.samples[0].from} → ${edge.samples[0].to}` : "—"}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-2 text-[10px] text-[var(--text-subtle)]">
          <div className="flex flex-wrap items-center gap-3">
            <LegendDot color="var(--primary)" label="import edge" />
            <LegendDot color="var(--text)" label="selected module" />
            <span className="font-mono">width = distinct import pairs</span>
          </div>
          <span>
            {formatCount(data.graph.unresolvedCount)} unresolved import
            {data.graph.unresolvedCount === 1 ? "" : "s"} not shown
          </span>
        </div>
      </section>

      <ModulePanel
        owner={owner}
        repo={repo}
        node={selected}
        nodes={visibleNodes}
        edges={displayEdges}
        onClose={() => setSelectedId(null)}
      />
    </div>
  );
}

function EmptyDependencies({
  data,
  owner,
  repo,
}: {
  data: GraphResponse;
  owner: string;
  repo: string;
}) {
  const nodes = [...data.graph.nodes].sort((a, b) => b.fileCount - a.fileCount).slice(0, 14);
  const maxFiles = Math.max(1, ...nodes.map((node) => node.fileCount));

  return (
    <div className="panel p-5">
      <div className="mx-auto max-w-xl text-center">
        <Network className="mx-auto h-7 w-7 text-[var(--primary)]/70" />
        <h2 className="mt-2 text-sm font-semibold text-[var(--text)]">No import edges were resolved</h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
          This repository has fewer than {data.graph.minEdges} resolved module imports, which is too few to
          draw a useful dependency map. Module sizes are shown below instead.
        </p>
      </div>

      <div className="mx-auto mt-6 max-w-2xl space-y-2">
        {nodes.map((node) => (
          <div key={node.id} className="flex items-center gap-3">
            <span className="w-48 truncate font-mono text-[11px] text-[var(--text-muted)]" title={node.id}>
              {node.id}
            </span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-input)]">
              <div
                className="h-full rounded-full bg-[var(--primary)]/70"
                style={{ width: `${Math.max(3, (node.fileCount / maxFiles) * 100)}%` }}
              />
            </div>
            <span className="w-12 text-right font-mono text-[10px] text-[var(--text-subtle)]">
              {node.fileCount}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Link
          href={repoPath(owner, repo, "files")}
          className="btn-secondary-pill px-3 py-1.5 text-xs"
        >
          Browse files
        </Link>
        <Link href={repoPath(owner, repo, "digest")} className="btn-secondary-pill px-3 py-1.5 text-xs">
          Open digest
        </Link>
      </div>
    </div>
  );
}

function ModulePanel({
  owner,
  repo,
  node,
  nodes,
  edges,
  onClose,
}: {
  owner: string;
  repo: string;
  node: DependencyNode | null;
  nodes: DependencyNode[];
  edges: DependencyEdge[];
  onClose: () => void;
}) {
  const languages = useMemo(() => {
    if (!node) return [];
    if (node.languages.length > 0) return node.languages;
    return node.dominantLanguage ? [{ name: node.dominantLanguage, files: node.fileCount }] : [];
  }, [node]);

  const outgoing = useMemo(
    () => (node ? edges.filter((edge) => edge.source === node.id).sort((a, b) => b.weight - a.weight) : []),
    [edges, node]
  );
  const incoming = useMemo(
    () => (node ? edges.filter((edge) => edge.target === node.id).sort((a, b) => b.weight - a.weight) : []),
    [edges, node]
  );

  const maxFiles = Math.max(1, ...languages.map((language) => language.files));
  const digestPrefix = node && !["(root)", "(other)"].includes(node.id) ? node.id : "";
  const question = node
    ? `How does ${node.id} fit into this repository? What does it depend on and who depends on it?`
    : "";

  return (
    <aside className="panel flex min-h-[320px] flex-col overflow-hidden">
      {!node ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <ArrowLeftRight className="h-5 w-5 text-[var(--text-subtle)]" />
          <p className="text-xs text-[var(--text-muted)]">Select a module to see its imports.</p>
          <p className="font-mono text-[10px] text-[var(--text-subtle)]">
            {formatCount(nodes.length)} modules in view
          </p>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
            <div className="min-w-0">
              <h2 className="truncate font-mono text-xs font-semibold text-[var(--text)]" title={node.id}>
                {node.id}
              </h2>
              <p className="mt-0.5 text-[10px] text-[var(--text-subtle)]">
                {formatCount(node.fileCount)} files · {formatCount(node.lines)} lines
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
              aria-label="Close module details"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
            {languages.length > 0 && (
              <div>
                <h3 className="mb-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
                  Languages
                </h3>
                <div className="space-y-1">
                  {languages.map((language) => (
                    <div key={language.name} className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: languageColor(language.name) }}
                      />
                      <span className="w-24 truncate text-[11px] text-[var(--text-muted)]">
                        {language.name}
                      </span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-input)]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(4, (language.files / maxFiles) * 100)}%`,
                            backgroundColor: languageColor(language.name),
                          }}
                        />
                      </div>
                      <span className="w-6 text-right font-mono text-[10px] text-[var(--text-subtle)]">
                        {language.files}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {node.topFiles.length > 0 && (
              <div>
                <h3 className="mb-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
                  Top files
                </h3>
                <ul className="space-y-1">
                  {node.topFiles.map((file) => (
                    <li key={file}>
                      <Link
                        href={`${repoPath(owner, repo, "files")}?path=${encodeURIComponent(file)}`}
                        className="flex items-center gap-1.5 truncate font-mono text-[10px] text-[var(--text-muted)] hover:text-[var(--text)]"
                        title={file}
                      >
                        <FileCode2 className="h-3 w-3 shrink-0 text-[var(--text-subtle)]" />
                        <span className="truncate">{file}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <EdgeList title={`Imports from (${outgoing.length})`} edges={outgoing} direction="out" />
            <EdgeList title={`Imported by (${incoming.length})`} edges={incoming} direction="in" />
          </div>

          <div className="space-y-2 border-t border-[var(--border)] px-4 py-3">
            <Link
              href={`${repoPath(owner, repo, "digest")}${
                digestPrefix ? `?pathPrefix=${encodeURIComponent(digestPrefix)}` : ""
              }`}
              className="btn-secondary-pill flex w-full items-center justify-center gap-1.5 px-3 py-1.5 text-[11px]"
            >
              <FileText className="h-3.5 w-3.5" />
              Digest this area
            </Link>
            <Link
              href={`${repoPath(owner, repo, "chat")}?q=${encodeURIComponent(question)}`}
              className="btn-secondary-pill flex w-full items-center justify-center gap-1.5 px-3 py-1.5 text-[11px]"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Ask about this area
            </Link>
          </div>
        </>
      )}
    </aside>
  );
}

function EdgeList({
  title,
  edges,
  direction,
}: {
  title: string;
  edges: DependencyEdge[];
  direction: "in" | "out";
}) {
  if (edges.length === 0) return null;
  return (
    <div>
      <h3 className="mb-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
        {title}
      </h3>
      <ul className="space-y-1.5">
        {edges.slice(0, 8).map((edge) => {
          const other = direction === "out" ? edge.target : edge.source;
          return (
            <li key={`${edge.source}->${edge.target}`} className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-elevated)] px-2 py-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[10px] text-[var(--text-muted)]" title={other}>
                  {other}
                </span>
                <span className="shrink-0 font-mono text-[9px] text-[var(--text-subtle)]">{edge.weight}</span>
              </div>
              {edge.samples[0] && (
                <p className="mt-0.5 truncate font-mono text-[9px] text-[var(--text-subtle)]" title={`${edge.samples[0].from} → ${edge.samples[0].to}`}>
                  {direction === "out" ? "→" : "←"} {truncate(edge.samples[0].from, 16)} →{" "}
                  {truncate(edge.samples[0].to, 16)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ─────────────────────────────────────────────────────
// System design
// ─────────────────────────────────────────────────────

function SystemDesignPanel({
  owner,
  repo,
  onProvenanceChange,
}: {
  owner: string;
  repo: string;
  onProvenanceChange?: (kind: "ai-assisted" | "deterministic") => void;
}) {
  const [status, setStatus] = useState<"loading" | "empty" | "ready" | "skeleton" | "error">("loading");
  const [payload, setPayload] = useState<SystemResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);
  const [showTooling, setShowTooling] = useState(false);
  const [showIsolated, setShowIsolated] = useState(false);
  const [showSharedEdges, setShowSharedEdges] = useState(false);
  const [showEdgeLabels, setShowEdgeLabels] = useState(false);
  const [viewMode, setViewMode] = useState<"diagram" | "list">("diagram");
  const [copied, setCopied] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const systemScrollRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(1160);
  const initialScrollRef = useRef<string | null>(null);
  const { view, onPointerDown, onPointerMove, onPointerUp, zoomIn, zoomOut, reset } = usePanZoom();

  const endpoint = `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/diagram/system`;

  useEffect(() => {
    let ignore = false;

    async function load() {
      setStatus("loading");
      setMessage(null);
      try {
        const response = await fetch(endpoint, { headers: githubByokHeaders() });
        const data = (await response.json()) as SystemResponse;
        if (ignore) return;
        if (response.status === 404) {
          setStatus("empty");
          return;
        }
        if (data.deterministic && data.diagram) {
          setPayload(data);
          setStatus("skeleton");
          onProvenanceChange?.("deterministic");
          return;
        }
        if (!response.ok || !data.diagram) {
          const code = data.error?.code ?? "DIAGRAM_FAILED";
          setMessage(friendlyErrorMessage(code, {}));
          setStatus("error");
          return;
        }
        setPayload(data);
        setStatus("ready");
        onProvenanceChange?.("ai-assisted");
      } catch {
        if (!ignore) {
          setMessage("The system design could not be loaded. Try again in a moment.");
          setStatus("error");
        }
      }
    }

    void load();
    return () => {
      ignore = true;
    };
  }, [endpoint, reloadNonce, onProvenanceChange]);

  const generate = useCallback(async () => {
    if (generating) return;
    setGenerating(true);
    setMessage(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", ...githubByokHeaders(), ...geminiByokHeaders() },
        body: JSON.stringify({}),
      });
      const data = (await response.json()) as SystemResponse;
      if (!response.ok) {
        const code = data.error?.code ?? "DIAGRAM_FAILED";
        setMessage(
          friendlyErrorMessage(code, {
            resetAt: data.error?.resetAt,
            limit: data.error?.limit,
          })
        );
        setStatus(payload?.deterministic ? "skeleton" : "empty");
        return;
      }
      if (!data.available || !data.diagram) {
        setMessage(
          data.message ??
            "The system design could not be generated this time. Your AI allowance was not used."
        );
        setStatus(payload?.deterministic ? "skeleton" : "empty");
        return;
      }
      setPayload(data);
      setStatus("ready");
      onProvenanceChange?.("ai-assisted");
    } catch {
      setMessage("The system design could not be generated. Please try again.");
      setStatus(payload?.deterministic ? "skeleton" : "empty");
    } finally {
      setGenerating(false);
    }
  }, [endpoint, generating, payload, onProvenanceChange]);

  const diagram = payload?.diagram ?? null;
  const visibleDiagram = useMemo(() => {
    if (!diagram) return diagram;

    let components = diagram.components;
    let edges = diagram.edges;
    let groups = diagram.groups;

    if (!showTooling) {
      const hiddenIds = new Set(
        components.filter((component) => component.kind === "tooling").map((component) => component.id)
      );
      if (hiddenIds.size > 0) {
        components = components.filter((component) => !hiddenIds.has(component.id));
        edges = edges.filter((edge) => !hiddenIds.has(edge.from) && !hiddenIds.has(edge.to));
        groups = groups
          ?.map((group) => ({
            ...group,
            componentIds: group.componentIds.filter((id) => !hiddenIds.has(id)),
          }))
          .filter((group) => group.componentIds.length > 0);
      }
    }

    if (!showIsolated) {
      const connected = new Set<string>();
      for (const edge of edges) {
        connected.add(edge.from);
        connected.add(edge.to);
      }
      const kept = new Set(
        components.filter((component) => connected.has(component.id)).map((component) => component.id)
      );
      components = components.filter((component) => kept.has(component.id));
      edges = edges.filter((edge) => kept.has(edge.from) && kept.has(edge.to));
      groups = groups
        ?.map((group) => ({
          ...group,
          componentIds: group.componentIds.filter((id) => kept.has(id)),
        }))
        .filter((group) => group.componentIds.length > 0);
    }

    const verifiedEdges = edges.filter((edge) => edge.support === "verified").length;
    return {
      ...diagram,
      components,
      edges,
      groups,
      meta: {
        ...diagram.meta,
        verifiedEdges,
        inferredEdges: edges.length - verifiedEdges,
      },
    };
  }, [diagram, showTooling, showIsolated]);

  // Collapse incoming edges to a component that most other components depend on.
  const sharedSinks = useMemo(
    () =>
      visibleDiagram
        ? findSharedSinks(
            visibleDiagram.components.map((component) => component.id),
            visibleDiagram.edges.map((edge) => ({ source: edge.from, target: edge.to }))
          )
        : new Map(),
    [visibleDiagram]
  );
  const primarySink = useMemo(() => primarySharedSink(sharedSinks), [sharedSinks]);
  const displayEdges = useMemo(() => {
    if (!visibleDiagram) return [];
    return showSharedEdges
      ? visibleDiagram.edges
      : visibleDiagram.edges.filter((edge) => !sharedSinks.has(edge.to));
  }, [visibleDiagram, sharedSinks, showSharedEdges]);
  const layoutDiagram = useMemo(
    () => (visibleDiagram ? { ...visibleDiagram, edges: displayEdges } : null),
    [visibleDiagram, displayEdges]
  );
  const layout = useMemo(
    () =>
      layoutDiagram
        ? computeLayeredLayout(layoutDiagram, {
            maxColumns: Math.max(
              1,
              Math.floor((containerWidth - 24) / SYSTEM_MIN_SCALE / (SYSTEM_NODE_WIDTH + 96))
            ),
          })
        : null,
    [layoutDiagram, containerWidth]
  );

  useEffect(() => {
    const element = systemScrollRef.current;
    if (!element) return;
    const update = (): void => setContainerWidth(Math.max(320, element.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [layout, viewMode]);

  const fitScale = useMemo(() => {
    if (!layout) return 1;
    return Math.max(SYSTEM_MIN_SCALE, Math.min(1, (containerWidth - 24) / Math.max(1, layout.width)));
  }, [layout, containerWidth]);

  const needsScroll = Boolean(layout && layout.width * fitScale > containerWidth - 24);

  useEffect(() => {
    const element = systemScrollRef.current;
    if (!element || !layout || !visibleDiagram || !needsScroll) return;
    const key = `${visibleDiagram.title}|${layout.width}|${layout.nodes.length}`;
    if (initialScrollRef.current === key) return;
    initialScrollRef.current = key;

    const inDegree = new Map<string, number>();
    for (const edge of visibleDiagram.edges) {
      inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    }
    const sink = [...layout.nodes].sort(
      (a, b) => (inDegree.get(b.id) ?? 0) - (inDegree.get(a.id) ?? 0) || a.rank - b.rank
    )[0];
    if (!sink) return;
    const target = sink.x * fitScale - element.clientWidth / 2;
    element.scrollLeft = Math.max(0, target);
    element.scrollTop = Math.max(0, sink.y * fitScale - element.clientHeight / 2);
  }, [layout, visibleDiagram, needsScroll, fitScale]);

  const selected = useMemo(
    () => (visibleDiagram && selectedId ? visibleDiagram.components.find((item) => item.id === selectedId) ?? null : null),
    [visibleDiagram, selectedId]
  );

  const copy = useCallback(async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  }, []);

  const exportSvg = useCallback(() => {
    if (!diagram || !layout) return;
    downloadText(buildLayeredSvg(diagram, layout), safeFilename(owner, repo, "system-design.svg"));
  }, [diagram, layout, owner, repo]);

  const exportPng = useCallback(async () => {
    if (!diagram || !layout) return;
    const svg = buildLayeredSvg(diagram, layout);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("image load failed"));
        image.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, image.width * 2);
      canvas.height = Math.max(1, image.height * 2);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.fillStyle = "#0e0e0c";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (png) downloadBlob(png, safeFilename(owner, repo, "system-design@2x.png"));
    } catch {
      setMessage("The PNG export failed in this browser. Try the SVG export instead.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }, [diagram, layout, owner, repo]);

  const exportMermaid = useCallback(() => {
    if (!payload?.mermaid) return;
    downloadText(payload.mermaid, safeFilename(owner, repo, "system-design.mmd"));
  }, [payload, owner, repo]);

  const exportJson = useCallback(() => {
    if (!diagram) return;
    downloadText(JSON.stringify(diagram, null, 2), safeFilename(owner, repo, "system-design.json"));
  }, [diagram, owner, repo]);

  if (status === "loading") {
    return (
      <PanelState
        icon={<Loader2 className="h-5 w-5 animate-spin text-[var(--primary)]" />}
        title="Loading the system design…"
        detail="Checking for a saved design at this commit."
      />
    );
  }

  if (status === "empty" || status === "error") {
    return (
      <div className="panel px-6 py-10">
        <div className="mx-auto max-w-lg text-center">
          <Layers className="mx-auto h-8 w-8 text-[var(--primary)]/70" />
          <h2 className="mt-3 text-sm font-semibold text-[var(--text)]">
            {status === "error" ? "System design unavailable" : "No system design yet"}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
            {message ??
              "Generate a high-level component diagram from this repository's index. Connections backed by real imports are drawn solid; the rest are marked as inferred."}
          </p>
          <button
            type="button"
            onClick={() => void generate()}
            disabled={generating}
            className="btn-cta mt-4 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs disabled:opacity-50"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {generating ? "Generating…" : "Generate system design · uses 1 AI summary"}
          </button>
          {status === "error" && (
            <button
              type="button"
              onClick={() => setReloadNonce((value) => value + 1)}
              className="mt-2 block w-full text-center font-mono text-[10px] text-[var(--text-subtle)] hover:text-[var(--text)]"
            >
              Reload
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!diagram || !visibleDiagram || !layout) return null;

  const mermaid = payload?.mermaid ?? "";

  return (
    <>
    {status === "skeleton" && (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-[var(--text)]">
          <span className="rounded-[3px] border border-[var(--border)] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
            Deterministic
          </span>
          <span>AI summary unavailable, showing file structure only</span>
        </div>
        <button
          type="button"
          onClick={() => void generate()}
          disabled={generating}
          className="btn-cta px-3 py-1.5 text-[11px] disabled:opacity-50"
        >
          {generating ? "Generating…" : "Retry · uses 1 AI summary"}
        </button>
      </div>
    )}
    <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="panel flex min-h-[520px] flex-col overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-[var(--border)] px-4 py-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[var(--text)]">{visibleDiagram.title}</h2>
            <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
              {visibleDiagram.summary}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <label className="mr-1 flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
              <input
                type="checkbox"
                checked={showTooling}
                onChange={(event) => setShowTooling(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              Show tooling
            </label>
            <label className="mr-1 flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
              <input
                type="checkbox"
                checked={showIsolated}
                onChange={(event) => setShowIsolated(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              Show isolated
            </label>
            <label className="mr-1 flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
              <input
                type="checkbox"
                checked={showEdgeLabels}
                onChange={(event) => setShowEdgeLabels(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              Edge labels
            </label>
            <div className="mr-1 flex items-center gap-1 rounded-[4px] border border-[var(--border)] bg-[var(--bg-input)] p-1">
              <button
                type="button"
                onClick={() => setViewMode("diagram")}
                className={`rounded-[4px] px-2.5 py-1 text-[10px] ${
                  viewMode === "diagram" ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)]"
                }`}
              >
                Diagram
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`rounded-[4px] px-2.5 py-1 text-[10px] ${
                  viewMode === "list" ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)]"
                }`}
              >
                List
              </button>
            </div>
            {viewMode === "diagram" && (
              <>
                <IconButton label="Zoom out" onClick={zoomOut}>
                  <Minus className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton label="Zoom in" onClick={zoomIn}>
                  <Plus className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton label="Fit diagram" onClick={reset}>
                  <Maximize2 className="h-3.5 w-3.5" />
                </IconButton>
              </>
            )}
            <IconButton label="Download SVG" onClick={exportSvg}>
              <Download className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton label="Download PNG at 2x" onClick={() => void exportPng()}>
              <ArrowDownToLine className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton label="Copy Mermaid" onClick={() => void copy(mermaid, "mermaid")}>
              {copied === "mermaid" ? <Check className="h-3.5 w-3.5 text-[var(--success)]" /> : <Code2 className="h-3.5 w-3.5" />}
            </IconButton>
            <IconButton label="Download Mermaid" onClick={exportMermaid}>
              <FileText className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton label="Download JSON" onClick={exportJson}>
              <FileCode2 className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-4 py-2 text-[10px] text-[var(--text-subtle)]">
          <LegendLine solid label={`${displayEdges.filter((edge) => edge.support === "verified").length} verified`} />
          <LegendLine solid={false} label={`${displayEdges.filter((edge) => edge.support === "inferred").length} inferred`} />
          <span className="font-mono">
            {displayEdges.filter((edge) => edge.support === "verified").length} of {displayEdges.length} shown
            connections backed by imports
          </span>
          {primarySink ? (
            <>
              <span
                className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-input)] px-2 py-0.5 font-mono text-[9px] text-[var(--text-subtle)]"
                title={[...sharedSinks.values()]
                  .map((sink) => `${sink.id}: ${sink.importedBy} importers`)
                  .join(", ")}
              >
                {primarySink.id} · imported by {formatCount(primarySink.importedBy)} modules
                {sharedSinks.size > 1 ? ` +${sharedSinks.size - 1}` : ""}
              </span>
              <button
                type="button"
                aria-pressed={showSharedEdges}
                onClick={() => setShowSharedEdges((value) => !value)}
                className={`rounded-[4px] border px-2 py-0.5 text-[9px] transition-colors ${
                  showSharedEdges
                    ? "border-[var(--primary)]/35 bg-[var(--primary-soft)] text-[var(--primary-hover)]"
                    : "border-[var(--border)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {showSharedEdges ? "Hide edges to shared" : "Show edges to shared"}
              </button>
            </>
          ) : null}
          {visibleDiagram.meta.lightMode && (
            <span className="rounded-[4px] border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-2 py-0.5 font-mono text-[9px] text-[var(--warning)]">
              Light mode · all connections inferred
            </span>
          )}
        </div>

        {viewMode === "diagram" ? (
          <div ref={systemScrollRef} className="min-h-0 flex-1 overflow-auto bg-[var(--bg)]">
            <svg
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              width={Math.ceil(layout.width * fitScale)}
              height={Math.ceil(layout.height * fitScale)}
              className="cursor-grab touch-none active:cursor-grabbing"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
              role="img"
              aria-label="System design diagram"
            >
              <defs>
                <pattern id="sys-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(243,240,232,0.07)" strokeWidth="1" />
                </pattern>
                <marker
                  id="sys-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#87837a" />
                </marker>
              </defs>
              <rect width={layout.width} height={layout.height} fill="url(#sys-grid)" />
              <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
                {layout.groups.map((group) => (
                  <g key={group.name}>
                    <rect
                      x={group.x}
                      y={group.y}
                      width={group.width}
                      height={group.height}
                      rx={10}
                      fill="none"
                      stroke="#2a2a26"
                      strokeDasharray="4 4"
                    />
                    <text x={group.x + 10} y={group.y + 18} fontSize={10} fill="#87837a">
                      {group.name}
                    </text>
                  </g>
                ))}

                {layout.edges.map((edge) => {
                  const isActive =
                    !selectedId || edge.from === selectedId || edge.to === selectedId;
                  return (
                    <path
                      key={`${edge.from}->${edge.to}`}
                      d={edge.path}
                      fill="none"
                      stroke={edge.support === "verified" ? "#ff6a3d" : "#87837a"}
                      strokeWidth={1.4}
                      strokeOpacity={isActive ? 0.85 : 0.18}
                      strokeDasharray={edge.support === "inferred" ? "5 4" : undefined}
                      markerEnd="url(#sys-arrow)"
                      onMouseEnter={() => setHoveredEdge(`${edge.from}->${edge.to}`)}
                      onMouseLeave={() => setHoveredEdge(null)}
                    />
                  );
                })}
                {layout.edges.map((edge) => {
                  if (!edge.label || !edge.labelVisible) return null;
                  const alwaysShow = showEdgeLabels || layout.edges.length <= 12;
                  if (!alwaysShow && `${edge.from}->${edge.to}` !== hoveredEdge) return null;
                  return (
                    <g key={`label-${edge.from}->${edge.to}`} className="pointer-events-none">
                      <rect
                        x={edge.labelX - (edge.label.length * 3 + 5)}
                        y={edge.labelY - 11}
                        width={edge.label.length * 6 + 10}
                        height={15}
                        rx={3}
                        fill="var(--bg)"
                        fillOpacity={0.9}
                      />
                      <text
                        x={edge.labelX}
                        y={edge.labelY}
                        fontSize={10}
                        fill="#f3f0e8"
                        textAnchor="middle"
                      >
                        {edge.label}
                      </text>
                    </g>
                  );
                })}

                {layout.nodes.map((node) => {
                  const component = visibleDiagram.components.find((item) => item.id === node.id);
                  const fill = KIND_FILL[node.kind] ?? KIND_FILL.other;
                  const isSelected = selectedId === node.id;
                  const isActive = !selectedId || isSelected || layout.edges.some(
                    (edge) =>
                      (edge.from === selectedId && edge.to === node.id) ||
                      (edge.to === selectedId && edge.from === node.id)
                  );
                  return (
                    <g
                      key={node.id}
                      opacity={isActive ? 1 : 0.25}
                      onClick={() => setSelectedId((current) => (current === node.id ? null : node.id))}
                      className="cursor-pointer"
                    >
                      <title>{`${node.name} (${node.kind}) — ${node.id}${component?.paths?.length ? ` · ${component.paths.join(", ")}` : ""}${component?.role ? ` — ${component.role}` : ""}`}</title>
                      <rect
                        x={node.x}
                        y={node.y}
                        width={node.width}
                        height={node.height}
                        rx={9}
                        fill="#151922"
                        stroke={isSelected ? "#e7e9ee" : fill}
                        strokeWidth={isSelected ? 2.4 : 1.5}
                      />
                      <text x={node.x + 12} y={node.y + 24} fontSize={12} fontWeight={600} fill="#e7e9ee">
                        {fitCardLabel(node.name, node.width, fitScale, 12)}
                      </text>
                      <text
                        x={node.x + 12}
                        y={node.y + 41}
                        fontSize={8}
                        letterSpacing={1}
                        fill={fill}
                      >
                        {node.kind.toUpperCase()}
                      </text>
                      {wrapRoleLines(
                        componentRoleLine(component?.role, component?.fileCount, component?.paths),
                        28,
                        2
                      ).map((line, index) => (
                        <text
                          key={index}
                          x={node.x + 12}
                          y={node.y + 60 + index * 16}
                          fontSize={10}
                          fill="#aaa69b"
                        >
                          {line}
                        </text>
                      ))}
                      {sharedSinks.has(node.id) && !showSharedEdges ? (
                        <text
                          x={node.x + 12}
                          y={node.y + node.height - 9}
                          fontSize={9}
                          fill="#87837a"
                        >
                          imported by {sharedSinks.get(node.id)!.importedBy} modules
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>
            </svg>
          </div>
        ) : (
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 bg-[var(--bg-elevated)] font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
                <tr>
                  <th className="px-4 py-2">From</th>
                  <th className="px-4 py-2">To</th>
                  <th className="px-4 py-2">Label</th>
                  <th className="px-4 py-2">Support</th>
                </tr>
              </thead>
              <tbody>
                {displayEdges.map((edge) => {
                  const from = visibleDiagram.components.find((item) => item.id === edge.from);
                  const to = visibleDiagram.components.find((item) => item.id === edge.to);
                  return (
                    <tr
                      key={`${edge.from}->${edge.to}`}
                      className="border-t border-[var(--border)] hover:bg-[var(--bg-hover)]"
                      onClick={() => setSelectedId(edge.from)}
                    >
                      <td className="px-4 py-1.5 text-[var(--text-muted)]">{from?.name ?? edge.from}</td>
                      <td className="px-4 py-1.5 text-[var(--text-muted)]">{to?.name ?? edge.to}</td>
                      <td className="px-4 py-1.5 text-[var(--text-subtle)]">{edge.label ?? edge.kind}</td>
                      <td className="px-4 py-1.5">
                        <SupportChip support={edge.support} count={edge.evidenceCount} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-2 text-[10px] text-[var(--text-subtle)]">
          <span>
            Solid lines are backed by resolved imports; dashed lines are inferred from the code structure.
          </span>
          {payload?.cached && <span className="font-mono">shared design</span>}
        </div>
      </section>

      <ComponentPanel
        owner={owner}
        repo={repo}
        component={selected}
        edges={displayEdges}
        components={visibleDiagram.components}
        onClose={() => setSelectedId(null)}
      />
    </div>
    {(visibleDiagram.howItWorks || (visibleDiagram.entryPoints ?? []).length > 0) && (
      <section className="panel p-4">
        <h2 className="section-title">How it works</h2>
        {visibleDiagram.howItWorks && (
          <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-muted)]">{visibleDiagram.howItWorks}</p>
        )}
        {(visibleDiagram.entryPoints ?? []).length > 0 && (
          <div className="mt-3">
            <p className="label">Entry points</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {(visibleDiagram.entryPoints ?? []).map((path) => (
                <li key={path} className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-inset)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  {path}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    )}
    </>
  );
}

function ComponentPanel({
  owner,
  repo,
  component,
  edges,
  components,
  onClose,
}: {
  owner: string;
  repo: string;
  component: SystemComponent | null;
  edges: SystemEdge[];
  components: SystemComponent[];
  onClose: () => void;
}) {
  const nameById = useMemo(
    () => new Map(components.map((item) => [item.id, item.name])),
    [components]
  );

  if (!component) {
    return (
      <aside className="panel flex min-h-[320px] flex-col overflow-hidden">
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <ArrowLeftRight className="h-5 w-5 text-[var(--text-subtle)]" />
          <p className="text-xs text-[var(--text-muted)]">Select a component to see its paths.</p>
          <p className="font-mono text-[10px] text-[var(--text-subtle)]">{components.length} components</p>
        </div>
      </aside>
    );
  }

  const outgoing = edges.filter((edge) => edge.from === component.id);
  const incoming = edges.filter((edge) => edge.to === component.id);
  const digestPath = component.paths[0] ?? "";
  const digestPrefix = digestPath ? (digestPath.includes("/") ? directoryOf(digestPath) || digestPath : "") : "";

  return (
    <aside className="panel flex min-h-[320px] flex-col overflow-hidden">
      <div className="flex items-start justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-xs font-semibold text-[var(--text)]" title={component.name}>
            {component.name}
          </h2>
          <span
            className="mt-1 inline-block rounded-[4px] px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider"
            style={{
              color: KIND_FILL[component.kind] ?? KIND_FILL.other,
              border: `1px solid ${KIND_FILL[component.kind] ?? KIND_FILL.other}55`,
            }}
          >
            {component.kind}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
          aria-label="Close component details"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
        <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{component.role}</p>

        {component.tech && component.tech.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {component.tech.map((tech) => (
              <span
                key={tech}
                className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[9px] text-[var(--text-subtle)]"
              >
                {tech}
              </span>
            ))}
          </div>
        )}

        {component.members && component.members.length > 0 && (
          <div>
            <h3 className="mb-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
              Members ({component.members.length})
            </h3>
            <ul className="space-y-1">
              {component.members.map((member) => (
                <li key={member} className="font-mono text-[10px] text-[var(--text-muted)]">
                  {member}
                </li>
              ))}
            </ul>
          </div>
        )}

        {component.paths.length > 0 && (
          <div>
            <h3 className="mb-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
              Paths
            </h3>
            <ul className="space-y-1">
              {component.paths.map((path) => (
                <li key={path}>
                  <Link
                    href={`${repoPath(owner, repo, "files")}?path=${encodeURIComponent(path)}`}
                    className="flex items-center gap-1.5 truncate font-mono text-[10px] text-[var(--text-muted)] hover:text-[var(--text)]"
                    title={path}
                  >
                    <FileCode2 className="h-3 w-3 shrink-0 text-[var(--text-subtle)]" />
                    <span className="truncate">{path}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {outgoing.length > 0 && (
          <div>
            <h3 className="mb-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
              Connections out ({outgoing.length})
            </h3>
            <ul className="space-y-1.5">
              {outgoing.map((edge) => (
                <li
                  key={`${edge.from}->${edge.to}`}
                  className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-elevated)] px-2 py-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[10px] text-[var(--text-muted)]">
                      {nameById.get(edge.to) ?? edge.to}
                    </span>
                    <SupportChip support={edge.support} count={edge.evidenceCount} />
                  </div>
                  <p className="mt-0.5 text-[9px] text-[var(--text-subtle)]">{edge.label ?? edge.kind}</p>
                  {edge.samples.slice(0, 3).map((sample) => (
                    <p
                      key={`${sample.from}->${sample.to}`}
                      className="mt-0.5 truncate font-mono text-[9px] text-[var(--text-subtle)]"
                      title={`${sample.from} → ${sample.to}`}
                    >
                      {truncate(sample.from, 18)} → {truncate(sample.to, 18)}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        )}

        {incoming.length > 0 && (
          <div>
            <h3 className="mb-1.5 font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
              Connections in ({incoming.length})
            </h3>
            <ul className="space-y-1.5">
              {incoming.map((edge) => (
                <li
                  key={`${edge.from}->${edge.to}`}
                  className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-elevated)] px-2 py-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[10px] text-[var(--text-muted)]">
                      {nameById.get(edge.from) ?? edge.from}
                    </span>
                    <SupportChip support={edge.support} count={edge.evidenceCount} />
                  </div>
                  <p className="mt-0.5 text-[9px] text-[var(--text-subtle)]">{edge.label ?? edge.kind}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-[var(--border)] px-4 py-3">
        <Link
          href={`${repoPath(owner, repo, "digest")}${
            digestPrefix ? `?pathPrefix=${encodeURIComponent(digestPrefix)}` : ""
          }`}
          className="btn-secondary-pill flex w-full items-center justify-center gap-1.5 px-3 py-1.5 text-[11px]"
        >
          <FileText className="h-3.5 w-3.5" />
          Digest this area
        </Link>
        <Link
          href={`${repoPath(owner, repo, "chat")}?q=${encodeURIComponent(
            `Explain the ${component.name} component and how it connects to the rest of the system.`
          )}`}
          className="btn-secondary-pill flex w-full items-center justify-center gap-1.5 px-3 py-1.5 text-[11px]"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Ask about this component
        </Link>
      </div>
    </aside>
  );
}

// ─────────────────────────────────────────────────────
// Shared bits
// ─────────────────────────────────────────────────────

function PanelState({
  icon,
  title,
  detail,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="panel flex min-h-[420px] flex-col items-center justify-center gap-2 px-6 text-center">
      {icon}
      <h2 className="text-sm font-semibold text-[var(--text)]">{title}</h2>
      <p className="max-w-md text-xs leading-relaxed text-[var(--text-muted)]">{detail}</p>
      {action}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-input)] p-1.5 text-[var(--text-muted)] hover:border-[var(--primary)]/40 hover:text-[var(--text)]"
    >
      {children}
    </button>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

function LegendLine({ solid, label }: { solid: boolean; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg width="22" height="6" aria-hidden="true">
        <line
          x1="1"
          y1="3"
          x2="21"
          y2="3"
          stroke={solid ? "#6ea8fe" : "#8a8f98"}
          strokeWidth="1.6"
          strokeDasharray={solid ? undefined : "4 3"}
        />
      </svg>
      {label}
    </span>
  );
}

function SupportChip({ support, count }: { support: "verified" | "inferred"; count: number }) {
  const verified = support === "verified";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-[4px] border px-1.5 py-0.5 font-mono text-[9px] ${
        verified
          ? "border-[var(--success)]/30 bg-[var(--success)]/10 text-[var(--success)]"
          : "border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-subtle)]"
      }`}
    >
      {verified ? `${count} import${count === 1 ? "" : "s"}` : "inferred"}
    </span>
  );
}
