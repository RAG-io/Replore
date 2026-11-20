"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRepoSession } from "@/components/repo/RepoSessionProvider";
import { repoPath } from "@/lib/repo-params";
import { friendlyErrorMessage, formatResetTimeLocal } from "@/lib/error-messages";
import { languageColor } from "@/lib/language-colors";
import { buildMarkdownReport, type ReportSystemDiagram } from "@/core/report/markdown-report";
import type { OverviewData } from "@/core/analysis/overview";
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Folder,
  GitBranch,
  GitFork,
  HelpCircle,
  Layers,
  Package,
  RotateCw,
  Scale,
  Share2,
  Sparkles,
  Star,
  Terminal,
  Wrench,
} from "lucide-react";

type AiState = "idle" | "loading" | "available" | "unavailable";

interface AiPayload {
  available: boolean;
  cached?: boolean;
  reason?: "quota" | "llm" | "backend";
  resetAt?: string;
  limit?: number;
  summary?: string;
  keyAreas?: { name?: string; path: string; description: string }[];
}

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}

function isConfigOrToolingDir(directory: string): boolean {
  const lower = directory.toLowerCase();
  return (
    lower.startsWith(".") ||
    lower === "config" ||
    lower === "scripts" ||
    lower === "tools" ||
    lower === "tooling" ||
    lower === "build" ||
    lower === "ci" ||
    lower === "tasks"
  );
}

const KIND_LABELS: Record<string, string> = {
  verbatim: "Verbatim",
  derived: "Derived",
  conventional: "Conventional",
};

function kindClasses(kind: string): string {
  if (kind === "verbatim") return "bg-[var(--success)]/10 text-[var(--success)] border-[var(--success)]/30";
  if (kind === "derived") return "bg-[var(--primary-soft)] text-[var(--primary-hover)] border-[var(--primary)]/30";
  return "bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-strong)]";
}

