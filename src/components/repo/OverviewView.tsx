"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRepoSession } from "@/components/repo/RepoSessionProvider";
import { repoPath } from "@/lib/repo-params";
import {
  Star,
  GitFork,
  FileCode2,
  Folder,
  Layers,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Package,
  AlertTriangle,
  RotateCw,
  GitBranch,
  Scale,
  Calendar,
  Wrench,
  HelpCircle,
} from "lucide-react";
import type { RepoAnalysisResult } from "@/core/analysis/types";

// GitHub linguist language colors
const GITHUB_LANGUAGE_COLORS: Record<string, string> = {
  JavaScript: "#f1e05a",
  TypeScript: "#3178c6",
  Python: "#3572A5",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Rust: "#dea584",
  Go: "#00ADD8",
  "C++": "#f34b7d",
  C: "#555555",
  "C#": "#178600",
  Java: "#b07219",
  PHP: "#4F5D95",
  Ruby: "#701516",
  Swift: "#F05138",
  Kotlin: "#A97BFF",
  Dart: "#00B4AB",
  Shell: "#89e051",
  Bash: "#89e051",
  Markdown: "#083fa1",
  JSON: "#292929",
  YAML: "#cb171e",
  Vue: "#41b883",
  Svelte: "#ff3e00",
  Lua: "#000080",
  GraphQL: "#e10098",
  Dockerfile: "#384d54",
  SCSS: "#c6538c",
  SQL: "#e38c00",
  Makefile: "#427819",
  Zig: "#ec915c",
};

function getLanguageColor(lang: string): string {
  if (GITHUB_LANGUAGE_COLORS[lang]) {
    return GITHUB_LANGUAGE_COLORS[lang];
  }
  let hash = 0;
  for (let i = 0; i < lang.length; i++) {
    hash = lang.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash % 360);
  return `hsl(${hue}, 65%, 55%)`;
}

// Largest Remainder Method: ensures percentages sum to exactly 100%
function computeExactPercentages(items: { name: string; bytes: number }[]): { name: string; bytes: number; percentage: number }[] {
  if (items.length === 0) return [];
  const total = items.reduce((sum, item) => sum + (item.bytes || 0), 0);
  if (total <= 0) return items.map(item => ({ ...item, percentage: 0 }));

  const withFloors = items.map((item, idx) => {
    const raw = ((item.bytes || 0) / total) * 100;
    return {
      index: idx,
      item,
      floor: Math.floor(raw),
      remainder: raw - Math.floor(raw),
    };
  });

  const allocated = withFloors.reduce((sum, x) => sum + x.floor, 0);
  const needed = 100 - allocated;

  withFloors.sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < needed && i < withFloors.length; i++) {
    const target = withFloors[i];
    if (target) {
      target.floor += 1;
    }
  }

  withFloors.sort((a, b) => a.index - b.index);

  return withFloors.map(x => ({
    name: x.item.name,
    bytes: x.item.bytes,
    percentage: x.floor,
  }));
}

const isConfigOrToolingDir = (dir: string): boolean => {
  const lower = dir.toLowerCase();
  return (
    lower.startsWith(".") ||
    lower === "config" ||
    lower === "scripts" ||
    lower === "tools" ||
    lower === "tooling" ||
    lower === "build" ||
    lower === "ci" ||
    lower === "tasks" ||
    lower === ".github"
  );
};

interface IndexMeta {
  stats?: {
    fileCount?: number;
    dirCount?: number;
    sizeBytes?: number;
  };
  workspacePackages?: Record<string, string>;
  languages?: { name: string; bytes: number; percentage?: number }[];
  structure?: { directory: string; moduleCount?: number; fileCount?: number }[];
}

