"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import {
  Folder,
  FileCode,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  MessageSquare,
  AlertTriangle,
  Code2,
  ChevronRight,
  ChevronDown,
  Network,
  Layers,
  Package,
  BarChart2,
  GitFork,
  BoxSelect,
} from "lucide-react";
import type { RepoAnalysisResult, ArchitectureGraphNode, ArchitectureGraphEdge } from "@/core/analysis/types";

// ─────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────

type Tab = "files" | "structure" | "architecture";

interface FileNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: FileNode[];
  size?: number;
}

interface LoadedFile {
  path: string;
  content: string;
  lines: number;
  size: number;
  symbols?: { name: string; kind: string; startLine: number; endLine: number }[];
  language?: string;
}

interface IndexMeta {
  commitSha: string;
  stats: { totalFiles: number; linesOfCode: number; symbolCount: number } | null;
  workspacePackages: Record<string, string>;
  languages: { name: string; percentage: number }[];
  structure: { directory: string; moduleCount: number }[];
  indexedAt: string | null;
}

// ─────────────────────────────────────────────────────
// Pure JS Force Simulation (no d3 dependency)
// Returns stable (x, y) positions for each node id.
// ─────────────────────────────────────────────────────

function computeForceLayout(
  nodes: ArchitectureGraphNode[],
  edges: ArchitectureGraphEdge[],
  W: number,
  H: number
): Map<string, { x: number; y: number }> {
  if (!nodes.length) return new Map();

  const ITERATIONS = 320;
  const REPULSION = 3200;
  const LINK_DIST = 130;
  const LINK_STRENGTH = 0.35;
  const CENTER_STRENGTH = 0.04;
  const DAMPING = 0.88;

  // Circular initial placement for determinism
  type Sim = { x: number; y: number; vx: number; vy: number };
  const sim = new Map<string, Sim>(
    nodes.map((n, i) => [
      n.id,
      {
        x: W / 2 + Math.cos((i * 2 * Math.PI) / nodes.length) * 120,
        y: H / 2 + Math.sin((i * 2 * Math.PI) / nodes.length) * 120,
        vx: 0,
        vy: 0,
      },
    ])
  );

  for (let iter = 0; iter < ITERATIONS; iter++) {
    const alpha = Math.max(0.05, 1 - iter / ITERATIONS);

    // Repulsion between all pairs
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

    // Link attraction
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

    // Center gravity + integrate + clamp
    for (const n of nodes) {
      const p = sim.get(n.id)!;
      p.vx += (W / 2 - p.x) * CENTER_STRENGTH;
      p.vy += (H / 2 - p.y) * CENTER_STRENGTH;
      p.vx *= DAMPING;
      p.vy *= DAMPING;
      p.x = Math.max(36, Math.min(W - 36, p.x + p.vx));
      p.y = Math.max(36, Math.min(H - 36, p.y + p.vy));
    }
  }

  return new Map(nodes.map((n) => { const p = sim.get(n.id)!; return [n.id, { x: p.x, y: p.y }]; }));
}

// ─────────────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────────────

