"use client";

import React, { useEffect, useState, useRef, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { repoPath } from "@/lib/repo-params";
import {
  Network,
  Folder,
  ChevronRight,
  MessageSquare,
  RotateCw,
  Info,
  AlertTriangle,
  Layers,
} from "lucide-react";
import type { ArchitectureGraphNode, ArchitectureGraphEdge } from "@/core/analysis/types";

interface DiagramPayload {
  graph?: {
    nodes?: ArchitectureGraphNode[];
    edges?: ArchitectureGraphEdge[];
  };
}

// ─────────────────────────────────────────────────────
// Pure JS Force Simulation (deterministic, no d3)
// ─────────────────────────────────────────────────────
function computeForceLayout(
  nodes: ArchitectureGraphNode[],
  edges: ArchitectureGraphEdge[],
  W: number,
  H: number
): Map<string, { x: number; y: number }> {
  if (!nodes.length) return new Map();

  const ITERATIONS = 320;
  const REPULSION = 4200;
  const LINK_DIST = 160;
  const LINK_STRENGTH = 0.35;
  const CENTER_STRENGTH = 0.06;
  const DAMPING = 0.88;

  type Sim = { x: number; y: number; vx: number; vy: number; radius: number };
  const sim = new Map<string, Sim>(
    nodes.map((n, i) => {
      const r = Math.max(16, Math.min(32, 12 + Math.sqrt(n.fileCount || 1) * 3));
      const collisionRadius = r + Math.max(24, (n.label || n.id).length * 4);
      return [
        n.id,
        {
          x: W / 2 + Math.cos((i * 2 * Math.PI) / nodes.length) * (W * 0.28),
          y: H / 2 + Math.sin((i * 2 * Math.PI) / nodes.length) * (H * 0.28),
          vx: 0,
          vy: 0,
          radius: collisionRadius,
        },
      ];
    })
  );

  for (let iter = 0; iter < ITERATIONS; iter++) {
    const alpha = Math.max(0.05, 1 - iter / ITERATIONS);

    // Repulsion and Collision Avoidance
    for (let i = 0; i < nodes.length; i++) {
      const a = sim.get(nodes[i]!.id)!;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = sim.get(nodes[j]!.id)!;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dist2 = Math.max(dx * dx + dy * dy, 1);
        const dist = Math.sqrt(dist2);

        // Standard repulsion
        const f = (REPULSION * alpha) / dist2;
        let fx = (f * dx) / dist;
        let fy = (f * dy) / dist;

        // Hard collision push if labels or nodes overlap
        const minGap = a.radius + b.radius;
        if (dist < minGap) {
          const overlap = (minGap - dist) * 0.5 * alpha;
          fx += (overlap * dx) / dist;
          fy += (overlap * dy) / dist;
        }

        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
    }

    // Attraction along edges
    for (const e of edges) {
      const s = sim.get(e.source);
      const t = sim.get(e.target);
      if (!s || !t) continue;
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = ((dist - LINK_DIST) * LINK_STRENGTH * alpha) / dist;
      const fx = f * dx;
      const fy = f * dy;
      s.vx += fx;
      s.vy += fy;
      t.vx -= fx;
      t.vy -= fy;
    }

    // Center gravity & damp
    for (const n of nodes) {
      const p = sim.get(n.id)!;
      p.vx += (W / 2 - p.x) * CENTER_STRENGTH;
      p.vy += (H / 2 - p.y) * CENTER_STRENGTH;
      p.vx *= DAMPING;
      p.vy *= DAMPING;
      p.x += p.vx;
      p.y += p.vy;
    }
  }

  // Viewport normalization: scale and center to fit canvas with padding
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of sim.values()) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const padX = 72;
  const padY = 56;
  const targetW = Math.max(W - padX * 2, 200);
  const targetH = Math.max(H - padY * 2, 160);
  const scale = Math.min(targetW / spanX, targetH / spanY, 1.1);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const result = new Map<string, { x: number; y: number }>();
  for (const [id, p] of sim.entries()) {
    result.set(id, {
      x: Math.round(W / 2 + (p.x - cx) * scale),
      y: Math.round(H / 2 + (p.y - cy) * scale),
    });
  }

  return result;
}

