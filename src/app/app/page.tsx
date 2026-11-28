"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseRepoInput } from "@/core/github/validate";
import { CURATED_REPOS, curatedSlug } from "@/core/config/curated";
import { languageColor } from "@/lib/language-colors";
import { repoPath } from "@/lib/repo-params";
import {
  getRecents,
  clearRecents,
  RecentRepo,
  RECENTS_UPDATED_EVENT,
  QUOTA_UPDATED_EVENT,
} from "@/lib/recents";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FolderGit2,
  RotateCw,
  Search,
  Trash2,
} from "lucide-react";

const EXAMPLE_REPOS = CURATED_REPOS.slice(0, 4).map((entry) => curatedSlug(entry));

interface CuratedItem {
  owner: string;
  repo: string;
  blurb: string;
  language: string;
  approxSizeLabel: string;
  ready: boolean;
}

export default function DirectoryHubPage() {
  const router = useRouter();
  const [repoInput, setRepoInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [inputError, setInputError] = useState("");
  const [recents, setRecents] = useState<RecentRepo[]>([]);
  const [repoLimit, setRepoLimit] = useState<number | null>(null);
  const [readySlugs, setReadySlugs] = useState<Set<string>>(new Set());

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (!ignore) setRecents(getRecents().slice(0, 12));
    });
    const handleRecents = () => setRecents(getRecents().slice(0, 12));
    window.addEventListener(RECENTS_UPDATED_EVENT, handleRecents);
    return () => {
      ignore = true;
      window.removeEventListener(RECENTS_UPDATED_EVENT, handleRecents);
    };
  }, []);

  const applyQuotaDetail = useCallback((detail: unknown) => {
    if (detail && typeof detail === "object" && "repos" in detail) {
      const repos = (detail as { repos?: { limit?: unknown } }).repos;
      if (typeof repos?.limit === "number") {
        setRepoLimit(repos.limit);
        return true;
      }
    }
    return false;
  }, []);

  useEffect(() => {
    let ignore = false;
    const loadQuota = async () => {
      try {
        const res = await fetch("/api/quota", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!ignore && typeof data?.repos?.limit === "number") {
          setRepoLimit(data.repos.limit);
        }
      } catch {
        // The hint stays usable without a live quota.
      }
    };
    void loadQuota();

    const handleQuota = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (applyQuotaDetail(detail)) return;
      void loadQuota();
    };
    window.addEventListener(QUOTA_UPDATED_EVENT, handleQuota);
    return () => {
      ignore = true;
      window.removeEventListener(QUOTA_UPDATED_EVENT, handleQuota);
    };
  }, [applyQuotaDetail]);

  useEffect(() => {
    let ignore = false;
    const loadReadiness = async () => {
      try {
        const res = await fetch("/api/curated", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { items?: CuratedItem[] };
        if (ignore || !Array.isArray(data.items)) return;
        setReadySlugs(
          new Set(
            data.items
              .filter((item) => item.ready)
              .map((item) => `${item.owner}/${item.repo}`)
          )
        );
      } catch {
        // Cards still work; the badge simply stays off.
      }
    };
    void loadReadiness();
    return () => {
      ignore = true;
    };
  }, []);

  const openRepo = (input: string) => {
    const raw = input.trim();
    if (!raw) {
      setInputError("Enter a public GitHub repository, for example owner/repo.");
      return;
    }
    try {
      const parsed = parseRepoInput(raw);
      setInputError("");
      setLoading(true);
      router.push(repoPath(parsed.owner, parsed.repo));
    } catch {
      setInputError(
        `Use owner/repo or a github.com URL, for example ${EXAMPLE_REPOS[0]}.`
      );
    }
  };

  const quotaHint =
    repoLimit !== null
      ? `Ready curated repositories open for free; other repositories use 1 of your ${repoLimit} daily repos.`
      : "Ready curated repositories open for free; other repositories use 1 of your daily repos.";

  return (
    <div className="mx-auto max-w-[1240px] px-5 pb-20 pt-10 sm:px-8">
      {/* Header */}
      <section className="grid grid-cols-1 gap-8 border-b border-[var(--border)] pb-10 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-end lg:gap-16">
        <div>
          <p className="eyebrow-pill">Repository directory</p>
          <h1 className="mt-4 max-w-[18ch] font-display text-[clamp(2.2rem,4.6vw,3.4rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-[var(--text)]">
            Open any public repository.
          </h1>
          <p className="mt-4 max-w-[52ch] text-sm leading-relaxed text-[var(--text-muted)]">
            Replore indexes the code, maps its structure, and answers questions
            with citations checked against the exact lines it read.
          </p>
        </div>

        <div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              openRepo(repoInput);
            }}
            className="flex items-center gap-2 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 pl-3 transition-colors focus-within:border-[var(--primary)] focus-within:ring-2 focus-within:ring-[var(--primary-soft)]"
          >
            <Search className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
            <input
              type="text"
              value={repoInput}
              onChange={(event) => {
                setRepoInput(event.target.value);
                if (inputError) setInputError("");
              }}
              aria-label="Repository owner and name or GitHub URL"
              aria-invalid={inputError ? "true" : undefined}
              placeholder="e.g. owner/repo"
              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)]"
            />
            <button
              type="submit"
              disabled={loading}
              className="btn-cta shrink-0 px-4 py-2 text-xs"
            >
              {loading ? (
                <RotateCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <>
                  <span>Open</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          {inputError ? (
            <p className="mt-2 text-xs text-[var(--danger)]" role="alert">
              {inputError}
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-subtle)]">
              Try
            </span>
            {EXAMPLE_REPOS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => openRepo(sample)}
                className="rounded-[4px] border border-[var(--border)] px-2 py-1 font-mono text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              >
                {sample}
              </button>
            ))}
          </div>

          <p className="mt-3 font-mono text-[10px] text-[var(--text-subtle)]">{quotaHint}</p>
        </div>
      </section>

      {/* Curated repositories */}
      <section className="pt-10" aria-labelledby="curated-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2
              id="curated-title"
              className="text-lg font-semibold tracking-[-0.025em] text-[var(--text)]"
            >
              Curated repositories
            </h2>
            <p className="mt-1 max-w-[62ch] text-xs leading-relaxed text-[var(--text-muted)]">
              Small, well-known projects that index quickly. A Ready badge means
              this repository already has a current index, so opening it uses no
              repository quota.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--border-faint)] sm:grid-cols-2 lg:grid-cols-3">
          {CURATED_REPOS.map((entry) => {
            const slug = curatedSlug(entry);
            const ready = readySlugs.has(slug);
            return (
              <Link
                key={slug}
                href={repoPath(entry.owner, entry.repo)}
                className="group flex flex-col gap-3 bg-[var(--bg-card)] p-4 no-underline transition-colors hover:bg-[var(--bg-hover)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="truncate font-mono text-xs text-[var(--text)]">
                      <span className="text-[var(--text-subtle)]">{entry.owner}/</span>
                      <span className="font-semibold">{entry.repo}</span>
                    </span>
                    <p className="mt-2 line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-[var(--text-muted)]">
                      {entry.blurb}
                    </p>
                  </div>
                  {ready ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-[3px] border border-[var(--success)]/30 bg-[var(--success)]/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.06em] text-[var(--success)]">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Ready
                    </span>
                  ) : (
                    <ArrowRight
                      className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  )}
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-subtle)]">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: languageColor(entry.language) }}
                    />
                    <span className="truncate">{entry.language}</span>
                  </span>
                  <span className="shrink-0">{entry.approxSizeLabel}</span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Recently viewed */}
      {recents.length > 0 ? (
        <section className="mt-10 border-t border-[var(--border)] pt-8">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <Clock className="h-3.5 w-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
              <span>Recently viewed</span>
            </h2>
            <button
              type="button"
              onClick={() => {
                clearRecents();
                setRecents([]);
              }}
              className="flex items-center gap-1 rounded-[4px] px-1.5 py-1 text-[11px] text-[var(--text-subtle)] transition-colors hover:text-[var(--danger)]"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-px overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--border-faint)] sm:grid-cols-2 lg:grid-cols-3">
            {recents.map((item) => (
              <Link
                key={`${item.owner}/${item.repo}`}
                href={repoPath(item.owner, item.repo)}
                className="group flex items-center justify-between gap-2 bg-[var(--bg-card)] px-3.5 py-3 no-underline transition-colors hover:bg-[var(--bg-hover)]"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                  <span className="truncate font-mono text-xs text-[var(--text)]">
                    <span className="text-[var(--text-subtle)]">{item.owner}/</span>
                    <span className="font-semibold">{item.repo}</span>
                  </span>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            ))}
          </div>

          <p className="mt-3 font-mono text-[10px] text-[var(--text-subtle)]">
            Stored in this browser only, up to 12 repositories.
          </p>
        </section>
      ) : null}
    </div>
  );
}