export function OverviewView({ owner, repo }: { owner: string; repo: string }) {
  const router = useRouter();
  const session = useRepoSession();

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [configOpen, setConfigOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [copied, setCopied] = useState<"share" | "markdown" | null>(null);

  const [aiState, setAiState] = useState<AiState>("idle");
  const [aiReason, setAiReason] = useState<AiPayload["reason"] | null>(null);
  const [aiResetAt, setAiResetAt] = useState<string | undefined>();
  const [reportDiagram, setReportDiagram] = useState<ReportSystemDiagram | null>(null);
  const requestedAiSha = useRef<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isFactsOnly = session.mode === "facts_only" || overview?.mode === "facts_only";
  const isLightMode = session.mode === "light" || overview?.mode === "light";

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  useEffect(() => {
    if (session.status !== "ready") return;
    const controller = new AbortController();
    let ignore = false;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const sha = session.commitSha ? `?sha=${encodeURIComponent(session.commitSha)}` : "";
        const res = await fetch(
          `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/overview${sha}`,
          { signal: controller.signal }
        );
        const data = await res.json().catch(() => null);
        if (ignore) return;
        if (!res.ok) {
          const code = data?.error?.code || "INDEX_FAILED";
          setOverview(null);
          setError(friendlyErrorMessage(code));
          return;
        }
        setOverview(data as OverviewData);
      } catch {
        if (!ignore && !controller.signal.aborted) {
          setOverview(null);
          setError(friendlyErrorMessage("INDEX_FAILED"));
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    };

    void load();
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [owner, repo, session.status, session.commitSha, reloadNonce]);

  const requestAi = useCallback(
    async (sha: string) => {
      setAiState("loading");
      setAiReason(null);
      try {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (typeof window !== "undefined") {
          const geminiKey = localStorage.getItem("replore_gemini_api_key");
          if (geminiKey) headers["x-replore-gemini-key"] = geminiKey;
        }
        const res = await fetch(
          `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/overview/ai`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({ sha }),
          }
        );
        const data = (await res.json().catch(() => null)) as AiPayload | null;
        if (!data?.available || !data.summary) {
          setAiReason(data?.reason ?? "llm");
          setAiResetAt(data?.resetAt);
          setAiState("unavailable");
          return;
        }
        setOverview((previous) =>
          previous && previous.commitSha === sha
            ? {
                ...previous,
                ai: {
                  summary: data.summary!,
                  keyAreas: data.keyAreas ?? [],
                },
              }
            : previous
        );
        setAiState("available");
      } catch {
        setAiReason("llm");
        setAiState("unavailable");
      }
    },
    [owner, repo]
  );

  useEffect(() => {
    if (!overview || overview.ai) return;
    if (requestedAiSha.current === overview.commitSha) return;
    requestedAiSha.current = overview.commitSha;
    void requestAi(overview.commitSha);
  }, [overview, requestAi]);

  const { standardDirs, configDirs, totalConfigFiles } = useMemo(() => {
    const standard: OverviewData["structure"] = [];
    const config: OverviewData["structure"] = [];
    for (const row of overview?.structure ?? []) {
      if (isConfigOrToolingDir(row.directory)) config.push(row);
      else standard.push(row);
    }
    standard.sort((a, b) => b.fileCount - a.fileCount || a.directory.localeCompare(b.directory));
    config.sort((a, b) => b.fileCount - a.fileCount || a.directory.localeCompare(b.directory));
    return {
      standardDirs: standard,
      configDirs: config,
      totalConfigFiles: config.reduce((sum, row) => sum + row.fileCount, 0),
    };
  }, [overview]);

  const workspacePackages = useMemo(
    () => Object.entries(overview?.workspacePackages ?? {}),
    [overview]
  );

  const report = useMemo(
    () => (overview ? buildMarkdownReport(overview, new Date(), reportDiagram) : ""),
    [overview, reportDiagram]
  );

  useEffect(() => {
    if (session.status !== "ready") return;
    let ignore = false;
    const sha = session.commitSha ? `?sha=${encodeURIComponent(session.commitSha)}` : "";
    fetch(
      `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/diagram/system${sha}`
    )
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as {
          available?: boolean;
          mermaid?: string;
          diagram?: { title?: string; summary?: string };
        };
      })
      .then((data) => {
        if (ignore || !data?.available || !data?.diagram?.title || !data.mermaid) return;
        setReportDiagram({
          title: data.diagram.title,
          summary: data.diagram.summary ?? "",
          mermaid: data.mermaid,
        });
      })
      .catch(() => {
        if (!ignore) setReportDiagram(null);
      });
    return () => {
      ignore = true;
    };
  }, [session.status, session.commitSha, owner, repo]);

  const copyText = async (kind: "share" | "markdown", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(null), 2200);
    } catch {
      setCopied(null);
    }
  };

  const copyShareLink = () => {
    if (typeof window === "undefined") return;
    void copyText("share", window.location.href);
  };

  const downloadReport = () => {
    if (!report) return;
    try {
      const blob = new Blob([report], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${owner}-${repo}-replore-report.md`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setExportOpen(false);
    } catch {
      setExportOpen(false);
    }
  };

  const errorMessage = session.error?.friendlyMessage ?? error;

  if (session.status === "opening") {
    return (
      <div className="max-w-[1280px] mx-auto px-6 py-8 space-y-4">
        <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--primary-soft)] border border-[var(--primary)]/30 flex items-center gap-3 text-xs text-[var(--text)]">
          <RotateCw className="w-4 h-4 text-[var(--primary)] animate-spin shrink-0" />
          <div>
            <span className="font-semibold block">Preparing this repository…</span>
            <span className="text-[var(--text-muted)] text-[11px]">
              {session.progressStage || "Resolving repository"}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="h-24 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (session.status === "failed" && !overview) {
    return (
      <div className="max-w-[820px] mx-auto px-6 py-16">
        <div className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--danger)]/30 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--danger)]">
            <AlertTriangle className="w-4 h-4" />
            <span>This repository could not be opened</span>
          </div>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">{errorMessage}</p>
          <div className="flex items-center gap-3 pt-1">
            {session.error?.code !== "REPO_TOO_LARGE" && (
              <button type="button" onClick={session.retry} className="btn-cta text-xs">
                <RotateCw className="w-3.5 h-3.5" />
                Try again
              </button>
            )}
            <Link href="/app" className="btn-secondary-pill text-xs no-underline">
              Back to directory
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-8 space-y-8">
      {errorMessage ? (
        <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--danger)]/10 border border-[var(--danger)]/30 text-xs text-[var(--danger)] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1">
            <span>{errorMessage}</span>
            {error ? (
              <button
                type="button"
                onClick={() => setReloadNonce((value) => value + 1)}
                className="ml-3 underline underline-offset-2"
              >
                Retry
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {isFactsOnly ? (
        <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 flex items-start gap-3 text-xs text-[var(--warning)]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            <strong>Facts-only mode is active.</strong> The repository tree was truncated by GitHub because it exceeds GitHub&apos;s tree API limits. Showing repository metadata, language breakdown, README, and top-level directory listing only.
          </span>
        </div>
      ) : isLightMode ? (
        <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 flex items-start gap-3 text-xs text-[var(--warning)]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            <strong>Light-mode indexing is active.</strong> This repository is large
            (20,000+ paths), so it was indexed from the repository tree and metadata
            without AST parsing or deep import analysis. Deterministic facts below
            still come from the real tree.
          </span>
        </div>
      ) : null}

      {loading && !overview ? (
        <div className="space-y-6">
          <div className="h-28 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] animate-pulse" />
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-24 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] animate-pulse"
              />
            ))}
          </div>
          <div className="h-48 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] animate-pulse" />
        </div>
      ) : null}

      {overview ? (
        <>
          {/* Header */}
          <header className="space-y-4 pb-6 border-b border-[var(--border)]">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
              <div className="space-y-3 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--text)] font-mono break-all">
                    <span className="text-[var(--text-subtle)]">{overview.owner} / </span>
                    <span>{overview.repo}</span>
                  </h1>
                  {overview.license ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)]">
                      <Scale className="w-3 h-3" />
                      {overview.license}
                    </span>
                  ) : null}
                </div>

                {overview.description ? (
                  <p className="text-sm text-[var(--text-muted)] max-w-3xl leading-relaxed">
                    {overview.description}
                  </p>
                ) : null}

                {overview.topics.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {overview.topics.map((topic) => (
                      <span
                        key={topic}
                        className="text-[11px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--primary-soft)] border border-[var(--primary)]/20 text-[var(--primary-hover)]"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-subtle)] font-mono">
                  <span className="flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    {overview.defaultBranch}
                  </span>
                  {overview.pushedAt ? (
                    <>
                      <span>•</span>
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                        Last pushed {formatDate(overview.pushedAt)}
                      </span>
                    </>
                  ) : null}
                  {overview.createdAt ? (
                    <>
                      <span>•</span>
                      <span>Created {formatDate(overview.createdAt)}</span>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                  href={repoPath(owner, repo, "chat")}
                  className="btn-cta text-xs py-2 px-5 no-underline"
                >
                  Ask questions
                </Link>
                <a
                  href={`https://github.com/${owner}/${repo}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary-pill text-xs py-2 px-4 no-underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  GitHub
                </a>
                <button type="button" onClick={copyShareLink} className="btn-secondary-pill text-xs py-2 px-4">
                  {copied === "share" ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                  {copied === "share" ? "Copied" : "Share"}
                </button>
                <div
                  className="relative"
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                      setExportOpen(false);
                    }
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setExportOpen((value) => !value)}
                    aria-expanded={exportOpen}
                    className="btn-secondary-pill text-xs py-2 px-4"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export report
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${exportOpen ? "rotate-180" : ""}`} />
                  </button>
                  {exportOpen ? (
                    <div className="absolute right-0 z-20 mt-2 w-52 p-1 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl">
                      <button
                        type="button"
                        onClick={() => {
                          void copyText("markdown", report);
                          setExportOpen(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] rounded-[8px] transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy Markdown
                      </button>
                      <button
                        type="button"
                        onClick={downloadReport}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] rounded-[8px] transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download .md
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {copied === "markdown" ? (
              <p className="text-[11px] text-[var(--success)] font-mono" aria-live="polite">
                Markdown report copied.
              </p>
            ) : null}
          </header>

          {/* Stats */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              {
                label: "Stars",
                value: overview.stars === null ? "—" : overview.stars.toLocaleString(),
                icon: Star,
                tooltip: "Stars reported by the GitHub API",
              },
              {
                label: "Forks",
                value: overview.forks === null ? "—" : overview.forks.toLocaleString(),
                icon: GitFork,
                tooltip: "Forks reported by the GitHub API",
              },
              {
                label: "Files",
                value: overview.stats.fileCount.toLocaleString(),
                icon: FileCode2,
                tooltip: "Files in the indexed repository tree",
              },
              {
                label: "Directories",
                value: overview.stats.dirCount.toLocaleString(),
                icon: Folder,
                tooltip: "Total directories in the repository tree",
              },
              {
                label: "Lines (approx)",
                value: isLightMode || isFactsOnly ? "n/a" : `~${overview.stats.totalLines.toLocaleString()}`,
                icon: Layers,
                tooltip: isLightMode || isFactsOnly
                  ? "Line counts need full indexing"
                  : "Approximate physical line count from eligible text files",
              },
              {
                label: "Source size",
                value: formatBytes(overview.stats.sourceBytes),
                icon: Layers,
                tooltip: overview.githubSizeKb
                  ? `Sum of file sizes in the repository tree. GitHub reports ${formatBytes(
                      overview.githubSizeKb * 1024
                    )} including repository history.`
                  : "Sum of file sizes in the repository tree, excluding repository history",
              },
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
                  <HelpCircle className="w-3 h-3 text-[var(--text-subtle)] opacity-40 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="text-xl font-bold font-mono text-[var(--text)] break-words">
                  {card.value}
                </div>
              </div>
            ))}
          </section>

          {/* Languages */}
          {overview.languages.length > 0 ? (
            <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--text)]">Languages</h2>
                <span className="text-xs font-mono text-[var(--text-subtle)]">
                  {pluralize(overview.languages.length, "language")}
                </span>
              </div>

              <div className="h-2 rounded-[var(--radius-pill)] overflow-hidden flex bg-[var(--bg-elevated)] w-full">
                {overview.languages.map((language) => (
                  <div
                    key={language.name}
                    style={{
                      width: `${language.percentage}%`,
                      backgroundColor: languageColor(language.name),
                    }}
                    title={`${language.name}: ${language.percentage}%`}
                  />
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead>
                    <tr className="text-left text-[var(--text-subtle)]">
                      <th className="py-1.5 pr-4 font-normal">Language</th>
                      <th className="py-1.5 pr-4 font-normal text-right">Bytes</th>
                      <th className="py-1.5 pr-4 font-normal text-right">Share</th>
                      <th className="py-1.5 font-normal text-right">Lines</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {overview.languages.map((language) => (
                      <tr key={language.name}>
                        <td className="py-1.5 pr-4">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: languageColor(language.name) }}
                            />
                            <span className="text-[var(--text)]">{language.name}</span>
                          </span>
                        </td>
                        <td className="py-1.5 pr-4 text-right text-[var(--text-muted)]">
                          {formatBytes(language.bytes)}
                        </td>
                        <td className="py-1.5 pr-4 text-right text-[var(--text-muted)]">
                          {language.percentage}%
                        </td>
                        <td className="py-1.5 text-right text-[var(--text-muted)]">
                          {language.lines === null ? "—" : language.lines.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {/* Tech stack */}
          {overview.stack.length > 0 ? (
            <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--text)]">Tech stack</h2>
                <span className="text-xs font-mono text-[var(--text-subtle)]">
                  Detected from manifests and config files
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {overview.stack.map((chip) => (
                  <span
                    key={`${chip.category}:${chip.label}`}
                    className="inline-flex flex-col gap-0.5 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)]"
                  >
                    <span className="text-xs font-semibold text-[var(--text)]">{chip.label}</span>
                    <span className="text-[10px] font-mono text-[var(--text-subtle)]">
                      detected from {chip.evidence}
                    </span>
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {/* Code structure */}
          {standardDirs.length > 0 || configDirs.length > 0 ? (
            <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-bold text-[var(--text)]">Code Structure</h2>
                  <p className="text-xs text-[var(--text-subtle)] mt-0.5">
                    Top-level directories and module boundaries.
                  </p>
                </div>
                <Link
                  href={repoPath(owner, repo, "files")}
                  className="text-xs text-[var(--primary)] hover:underline flex items-center gap-1 font-mono shrink-0"
                >
                  <span>All files</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-[var(--radius-sm)] overflow-hidden">
                {standardDirs.map((row) => (
                  <button
                    key={row.directory}
                    type="button"
                    onClick={() => router.push(repoPath(owner, repo, "files", { path: row.directory }))}
                    className="w-full flex items-center justify-between p-3.5 hover:bg-[var(--bg-hover)] transition-colors text-left text-xs cursor-pointer group gap-4"
                  >
                    <div className="flex items-center gap-3 truncate min-w-0">
                      <Folder className="w-4 h-4 text-[var(--primary)] shrink-0" />
                      <span className="font-mono text-[var(--text)] font-medium truncate group-hover:text-[var(--primary-hover)] transition-colors">
                        {row.directory}
                      </span>
                      {row.dominantLanguage ? (
                        <span className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-mono text-[var(--text-subtle)] shrink-0">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: languageColor(row.dominantLanguage) }}
                          />
                          {row.dominantLanguage}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-3 text-xs font-mono text-[var(--text-subtle)] shrink-0">
                      <span>{pluralize(row.fileCount, "file")}</span>
                      <ChevronRight className="w-3.5 h-3.5 group-hover:text-[var(--text)] group-hover:translate-x-0.5 transition-all" />
                    </div>
                  </button>
                ))}

                {configDirs.length > 0 ? (
                  <div>
                    <button
                      type="button"
                      onClick={() => setConfigOpen((value) => !value)}
                      aria-expanded={configOpen}
                      className="w-full flex items-center justify-between p-3.5 hover:bg-[var(--bg-hover)] transition-colors text-left text-xs cursor-pointer group bg-[var(--bg-elevated)]/40 gap-4"
                    >
                      <div className="flex items-center gap-3 truncate min-w-0">
                        <Wrench className="w-4 h-4 text-[var(--text-subtle)] shrink-0" />
                        <span className="font-mono text-[var(--text-muted)] font-medium truncate group-hover:text-[var(--text)] transition-colors">
                          Config &amp; tooling
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-subtle)] shrink-0">
                          {pluralize(configDirs.length, "directory", "directories")}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs font-mono text-[var(--text-subtle)] shrink-0">
                        <span>{pluralize(totalConfigFiles, "file")}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            configOpen ? "rotate-180" : ""
                          }`}
                        />
                      </div>
                    </button>

                    {configOpen ? (
                      <div className="pl-6 divide-y divide-[var(--border)] bg-[var(--bg-elevated)]/20">
                        {configDirs.map((row) => (
                          <button
                            key={row.directory}
                            type="button"
                            onClick={() => router.push(repoPath(owner, repo, "files", { path: row.directory }))}
                            className="w-full flex items-center justify-between p-3 hover:bg-[var(--bg-hover)] transition-colors text-left text-xs cursor-pointer group gap-4"
                          >
                            <div className="flex items-center gap-2.5 truncate min-w-0">
                              <Folder className="w-3.5 h-3.5 text-[var(--text-subtle)] shrink-0" />
                              <span className="font-mono text-[var(--text-muted)] truncate group-hover:text-[var(--primary-hover)] transition-colors">
                                {row.directory}
                              </span>
                            </div>
                            <div className="flex items-center gap-2.5 text-xs font-mono text-[var(--text-subtle)] shrink-0">
                              <span>{pluralize(row.fileCount, "file")}</span>
                              <ChevronRight className="w-3.5 h-3.5 group-hover:text-[var(--text)] group-hover:translate-x-0.5 transition-all" />
                            </div>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Workspace packages */}
          {workspacePackages.length > 0 ? (
            <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[var(--primary)]" />
                <h2 className="text-sm font-bold text-[var(--text)]">Workspace packages</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {workspacePackages.map(([name, path]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => router.push(repoPath(owner, repo, "files", { path }))}
                    className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors flex items-center justify-between text-left text-xs cursor-pointer group gap-3"
                  >
                    <div className="truncate min-w-0">
                      <span className="font-mono text-[var(--text)] font-semibold block truncate group-hover:text-[var(--primary-hover)]">
                        {name}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-subtle)] block truncate mt-0.5">
                        {path}
                      </span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--text-subtle)] group-hover:text-[var(--text)] shrink-0" />
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {/* Where to start reading */}
          {overview.startReading.length > 0 ? (
            <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[var(--primary)]" />
                <h2 className="text-sm font-bold text-[var(--text)]">Where to start reading</h2>
              </div>
              <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-[var(--radius-sm)] overflow-hidden">
                {overview.startReading.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => router.push(repoPath(owner, repo, "files", { path: item.path }))}
                    className="w-full flex items-center justify-between gap-4 p-3.5 hover:bg-[var(--bg-hover)] transition-colors text-left text-xs cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-[var(--text)] block truncate group-hover:text-[var(--primary-hover)] transition-colors">
                        {item.path}
                      </span>
                      <span className="text-[11px] text-[var(--text-subtle)] block truncate mt-0.5">
                        {item.reason}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-muted)] shrink-0">
                      {item.kind}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {/* How to run */}
          {overview.howToRun.sections.length > 0 ? (
            <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[var(--primary)]" />
                <h2 className="text-sm font-bold text-[var(--text)]">How to run it</h2>
              </div>
              <div className="space-y-4">
                {overview.howToRun.sections.map((section) => (
                  <div key={section.title} className="space-y-2">
                    <h3 className="text-xs font-semibold text-[var(--text-muted)]">{section.title}</h3>
                    <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-[var(--radius-sm)] overflow-hidden">
                      {section.items.map((item, index) => (
                        <div key={`${item.command}:${index}`} className="p-3.5 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <code className="text-[11px] font-mono text-[var(--text)] bg-[var(--bg-elevated)] border border-[var(--border)] rounded-[6px] px-2 py-1 break-all">
                              {item.command}
                            </code>
                            <span
                              className={`text-[10px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] border ${kindClasses(
                                item.kind
                              )}`}
                            >
                              {KIND_LABELS[item.kind] ?? item.kind}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-[var(--text-subtle)]">
                            <span>source</span>
                            <code className="text-[var(--text-muted)] bg-[var(--bg-elevated)] border border-[var(--border)] rounded-[6px] px-1.5 py-0.5">
                              {item.source.path}
                            </code>
                            {item.source.hint ? <span>{item.source.hint}</span> : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {overview.howToRun.notes.length > 0 ? (
                <ul className="space-y-1">
                  {overview.howToRun.notes.map((note) => (
                    <li key={note} className="text-[11px] text-[var(--text-subtle)]">
                      {note}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {/* Ranking lists */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
              <h2 className="text-sm font-bold text-[var(--text)]">Largest files</h2>
              {overview.largestFiles.length > 0 ? (
                <ul className="space-y-2">
                  {overview.largestFiles.map((file) => (
                    <li key={file.path}>
                      <button
                        type="button"
                        onClick={() => router.push(repoPath(owner, repo, "files", { path: file.path }))}
                        className="w-full flex items-center justify-between gap-3 text-left text-xs group"
                      >
                        <span className="font-mono text-[var(--text-muted)] truncate group-hover:text-[var(--text)] transition-colors">
                          {file.path}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--text-subtle)] shrink-0">
                          {formatBytes(file.size)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--text-subtle)]">No file sizes recorded.</p>
              )}
            </section>

            <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
              <h2 className="text-sm font-bold text-[var(--text)]">Most imported files</h2>
              {overview.mostImported.length > 0 ? (
                <ul className="space-y-2">
                  {overview.mostImported.map((file) => (
                    <li key={file.path}>
                      <button
                        type="button"
                        onClick={() => router.push(repoPath(owner, repo, "files", { path: file.path }))}
                        className="w-full flex items-center justify-between gap-3 text-left text-xs group"
                      >
                        <span className="font-mono text-[var(--text-muted)] truncate group-hover:text-[var(--text)] transition-colors">
                          {file.path}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--text-subtle)] shrink-0">
                          {pluralize(file.inDegree, "importer")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--text-subtle)]">No import graph recorded.</p>
              )}
            </section>

            <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
              <h2 className="text-sm font-bold text-[var(--text)]">External modules</h2>
              {overview.externalTop.length > 0 ? (
                <ul className="space-y-2">
                  {overview.externalTop.map((module) => (
                    <li key={module.name} className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-mono text-[var(--text-muted)] truncate">{module.name}</span>
                      <span className="font-mono text-[10px] text-[var(--text-subtle)] shrink-0">
                        {pluralize(module.importingFiles, "importer")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--text-subtle)]">No external modules recorded.</p>
              )}
            </section>
          </div>

          {/* AI summary */}
          <section className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--primary)]" />
                <h2 className="text-sm font-bold text-[var(--text)]">AI summary</h2>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 text-[var(--warning)]">
                  AI-generated — verify
                </span>
              </div>
            </div>

            {aiState === "loading" ? (
              <div className="space-y-2 animate-pulse">
                <div className="h-3 w-full rounded bg-[var(--bg-hover)]" />
                <div className="h-3 w-11/12 rounded bg-[var(--bg-hover)]" />
                <div className="h-3 w-4/5 rounded bg-[var(--bg-hover)]" />
              </div>
            ) : overview.ai ? (
              <div className="space-y-4">
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">{overview.ai.summary}</p>
                {overview.ai.keyAreas.length > 0 ? (
                  <ul className="space-y-2">
                    {overview.ai.keyAreas.map((area) => (
                      <li key={area.path} className="text-xs">
                        <button
                          type="button"
                          onClick={() => router.push(repoPath(owner, repo, "files", { path: area.path }))}
                          className="font-mono text-[var(--text)] hover:text-[var(--primary-hover)] transition-colors"
                        >
                          {area.name ? `${area.name} — ` : ""}
                          {area.path}
                        </button>
                        <span className="text-[var(--text-subtle)]"> {area.description}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : (
              <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] space-y-1">
                <p className="text-xs text-[var(--text-muted)]">AI summary unavailable right now.</p>
                <p className="text-[11px] text-[var(--text-subtle)]">
                  {aiReason === "quota"
                    ? `You have used today's AI summaries. It returns ${formatResetTimeLocal(aiResetAt)}.`
                    : aiReason === "backend"
                      ? "The usage service is waking up. Deterministic facts above are unaffected."
                      : "The AI service is temporarily unavailable. Deterministic facts above are unaffected."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (!overview) return;
                    requestedAiSha.current = null;
                    void requestAi(overview.commitSha);
                  }}
                  className="text-[11px] text-[var(--primary)] hover:underline underline-offset-2 pt-1"
                >
                  Try again
                </button>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