export function DiagramView({ owner, repo }: { owner: string; repo: string }) {
  const router = useRouter();
  const [analysis, setAnalysis] = useState<DiagramPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement>(null);
  const [svgSize, setSvgSize] = useState({ w: 840, h: 540 });

  // Measure container width
  useEffect(() => {
    if (!svgRef.current) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        const w = Math.max(400, entry.contentRect.width);
        setSvgSize({ w, h: Math.round(w * 0.58) });
      }
    });
    ro.observe(svgRef.current.parentElement!);
    return () => ro.disconnect();
  }, []);

  // Fetch analysis data
  useEffect(() => {
    let ignore = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/graph`);
        const data = await res.json();
        if (ignore) return;
        if (!res.ok) throw new Error(data.error?.message || "Failed to load dependency graph");
        setAnalysis(data);
      } catch (err) {
        if (!ignore) setError((err as Error).message || "Failed to load dependency graph");
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [owner, repo]);

  const nodes = useMemo(() => analysis?.graph?.nodes || [], [analysis?.graph?.nodes]);
  const edges = useMemo(() => analysis?.graph?.edges || [], [analysis?.graph?.edges]);

  // Compute Layout positions
  const positions = useMemo(() => {
    return computeForceLayout(nodes, edges, svgSize.w, svgSize.h);
  }, [nodes, edges, svgSize.w, svgSize.h]);

  const sortedNodes = useMemo(() => {
    return [...nodes].sort((a, b) => (b.fileCount || 0) - (a.fileCount || 0));
  }, [nodes]);

  const maxFileCount = useMemo(() => {
    return sortedNodes[0]?.fileCount || 1;
  }, [sortedNodes]);

  const selectedNode = useMemo(() => {
    return nodes.find((n) => n.id === selectedNodeId) || null;
  }, [nodes, selectedNodeId]);

  // Connected edges for hover / selection
  const connectedEdges = useMemo(() => {
    const activeId = hoveredNodeId || selectedNodeId;
    if (!activeId) return new Set<string>();
    const set = new Set<string>();
    for (const e of edges) {
      if (e.source === activeId || e.target === activeId) {
        set.add(`${e.source}->${e.target}`);
      }
    }
    return set;
  }, [edges, hoveredNodeId, selectedNodeId]);

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-6 h-[calc(100vh-64px)] flex flex-col space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border)]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-[var(--text)] tracking-tight">
              Dependency Graph
            </h1>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--primary-soft)] text-[var(--primary-hover)] border border-[var(--primary)]/20">
              Dependencies
            </span>
          </div>
          <p className="text-xs text-[var(--text-subtle)] mt-1">
            Visual map of internal module import dependencies across repository directories.
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono text-[var(--text-subtle)]">
          <span>{nodes.length} directories</span>
          <span>•</span>
          <span>
            {edges.length >= 5 ? `${edges.length} import edges` : "Fewer than 5 cross-node edges"}
          </span>
        </div>
      </div>

      {/* Main Canvas Area */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0">
        {/* SVG Canvas or Section 13.8 Empty State (8 cols) */}
        <div className="lg:col-span-8 flex flex-col p-5 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] relative overflow-hidden min-h-[400px]">
          {loading ? (
            <div className="flex items-center justify-center h-full text-xs font-mono text-[var(--text-subtle)] gap-2">
              <RotateCw className="w-4 h-4 animate-spin text-[var(--primary)]" />
              <span>Analyzing dependency structure…</span>
            </div>
          ) : error ? (
            <div className="flex items-center justify-center h-full text-xs text-[var(--danger)]">
              {error}
            </div>
          ) : nodes.length === 0 ? (
            <div className="flex items-center justify-center h-full text-xs text-[var(--text-subtle)] font-mono">
              No module directories detected in this repository.
            </div>
          ) : edges.length < 5 ? (
            /* Section 13.8 Empty State: Message + Ranked Module-Size Map */
            <div className="h-full flex flex-col overflow-y-auto space-y-5 pr-1">
              <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border-strong)] space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                  <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0" />
                  <span>No internal import structure could be resolved for this repository</span>
                </div>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  The dependency analyzer found {edges.length} cross-directory import {edges.length === 1 ? "edge" : "edges"} (minimum required is 5 to draw a graph). In monorepos (such as React), source files use workspace package names and alias specifiers that may be internal to individual packages.
                </p>
              </div>

              {/* Ranked Module-Size Map */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-mono text-[var(--text-subtle)] pb-1 border-b border-[var(--border)]">
                  <div className="flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[var(--primary)]" />
                    <span className="font-semibold text-[var(--text)]">Module Size Map</span>
                    <span>({sortedNodes.length} directories)</span>
                  </div>
                  <span>Ranked by files</span>
                </div>

                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  {sortedNodes.map((n, idx) => {
                    const isSelected = selectedNodeId === n.id;
                    const percent = Math.max(4, Math.round(((n.fileCount || 1) / maxFileCount) * 100));

                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => setSelectedNodeId(n.id)}
                        className={`w-full text-left p-3 rounded-[var(--radius-sm)] border transition-all cursor-pointer group ${
                          isSelected
                            ? "bg-[var(--primary-soft)] border-[var(--primary)] shadow-sm"
                            : "bg-[var(--bg-elevated)] border-[var(--border)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <div className="flex items-center gap-2 truncate">
                            <span className="font-mono text-[11px] text-[var(--text-subtle)] w-5 shrink-0">
                              #{idx + 1}
                            </span>
                            <Folder className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" />
                            <span className="font-mono font-semibold text-[var(--text)] truncate group-hover:text-[var(--primary-hover)] transition-colors">
                              {n.id}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--text-subtle)] shrink-0 ml-3">
                            <span className="text-[var(--text)]">{n.fileCount} files</span>
                            {n.lines ? (
                              <span>{n.lines.toLocaleString()} lines</span>
                            ) : null}
                          </div>
                        </div>

                        {/* Relative Size Bar */}
                        <div className="h-1.5 rounded-full overflow-hidden bg-[var(--bg-card)] w-full">
                          <div
                            style={{ width: `${percent}%` }}
                            className={`h-full rounded-full transition-all ${
                              isSelected ? "bg-[var(--primary)]" : "bg-[var(--primary)]/50 group-hover:bg-[var(--primary)]"
                            }`}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <svg
              ref={svgRef}
              viewBox={`0 0 ${svgSize.w} ${svgSize.h}`}
              className="w-full h-full select-none"
            >
              <defs>
                <marker
                  id="arrowhead"
                  viewBox="0 0 10 10"
                  refX="18"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(255,255,255,0.25)" />
                </marker>
                <marker
                  id="arrowhead-active"
                  viewBox="0 0 10 10"
                  refX="18"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--primary)" />
                </marker>
              </defs>

              {/* Edges */}
              {edges.map((e) => {
                const s = positions.get(e.source);
                const t = positions.get(e.target);
                if (!s || !t) return null;
                const edgeKey = `${e.source}->${e.target}`;
                const isConnected = connectedEdges.has(edgeKey);

                return (
                  <line
                    key={edgeKey}
                    x1={s.x}
                    y1={s.y}
                    x2={t.x}
                    y2={t.y}
                    stroke={isConnected ? "var(--primary)" : "rgba(255,255,255,0.08)"}
                    strokeWidth={isConnected ? Math.min(3, 1 + e.weight * 0.2) : 1}
                    markerEnd={isConnected ? "url(#arrowhead-active)" : "url(#arrowhead)"}
                    className="transition-colors duration-150"
                  />
                );
              })}

              {/* Nodes */}
              {nodes.map((n) => {
                const p = positions.get(n.id);
                if (!p) return null;
                const isSelected = selectedNodeId === n.id;
                const isHovered = hoveredNodeId === n.id;
                const r = Math.max(14, Math.min(30, 10 + Math.sqrt(n.fileCount || 1) * 3));

                return (
                  <g
                    key={n.id}
                    transform={`translate(${p.x}, ${p.y})`}
                    className="cursor-pointer"
                    onClick={() => setSelectedNodeId(n.id)}
                    onMouseEnter={() => setHoveredNodeId(n.id)}
                    onMouseLeave={() => setHoveredNodeId(null)}
                  >
                    {/* Outer halo */}
                    {(isSelected || isHovered) && (
                      <circle
                        r={r + 8}
                        fill="none"
                        stroke="var(--primary)"
                        strokeWidth="2"
                        opacity={0.4}
                        className="animate-pulse"
                      />
                    )}
                    {/* Node circle */}
                    <circle
                      r={r}
                      fill={isSelected ? "var(--primary)" : "var(--bg-elevated)"}
                      stroke={isSelected ? "var(--primary-hover)" : "var(--border-strong)"}
                      strokeWidth="1.5"
                    />
                    {/* Node Label */}
                    <text
                      y={r + 14}
                      textAnchor="middle"
                      className={`text-[10px] font-mono select-none pointer-events-none ${
                        isSelected ? "fill-white font-bold" : "fill-[var(--text-muted)]"
                      }`}
                    >
                      {n.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}

          {edges.length >= 5 && (
            <div className="absolute bottom-3 left-4 text-[11px] font-mono text-[var(--text-subtle)] flex items-center gap-2 pointer-events-none">
              <Info className="w-3.5 h-3.5" />
              <span>Click any directory node to inspect details</span>
            </div>
          )}
        </div>

        {/* Node Detail Side Panel (4 cols) */}
        <div className="lg:col-span-4 p-5 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] flex flex-col justify-between space-y-6">
          {selectedNode ? (
            <div className="space-y-5">
              <div className="pb-4 border-b border-[var(--border)]">
                <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-subtle)] mb-1">
                  <Folder className="w-3.5 h-3.5 text-[var(--primary)]" />
                  <span>Directory Node</span>
                </div>
                <h3 className="text-base font-bold font-mono text-[var(--text)] break-all">
                  {selectedNode.id}
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)]">
                  <span className="text-[var(--text-subtle)] block text-[11px]">Files</span>
                  <span className="text-sm font-bold text-[var(--text)]">{selectedNode.fileCount}</span>
                </div>
                <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)]">
                  <span className="text-[var(--text-subtle)] block text-[11px]">Lines</span>
                  <span className="text-sm font-bold text-[var(--text)]">
                    {selectedNode.lines ? selectedNode.lines.toLocaleString() : "—"}
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    router.push(repoPath(owner, repo, "files", { path: selectedNode.id }));
                  }}
                  className="btn-cta text-xs py-2 w-full flex items-center justify-center gap-2"
                >
                  <span>Browse in Files</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                <Link
                  href={repoPath(owner, repo, "chat")}
                  className="btn-secondary-pill text-xs py-2 w-full flex items-center justify-center gap-2 text-center"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Ask about this area</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center text-xs text-[var(--text-subtle)] space-y-2 py-12">
              <Network className="w-8 h-8 opacity-40 text-[var(--primary)]" />
              <p>Select any module above to inspect file counts and navigate directly to Files or Chat.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
