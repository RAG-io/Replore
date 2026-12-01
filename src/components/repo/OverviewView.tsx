"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRepoSession } from "@/components/repo/RepoSessionProvider";
import { useShellPageAction } from "@/components/app-shell/page-action";
import { repoPath } from "@/lib/repo-params";
import { geminiByokHeaders, githubByokHeaders } from "@/lib/byok";
import { friendlyErrorMessage, formatResetTimeLocal } from "@/lib/error-messages";
import { languageColor } from "@/lib/language-colors";
import { OVERVIEW_SURFACES } from "@/lib/provenance";
import { ProvenanceBadge } from "@/components/ui/ProvenanceBadge";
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
  RotateCw,
  Scale,
  Share2,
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

  useShellPageAction(
    session.mode === "facts_only"
      ? null
      : {
          label: "Ask questions",
          href: repoPath(owner, repo, "chat"),
          icon: "ask",
          title: "Ask a question about this repository",
        }
  );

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
          { signal: controller.signal, headers: githubByokHeaders() }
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
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          ...githubByokHeaders(),
          ...geminiByokHeaders(),
        };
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
      `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/diagram/system${sha}`,
      { headers: githubByokHeaders() }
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
      <div className="mx-auto max-w-[1280px] space-y-4 px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 text-xs text-[var(--text)]">
          <RotateCw className="h-4 w-4 shrink-0 animate-spin text-[var(--primary)]" />
          <div>
            <span className="block font-medium">Preparing this repository</span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {session.progressStage || "Resolving repository"}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--border-faint)] sm:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-24 bg-[var(--bg-card)] p-4">
              <div className="skeleton h-2 w-16" />
              <div className="skeleton mt-4 h-5 w-20" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (session.status === "failed" && !overview) {
    return (
      <div className="mx-auto max-w-[820px] px-4 py-12 sm:px-6 lg:px-8">
        <div className="panel space-y-3 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--danger)]">
            <AlertTriangle className="h-4 w-4" />
            <span>This repository could not be opened</span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">{errorMessage}</p>
          <div className="flex items-center gap-2 pt-1">
            {session.error?.code !== "REPO_TOO_LARGE" && (
              <button type="button" onClick={session.retry} className="btn-cta h-8 px-3 text-[11px]">
                <RotateCw className="h-3.5 w-3.5" />
                Try again
              </button>
            )}
            <Link href="/app" className="btn-secondary-pill h-8 px-3 text-[11px] no-underline">
              Back to directory
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {errorMessage ? (
        <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--danger)]/30 bg-[var(--danger)]/10 p-3.5 text-xs text-[var(--danger)]">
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
        <div className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--warning)]/30 bg-[var(--warning)]/10 p-3.5 text-xs text-[var(--warning)]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            <strong>Facts-only mode is active.</strong> The repository tree was truncated by GitHub because it exceeds GitHub&apos;s tree API limits. Showing repository metadata, language breakdown, README, and top-level directory listing only.
          </span>
        </div>
      ) : isLightMode ? (
        <div className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--warning)]/30 bg-[var(--warning)]/10 p-3.5 text-xs text-[var(--warning)]">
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
        <div className="space-y-4">
          <div className="panel p-5">
            <div className="skeleton h-2 w-24" />
            <div className="skeleton mt-3 h-7 w-64 max-w-full" />
            <div className="skeleton mt-3 h-2.5 w-80 max-w-full" />
          </div>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--border-faint)] sm:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-[72px] bg-[var(--bg-card)] p-4">
                <div className="skeleton h-2 w-12" />
                <div className="skeleton mt-3 h-4 w-16" />
              </div>
            ))}
          </div>
          <div className="panel h-44" />
        </div>
      ) : null}

      {overview ? (
        <>
          {/* Header */}
          <header className="border-b border-[var(--border)] pb-6">
            <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
              <div className="min-w-0 space-y-3">
                <p className="label">Repository overview</p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="flex flex-wrap items-baseline gap-x-1.5 text-[clamp(1.6rem,3vw,2.2rem)] font-semibold leading-none tracking-[-0.035em] text-[var(--text)]">
                    <span className="font-normal text-[var(--text-subtle)]">{overview.owner} /</span>
                    <span className="break-all">{overview.repo}</span>
                  </h1>
                  {overview.license ? (
                    <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                      <Scale className="h-3 w-3" />
                      {overview.license}
                    </span>
                  ) : null}
                </div>

                {overview.description ? (
                  <p className="max-w-3xl text-[13px] leading-relaxed text-[var(--text-muted)]">
                    {overview.description}
                  </p>
                ) : null}

                {overview.topics.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {overview.topics.map((topic) => (
                      <span
                        key={topic}
                        className="rounded-[4px] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-subtle)]">
                  <span className="flex items-center gap-1.5">
                    <GitBranch className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <span className="font-mono text-[var(--text-muted)]">{overview.defaultBranch}</span>
                  </span>
                  {overview.pushedAt ? (
                    <span className="flex items-center gap-1.5">
                      <span className="text-[var(--border-strong)]">/</span>
                      <Calendar className="h-3.5 w-3.5" />
                      Last pushed <span className="tnum">{formatDate(overview.pushedAt)}</span>
                    </span>
                  ) : null}
                  {overview.createdAt ? (
                    <span className="flex items-center gap-1.5">
                      <span className="text-[var(--border-strong)]">/</span>
                      Created <span className="tnum">{formatDate(overview.createdAt)}</span>
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 lg:shrink-0">
                <a
                  href={`https://github.com/${owner}/${repo}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary-pill h-8 px-3 text-[11px] no-underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  GitHub
                </a>
                <button
                  type="button"
                  onClick={copyShareLink}
                  className="btn-secondary-pill h-8 px-3 text-[11px]"
                >
                  {copied === "share" ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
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
                    className="btn-secondary-pill h-8 px-3 text-[11px]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${exportOpen ? "rotate-180" : ""}`} />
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
          <section aria-label="Repository statistics" className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <p className="label">Repository facts</p>
              <ProvenanceBadge kind={OVERVIEW_SURFACES.stats} />
            </div>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--border-faint)] sm:grid-cols-3 xl:grid-cols-6">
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
                className="group relative bg-[var(--bg-card)] px-4 py-3.5"
                title={card.tooltip}
              >
                <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                  <card.icon className="h-3 w-3" aria-hidden="true" />
                  <span className="truncate">{card.label}</span>
                  <HelpCircle className="ml-auto h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
                <div className="stat-value mt-2 break-words">{card.value}</div>
              </div>
            ))}
            </div>
          </section>

          {/* Languages */}
          {overview.languages.length > 0 ? (
            <section className="panel overflow-hidden">
              <div className="panel-head">
                <div className="flex items-center gap-2">
                  <h2 className="section-title">Languages</h2>
                  <ProvenanceBadge kind={OVERVIEW_SURFACES.languages} compact />
                </div>
                <span className="text-[11px] text-[var(--text-subtle)]">
                  {pluralize(overview.languages.length, "language")}
                </span>
              </div>

              <div className="p-4">
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-active)]">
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

                <div className="mt-3 overflow-x-auto">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Language</th>
                        <th className="hidden text-right sm:table-cell">Bytes</th>
                        <th className="text-right">Share</th>
                        <th className="text-right">Lines</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.languages.map((language) => (
                        <tr key={language.name}>
                          <td>
                            <span className="inline-flex items-center gap-2">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: languageColor(language.name) }}
                              />
                              <span className="font-medium text-[var(--text)]">{language.name}</span>
                            </span>
                          </td>
                          <td className="tnum hidden text-right sm:table-cell">
                            {formatBytes(language.bytes)}
                          </td>
                          <td className="tnum text-right">{language.percentage}%</td>
                          <td className="tnum text-right">
                            {language.lines === null ? "—" : language.lines.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          ) : null}

          {/* Tech stack */}
          {overview.stack.length > 0 ? (
            <section className="panel overflow-hidden">
              <div className="panel-head">
                <div className="flex items-center gap-2">
                  <h2 className="section-title">Tech stack</h2>
                  <ProvenanceBadge kind={OVERVIEW_SURFACES.stack} compact />
                </div>
                <span className="hidden text-[11px] text-[var(--text-subtle)] sm:inline">
                  From manifests and config files
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 p-4">
                {overview.stack.map((chip) => (
                  <span
                    key={`${chip.category}:${chip.label}`}
                    className="inline-flex flex-col gap-0.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] px-2.5 py-1.5"
                  >
                    <span className="text-[11px] font-medium text-[var(--text)]">{chip.label}</span>
                    <span className="font-mono text-[9px] text-[var(--text-subtle)]">
                      {chip.evidence}
                    </span>
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {/* Code structure */}
          {standardDirs.length > 0 || configDirs.length > 0 ? (
            <section className="panel overflow-hidden">
              <div className="panel-head">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="section-title">Code structure</h2>
                    <ProvenanceBadge kind={OVERVIEW_SURFACES.structure} compact />
                  </div>
                  <p className="mt-0.5 text-[11px] text-[var(--text-subtle)]">
                    Top-level directories and module boundaries.
                  </p>
                </div>
                <Link
                  href={repoPath(owner, repo, "files")}
                  className="inline-flex shrink-0 items-center gap-1 rounded-[6px] px-2 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                >
                  <span>All files</span>
                  <ChevronRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>

              <div className="divide-y divide-[var(--border-faint)]">
                {standardDirs.map((row) => (
                  <button
                    key={row.directory}
                    type="button"
                    onClick={() => router.push(repoPath(owner, repo, "files", { path: row.directory }))}
                    className="group flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                      <span className="truncate font-mono font-medium text-[var(--text)]">
                        {row.directory}
                      </span>
                      {row.dominantLanguage ? (
                        <span className="hidden shrink-0 items-center gap-1.5 font-mono text-[10px] text-[var(--text-subtle)] sm:inline-flex">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: languageColor(row.dominantLanguage) }}
                          />
                          {row.dominantLanguage}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-[var(--text-subtle)]">
                      <span className="tnum">{pluralize(row.fileCount, "file")}</span>
                      <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </div>
                  </button>
                ))}

                {configDirs.length > 0 ? (
                  <div>
                    <button
                      type="button"
                      onClick={() => setConfigOpen((value) => !value)}
                      aria-expanded={configOpen}
                      className="group flex w-full items-center justify-between gap-4 bg-[var(--bg-inset)] px-4 py-2.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Wrench className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                        <span className="truncate font-medium text-[var(--text-muted)]">
                          Config &amp; tooling
                        </span>
                        <span className="shrink-0 rounded-[4px] border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--text-subtle)]">
                          {pluralize(configDirs.length, "directory", "directories")}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-[var(--text-subtle)]">
                        <span className="tnum">{pluralize(totalConfigFiles, "file")}</span>
                        <ChevronDown
                          className={`h-3 w-3 transition-transform duration-150 ${
                            configOpen ? "rotate-180" : ""
                          }`}
                          aria-hidden="true"
                        />
                      </div>
                    </button>

                    {configOpen ? (
                      <div className="divide-y divide-[var(--border-faint)] border-t border-[var(--border-faint)] bg-[var(--bg-inset)] pl-4">
                        {configDirs.map((row) => (
                          <button
                            key={row.directory}
                            type="button"
                            onClick={() => router.push(repoPath(owner, repo, "files", { path: row.directory }))}
                            className="group flex w-full items-center justify-between gap-4 py-2.5 pl-6 pr-4 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Folder className="h-3 w-3 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                              <span className="truncate font-mono text-[var(--text-muted)]">
                                {row.directory}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-[var(--text-subtle)]">
                              <span className="tnum">{pluralize(row.fileCount, "file")}</span>
                              <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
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
            <section className="panel overflow-hidden">
              <div className="panel-head">
                <h2 className="section-title">Workspace packages</h2>
                <span className="text-[11px] text-[var(--text-subtle)]">
                  {pluralize(workspacePackages.length, "package")}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {workspacePackages.map(([name, path]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => router.push(repoPath(owner, repo, "files", { path }))}
                    className="group flex items-center justify-between gap-3 rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] px-3 py-2.5 text-left text-xs transition-colors hover:border-[var(--border-strong)]"
                  >
                    <div className="min-w-0">
                      <span className="block truncate font-mono font-medium text-[var(--text)]">
                        {name}
                      </span>
                      <span className="mt-0.5 block truncate font-mono text-[10px] text-[var(--text-subtle)]">
                        {path}
                      </span>
                    </div>
                    <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-subtle)] transition-colors group-hover:text-[var(--text)]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {/* Where to start reading */}
          {overview.startReading.length > 0 ? (
            <section className="panel overflow-hidden">
              <div className="panel-head">
                <div className="flex items-center gap-2">
                  <h2 className="section-title">Where to start reading</h2>
                  <ProvenanceBadge kind={OVERVIEW_SURFACES.readingList} compact />
                </div>
                <BookOpen className="h-3.5 w-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
              </div>
              <div className="divide-y divide-[var(--border-faint)]">
                {overview.startReading.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => router.push(repoPath(owner, repo, "files", { path: item.path }))}
                    className="group flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <div className="min-w-0">
                      <span className="block truncate font-mono text-[var(--text)]">
                        {item.path}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-[var(--text-subtle)]">
                        {item.reason}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-[4px] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-[var(--text-subtle)]">
                      {item.kind}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {/* How to run */}
          {overview.howToRun.sections.length > 0 ? (
            <section className="panel overflow-hidden">
              <div className="panel-head">
                <div className="flex items-center gap-2">
                  <h2 className="section-title">How to run it</h2>
                  <ProvenanceBadge kind={OVERVIEW_SURFACES.howToRun} compact />
                </div>
                <Terminal className="h-3.5 w-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
              </div>
              <div className="space-y-4 p-4">
                {overview.howToRun.sections.map((section) => (
                  <div key={section.title} className="space-y-2">
                    <h3 className="text-[11px] font-medium text-[var(--text-muted)]">{section.title}</h3>
                    <div className="divide-y divide-[var(--border-faint)] overflow-hidden rounded-[6px] border border-[var(--border)]">
                      {section.items.map((item, index) => (
                        <div key={`${item.command}:${index}`} className="space-y-2 p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <code className="break-all rounded-[4px] border border-[var(--border)] bg-[var(--bg-inset)] px-2 py-1 font-mono text-[11px] text-[var(--text)]">
                              {item.command}
                            </code>
                            <span
                              className={`rounded-[4px] border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide ${kindClasses(
                                item.kind
                              )}`}
                            >
                              {KIND_LABELS[item.kind] ?? item.kind}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--text-subtle)]">
                            <span>from</span>
                            <code className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-inset)] px-1.5 py-0.5 text-[var(--text-muted)]">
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
                <ul className="space-y-1 border-t border-[var(--border-faint)] px-4 py-3">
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
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <section className="panel overflow-hidden">
              <div className="panel-head">
                <h2 className="section-title">Largest files</h2>
              </div>
              {overview.largestFiles.length > 0 ? (
                <ul className="divide-y divide-[var(--border-faint)]">
                  {overview.largestFiles.map((file) => (
                    <li key={file.path}>
                      <button
                        type="button"
                        onClick={() => router.push(repoPath(owner, repo, "files", { path: file.path }))}
                        className="group flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <span className="truncate font-mono text-[var(--text-muted)] transition-colors group-hover:text-[var(--text)]">
                          {file.path}
                        </span>
                        <span className="tnum shrink-0 font-mono text-[10px] text-[var(--text-subtle)]">
                          {formatBytes(file.size)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-4 text-[11px] text-[var(--text-subtle)]">No file sizes recorded.</p>
              )}
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-head">
                <h2 className="section-title">Most imported</h2>
              </div>
              {overview.mostImported.length > 0 ? (
                <ul className="divide-y divide-[var(--border-faint)]">
                  {overview.mostImported.map((file) => (
                    <li key={file.path}>
                      <button
                        type="button"
                        onClick={() => router.push(repoPath(owner, repo, "files", { path: file.path }))}
                        className="group flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <span className="truncate font-mono text-[var(--text-muted)] transition-colors group-hover:text-[var(--text)]">
                          {file.path}
                        </span>
                        <span className="tnum shrink-0 font-mono text-[10px] text-[var(--text-subtle)]">
                          {pluralize(file.inDegree, "importer")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-4 text-[11px] text-[var(--text-subtle)]">No import graph recorded.</p>
              )}
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-head">
                <h2 className="section-title">External modules</h2>
              </div>
              {overview.externalTop.length > 0 ? (
                <ul className="divide-y divide-[var(--border-faint)]">
                  {overview.externalTop.map((module) => (
                    <li key={module.name} className="flex items-center justify-between gap-3 px-4 py-2 text-xs">
                      <span className="truncate font-mono text-[var(--text-muted)]">{module.name}</span>
                      <span className="tnum shrink-0 font-mono text-[10px] text-[var(--text-subtle)]">
                        {pluralize(module.importingFiles, "importer")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-4 text-[11px] text-[var(--text-subtle)]">No external modules recorded.</p>
              )}
            </section>
          </div>

          {/* AI summary */}
          <section className="panel overflow-hidden">
            <div className="panel-head">
              <div className="flex items-center gap-2">
                <h2 className="section-title">AI summary</h2>
                <ProvenanceBadge kind={OVERVIEW_SURFACES.summary} compact />
              </div>
            </div>

            <div className="p-4">
              {aiState === "loading" ? (
                <div className="space-y-2">
                  <div className="skeleton h-2.5 w-full" />
                  <div className="skeleton h-2.5 w-11/12" />
                  <div className="skeleton h-2.5 w-4/5" />
                </div>
              ) : overview.ai ? (
                <div className="space-y-3">
                  <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
                    {overview.ai.summary}
                  </p>
                  {overview.ai.keyAreas.length > 0 ? (
                    <ul className="space-y-1.5 border-t border-[var(--border-faint)] pt-3">
                      {overview.ai.keyAreas.map((area) => (
                        <li key={area.path} className="text-xs">
                          <button
                            type="button"
                            onClick={() => router.push(repoPath(owner, repo, "files", { path: area.path }))}
                            className="font-mono text-[var(--text)] transition-colors hover:text-[var(--primary-hover)]"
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
                <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] p-3">
                  <p className="text-xs text-[var(--text-muted)]">AI summary unavailable right now.</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-subtle)]">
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
                    className="pt-1 text-[11px] text-[var(--primary)] underline-offset-2 hover:underline"
                  >
                    Try again
                  </button>
                </div>
              )}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
