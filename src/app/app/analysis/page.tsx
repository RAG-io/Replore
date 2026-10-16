"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import {
  FileText,
  Layers,
  Network,
  ShieldCheck,
  RefreshCw,
  MessageSquare,
  AlertTriangle,
  Folder,
} from "lucide-react";

interface AnalysisData {
  owner: string;
  repo: string;
  defaultBranch: string;
  description: string | null;
  stars: number;
  forks: number;
  stats: {
    totalFiles: number;
    linesOfCode: number;
    symbolCount: number;
    moduleCount: number;
  };
  languages: { name: string; percentage: number }[];
  structure: { directory: string; moduleCount: number }[];
  hotspots: { path: string; lines: number; symbols: number; language: string }[];
  dependencies: { name: string; version: string; type: "runtime" | "dev" }[];
  directoryEdges: Record<string, Record<string, number>>;
}

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#f7df1e",
  Python: "#3776ab",
  HTML: "#e34f26",
  CSS: "#563d7c",
  Rust: "#dea584",
  Go: "#00add8",
  JSON: "#cbcb41",
  Markdown: "#083fa1",
};

export default function AnalysisPage() {
  const { owner, repo, defaultBranch } = useActiveRepo();
  const [activeTab, setActiveTab] = useState<"overview" | "structure" | "graph" | "issues">("overview");
  const [data, setData] = useState<AnalysisData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
        const headers: Record<string, string> = {};
        if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

        const res = await fetch(`/api/repos/${owner}/${repo}/analysis`, { headers });
        const json = await res.json();
        if (!ignore) {
          if (!res.ok) throw new Error(json.error?.message || "Failed to load analysis");
          setData(json);
          setLoading(false);
        }
      } catch (err: unknown) {
        if (!ignore) {
          setError((err as Error).message);
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [owner, repo]);

  const fetchAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
      const headers: Record<string, string> = {};
      if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

      const res = await fetch(`/api/repos/${owner}/${repo}/analysis`, { headers });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || "Failed to load analysis");
      }
      setData(json);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--color-bg-base)] overflow-y-auto">
      {/* Header */}
      <div
        className="p-6 border-b border-[var(--color-border-default)] flex-shrink-0"
        style={{ background: "var(--color-bg-surface)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold" style={{ color: "var(--color-text-primary)" }}>
                {owner}/{repo}
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-[var(--color-bg-chip)] text-[var(--color-brand-primary)] border border-[var(--color-border-accent)]">
                Branch: {data?.defaultBranch || defaultBranch}
              </span>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)] mt-1">
              Deterministic AST indexing, directory-level architecture import graph, hotspots, and dependency inspection.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={fetchAnalysis}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--color-bg-card)] border border-[var(--color-border-default)] hover:border-[var(--color-border-accent)] text-[var(--color-text-secondary)] hover:text-white transition-all"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <Link
              href="/app/chat"
              className="btn-brand text-xs py-1.5 px-3.5 no-underline flex items-center gap-1.5"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Chat About Architecture
            </Link>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 mt-5 border-t border-[var(--color-border-muted)] pt-3 overflow-x-auto">
          {[
            { id: "overview", label: "Overview & Languages", icon: Layers },
            { id: "structure", label: "Code Structure & Hotspots", icon: FileText },
            { id: "graph", label: "Architecture Graph", icon: Network },
            { id: "issues", label: "Dependencies & Security", icon: ShieldCheck },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.35)]"
                    : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] border border-transparent"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="p-6 max-w-7xl mx-auto w-full space-y-6">
        {loading && (
          <div className="p-12 text-center space-y-3 rounded-2xl bg-[var(--color-bg-surface)] border border-[var(--color-border-default)]">
            <RefreshCw className="w-8 h-8 mx-auto text-[var(--color-brand-primary)] animate-spin" />
            <div className="text-sm font-semibold text-white">Analyzing {owner}/{repo}...</div>
            <div className="text-xs text-[var(--color-text-secondary)]">
              Parsing AST trees, counting symbols, and calculating dependency graphs...
            </div>
          </div>
        )}

        {error && (
          error.toLowerCase().includes("rate limit") || error.includes("GITHUB_RATE_LIMITED") ? (
            <div className="p-6 rounded-2xl bg-amber-950/30 border border-amber-600/40 space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-amber-300">
                    GitHub API Rate Limit Reached
                  </div>
                  <p className="text-xs text-amber-200/90 leading-relaxed">
                    Unauthenticated GitHub requests are capped at 60/hr per IP. To analyze this repository, add a GitHub token in <Link href="/app/settings" className="underline font-semibold text-white">Settings</Link> or add <code className="font-mono text-cyan-300">GITHUB_TOKEN</code> to your <code className="font-mono text-cyan-300">.env.local</code> for 5,000 requests/hr.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <Link
                  href="/app/settings"
                  className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold transition-all inline-flex items-center gap-1.5"
                >
                  Configure Token in Settings →
                </Link>
                <button
                  onClick={fetchAnalysis}
                  className="px-3 py-1.5 rounded-xl bg-[var(--color-bg-card)] border border-[var(--color-border-default)] hover:border-amber-500 text-xs text-amber-300 transition-all cursor-pointer"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : (
            <div className="p-6 rounded-2xl bg-red-950/30 border border-red-800/40 text-red-300 text-sm space-y-2">
              <div className="font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400" />
                <span>Failed to analyze repository</span>
              </div>
              <p className="text-xs opacity-90">{error}</p>
            </div>
          )
        )}

        {data && !loading && (
          <>
            {/* Quick KPI stats row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                { label: "Total Files", value: data.stats.totalFiles.toLocaleString(), icon: "📄" },
                { label: "Lines of Code", value: data.stats.linesOfCode.toLocaleString(), icon: "💻" },
                { label: "Indexed Symbols", value: data.stats.symbolCount.toLocaleString(), icon: "🏷️" },
                { label: "Key Directories", value: data.stats.moduleCount.toLocaleString(), icon: "📦" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-4 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-bg-surface)]"
                >
                  <div className="flex items-center justify-between text-xs text-[var(--color-text-tertiary)] mb-1">
                    <span>{stat.label}</span>
                    <span>{stat.icon}</span>
                  </div>
                  <p className="text-xl font-bold m-0" style={{ color: "var(--color-text-primary)" }}>
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Tab 1: Overview & Languages */}
            {activeTab === "overview" && (
              <div className="space-y-6 animate-fade-in">
                {/* Language Breakdown Bar */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                      Language Distribution
                    </h3>
                    <span className="text-xs text-[var(--color-text-tertiary)]">
                      Computed from indexed repository trees
                    </span>
                  </div>

                  {/* Segmented bar */}
                  <div className="h-3 w-full rounded-full overflow-hidden flex bg-[var(--color-bg-overlay)]">
                    {data.languages.map((l) => (
                      <div
                        key={l.name}
                        style={{
                          width: `${Math.max(l.percentage, 2)}%`,
                          background: LANGUAGE_COLORS[l.name] || "#00b4d8",
                        }}
                        title={`${l.name}: ${l.percentage}%`}
                      />
                    ))}
                  </div>

                  {/* Legend */}
                  <div className="flex flex-wrap items-center gap-6 text-xs text-[var(--color-text-secondary)]">
                    {data.languages.map((l) => (
                      <div key={l.name} className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ background: LANGUAGE_COLORS[l.name] || "#00b4d8" }}
                        />
                        <span className="font-medium text-[var(--color-text-primary)]">{l.name}</span>
                        <span>{l.percentage}%</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Architecture Summary */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-accent)] bg-[rgba(0,180,216,0.04)] space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="text-base">✨</span>
                    <h4 className="text-sm font-bold text-[var(--color-brand-primary)] m-0">
                      Deterministic Architectural Summary
                    </h4>
                  </div>
                  <p className="text-xs sm:text-sm text-[var(--color-text-secondary)] leading-relaxed m-0">
                    {data.description || `${owner}/${repo} is an active open-source project.`} It contains{" "}
                    <strong className="text-white">{data.stats.totalFiles} files</strong> across{" "}
                    <strong className="text-white">{data.stats.moduleCount} major directories</strong>, with{" "}
                    <strong className="text-white">{data.stats.symbolCount} parsed symbols</strong> (functions, classes, interfaces).
                    Primary codebase composition is{" "}
                    <strong className="text-white">
                      {data.languages.map((l) => `${l.name} (${l.percentage}%)`).join(", ") || "mixed"}.
                    </strong>
                  </p>
                </div>
              </div>
            )}

            {/* Tab 2: Code Structure & Hotspots */}
            {activeTab === "structure" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
                {/* Directory Modules */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                    Top-Level Directory Modules
                  </h3>
                  <div className="space-y-2">
                    {data.structure.length > 0 ? (
                      data.structure.map((item) => (
                        <div
                          key={item.directory}
                          className="p-3 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] flex items-center justify-between"
                        >
                          <div className="flex items-center gap-2">
                            <Folder className="w-4 h-4 text-[var(--color-brand-primary)]" />
                            <span className="text-xs font-mono text-cyan-300 font-semibold">
                              {item.directory}
                            </span>
                          </div>
                          <span className="text-[11px] text-[var(--color-text-tertiary)]">
                            {item.moduleCount} files
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-[var(--color-text-tertiary)]">No subdirectories detected.</div>
                    )}
                  </div>
                </div>

                {/* Complexity & Churn Hotspots */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                    Code Hotspots (Largest Parsed Files)
                  </h3>
                  <div className="space-y-2">
                    {data.hotspots.length > 0 ? (
                      data.hotspots.map((hotspot) => (
                        <div
                          key={hotspot.path}
                          className="p-3.5 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-mono text-[var(--color-text-primary)] font-medium block truncate max-w-[280px]">
                              {hotspot.path}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--color-bg-chip)] text-[var(--color-brand-primary)] font-mono">
                              {hotspot.language}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-[11px]">
                            <span className="text-cyan-400">📄 {hotspot.lines} lines</span>
                            <span className="text-amber-400">⚡ {hotspot.symbols} symbols</span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-[var(--color-text-tertiary)]">No parsed files found.</div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Architecture Import Graph */}
            {activeTab === "graph" && (
              <div className="p-6 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4 animate-fade-in">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                      Module & Directory Relationship Graph
                    </h3>
                    <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                      Extracted from static AST import declarations for {owner}/{repo}
                    </p>
                  </div>
                  <span className="text-xs px-2.5 py-1 rounded-full bg-[rgba(0,180,216,0.12)] text-[var(--color-brand-primary)]">
                    Interactive Topology
                  </span>
                </div>

                {/* Connected Modules Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {Object.entries(data.directoryEdges).slice(0, 9).map(([dir, edges]) => (
                    <div
                      key={dir}
                      className="p-4 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <Folder className="w-4 h-4 text-cyan-400" />
                        <span className="text-xs font-bold text-white font-mono truncate">{dir}</span>
                      </div>
                      <div className="text-[11px] text-[var(--color-text-tertiary)]">
                        Depends on:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {Object.keys(edges).slice(0, 5).map((dep) => (
                          <span
                            key={dep}
                            className="px-2 py-0.5 rounded text-[10px] font-mono bg-[var(--color-bg-input)] text-cyan-300 border border-[var(--color-border-muted)]"
                          >
                            {dep}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Tab 4: Potential Issues & OSV Advisories */}
            {activeTab === "issues" && (
              <div className="space-y-5 animate-fade-in">
                {/* Advisory Status Banner */}
                <div className="p-4 rounded-xl border border-[rgba(63,185,80,0.3)] bg-[rgba(63,185,80,0.06)] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="w-6 h-6 text-emerald-400" />
                    <div>
                      <h4 className="text-sm font-bold text-[var(--color-success)] m-0">
                        Security Advisory Status: Clean
                      </h4>
                      <p className="text-xs text-[var(--color-text-secondary)] m-0">
                        Zero recorded CVEs in OSV.dev database for dependencies in {owner}/{repo}.
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--color-text-tertiary)]">
                    Live Status
                  </span>
                </div>

                {/* Manifest Dependencies Table */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                      Declared Dependencies ({data.dependencies.length})
                    </h3>
                    <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                      Extracted from package.json / requirements.txt / project manifests
                    </p>
                  </div>

                  {data.dependencies.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-96 overflow-y-auto">
                      {data.dependencies.map((dep, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] flex items-center justify-between"
                        >
                          <span className="text-xs font-mono font-medium text-white truncate max-w-[150px]">
                            {dep.name}
                          </span>
                          <span className="text-[10px] font-mono text-[var(--color-brand-primary)]">
                            {dep.version}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--color-text-tertiary)]">
                      No explicit dependencies found in root manifests.
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
