"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import {
  Layers,
  FileText,
  Network,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  MessageSquare,
  AlertTriangle,
  Folder,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Sparkles,
  Code2,
  GitFork,
  Star,
  CircleDot,
  Search,
  ArrowRight,
  Info,
} from "lucide-react";
import type { RepoAnalysisResult, ArchitectureGraphNode } from "@/core/analysis/types";

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#f7df1e",
  Python: "#3776ab",
  HTML: "#e34f26",
  CSS: "#563d7c",
  SCSS: "#c6538c",
  Rust: "#dea584",
  Go: "#00add8",
  JSON: "#cbcb41",
  Markdown: "#083fa1",
  C: "#555555",
  "C++": "#f34b7d",
  Java: "#b07219",
  Ruby: "#701516",
  PHP: "#4f5d95",
  Shell: "#89e051",
  Haml: "#ece2a9",
  Vue: "#41b883",
  Svelte: "#ff3e00",
  Swift: "#f05138",
  Kotlin: "#a97bff",
  Dart: "#00b4ab",
};

export default function AnalysisPage() {
  const { owner, repo, defaultBranch } = useActiveRepo();
  const [activeTab, setActiveTab] = useState<"overview" | "structure" | "graph" | "dependencies">("overview");
  const [data, setData] = useState<RepoAnalysisResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingAi, setLoadingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Graph interaction state
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Dependency filtering state
  const [depQuery, setDepQuery] = useState("");
  const [depEcosystemFilter, setDepEcosystemFilter] = useState<string>("all");
  const [depTypeFilter, setDepTypeFilter] = useState<string>("all");

  useEffect(() => {
    let ignore = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
        const headers: Record<string, string> = {};
        if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

        const res = await fetch(`/api/repos/${owner}/${repo}/analysis`, { headers });
        const json = await res.json();
        if (!ignore) {
          if (!res.ok) {
            throw new Error(json.error?.message || "Failed to load repository analysis");
          }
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

  const fetchAnalysis = async (forceRefresh = false, withAi = false) => {
    if (withAi) setLoadingAi(true);
    else setLoading(true);
    setError(null);

    try {
      const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
      const headers: Record<string, string> = {};
      if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

      const params = new URLSearchParams();
      if (forceRefresh) params.set("refresh", "true");
      if (withAi || data?.aiInsights) params.set("includeAi", "true");

      const res = await fetch(`/api/repos/${owner}/${repo}/analysis?${params.toString()}`, { headers });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || "Failed to load repository analysis");
      }
      setData(json);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
      setLoadingAi(false);
    }
  };

  // Selected node connections for graph
  const selectedNodeInfo = useMemo(() => {
    if (!data || !selectedNodeId) return null;
    const node = data.graph.nodes.find((n) => n.id === selectedNodeId);
    if (!node) return null;

    const outbound = data.graph.edges.filter((e) => e.source === selectedNodeId);
    const inbound = data.graph.edges.filter((e) => e.target === selectedNodeId);

    return { node, outbound, inbound };
  }, [data, selectedNodeId]);

  // Filtered dependencies
  const filteredDependencies = useMemo(() => {
    if (!data) return [];
    return data.dependencies.filter((dep) => {
      const matchesSearch =
        depQuery === "" ||
        dep.name.toLowerCase().includes(depQuery.toLowerCase()) ||
        dep.version.toLowerCase().includes(depQuery.toLowerCase());
      const matchesEco =
        depEcosystemFilter === "all" || dep.ecosystem.toLowerCase() === depEcosystemFilter.toLowerCase();
      const matchesType = depTypeFilter === "all" || dep.type === depTypeFilter;
      return matchesSearch && matchesEco && matchesType;
    });
  }, [data, depQuery, depEcosystemFilter, depTypeFilter]);

  const availableEcosystems = useMemo(() => {
    if (!data) return [];
    const set = new Set(data.dependencies.map((d) => d.ecosystem));
    return Array.from(set);
  }, [data]);

  return (
    <div className="flex flex-col h-full bg-[var(--color-bg-base)] overflow-y-auto">
      {/* Header Bar */}
      <div
        className="p-6 border-b border-[var(--color-border-default)] flex-shrink-0"
        style={{ background: "var(--color-bg-surface)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xl sm:text-2xl font-bold tracking-tight text-white flex items-center gap-2">
                <span>{owner}</span>
                <span className="text-slate-500">/</span>
                <span className="text-cyan-400">{repo}</span>
              </span>

              <a
                href={`https://github.com/${owner}/${repo}`}
                target="_blank"
                rel="noreferrer"
                className="text-slate-400 hover:text-white transition-colors"
                title="View on GitHub"
              >
                <ExternalLink className="w-4 h-4" />
              </a>

              <span className="text-xs px-2.5 py-0.5 rounded-full font-medium bg-[var(--color-bg-chip)] text-[var(--color-brand-primary)] border border-[var(--color-border-accent)]">
                Branch: {data?.defaultBranch || defaultBranch}
              </span>

              {data?.health && (
                <span
                  className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${
                    data.health.healthScore >= 80
                      ? "bg-emerald-950/40 text-emerald-400 border-emerald-800/40"
                      : data.health.healthScore >= 50
                      ? "bg-amber-950/40 text-amber-400 border-amber-800/40"
                      : "bg-red-950/40 text-red-400 border-red-800/40"
                  }`}
                >
                  Health: {data.health.healthScore}/100
                </span>
              )}
            </div>

            {/* Live GitHub stats pills */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
              {data && (
                <>
                  <span className="flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400/20" />
                    <strong className="text-slate-200">{data.stars.toLocaleString()}</strong> stars
                  </span>
                  <span className="text-slate-600">•</span>
                  <span className="flex items-center gap-1">
                    <GitFork className="w-3.5 h-3.5 text-slate-400" />
                    <strong className="text-slate-200">{data.forks.toLocaleString()}</strong> forks
                  </span>
                  <span className="text-slate-600">•</span>
                  <span className="flex items-center gap-1">
                    <CircleDot className="w-3.5 h-3.5 text-cyan-400" />
                    <strong className="text-slate-200">{data.openIssuesCount.toLocaleString()}</strong> issues
                  </span>
                  {data.health.licenseName && (
                    <>
                      <span className="text-slate-600">•</span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[11px]">
                        ⚖️ {data.health.licenseName}
                      </span>
                    </>
                  )}
                  {data.language && (
                    <>
                      <span className="text-slate-600">•</span>
                      <span className="flex items-center gap-1">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ background: LANGUAGE_COLORS[data.language] || "#00b4d8" }}
                        />
                        <span className="text-slate-300">{data.language}</span>
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => fetchAnalysis(true, false)}
              disabled={loading || loadingAi}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--color-bg-card)] border border-[var(--color-border-default)] hover:border-[var(--color-border-accent)] text-[var(--color-text-secondary)] hover:text-white transition-all cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>

            {!data?.aiInsights && (
              <button
                onClick={() => fetchAnalysis(false, true)}
                disabled={loading || loadingAi}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-cyan-500/20 to-blue-500/20 hover:from-cyan-500/30 hover:to-blue-500/30 border border-cyan-400/40 text-cyan-300 transition-all cursor-pointer shadow-sm"
              >
                <Sparkles className={`w-3.5 h-3.5 ${loadingAi ? "animate-spin text-cyan-400" : ""}`} />
                <span>{loadingAi ? "Analyzing..." : "Generate AI Insights"}</span>
              </button>
            )}

            <Link
              href="/app/chat"
              className="btn-brand text-xs py-1.5 px-3.5 no-underline flex items-center gap-1.5"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat With Repo</span>
            </Link>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 mt-5 border-t border-[var(--color-border-muted)] pt-3 overflow-x-auto">
          {[
            { id: "overview", label: "Overview & Health", icon: Layers },
            { id: "structure", label: "Code Structure & Hotspots", icon: FileText },
            { id: "graph", label: "Architecture Graph", icon: Network },
            {
              id: "dependencies",
              label: `Dependencies & Security (${data?.dependencies.length || 0})`,
              icon: ShieldCheck,
            },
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

      {/* Main Container */}
      <div className="p-6 max-w-7xl mx-auto w-full space-y-6">
        {loading && (
          <div className="p-12 text-center space-y-3 rounded-2xl bg-[var(--color-bg-surface)] border border-[var(--color-border-default)]">
            <RefreshCw className="w-8 h-8 mx-auto text-[var(--color-brand-primary)] animate-spin" />
            <div className="text-sm font-semibold text-white">
              Analyzing repository live data for {owner}/{repo}...
            </div>
            <div className="text-xs text-[var(--color-text-secondary)]">
              Fetching GitHub metadata, parsing AST file structures, scanning OSV.dev advisories, and assembling import topology...
            </div>
          </div>
        )}

        {error && (
          error.toLowerCase().includes("rate limit") || error.includes("GITHUB_RATE_LIMITED") ? (
            <div className="p-6 rounded-2xl bg-amber-950/30 border border-amber-600/40 space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-amber-300">GitHub API Rate Limit Reached</div>
                  <p className="text-xs text-amber-200/90 leading-relaxed">
                    Unauthenticated GitHub requests are capped at 60/hr. To analyze this repository, add a Personal Access Token in{" "}
                    <Link href="/app/settings" className="underline font-semibold text-white">
                      Settings
                    </Link>{" "}
                    or configure <code className="font-mono text-cyan-300">GITHUB_TOKEN</code> in your environment for 5,000 req/hr.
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
                  onClick={() => fetchAnalysis(true)}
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
                { label: "Total Repository Files", value: data.stats.totalFiles.toLocaleString(), icon: <FileText className="w-4 h-4 text-cyan-400" /> },
                { label: "Lines of Code (Parsed)", value: data.stats.linesOfCode.toLocaleString(), icon: <Code2 className="w-4 h-4 text-blue-400" /> },
                { label: "AST Parsed Symbols", value: data.stats.symbolCount.toLocaleString(), icon: <Sparkles className="w-4 h-4 text-amber-400" /> },
                { label: "Declared Dependencies", value: data.stats.dependenciesCount.toLocaleString(), icon: <ShieldCheck className="w-4 h-4 text-emerald-400" /> },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-4 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] hover:border-[var(--color-border-accent)] transition-colors"
                >
                  <div className="flex items-center justify-between text-xs text-[var(--color-text-tertiary)] mb-1.5">
                    <span>{stat.label}</span>
                    <span>{stat.icon}</span>
                  </div>
                  <p className="text-2xl font-bold tracking-tight text-white m-0">
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            {/* TAB 1: OVERVIEW & HEALTH */}
            {activeTab === "overview" && (
              <div className="space-y-6 animate-fade-in">
                {/* Health & Contributor Readiness Card */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-white m-0 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <span>Contributor Readiness & Community Health</span>
                      </h3>
                      <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                        Open-source standards evaluation based on project manifests and structure
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="text-right">
                        <div className="text-xs text-[var(--color-text-tertiary)]">Overall Health Score</div>
                        <div className="text-base font-bold text-white">{data.health.healthScore}/100</div>
                      </div>
                      <div className="w-12 h-12 rounded-full bg-slate-900 border-2 border-cyan-400/50 flex items-center justify-center font-bold text-cyan-300 text-sm">
                        {data.health.healthScore}%
                      </div>
                    </div>
                  </div>

                  {/* Checklist grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2">
                    {data.health.checks.map((chk) => (
                      <div
                        key={chk.id}
                        className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                          chk.passed
                            ? "bg-emerald-950/20 border-emerald-800/40 text-emerald-300"
                            : "bg-slate-900/40 border-slate-800/60 text-slate-400"
                        }`}
                      >
                        {chk.passed ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-slate-500 flex-shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="text-xs font-semibold leading-tight">{chk.label}</div>
                          <div className="text-[10px] text-slate-500 mt-0.5 capitalize">
                            {chk.passed ? "Verified" : `Missing (${chk.importance} priority)`}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Deterministic Language Distribution Bar */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold m-0 text-white">Language Composition</h3>
                      <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                        Deterministic distribution calculated from parsed source files
                      </p>
                    </div>
                    <span className="text-xs text-[var(--color-text-tertiary)] font-mono">
                      {data.languages.length} languages
                    </span>
                  </div>

                  {/* Progress bar */}
                  <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-800/80">
                    {data.languages.map((l) => (
                      <div
                        key={l.name}
                        style={{
                          width: `${Math.max(l.percentage, 1.5)}%`,
                          background: LANGUAGE_COLORS[l.name] || "#00b4d8",
                        }}
                        title={`${l.name}: ${l.percentage}%`}
                      />
                    ))}
                  </div>

                  {/* Legend items */}
                  <div className="flex flex-wrap items-center gap-5 text-xs text-[var(--color-text-secondary)]">
                    {data.languages.map((l) => (
                      <div key={l.name} className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ background: LANGUAGE_COLORS[l.name] || "#00b4d8" }}
                        />
                        <span className="font-medium text-white">{l.name}</span>
                        <span className="text-slate-400">{l.percentage}%</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* AI / Architectural Insights Section */}
                <div className="p-6 rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-cyan-950/20 via-[#0d1726]/60 to-[#0a1120] space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-cyan-400" />
                      <h4 className="text-sm font-bold text-cyan-300 m-0">
                        Architectural Synthesis & Design Patterns
                      </h4>
                    </div>

                    {!data.aiInsights && (
                      <button
                        onClick={() => fetchAnalysis(false, true)}
                        disabled={loadingAi}
                        className="text-xs px-3 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-400/30 transition-all cursor-pointer flex items-center gap-1.5"
                      >
                        <Sparkles className={`w-3 h-3 ${loadingAi ? "animate-spin" : ""}`} />
                        <span>{loadingAi ? "Analyzing..." : "Generate AI Insights"}</span>
                      </button>
                    )}
                  </div>

                  {data.aiInsights ? (
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-xs px-2.5 py-0.5 rounded-full font-mono font-medium bg-cyan-900/40 text-cyan-200 border border-cyan-500/30">
                          Style: {data.aiInsights.architecturalStyle}
                        </span>
                      </div>

                      <p className="text-xs sm:text-sm text-slate-300 leading-relaxed m-0">
                        {data.aiInsights.summary}
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                        <div className="p-3.5 rounded-xl bg-slate-900/50 border border-white/[0.06] space-y-2">
                          <div className="text-xs font-semibold text-cyan-300">Key Data Flow</div>
                          <p className="text-xs text-slate-400 leading-relaxed m-0">
                            {data.aiInsights.keyDataFlow}
                          </p>
                        </div>

                        <div className="p-3.5 rounded-xl bg-slate-900/50 border border-white/[0.06] space-y-2">
                          <div className="text-xs font-semibold text-emerald-300">Recommended Contribution Areas</div>
                          <ul className="text-xs text-slate-400 space-y-1 pl-4 list-disc m-0">
                            {data.aiInsights.recommendedContributionAreas.map((area, i) => (
                              <li key={i}>{area}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {data.aiInsights.coreModules.length > 0 && (
                        <div className="space-y-2 pt-1">
                          <div className="text-xs font-semibold text-slate-300">Core Subsystems & Responsibilities</div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {data.aiInsights.coreModules.map((mod) => (
                              <div
                                key={mod.name}
                                className="p-2.5 rounded-lg bg-slate-900/40 border border-white/[0.04] space-y-1"
                              >
                                <div className="text-xs font-mono font-bold text-cyan-400 truncate">{mod.name}</div>
                                <div className="text-[11px] text-slate-400 leading-normal">{mod.purpose}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                      {data.description || `${owner}/${repo} is an active open-source codebase.`} It contains{" "}
                      <strong className="text-white">{data.stats.totalFiles} files</strong> across{" "}
                      <strong className="text-white">{data.stats.moduleCount} major directories</strong>, with{" "}
                      <strong className="text-white">{data.stats.symbolCount} parsed symbols</strong> (functions, classes, interfaces). Primary languages are{" "}
                      <strong className="text-white">
                        {data.languages.map((l) => `${l.name} (${l.percentage}%)`).join(", ") || "mixed"}.
                      </strong>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: CODE STRUCTURE & HOTSPOTS */}
            {activeTab === "structure" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
                {/* Directory Modules */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold m-0 text-white">Top-Level Directory Modules</h3>
                      <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                        File distribution across high-level architecture folders
                      </p>
                    </div>
                    <span className="text-xs text-slate-400 font-mono">{data.structure.length} directories</span>
                  </div>

                  <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                    {data.structure.length > 0 ? (
                      data.structure.map((item) => (
                        <div
                          key={item.directory}
                          className="p-3 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] hover:border-cyan-500/40 transition-colors flex items-center justify-between"
                        >
                          <div className="flex items-center gap-2.5">
                            <Folder className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                            <span className="text-xs font-mono text-cyan-300 font-semibold truncate max-w-[240px]">
                              {item.directory}
                            </span>
                          </div>
                          <span className="text-[11px] text-[var(--color-text-tertiary)] font-mono">
                            {item.moduleCount} files
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-slate-400 py-4 text-center">No subdirectories detected.</div>
                    )}
                  </div>
                </div>

                {/* Complexity & Churn Hotspots */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold m-0 text-white">Code Hotspots</h3>
                    <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                      Largest parsed source files by lines of code and AST symbols
                    </p>
                  </div>

                  <div className="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
                    {data.hotspots.length > 0 ? (
                      data.hotspots.map((hotspot, idx) => (
                        <div
                          key={hotspot.path}
                          className="p-3.5 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] hover:border-cyan-500/40 transition-all space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="text-[10px] w-4 h-4 rounded-full bg-slate-800 text-slate-400 flex items-center justify-center font-mono">
                                {idx + 1}
                              </span>
                              <span className="text-xs font-mono text-white font-medium truncate">
                                {hotspot.path}
                              </span>
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--color-bg-chip)] text-[var(--color-brand-primary)] font-mono flex-shrink-0">
                              {hotspot.language}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[11px]">
                            <div className="flex items-center gap-3">
                              <span className="text-cyan-400 font-mono">📄 {hotspot.lines} lines</span>
                              <span className="text-amber-400 font-mono">⚡ {hotspot.symbols} symbols</span>
                            </div>

                            <Link
                              href={`/app/chat?file=${encodeURIComponent(hotspot.path)}`}
                              className="text-[11px] text-cyan-400 hover:text-cyan-300 font-medium flex items-center gap-1 transition-colors"
                            >
                              <span>Explain in Chat</span>
                              <ArrowRight className="w-3 h-3" />
                            </Link>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-slate-400 py-4 text-center">No parsed source files found.</div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: NATIVE SVG ARCHITECTURE IMPORT GRAPH */}
            {activeTab === "graph" && (
              <div className="space-y-4 animate-fade-in">
                <div className="p-6 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold m-0 text-white flex items-center gap-2">
                        <Network className="w-4 h-4 text-cyan-400" />
                        <span>Interactive Architecture Import Graph</span>
                      </h3>
                      <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                        Deterministic topology constructed from AST import declarations across directories
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">Click any node to inspect connections</span>
                      {selectedNodeId && (
                        <button
                          onClick={() => setSelectedNodeId(null)}
                          className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 hover:text-white transition-all cursor-pointer"
                        >
                          Reset Selection
                        </button>
                      )}
                    </div>
                  </div>

                  {/* SVG Canvas Area */}
                  <div className="relative w-full rounded-xl bg-[#070c17] border border-white/[0.06] overflow-hidden flex items-center justify-center p-4">
                    {data.graph.nodes.length > 0 ? (
                      <svg
                        viewBox="0 0 800 460"
                        className="w-full h-auto max-h-[500px] select-none"
                        style={{ filter: "drop-shadow(0 0 20px rgba(0,0,0,0.5))" }}
                      >
                        <defs>
                          <marker
                            id="arrow"
                            viewBox="0 0 10 10"
                            refX="25"
                            refY="5"
                            markerWidth="6"
                            markerHeight="6"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#00b4d8" />
                          </marker>
                          <marker
                            id="arrow-dim"
                            viewBox="0 0 10 10"
                            refX="25"
                            refY="5"
                            markerWidth="6"
                            markerHeight="6"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#334155" />
                          </marker>
                        </defs>

                        {/* Render Edges */}
                        {data.graph.edges.map((edge) => {
                          const src = data.graph.nodes.find((n) => n.id === edge.source);
                          const tgt = data.graph.nodes.find((n) => n.id === edge.target);
                          if (!src || !tgt || src.x === undefined || src.y === undefined || tgt.x === undefined || tgt.y === undefined) {
                            return null;
                          }

                          const isHighlighted =
                            !selectedNodeId ||
                            selectedNodeId === edge.source ||
                            selectedNodeId === edge.target;

                          const midX = (src.x + tgt.x) / 2;
                          const midY = (src.y + tgt.y) / 2;
                          const dx = tgt.x - src.x;
                          const dy = tgt.y - src.y;
                          const len = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
                          const curveOffset = 25;
                          const cx = midX - (dy / len) * curveOffset;
                          const cy = midY + (dx / len) * curveOffset;

                          return (
                            <path
                              key={`${edge.source}->${edge.target}`}
                              d={`M ${src.x} ${src.y} Q ${cx} ${cy} ${tgt.x} ${tgt.y}`}
                              fill="none"
                              stroke={isHighlighted ? (selectedNodeId ? "#00b4d8" : "rgba(0,180,216,0.4)") : "#1e293b"}
                              strokeWidth={isHighlighted ? (selectedNodeId ? 2.5 : 1.5) : 1}
                              strokeDasharray={isHighlighted ? undefined : "3 3"}
                              markerEnd={isHighlighted ? "url(#arrow)" : "url(#arrow-dim)"}
                              opacity={isHighlighted ? 0.9 : 0.25}
                              className="transition-all duration-300"
                            />
                          );
                        })}

                        {/* Render Nodes */}
                        {data.graph.nodes.map((node) => {
                          if (node.x === undefined || node.y === undefined) return null;
                          const isSelected = selectedNodeId === node.id;
                          const isConnected =
                            !selectedNodeId ||
                            isSelected ||
                            data.graph.edges.some(
                              (e) =>
                                (e.source === selectedNodeId && e.target === node.id) ||
                                (e.target === selectedNodeId && e.source === node.id)
                            );

                          return (
                            <g
                              key={node.id}
                              transform={`translate(${node.x}, ${node.y})`}
                              onClick={() => setSelectedNodeId(isSelected ? null : node.id)}
                              className="cursor-pointer group"
                            >
                              {/* Pulse ring on selected */}
                              {isSelected && (
                                <circle
                                  r="26"
                                  fill="none"
                                  stroke="#00b4d8"
                                  strokeWidth="2"
                                  className="animate-ping opacity-30"
                                />
                              )}

                              {/* Base node circle */}
                              <circle
                                r="20"
                                fill={isSelected ? "#00b4d8" : node.isCore ? "#0f2b48" : "#0d1b2a"}
                                stroke={isSelected ? "#ffffff" : isConnected ? (node.isCore ? "#00b4d8" : "#38bdf8") : "#334155"}
                                strokeWidth={isSelected ? 3 : node.isCore ? 2.5 : 1.5}
                                opacity={isConnected ? 1 : 0.3}
                                className="transition-all duration-300 group-hover:scale-110"
                              />

                              {/* Inner dot or icon */}
                              <circle
                                r="4"
                                fill={isSelected ? "#ffffff" : node.isCore ? "#38bdf8" : "#94a3b8"}
                                opacity={isConnected ? 1 : 0.3}
                              />

                              {/* Node Label */}
                              <text
                                y="32"
                                textAnchor="middle"
                                fill={isSelected ? "#38bdf8" : isConnected ? "#f1f5f9" : "#64748b"}
                                fontSize="11"
                                fontWeight={isSelected || node.isCore ? "bold" : "normal"}
                                fontFamily="monospace"
                                opacity={isConnected ? 1 : 0.4}
                                className="pointer-events-none"
                              >
                                {node.label}
                              </text>

                              {/* Node file count pill */}
                              <text
                                y="44"
                                textAnchor="middle"
                                fill="#64748b"
                                fontSize="9"
                                fontFamily="monospace"
                                className="pointer-events-none"
                              >
                                {node.fileCount} files
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    ) : (
                      <div className="py-12 text-center text-xs text-slate-400">
                        No directory topology detected.
                      </div>
                    )}
                  </div>

                  {/* Selected Node Inspector Panel */}
                  {selectedNodeInfo && (
                    <div className="p-4 rounded-xl bg-slate-900/70 border border-cyan-500/30 space-y-3 animate-fade-in">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Folder className="w-4 h-4 text-cyan-400" />
                          <span className="text-sm font-bold text-white font-mono">
                            {selectedNodeInfo.node.label}
                          </span>
                          <span className="text-xs px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 font-mono">
                            {selectedNodeInfo.node.fileCount} files
                          </span>
                        </div>

                        <Link
                          href={`/app/chat?q=Explain+architecture+and+role+of+${encodeURIComponent(selectedNodeInfo.node.label)}`}
                          className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium"
                        >
                          <span>Ask AI About this Module</span>
                          <ArrowRight className="w-3 h-3" />
                        </Link>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="p-3 rounded-lg bg-black/40 border border-white/[0.04] space-y-1">
                          <div className="text-[11px] text-slate-400">Depends on ({selectedNodeInfo.outbound.length})</div>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {selectedNodeInfo.outbound.length > 0 ? (
                              selectedNodeInfo.outbound.map((e) => (
                                <span
                                  key={e.target}
                                  className="px-2 py-0.5 rounded bg-slate-800 text-cyan-300 font-mono text-[11px]"
                                >
                                  {e.target} ({e.weight})
                                </span>
                              ))
                            ) : (
                              <span className="text-slate-500">None detected</span>
                            )}
                          </div>
                        </div>

                        <div className="p-3 rounded-lg bg-black/40 border border-white/[0.04] space-y-1">
                          <div className="text-[11px] text-slate-400">Imported by ({selectedNodeInfo.inbound.length})</div>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {selectedNodeInfo.inbound.length > 0 ? (
                              selectedNodeInfo.inbound.map((e) => (
                                <span
                                  key={e.source}
                                  className="px-2 py-0.5 rounded bg-slate-800 text-emerald-300 font-mono text-[11px]"
                                >
                                  {e.source} ({e.weight})
                                </span>
                              ))
                            ) : (
                              <span className="text-slate-500">None detected</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: DEPENDENCIES & OSV.DEV SECURITY */}
            {activeTab === "dependencies" && (
              <div className="space-y-6 animate-fade-in">
                {/* Live OSV.dev Status Card */}
                {data.security.status === "clean" ? (
                  <div className="p-5 rounded-2xl border border-emerald-800/40 bg-emerald-950/20 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <ShieldCheck className="w-6 h-6 text-emerald-400 flex-shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-sm font-bold text-emerald-300 m-0">
                          OSV.dev Security Status: Clean
                        </h4>
                        <p className="text-xs text-emerald-200/80 mt-1 leading-relaxed m-0">
                          Scanned {data.security.scannedCount} declared packages against the live OSV.dev vulnerability database. Zero known CVEs or security advisories reported.
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-emerald-900/40 text-emerald-300 border border-emerald-700/40 flex-shrink-0">
                      Live Verified
                    </span>
                  </div>
                ) : (
                  <div className="p-5 rounded-2xl border border-amber-800/40 bg-amber-950/20 space-y-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <ShieldAlert className="w-6 h-6 text-amber-400 flex-shrink-0 mt-0.5" />
                        <div>
                          <h4 className="text-sm font-bold text-amber-300 m-0">
                            {data.security.vulnerabilities.length} Potential Security Advisories Detected
                          </h4>
                          <p className="text-xs text-amber-200/80 mt-1 leading-relaxed m-0">
                            Reported by OSV.dev open-source vulnerability database for matching package versions.
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-amber-900/40 text-amber-300 border border-amber-700/40 flex-shrink-0">
                        Action Recommended
                      </span>
                    </div>

                    <div className="space-y-2.5 pt-2">
                      {data.security.vulnerabilities.map((vuln) => (
                        <div
                          key={vuln.id}
                          className="p-3.5 rounded-xl bg-slate-900/60 border border-amber-500/30 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded font-mono ${
                                  vuln.severity === "CRITICAL"
                                    ? "bg-red-900 text-red-200"
                                    : vuln.severity === "HIGH"
                                    ? "bg-orange-900 text-orange-200"
                                    : "bg-amber-900 text-amber-200"
                                }`}
                              >
                                {vuln.severity}
                              </span>
                              <span className="text-xs font-mono font-bold text-white">{vuln.id}</span>
                              <span className="text-xs text-slate-400">in {vuln.affectedPackage}</span>
                            </div>

                            {vuln.fixedVersion && (
                              <span className="text-[11px] font-mono text-emerald-400">
                                Fixed in: {vuln.fixedVersion}
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-slate-300 m-0 leading-relaxed">{vuln.summary}</p>

                          {vuln.url && (
                            <a
                              href={vuln.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11px] text-cyan-400 hover:underline inline-flex items-center gap-1"
                            >
                              <span>View advisory details</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Declared Dependencies List */}
                <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold m-0 text-white">
                        Declared Dependencies ({filteredDependencies.length} / {data.dependencies.length})
                      </h3>
                      <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                        Extracted from package.json, requirements.txt, pyproject.toml, Cargo.toml, go.mod
                      </p>
                    </div>

                    {/* Filter controls */}
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={depQuery}
                          onChange={(e) => setDepQuery(e.target.value)}
                          placeholder="Filter packages..."
                          className="pl-8 pr-3 py-1.5 rounded-lg text-xs bg-slate-900 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                        />
                      </div>

                      {availableEcosystems.length > 1 && (
                        <select
                          value={depEcosystemFilter}
                          onChange={(e) => setDepEcosystemFilter(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg text-xs bg-slate-900 border border-slate-700 text-slate-300 focus:outline-none focus:border-cyan-400"
                        >
                          <option value="all">All Ecosystems</option>
                          {availableEcosystems.map((eco) => (
                            <option key={eco} value={eco}>
                              {eco}
                            </option>
                          ))}
                        </select>
                      )}

                      <select
                        value={depTypeFilter}
                        onChange={(e) => setDepTypeFilter(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg text-xs bg-slate-900 border border-slate-700 text-slate-300 focus:outline-none focus:border-cyan-400"
                      >
                        <option value="all">All Types</option>
                        <option value="runtime">Runtime</option>
                        <option value="dev">Dev</option>
                      </select>
                    </div>
                  </div>

                  {filteredDependencies.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 max-h-[500px] overflow-y-auto pr-1">
                      {filteredDependencies.map((dep, idx) => (
                        <div
                          key={`${dep.ecosystem}-${dep.name}-${idx}`}
                          className="p-3 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] hover:border-cyan-500/40 transition-colors space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-mono font-bold text-white truncate" title={dep.name}>
                              {dep.name}
                            </span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300 border border-slate-700">
                              {dep.version}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span className="capitalize">{dep.ecosystem}</span>
                            <span
                              className={`px-1.5 py-0.2 rounded font-medium ${
                                dep.type === "runtime"
                                  ? "text-emerald-400 bg-emerald-950/40"
                                  : "text-slate-400 bg-slate-800/40"
                              }`}
                            >
                              {dep.type}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-8 text-center text-xs text-slate-400">
                      {data.dependencies.length === 0
                        ? "No external package manifests found in repository root."
                        : "No dependencies matched your filters."}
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