export default function ExplorePage() {
  const { owner, repo, defaultBranch } = useActiveRepo();
  const [activeTab, setActiveTab] = useState<Tab>("files");

  // ── Files Tab state ───────────────────────────────
  const [tree, setTree] = useState<FileNode[]>([]);
  const [loadingTree, setLoadingTree] = useState(true);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileData, setFileData] = useState<LoadedFile | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);

  // ── Structure / Architecture Tab state ───────────
  const [analysis, setAnalysis] = useState<RepoAnalysisResult | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // ── Index Meta (workspace packages) ──────────────
  const [indexMeta, setIndexMeta] = useState<IndexMeta | null>(null);

  // ── Architecture graph state ──────────────────────
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [svgSize, setSvgSize] = useState({ w: 760, h: 440 });

  // ─── Measure SVG container ─────────────────────────
  useEffect(() => {
    if (!svgRef.current) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        const w = Math.max(400, entry.contentRect.width);
        setSvgSize({ w, h: Math.round(w * 0.55) });
      }
    });
    ro.observe(svgRef.current.parentElement!);
    return () => ro.disconnect();
  }, []);

  const fetchAnalysis = useCallback(async () => {
    setLoadingAnalysis(true);
    setAnalysisError(null);
    try {
      const res = await fetch(`/api/repos/${owner}/${repo}/analysis`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Analysis failed");
      setAnalysis(json);
    } catch (err: unknown) {
      setAnalysisError((err as Error).message);
    } finally {
      setLoadingAnalysis(false);
    }
  }, [owner, repo]);

  const isAnalysisLoading =
    loadingAnalysis ||
    (!analysis && !analysisError && (activeTab === "structure" || activeTab === "architecture"));

  // ─── Lazy-load data when switching tabs ───────────
  useEffect(() => {
    if (activeTab !== "structure" && activeTab !== "architecture") return;
    let cancelled = false;

    if (!analysis) {
      fetch(`/api/repos/${owner}/${repo}/analysis`)
        .then((res) => {
          if (!res.ok) throw new Error("Analysis failed");
          return res.json();
        })
        .then((json) => {
          if (!cancelled) setAnalysis(json);
        })
        .catch((err: unknown) => {
          if (!cancelled) setAnalysisError((err as Error).message);
        });
    }

    if (!indexMeta) {
      fetch(`/api/repos/${owner}/${repo}/index-meta`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data) setIndexMeta(data);
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [activeTab, owner, repo, analysis, indexMeta]);

  // ─── Files Tab: load tree on mount / repo change ──
  const loadFileContent = useCallback(
    async (path: string) => {
      setSelectedPath(path);
      setLoadingFile(true);
      setFileError(null);
      try {
        const res = await fetch(
          `/api/repos/${owner}/${repo}/file?path=${encodeURIComponent(path)}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || "Failed to load file content");
        setFileData(data);
      } catch (err: unknown) {
        setFileError((err as Error).message);
      } finally {
        setLoadingFile(false);
      }
    },
    [owner, repo]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadTree() {
      setLoadingTree(true);
      setTreeError(null);
      setTree([]);
      setFileData(null);
      setSelectedPath(null);
      try {
        const res = await fetch(`/api/repos/${owner}/${repo}/tree`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(data.error?.message || "Failed to load tree");
        setTree(data.tree || []);

        const expanded: Record<string, boolean> = {};
        let firstFile: string | null = null;
        for (const node of data.tree || []) {
          if (node.type === "dir") {
            expanded[node.path] = true;
            if (!firstFile && node.children) {
              for (const child of node.children) {
                if (child.type === "file") { firstFile = child.path; break; }
              }
            }
          } else if (!firstFile) {
            firstFile = node.path;
          }
        }
        setExpandedFolders(expanded);
        const readme = (data.tree || []).find((n: FileNode) =>
          n.name.toLowerCase().startsWith("readme")
        );
        const chosen = readme?.path || firstFile;
        if (chosen) loadFileContent(chosen);
      } catch (err: unknown) {
        if (!cancelled) setTreeError((err as Error).message);
      } finally {
        if (!cancelled) setLoadingTree(false);
      }
    }

    loadTree();
    return () => { cancelled = true; };
  }, [owner, repo, loadFileContent]);

  // ─── Force layout (computed once per graph data) ──
  const nodePositions = useMemo(() => {
    if (!analysis?.graph.nodes.length) return new Map<string, { x: number; y: number }>();
    return computeForceLayout(analysis.graph.nodes, analysis.graph.edges, svgSize.w, svgSize.h);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis?.graph.nodes, analysis?.graph.edges]);

  // ─── Tree helpers ─────────────────────────────────
  const toggleFolder = (path: string) =>
    setExpandedFolders((prev) => ({ ...prev, [path]: !prev[path] }));

  const copyCode = () => {
    if (!fileData?.content) return;
    navigator.clipboard.writeText(fileData.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const renderNodes = (nodes: FileNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      const isExpanded = !!expandedFolders[node.path];
      const isSelected = selectedPath === node.path;
      if (node.type === "dir") {
        return (
          <div key={node.path} className="select-none">
            <button
              onClick={() => toggleFolder(node.path)}
              className="w-full flex items-center gap-1.5 py-1 px-2 rounded-md hover:bg-[var(--color-bg-hover)] text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer transition-colors text-left"
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
            >
              <span className="text-[10px] text-[var(--color-text-tertiary)] flex-shrink-0">
                {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              </span>
              <Folder className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
              <span className="font-mono text-xs truncate">{node.name}</span>
            </button>
            {isExpanded && node.children && (
              <div>{renderNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }
      return (
        <button
          key={node.path}
          onClick={() => loadFileContent(node.path)}
          className={`w-full flex items-center gap-1.5 py-1 px-2 rounded-md text-xs cursor-pointer transition-colors text-left truncate ${
            isSelected
              ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] font-medium border border-[rgba(0,180,216,0.3)]"
              : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] border border-transparent"
          }`}
          style={{ paddingLeft: `${depth * 12 + 20}px` }}
        >
          <FileCode className="w-3.5 h-3.5 text-[var(--color-text-tertiary)] flex-shrink-0" />
          <span className="font-mono text-xs truncate">{node.name}</span>
        </button>
      );
    });

  const codeLines = fileData?.content ? fileData.content.split("\n") : [];

  // ─────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────

  const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "files", label: "Files", icon: <FileCode className="w-3.5 h-3.5" /> },
    { id: "structure", label: "Structure", icon: <Layers className="w-3.5 h-3.5" /> },
    { id: "architecture", label: "Architecture", icon: <Network className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="flex flex-col h-full bg-[var(--color-bg-base)] overflow-hidden">
      {/* Top Tab Bar */}
      <div className="flex-shrink-0 border-b border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-4 py-2 flex items-center gap-1">
        <span className="text-xs font-semibold text-slate-400 mr-3 font-mono">
          {owner}/{repo}
        </span>
        {TABS.map((tab) => (
          <button
            key={tab.id}
            id={`explore-tab-${tab.id}`}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${
              activeTab === tab.id
                ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.35)] shadow-sm"
                : "text-slate-400 hover:text-white hover:bg-white/[0.05] border border-transparent"
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* ── FILES TAB ─────────────────────────────────── */}
      {activeTab === "files" && (
        <div className="flex flex-1 overflow-hidden">
          {/* File Tree */}
          <div className="w-72 flex-shrink-0 border-r border-[var(--color-border-default)] flex flex-col bg-[var(--color-bg-sidebar)]">
            <div className="p-3 border-b border-[var(--color-border-default)] flex items-center justify-between">
              <span className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">
                Branch: {defaultBranch}
              </span>
              <button
                onClick={() => { setLoadingTree(true); fetch(`/api/repos/${owner}/${repo}/tree`).then(r => r.json()).then(d => { setTree(d.tree || []); setLoadingTree(false); }).catch(() => setLoadingTree(false)); }}
                disabled={loadingTree}
                className="p-1 rounded hover:bg-[var(--color-bg-hover)] text-slate-400 hover:text-white transition-colors"
                title="Refresh"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingTree ? "animate-spin" : ""}`} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
              {loadingTree ? (
                <div className="p-8 text-center">
                  <RefreshCw className="w-5 h-5 mx-auto text-cyan-400 animate-spin mb-2" />
                  <p className="text-xs text-slate-500">Loading tree…</p>
                </div>
              ) : treeError ? (
                <div className="p-3 rounded-lg bg-red-950/30 border border-red-800/40 text-xs text-red-300 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5" /> Tree error
                  </div>
                  <p className="opacity-80 text-[11px]">{treeError}</p>
                </div>
              ) : (
                renderNodes(tree)
              )}
            </div>
          </div>

          {/* Code Viewer */}
          <div className="flex-1 flex flex-col min-w-0 bg-[var(--color-bg-surface)] overflow-hidden">
            {/* File action bar */}
            <div className="p-3 border-b border-[var(--color-border-default)] flex items-center justify-between bg-[var(--color-bg-surface)] flex-shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <FileCode className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                <span className="text-xs font-mono font-medium text-white truncate">
                  {selectedPath || "Select a file"}
                </span>
                {fileData && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--color-bg-input)] text-cyan-300 font-mono flex-shrink-0">
                    {fileData.lines} lines
                  </span>
                )}
              </div>
              {selectedPath && (
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    onClick={copyCode}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--color-bg-card)] border border-[var(--color-border-default)] hover:border-cyan-500 text-slate-400 hover:text-white transition-all"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? "Copied" : "Copy"}</span>
                  </button>
                  <Link
                    href={`/app/chat?file=${encodeURIComponent(selectedPath)}`}
                    className="btn-brand text-xs py-1.5 px-3 no-underline flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Ask AI</span>
                  </Link>
                  <Link
                    href={`https://github.com/${owner}/${repo}/blob/${defaultBranch}/${selectedPath}`}
                    target="_blank" rel="noopener noreferrer"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[var(--color-bg-hover)] transition-colors"
                    title="Open on GitHub"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}
            </div>

            {/* Code + Symbols */}
            <div className="flex-1 flex overflow-hidden">
              <div className="flex-1 overflow-auto bg-[#070b14] font-mono text-xs">
                {loadingFile ? (
                  <div className="p-12 text-center">
                    <RefreshCw className="w-6 h-6 mx-auto text-cyan-400 animate-spin mb-2" />
                    <p className="text-xs text-slate-500">Loading…</p>
                  </div>
                ) : fileError ? (
                  <div className="p-8 text-center">
                    <AlertTriangle className="w-6 h-6 mx-auto text-amber-400 mb-2" />
                    <p className="text-xs text-red-300">{fileError}</p>
                  </div>
                ) : fileData ? (
                  <table className="w-full border-collapse">
                    <tbody>
                      {codeLines.map((line, idx) => (
                        <tr key={idx} className="hover:bg-cyan-500/5 group">
                          <td className="w-12 text-right pr-4 pl-2 py-0.5 select-none text-[#484f58] group-hover:text-[#8b949e] border-r border-[#162032] font-mono text-[11px]">
                            {idx + 1}
                          </td>
                          <td className="pl-4 pr-4 py-0.5 whitespace-pre font-mono text-[#f0f6fc] text-[11px] leading-5">
                            {line || " "}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="p-12 text-center text-xs text-slate-500">
                    Select a file to view its contents.
                  </div>
                )}
              </div>

              {/* AST Symbols */}
              {fileData?.symbols && fileData.symbols.length > 0 && (
                <div className="w-60 border-l border-[var(--color-border-default)] bg-[var(--color-bg-card)] flex flex-col flex-shrink-0">
                  <div className="p-3 border-b border-[var(--color-border-default)] flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Code2 className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Symbols ({fileData.symbols.length})</span>
                  </div>
                  <div className="flex-1 overflow-y-auto p-2 space-y-1">
                    {fileData.symbols.map((sym, idx) => (
                      <div key={idx} className="p-2 rounded-lg bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-mono font-semibold text-cyan-300 truncate">{sym.name}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--color-bg-chip)] text-[var(--color-brand-primary)] uppercase font-mono">{sym.kind}</span>
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono block">L{sym.startLine}–{sym.endLine}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── STRUCTURE TAB ─────────────────────────────── */}
      {activeTab === "structure" && (
        <div className="flex-1 overflow-y-auto p-6">
          {isAnalysisLoading ? (
            <div className="p-12 text-center rounded-2xl bg-[var(--color-bg-surface)] border border-[var(--color-border-default)]">
              <RefreshCw className="w-7 h-7 mx-auto text-cyan-400 animate-spin mb-3" />
              <p className="text-sm text-slate-300 font-medium">Analyzing {owner}/{repo}…</p>
              <p className="text-xs text-slate-500 mt-1">Scanning directory structure and code hotspots</p>
            </div>
          ) : analysisError ? (
            <div className="p-5 rounded-xl bg-red-950/30 border border-red-800/40 text-xs text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <span>{analysisError}</span>
            </div>
          ) : analysis ? (
            <div className="space-y-6 max-w-5xl mx-auto">
              {/* KPI row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  { label: "Total Files", value: analysis.stats.totalFiles.toLocaleString(), icon: <FileCode className="w-4 h-4 text-cyan-400" /> },
                  { label: "Lines of Code", value: analysis.stats.linesOfCode.toLocaleString(), icon: <Code2 className="w-4 h-4 text-blue-400" /> },
                  { label: "Parsed Symbols", value: analysis.stats.symbolCount.toLocaleString(), icon: <BarChart2 className="w-4 h-4 text-amber-400" /> },
                  { label: "Directories", value: analysis.structure.length.toLocaleString(), icon: <Folder className="w-4 h-4 text-emerald-400" /> },
                ].map((s) => (
                  <div key={s.label} className="p-4 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] hover:border-[var(--color-border-accent)] transition-colors">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                      <span>{s.label}</span>{s.icon}
                    </div>
                    <p className="text-2xl font-bold tracking-tight text-white m-0">{s.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Directory modules */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-white m-0">Top-Level Directories</h3>
                      <p className="text-xs text-slate-400 mt-0.5">File distribution across architecture folders</p>
                    </div>
                    <span className="text-xs text-slate-500 font-mono">{analysis.structure.length} dirs</span>
                  </div>
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {analysis.structure.map((item) => {
                      const pct = Math.round((item.moduleCount / analysis.stats.totalFiles) * 100);
                      return (
                        <div key={item.directory} className="p-3 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] space-y-1.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Folder className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                              <span className="text-xs font-mono text-cyan-300 font-semibold truncate max-w-[200px]">{item.directory}</span>
                            </div>
                            <span className="text-[11px] text-slate-500 font-mono">{item.moduleCount} files</span>
                          </div>
                          <div className="h-1 bg-slate-800 rounded-full overflow-hidden">
                            <div className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-blue-500" style={{ width: `${Math.max(pct, 1)}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Code hotspots */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-white m-0">Code Hotspots</h3>
                    <p className="text-xs text-slate-400 mt-0.5">Largest files by lines and symbol density</p>
                  </div>
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {analysis.hotspots.map((hs, idx) => (
                      <div key={hs.path} className="p-3 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] hover:border-cyan-500/30 transition-all">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[10px] w-4 h-4 rounded-full bg-slate-800 text-slate-400 flex items-center justify-center font-mono flex-shrink-0">{idx + 1}</span>
                            <span className="text-xs font-mono text-white truncate">{hs.path}</span>
                          </div>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--color-bg-chip)] text-cyan-300 font-mono flex-shrink-0">{hs.language}</span>
                        </div>
                        <div className="flex items-center gap-3 text-[11px]">
                          <span className="text-cyan-400 font-mono">📄 {hs.lines} lines</span>
                          <span className="text-amber-400 font-mono">⚡ {hs.symbols} symbols</span>
                          <Link href={`/app/chat?file=${encodeURIComponent(hs.path)}`} className="text-[11px] text-cyan-400 hover:text-cyan-300 ml-auto flex items-center gap-1">
                            Explain in Chat →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Workspace Packages (from repo_index) */}
              {indexMeta && Object.keys(indexMeta.workspacePackages).length > 0 && (
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-white m-0 flex items-center gap-2">
                        <Package className="w-4 h-4 text-purple-400" />
                        Workspace Packages
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">Monorepo packages detected in this repository</p>
                    </div>
                    <span className="text-xs text-slate-500 font-mono">{Object.keys(indexMeta.workspacePackages).length} packages</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {Object.entries(indexMeta.workspacePackages).map(([name, dir]) => (
                      <div key={name} className="p-3 rounded-xl border border-purple-500/20 bg-purple-950/10 hover:border-purple-500/40 transition-all">
                        <div className="flex items-start gap-2">
                          <Package className="w-3.5 h-3.5 text-purple-400 flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="text-xs font-mono font-semibold text-purple-200 truncate">{name}</div>
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">{dir}</div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Language breakdown */}
              {analysis.languages.length > 0 && (
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-white m-0">Language Composition</h3>
                      <p className="text-xs text-slate-400 mt-0.5">Distribution from parsed source files</p>
                    </div>
                    <span className="text-xs text-slate-500 font-mono">{analysis.languages.length} languages</span>
                  </div>
                  <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-800">
                    {analysis.languages.map((l) => (
                      <div
                        key={l.name}
                        style={{ width: `${Math.max(l.percentage, 1.5)}%`, background: LANG_COLORS[l.name] || "#00b4d8" }}
                        title={`${l.name}: ${l.percentage}%`}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs">
                    {analysis.languages.map((l) => (
                      <div key={l.name} className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: LANG_COLORS[l.name] || "#00b4d8" }} />
                        <span className="font-medium text-white">{l.name}</span>
                        <span className="text-slate-400">{l.percentage}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-12 text-center text-xs text-slate-500">
              Switching to this tab loads the analysis automatically.
            </div>
          )}
        </div>
      )}

      {/* ── ARCHITECTURE TAB ─────────────────────────── */}
      {activeTab === "architecture" && (
        <div className="flex-1 overflow-y-auto p-6">
          {isAnalysisLoading ? (
            <div className="p-12 text-center rounded-2xl bg-[var(--color-bg-surface)] border border-[var(--color-border-default)]">
              <RefreshCw className="w-7 h-7 mx-auto text-cyan-400 animate-spin mb-3" />
              <p className="text-sm text-slate-300 font-medium">Building architecture graph…</p>
              <p className="text-xs text-slate-500 mt-1">Resolving import topology across modules</p>
            </div>
          ) : analysisError ? (
            <div className="p-5 rounded-xl bg-red-950/30 border border-red-800/40 text-xs text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <span>{analysisError}</span>
            </div>
          ) : analysis ? (
            <div className="space-y-4 max-w-5xl mx-auto">
              {/* Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-white m-0 flex items-center gap-2">
                    <Network className="w-4 h-4 text-cyan-400" />
                    Module Dependency Graph
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Force-directed layout of import topology — {analysis.graph.nodes.length} modules, {analysis.graph.edges.length} edges
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">Click a node to highlight connections</span>
                  {selectedNodeId && (
                    <button
                      onClick={() => setSelectedNodeId(null)}
                      className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 hover:text-white border border-slate-700 hover:border-slate-500 transition-all cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                  <button
                    onClick={fetchAnalysis}
                    disabled={loadingAnalysis}
                    className="text-xs px-2.5 py-1 rounded-lg bg-[var(--color-bg-card)] border border-[var(--color-border-default)] hover:border-cyan-500 text-slate-400 hover:text-white transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingAnalysis ? "animate-spin" : ""}`} />
                    Refresh
                  </button>
                </div>
              </div>

              {/* SVG Force Graph */}
              <div className="rounded-2xl border border-[var(--color-border-default)] bg-[#060c18] overflow-hidden">
                {analysis.graph.nodes.length === 0 ? (
                  <div className="p-12 text-center">
                    <BoxSelect className="w-8 h-8 mx-auto text-slate-600 mb-3" />
                    <p className="text-sm text-slate-400">No module edges detected for this repository.</p>
                    <p className="text-xs text-slate-500 mt-1">The architecture graph requires cross-directory imports.</p>
                  </div>
                ) : (
                  <svg
                    ref={svgRef}
                    viewBox={`0 0 ${svgSize.w} ${svgSize.h}`}
                    className="w-full h-auto"
                    style={{ maxHeight: "520px", minHeight: "300px" }}
                  >
                    <defs>
                      <marker id="fg-arrow" viewBox="0 0 10 10" refX="26" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#00b4d8" />
                      </marker>
                      <marker id="fg-arrow-dim" viewBox="0 0 10 10" refX="26" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#1e293b" />
                      </marker>
                      <filter id="glow">
                        <feGaussianBlur stdDeviation="3" result="blur" />
                        <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                      </filter>
                    </defs>

                    {/* Edges */}
                    {analysis.graph.edges.map((edge) => {
                      const src = nodePositions.get(edge.source);
                      const tgt = nodePositions.get(edge.target);
                      if (!src || !tgt) return null;
                      const active = !selectedNodeId || selectedNodeId === edge.source || selectedNodeId === edge.target;
                      const mx = (src.x + tgt.x) / 2;
                      const my = (src.y + tgt.y) / 2;
                      const dx = tgt.x - src.x;
                      const dy = tgt.y - src.y;
                      const len = Math.sqrt(dx * dx + dy * dy) || 1;
                      const cx = mx - (dy / len) * 28;
                      const cy = my + (dx / len) * 28;
                      return (
                        <path
                          key={`${edge.source}->${edge.target}`}
                          d={`M ${src.x} ${src.y} Q ${cx} ${cy} ${tgt.x} ${tgt.y}`}
                          fill="none"
                          stroke={active ? (selectedNodeId ? "#00b4d8" : "rgba(0,180,216,0.45)") : "#1e293b"}
                          strokeWidth={active && selectedNodeId ? 2.5 : active ? 1.5 : 1}
                          strokeDasharray={!active ? "3 3" : undefined}
                          markerEnd={active ? "url(#fg-arrow)" : "url(#fg-arrow-dim)"}
                          opacity={active ? 0.9 : 0.2}
                          className="transition-all duration-200"
                        />
                      );
                    })}

                    {/* Nodes */}
                    {analysis.graph.nodes.map((node) => {
                      const pos = nodePositions.get(node.id);
                      if (!pos) return null;
                      const isSelected = selectedNodeId === node.id;
                      const isConnected =
                        !selectedNodeId ||
                        isSelected ||
                        analysis.graph.edges.some(
                          (e) =>
                            (e.source === selectedNodeId && e.target === node.id) ||
                            (e.target === selectedNodeId && e.source === node.id)
                        );
                      const r = Math.min(22, 14 + Math.sqrt(node.fileCount) * 1.8);
                      const label = node.label.length > 10 ? node.label.slice(0, 9) + "…" : node.label;

                      return (
                        <g
                          key={node.id}
                          transform={`translate(${pos.x},${pos.y})`}
                          onClick={() => setSelectedNodeId(isSelected ? null : node.id)}
                          className="cursor-pointer"
                          opacity={isConnected ? 1 : 0.3}
                          style={{ transition: "opacity 200ms" }}
                        >
                          {isSelected && (
                            <circle
                              r={r + 8}
                              fill="none"
                              stroke="#00b4d8"
                              strokeWidth="1.5"
                              className="animate-ping"
                              opacity={0.4}
                            />
                          )}
                          <circle
                            r={r}
                            fill={isSelected ? "rgba(0,180,216,0.25)" : node.isCore ? "rgba(0,180,216,0.12)" : "rgba(30,41,59,0.9)"}
                            stroke={isSelected ? "#00b4d8" : node.isCore ? "rgba(0,180,216,0.6)" : "rgba(71,85,105,0.8)"}
                            strokeWidth={isSelected ? 2.5 : 1.5}
                            filter={isSelected ? "url(#glow)" : undefined}
                          />
                          <text
                            textAnchor="middle"
                            dy="0.35em"
                            fontSize={10}
                            fill={isSelected ? "#00b4d8" : isConnected ? "#cbd5e1" : "#475569"}
                            className="select-none pointer-events-none"
                            fontFamily="monospace"
                          >
                            {label}
                          </text>
                          {/* File count badge */}
                          {node.fileCount > 0 && (
                            <text
                              textAnchor="middle"
                              dy={r + 14}
                              fontSize={9}
                              fill={isSelected ? "rgba(0,180,216,0.8)" : "rgba(100,116,139,0.8)"}
                              className="select-none pointer-events-none"
                            >
                              {node.fileCount}f
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                )}
              </div>

              {/* Selected node details */}
              {selectedNodeId && (() => {
                const node = analysis.graph.nodes.find((n) => n.id === selectedNodeId);
                const outbound = analysis.graph.edges.filter((e) => e.source === selectedNodeId);
                const inbound = analysis.graph.edges.filter((e) => e.target === selectedNodeId);
                if (!node) return null;
                return (
                  <div className="p-4 rounded-xl border border-cyan-500/30 bg-cyan-950/10 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Network className="w-4 h-4 text-cyan-400" />
                        <span className="text-sm font-semibold text-white font-mono">{node.label}</span>
                        {node.isCore && <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-900/40 text-cyan-300 border border-cyan-500/30">core</span>}
                      </div>
                      <span className="text-xs text-slate-400 font-mono">{node.fileCount} files · {node.lines.toLocaleString()} lines</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                          <GitFork className="w-3 h-3" /> Imports from ({inbound.length})
                        </div>
                        <div className="space-y-1">
                          {inbound.length === 0 ? (
                            <span className="text-slate-600 italic">none</span>
                          ) : inbound.map((e) => (
                            <button key={e.source} onClick={() => setSelectedNodeId(e.source)} className="block text-cyan-400 hover:text-cyan-300 font-mono text-[11px] cursor-pointer">
                              ← {e.source}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                          <GitFork className="w-3 h-3 rotate-180" /> Exports to ({outbound.length})
                        </div>
                        <div className="space-y-1">
                          {outbound.length === 0 ? (
                            <span className="text-slate-600 italic">none</span>
                          ) : outbound.map((e) => (
                            <button key={e.target} onClick={() => setSelectedNodeId(e.target)} className="block text-emerald-400 hover:text-emerald-300 font-mono text-[11px] cursor-pointer">
                              → {e.target}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="p-12 text-center text-xs text-slate-500">
              Switching to this tab loads the architecture graph automatically.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Language color palette
const LANG_COLORS: Record<string, string> = {
  TypeScript: "#3178c6", JavaScript: "#f7df1e", Python: "#3776ab",
  HTML: "#e34f26", CSS: "#563d7c", SCSS: "#c6538c", Rust: "#dea584",
  Go: "#00add8", JSON: "#cbcb41", Markdown: "#083fa1", Shell: "#89e051",
  Vue: "#41b883", Svelte: "#ff3e00", Swift: "#f05138", Kotlin: "#a97bff",
  Dart: "#00b4ab", Java: "#b07219", Ruby: "#701516",
};