export function OverviewView({ owner, repo }: { owner: string; repo: string }) {
  const router = useRouter();
  const session = useRepoSession();

  const [analysis, setAnalysis] = useState<RepoAnalysisResult | null>(null);
  const [indexMeta, setIndexMeta] = useState<IndexMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;

    async function loadData() {
      setLoading(true);
      setFetchError(null);

      try {
        const [analysisRes, metaRes] = await Promise.all([
          fetch(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/analysis`),
          fetch(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/index-meta`),
        ]);

        if (ignore) return;

        if (analysisRes.ok) {
          const aData = await analysisRes.json();
          setAnalysis(aData);
        }

        if (metaRes.ok) {
          const mData = await metaRes.json();
          setIndexMeta(mData);
        }
      } catch (err) {
        if (!ignore) {
          setFetchError((err as Error).message || "Failed to load repository overview.");
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    loadData();
    return () => {
      ignore = true;
    };
  }, [owner, repo, session.status]);

  const [configOpen, setConfigOpen] = useState(false);

  // Merge facts from analysis and indexMeta
  const stars = analysis?.stars ?? 0;
  const forks = analysis?.forks ?? 0;
  const description = analysis?.description ?? "";
  const license = analysis?.health?.licenseName ?? "Not specified";
  const defaultBranch = analysis?.defaultBranch ?? session.defaultBranch ?? "main";
  const lastPushed = analysis?.analyzedAt
    ? new Date(analysis.analyzedAt).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })
    : null;

  const fileCount =
    indexMeta?.stats?.fileCount ?? analysis?.stats?.totalFiles ?? 0;
  const dirCount =
    indexMeta?.stats?.dirCount ??
    (analysis?.structure?.length ? analysis.structure.length : 0);

  // Source size from tree vs GitHub repo size including history (tooltip)
  const sourceSizeMb = indexMeta?.stats?.sizeBytes
    ? (indexMeta.stats.sizeBytes / (1024 * 1024)).toFixed(1)
    : undefined;
  const githubSizeMb = analysis?.sizeKb
    ? (analysis.sizeKb / 1024).toFixed(1)
    : undefined;
  const displaySize = sourceSizeMb ? `${sourceSizeMb} MB` : (githubSizeMb ? `${githubSizeMb} MB` : "—");
  const githubHistoryTooltip = githubSizeMb
    ? `Repository size on GitHub (incl. history): ${githubSizeMb} MB`
    : "Source size of repository tree";

  // Languages breakdown: GitHub-linguist colors and exact 100% sum
  const languages = useMemo(() => {
    const raw = indexMeta?.languages?.length
      ? indexMeta.languages
      : analysis?.languages ?? [];
    return computeExactPercentages(raw);
  }, [indexMeta, analysis]);

  // Structure directories
  const structureRows = useMemo(() => {
    return indexMeta?.structure && indexMeta.structure.length > 0
      ? indexMeta.structure
      : analysis?.structure && analysis.structure.length > 0
      ? analysis.structure.map((s) => ({
          directory: s.directory,
          moduleCount: s.moduleCount,
          fileCount: undefined,
        }))
      : [];
  }, [indexMeta, analysis]);

  // Partition into standard and config/tooling, sorted by file/module count descending
  const { standardDirs, configDirs, totalConfigCount } = useMemo(() => {
    const standard: typeof structureRows = [];
    const config: typeof structureRows = [];

    for (const row of structureRows) {
      if (isConfigOrToolingDir(row.directory)) {
        config.push(row);
      } else {
        standard.push(row);
      }
    }

    const getCount = (r: (typeof structureRows)[0]) => r.fileCount ?? r.moduleCount ?? 0;
    standard.sort((a, b) => getCount(b) - getCount(a));
    config.sort((a, b) => getCount(b) - getCount(a));

    const totalConfig = config.reduce((sum, r) => sum + getCount(r), 0);

    return { standardDirs: standard, configDirs: config, totalConfigCount: totalConfig };
  }, [structureRows]);

  // Monorepo workspace packages
  const workspacePackages = indexMeta?.workspacePackages
    ? Object.entries(indexMeta.workspacePackages)
    : [];

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-8 space-y-8 animate-fade-in">
      {/* Fetch Error Banner */}
      {fetchError && (
        <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--danger)]/10 border border-[var(--danger)]/30 text-xs text-[var(--danger)] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{fetchError}</span>
        </div>
      )}

      {/* Indexing Banner */}
      {(session.status === "opening" || (loading && !analysis)) && (
        <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--primary-soft)] border border-[var(--primary)]/30 flex items-center justify-between text-xs text-[var(--text)]">
          <div className="flex items-center gap-3">
            <RotateCw className="w-4 h-4 text-[var(--primary)] animate-spin shrink-0" />
            <div>
              <span className="font-semibold block">Indexing repository in progress…</span>
              <span className="text-[var(--text-muted)] text-[11px]">
                {session.progressStage || "Extracting files and parsing AST outline"}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Light Mode Banner */}
      {session.mode === "light" && (
        <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 flex items-center gap-3 text-xs text-[var(--warning)]">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            <strong>Light-mode indexing active:</strong> This repository exceeds free-tier resource caps (50 MB or 20,000 files). AST parsing and deep import resolution are restricted.
          </span>
        </div>
      )}

      {/* Header Block */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-[var(--border)]">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--text)] font-mono">
              <span className="text-[var(--text-subtle)]">{owner} / </span>
              <span>{repo}</span>
            </h1>
            <a
              href={`https://github.com/${owner}/${repo}`}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 rounded-[var(--radius-pill)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
              title="Open repository on GitHub"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>

          {description && (
            <p className="text-sm text-[var(--text-muted)] max-w-3xl leading-relaxed">
              {description}
            </p>
          )}

          {/* Metadata badges */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-subtle)] font-mono pt-1">
            <span className="flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>{defaultBranch}</span>
            </span>
            <span>•</span>
            <span className="flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>{license}</span>
            </span>
            {lastPushed && (
              <>
                <span>•</span>
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>Last pushed {lastPushed}</span>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href={repoPath(owner, repo, "chat")}
            className="btn-cta text-xs py-2 px-5 cursor-pointer no-underline"
          >
            Ask Questions
          </Link>
          <a
            href={`https://github.com/${owner}/${repo}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary-pill text-xs py-2 px-4 no-underline"
          >
            GitHub
          </a>
        </div>
      </div>

      {/* 5 Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: "Stars", value: stars.toLocaleString(), icon: Star },
          { label: "Forks", value: forks.toLocaleString(), icon: GitFork },
          { label: "Files", value: fileCount ? fileCount.toLocaleString() : "—", icon: FileCode2 },
          { label: "Directories", value: dirCount ? dirCount.toLocaleString() : "—", icon: Folder, tooltip: "Total directories in repository tree" },
          { label: "Source size", value: displaySize, icon: Layers, tooltip: githubHistoryTooltip },
        ].map((card) => (
          <div
            key={card.label}
            className="p-4 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-2 group relative"
            title={card.tooltip}
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-subtle)]">
              <div className="flex items-center gap-2">
                <card.icon className="w-3.5 h-3.5 text-[var(--primary)]" />
                <span>{card.label}</span>
              </div>
              {card.tooltip && (
                <HelpCircle className="w-3 h-3 text-[var(--text-subtle)] opacity-40 group-hover:opacity-100 transition-opacity" />
              )}
            </div>
            <div className="text-xl font-bold font-mono text-[var(--text)]">
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Languages Section: GitHub-linguist colors with name next to color and percentages summing to 100% */}
      {languages.length > 0 && (
        <div className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--text)]">Languages</h2>
            <span className="text-xs font-mono text-[var(--text-subtle)]">
              {languages.length} detected
            </span>
          </div>

          {/* Stacked bar */}
          <div className="h-2 rounded-[var(--radius-pill)] overflow-hidden flex bg-[var(--bg-elevated)] w-full">
            {languages.map((l) => (
              <div
                key={l.name}
                style={{
                  width: `${l.percentage}%`,
                  backgroundColor: getLanguageColor(l.name),
                }}
                title={`${l.name}: ${l.percentage}%`}
              />
            ))}
          </div>

          {/* Table / Grid: name printed next to each colour */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-2">
            {languages.map((l) => (
              <div
                key={l.name}
                className="flex items-center justify-between p-2 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] text-xs font-mono"
              >
                <div className="flex items-center gap-2 truncate">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: getLanguageColor(l.name),
                    }}
                  />
                  <span className="text-[var(--text)] truncate font-medium">{l.name}</span>
                </div>
                <span className="text-[var(--text-subtle)] shrink-0 ml-2">
                  {l.percentage}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Code Structure Card: Sorted by count descending, Config & Tooling collapsed row, proper pluralization */}
      {(standardDirs.length > 0 || configDirs.length > 0) && (
        <div className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[var(--text)]">Code Structure</h2>
              <p className="text-xs text-[var(--text-subtle)] mt-0.5">
                Top-level directories and module boundaries. Click any row to inspect in Files.
              </p>
            </div>
            <Link
              href={repoPath(owner, repo, "files")}
              className="text-xs text-[var(--primary)] hover:underline flex items-center gap-1 font-mono"
            >
              <span>All files</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-[var(--radius-sm)] overflow-hidden">
            {/* Standard source directories (sorted descending by file/module count) */}
            {standardDirs.map((row) => {
              const count = row.fileCount ?? row.moduleCount ?? 0;
              const countLabel = row.fileCount !== undefined
                ? `${count.toLocaleString()} ${count === 1 ? "file" : "files"}`
                : `${count.toLocaleString()} ${count === 1 ? "module" : "modules"}`;

              return (
                <button
                  key={row.directory}
                  type="button"
                  onClick={() => {
                    router.push(repoPath(owner, repo, "files", { path: row.directory }));
                  }}
                  className="w-full flex items-center justify-between p-3.5 hover:bg-[var(--bg-hover)] transition-colors text-left text-xs cursor-pointer group"
                >
                  <div className="flex items-center gap-3 truncate">
                    <Folder className="w-4 h-4 text-[var(--primary)] shrink-0" />
                    <span className="font-mono text-[var(--text)] font-medium truncate group-hover:text-[var(--primary-hover)] transition-colors">
                      {row.directory}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-xs font-mono text-[var(--text-subtle)] shrink-0 ml-4">
                    <span>{countLabel}</span>
                    <ChevronRight className="w-3.5 h-3.5 group-hover:text-[var(--text)] group-hover:translate-x-0.5 transition-all" />
                  </div>
                </button>
              );
            })}

            {/* Collapsed "Config & tooling" row grouping dot-directories and config/tooling */}
            {configDirs.length > 0 && (
              <div className="border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setConfigOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between p-3.5 hover:bg-[var(--bg-hover)] transition-colors text-left text-xs cursor-pointer group bg-[var(--bg-elevated)]/40"
                  aria-expanded={configOpen}
                >
                  <div className="flex items-center gap-3 truncate">
                    <Wrench className="w-4 h-4 text-[var(--text-subtle)] shrink-0" />
                    <span className="font-mono text-[var(--text-muted)] font-medium truncate group-hover:text-[var(--text)] transition-colors">
                      Config &amp; tooling
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-subtle)]">
                      {configDirs.length} {configDirs.length === 1 ? "dir" : "dirs"}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-xs font-mono text-[var(--text-subtle)] shrink-0 ml-4">
                    <span>
                      {totalConfigCount.toLocaleString()} {totalConfigCount === 1 ? "file" : "files"}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[var(--text-subtle)] group-hover:text-[var(--text)] transition-transform duration-200 ${
                        configOpen ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                </button>

                {configOpen && (
                  <div className="pl-6 divide-y divide-[var(--border)] bg-[var(--bg-elevated)]/20">
                    {configDirs.map((row) => {
                      const count = row.fileCount ?? row.moduleCount ?? 0;
                      const countLabel = row.fileCount !== undefined
                        ? `${count.toLocaleString()} ${count === 1 ? "file" : "files"}`
                        : `${count.toLocaleString()} ${count === 1 ? "module" : "modules"}`;

                      return (
                        <button
                          key={row.directory}
                          type="button"
                          onClick={() => {
                            router.push(repoPath(owner, repo, "files", { path: row.directory }));
                          }}
                          className="w-full flex items-center justify-between p-3 hover:bg-[var(--bg-hover)] transition-colors text-left text-xs cursor-pointer group"
                        >
                          <div className="flex items-center gap-2.5 truncate">
                            <Folder className="w-3.5 h-3.5 text-[var(--text-subtle)] shrink-0" />
                            <span className="font-mono text-[var(--text-muted)] truncate group-hover:text-[var(--primary-hover)] transition-colors">
                              {row.directory}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5 text-xs font-mono text-[var(--text-subtle)] shrink-0 ml-4">
                            <span>{countLabel}</span>
                            <ChevronRight className="w-3.5 h-3.5 group-hover:text-[var(--text)] group-hover:translate-x-0.5 transition-all" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Workspace Packages Card (for Monorepos) */}
      {workspacePackages.length > 0 && (
        <div className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[var(--primary)]" />
            <h2 className="text-sm font-bold text-[var(--text)]">Workspace Packages</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {workspacePackages.map(([pkgName, pkgPath]) => (
              <button
                key={pkgName}
                type="button"
                onClick={() => {
                  router.push(repoPath(owner, repo, "files", { path: pkgPath }));
                }}
                className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors flex items-center justify-between text-left text-xs cursor-pointer group"
              >
                <div className="truncate">
                  <span className="font-mono text-[var(--text)] font-semibold block truncate group-hover:text-[var(--primary-hover)]">
                    {pkgName}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-subtle)] block truncate mt-0.5">
                    {pkgPath}
                  </span>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--text-subtle)] group-hover:text-[var(--text)] shrink-0 ml-2" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
