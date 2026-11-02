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
} from "lucide-react";
import type { RepoAnalysisResult, ArchitectureGraphNode, ArchitectureGraphEdge } from "@/core/analysis/types";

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
  const REPULSION = 3600;
  const LINK_DIST = 140;
  const LINK_STRENGTH = 0.35;
  const CENTER_STRENGTH = 0.05;
  const DAMPING = 0.88;

  type Sim = { x: number; y: number; vx: number; vy: number };
  const sim = new Map<string, Sim>(
    nodes.map((n, i) => [
      n.id,
      {
        x: W / 2 + Math.cos((i * 2 * Math.PI) / nodes.length) * 140,
        y: H / 2 + Math.sin((i * 2 * Math.PI) / nodes.length) * 140,
        vx: 0,
        vy: 0,
      },
    ])
  );

  for (let iter = 0; iter < ITERATIONS; iter++) {
    const alpha = Math.max(0.05, 1 - iter / ITERATIONS);

    // Repulsion
    for (let i = 0; i < nodes.length; i++) {
      const a = sim.get(nodes[i]!.id)!;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = sim.get(nodes[j]!.id)!;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dist2 = Math.max(dx * dx + dy * dy, 1);
        const dist = Math.sqrt(dist2);
        const f = (REPULSION * alpha) / dist2;
        const fx = (f * dx) / dist;
        const fy = (f * dy) / dist;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
    }

    // Attraction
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
      p.x = Math.max(48, Math.min(W - 48, p.x + p.vx));
      p.y = Math.max(48, Math.min(H - 48, p.y + p.vy));
    }
  }

  return new Map(nodes.map((n) => [n.id, { x: sim.get(n.id)!.x, y: sim.get(n.id)!.y }]));
}

export function DiagramView({ owner, repo }: { owner: string; repo: string }) {
  const router = useRouter();
  const [analysis, setAnalysis] = useState<RepoAnalysisResult | null>(null);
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
        const res = await fetch(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/analysis`);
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
          <span>{edges.length} import edges</span>
        </div>
      </div>

      {/* Main Canvas Area */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-0">
        {/* SVG Canvas (9 cols) */}
        <div className="lg:col-span-8 flex flex-col p-4 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] relative overflow-hidden min-h-[400px]">
          {loading ? (
            <div className="flex items-center justify-center h-full text-xs font-mono text-[var(--text-subtle)] gap-2">
              <RotateCw className="w-4 h-4 animate-spin text-[var(--primary)]" />
              <span>Computing graph layout…</span>
            </div>
          ) : error ? (
            <div className="flex items-center justify-center h-full text-xs text-[var(--danger)]">
              {error}
            </div>
          ) : nodes.length === 0 ? (
            <div className="flex items-center justify-center h-full text-xs text-[var(--text-subtle)] font-mono">
              No module dependencies detected in this repository.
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
                const r = Math.max(12, Math.min(28, 10 + Math.sqrt(n.fileCount || 1) * 3));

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

          {/* Canvas Help Overlay */}
          <div className="absolute bottom-3 left-4 text-[11px] font-mono text-[var(--text-subtle)] flex items-center gap-2 pointer-events-none">
            <Info className="w-3.5 h-3.5" />
            <span>Click any directory node to inspect details</span>
          </div>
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
              <p>Select a node on the canvas to inspect file counts and incoming/outgoing imports.</p>
            </div>
          )}

          <div className="pt-4 border-t border-[var(--border)] text-[11px] font-mono text-[var(--text-subtle)]">
            Layout computed with deterministic PRNG simulation.
          </div>
        </div>
      </div>
    </div>
  );
}
