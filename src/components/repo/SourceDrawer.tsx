"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Check, Copy, ExternalLink, FileSearch, X } from "lucide-react";
import type { ResolvedCitation } from "@/lib/citation-tokens";
import { repoPath } from "@/lib/repo-params";
import { githubByokHeaders } from "@/lib/byok";
import type { LoadedFile } from "@/lib/file-types";
import { CodeViewer } from "./CodeViewer";
import { formatLineRange } from "@/lib/file-links";

export function SourceDrawer({
  owner,
  repo,
  sha,
  citation,
  onClose,
}: {
  owner: string;
  repo: string;
  sha?: string;
  citation: ResolvedCitation | null;
  onClose: () => void;
}) {
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!citation) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setLoading(true);
      setError(null);
      setFile(null);
    });

    fetch(
      `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/file?path=${encodeURIComponent(
        citation.path
      )}`,
      { signal: controller.signal, headers: githubByokHeaders() }
    )
      .then(async (response) => {
        const payload = (await response.json()) as LoadedFile & {
          error?: { message?: string };
        };
        if (!response.ok) throw new Error(payload.error?.message ?? "The file could not be loaded.");
        setFile(payload);
      })
      .catch((err: unknown) => {
        if ((err as Error).name !== "AbortError") {
          setError((err as Error).message);
        }
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [citation, owner, repo]);

  useEffect(() => {
    if (!citation) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [citation, onClose]);

  if (!citation) return null;

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(citation.path);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("The path could not be copied.");
    }
  };

  const githubUrl =
    file?.permalink ??
    citation.permalink ??
    (sha
      ? `https://github.com/${owner}/${repo}/blob/${sha}/${citation.path}`
      : `https://github.com/${owner}/${repo}`);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close source drawer"
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Source for ${citation.label}`}
        className="relative flex h-full w-full max-w-[620px] flex-col border-l border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
          <div className="min-w-0">
            <div className="truncate font-mono text-xs font-semibold text-[var(--text)]">
              {citation.path}
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-[var(--text-subtle)]">
              lines {citation.start}–{citation.end}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] px-4 py-2">
          <button
            type="button"
            onClick={copyPath}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            {copied ? <Check className="h-3 w-3 text-[var(--success)]" /> : <Copy className="h-3 w-3" />}
            Copy path
          </button>
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            <ExternalLink className="h-3 w-3" />
            Open on GitHub
          </a>
          <Link
            href={repoPath(owner, repo, "files", {
              path: citation.path,
              lines: formatLineRange({ start: citation.start, end: citation.end }),
            })}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            <FileSearch className="h-3 w-3" />
            Open in Files
          </Link>
        </div>

        <div className="min-h-0 flex-1 bg-[var(--bg)]">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs text-[var(--text-subtle)]">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border border-[var(--border-strong)] border-t-[var(--primary)]" />
              Loading source…
            </div>
          ) : error ? (
            <div className="p-6 text-xs text-[var(--danger)]">{error}</div>
          ) : file?.binary ? (
            <div className="p-6 text-xs text-[var(--text-muted)]">
              Binary file — view it on GitHub instead.
            </div>
          ) : file?.content ? (
            <CodeViewer
              content={file.content}
              highlightedLines={file.highlightedLines}
              range={{ start: citation.start, end: citation.end }}
              idPrefix="drawer"
              className="h-full"
            />
          ) : (
            <div className="p-6 text-xs text-[var(--text-muted)]">
              This file is too large to display here. Open it on GitHub to read the cited lines.
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
