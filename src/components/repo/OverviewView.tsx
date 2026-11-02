"use client";

import React, { useEffect, useState } from "react";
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
  Package,
  AlertTriangle,
  RotateCw,
  GitBranch,
  Scale,
  Calendar,
} from "lucide-react";
import type { RepoAnalysisResult } from "@/core/analysis/types";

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
  const sizeMb = indexMeta?.stats?.sizeBytes
    ? (indexMeta.stats.sizeBytes / (1024 * 1024)).toFixed(1)
    : analysis?.sizeKb
    ? (analysis.sizeKb / 1024).toFixed(1)
    : "—";

  // Languages breakdown
  const rawLanguages = indexMeta?.languages?.length
    ? indexMeta.languages
    : analysis?.languages ?? [];
  const totalBytes = rawLanguages.reduce((sum, l) => sum + (l.bytes || 0), 0) || 1;
  const languages = rawLanguages.map((l) => ({
    name: l.name,
    bytes: l.bytes,
    percentage: Math.round(((l.bytes || 0) / totalBytes) * 100) || 1,
  }));

  // Structure directories
  const structureRows =
    indexMeta?.structure && indexMeta.structure.length > 0
      ? indexMeta.structure
      : analysis?.structure && analysis.structure.length > 0
      ? analysis.structure.map((s) => ({
          directory: s.directory,
          moduleCount: s.moduleCount,
          fileCount: undefined,
        }))
      : [];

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
          { label: "Directories", value: dirCount ? dirCount.toLocaleString() : "—", icon: Folder },
          { label: "Size", value: sizeMb ? `${sizeMb} MB` : "—", icon: Layers },
        ].map((card) => (
          <div
            key={card.label}
            className="p-4 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-2"
          >
            <div className="flex items-center gap-2 text-xs text-[var(--text-subtle)]">
              <card.icon className="w-3.5 h-3.5 text-[var(--primary)]" />
              <span>{card.label}</span>
            </div>
            <div className="text-xl font-bold font-mono text-[var(--text)]">
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Languages Section */}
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
            {languages.map((l, i) => (
              <div
                key={l.name}
                style={{
                  width: `${l.percentage}%`,
                  backgroundColor: i === 0 ? "var(--primary)" : i === 1 ? "#f7df1e" : i === 2 ? "#3776ab" : "var(--text-subtle)",
                }}
                title={`${l.name}: ${l.percentage}%`}
              />
            ))}
          </div>

          {/* Table */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-2">
            {languages.map((l, i) => (
              <div
                key={l.name}
                className="flex items-center justify-between p-2 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] text-xs font-mono"
              >
                <div className="flex items-center gap-2 truncate">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: i === 0 ? "var(--primary)" : i === 1 ? "#f7df1e" : i === 2 ? "#3776ab" : "var(--text-subtle)",
                    }}
                  />
                  <span className="text-[var(--text)] truncate">{l.name}</span>
                </div>
                <span className="text-[var(--text-subtle)] shrink-0 ml-2">
                  {l.percentage}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Code Structure Card */}
      {structureRows.length > 0 && (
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
            {structureRows.slice(0, 15).map((row) => (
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
                  {row.moduleCount !== undefined && (
                    <span>{row.moduleCount} modules</span>
                  )}
                  {row.fileCount !== undefined && (
                    <span>{row.fileCount} files</span>
                  )}
                  <ChevronRight className="w-3.5 h-3.5 group-hover:text-[var(--text)] group-hover:translate-x-0.5 transition-all" />
                </div>
              </button>
            ))}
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
