"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseRepoInput } from "@/core/github/validate";
import { TRENDING_LANGUAGES } from "@/core/trending/languages";
import { friendlyErrorMessage } from "@/lib/error-messages";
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
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  Clock,
  FolderGit2,
  GitFork,
  RotateCw,
  Search,
  Star,
  Trash2,
} from "lucide-react";

const EXAMPLE_REPOS = [
  "colinhacks/zod",
  "facebook/react",
  "tailwindlabs/tailwindcss",
  "vercel/next.js",
];

type TrendingPeriod = "week" | "month" | "popular";

interface TrendingItem {
  fullName: string;
  description: string;
  language: string;
  stars: number;
  forks: number;
  createdAt: string;
  pushedAt: string | null;
  url: string;
}

interface TrendingResponse {
  items: TrendingItem[];
  fetchedAt: string;
  stale: boolean;
}

const PERIODS: { value: TrendingPeriod; label: string }[] = [
  { value: "week", label: "New this week" },
  { value: "month", label: "New this month" },
  { value: "popular", label: "Popular now" },
];

const LANGUAGES = ["All", ...TRENDING_LANGUAGES];

function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return value.toLocaleString();
}

function formatSnapshotTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown";
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function splitFullName(fullName: string): { owner: string; repo: string } {
  const slash = fullName.indexOf("/");
  if (slash < 0) return { owner: fullName, repo: "" };
  return { owner: fullName.slice(0, slash), repo: fullName.slice(slash + 1) };
}

export default function DirectoryHubPage() {
  const router = useRouter();
  const [repoInput, setRepoInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [inputError, setInputError] = useState("");
  const [recents, setRecents] = useState<RecentRepo[]>([]);
  const [repoLimit, setRepoLimit] = useState<number | null>(null);

  const [period, setPeriod] = useState<TrendingPeriod>("week");
  const [language, setLanguage] = useState("All");
  const [languageQuery, setLanguageQuery] = useState("");
  const [languageOpen, setLanguageOpen] = useState(false);
  const languageBoxRef = useRef<HTMLDivElement>(null);

  const [trending, setTrending] = useState<TrendingResponse | null>(null);
  const [trendingLoading, setTrendingLoading] = useState(true);
  const [trendingError, setTrendingError] = useState<string | null>(null);
  const [trendingNonce, setTrendingNonce] = useState(0);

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
    const controller = new AbortController();
    let ignore = false;

    const load = async () => {
      try {
        const params = new URLSearchParams({ period, language });
        const res = await fetch(`/api/trending?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json().catch(() => null);
        if (ignore) return;
        if (!res.ok) {
          const code = data?.error?.code || "TRENDING_UNAVAILABLE";
          setTrending(null);
          setTrendingError(friendlyErrorMessage(code));
          return;
        }
        setTrending(data as TrendingResponse);
      } catch {
        if (ignore || controller.signal.aborted) return;
        setTrending(null);
        setTrendingError(friendlyErrorMessage("TRENDING_UNAVAILABLE"));
      } finally {
        if (!ignore) setTrendingLoading(false);
      }
    };

    void load();
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [period, language, trendingNonce]);

  useEffect(() => {
    if (!languageOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!languageBoxRef.current?.contains(event.target as Node)) {
        setLanguageOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [languageOpen]);

  const filteredLanguages = useMemo(() => {
    const query = languageQuery.trim().toLowerCase();
    if (!query) return LANGUAGES;
    return LANGUAGES.filter((item) => item.toLowerCase().includes(query));
  }, [languageQuery]);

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
        "Use owner/repo or a github.com URL, for example facebook/react."
      );
    }
  };

  const quotaHint =
    repoLimit !== null
      ? `Opening a repository uses 1 of your ${repoLimit} daily repos.`
      : "Opening a repository uses 1 of your daily repos.";

  const snapshotLabel = trending?.fetchedAt
    ? `Snapshot from ${formatSnapshotTime(trending.fetchedAt)} local time`
    : null;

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

      {/* Trending */}
      <section className="pt-10" aria-labelledby="trending-title">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 id="trending-title" className="text-lg font-semibold tracking-[-0.025em] text-[var(--text)]">
              Trending repositories
            </h2>
            <p className="mt-1 max-w-[62ch] text-xs leading-relaxed text-[var(--text-muted)]">
              Ranked by GitHub stars among recently created repositories (or the most-starred active ones) — not GitHub&apos;s own Trending page.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div
              className="inline-flex rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] p-1"
              role="group"
              aria-label="Trending period"
            >
              {PERIODS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => {
                    setTrendingLoading(true);
                    setTrendingError(null);
                    setPeriod(item.value);
                  }}
                  aria-pressed={period === item.value}
                  className={`whitespace-nowrap rounded-[4px] px-2.5 py-1.5 text-[11px] transition-colors ${
                    period === item.value
                      ? "bg-[var(--bg-active)] font-medium text-[var(--text)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div ref={languageBoxRef} className="relative w-full sm:w-[190px]">
              <div className="flex items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] px-2.5 py-1.5 transition-colors focus-within:border-[var(--border-strong)]">
                <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                <input
                  type="text"
                  value={languageQuery}
                  onChange={(event) => {
                    setLanguageQuery(event.target.value);
                    setLanguageOpen(true);
                  }}
                  onFocus={() => setLanguageOpen(true)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setLanguageOpen(false);
                    if (event.key === "Enter" && filteredLanguages[0]) {
                      event.preventDefault();
                      setLanguage(filteredLanguages[0]);
                      setLanguageQuery("");
                      setLanguageOpen(false);
                    }
                  }}
                  placeholder={language === "All" ? "All languages" : language}
                  aria-label="Filter trending by language"
                  role="combobox"
                  aria-expanded={languageOpen}
                  aria-controls="trending-language-list"
                  className="w-full bg-transparent text-[11px] text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)]"
                />
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
              </div>

              {languageOpen ? (
                <ul
                  id="trending-language-list"
                  role="listbox"
                  className="absolute z-20 mt-1.5 max-h-64 w-full overflow-y-auto rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-2)]"
                >
                  {filteredLanguages.length === 0 ? (
                    <li className="px-3 py-2 text-xs text-[var(--text-subtle)]">
                      No matching language
                    </li>
                  ) : (
                    filteredLanguages.map((item) => (
                      <li key={item}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={language === item}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            setTrendingLoading(true);
                            setTrendingError(null);
                            setLanguage(item);
                            setLanguageQuery("");
                            setLanguageOpen(false);
                          }}
                          className={`w-full rounded-[4px] px-2.5 py-1.5 text-left text-xs transition-colors ${
                            language === item
                              ? "bg-[var(--bg-active)] text-[var(--text)]"
                              : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                          }`}
                        >
                          {item === "All" ? "All languages" : item}
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              ) : null}
            </div>
          </div>
        </div>

        <div className="mt-3 flex min-h-4 flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-[var(--text-subtle)]">
          {trendingLoading ? <span>Loading snapshot…</span> : null}
          {!trendingLoading && trending?.stale ? (
            <span className="inline-flex items-center gap-1 rounded-[3px] border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-1.5 py-0.5 text-[var(--warning)]">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Stale snapshot
            </span>
          ) : null}
          {!trendingLoading && snapshotLabel ? <span>{snapshotLabel}</span> : null}
          <span>Updated once a day.</span>
        </div>

        {trendingLoading ? (
          <div
            className="mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--border-faint)] sm:grid-cols-2 lg:grid-cols-3"
            aria-hidden="true"
          >
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="space-y-3 bg-[var(--bg-card)] p-4">
                <div className="skeleton h-3 w-1/2" />
                <div className="skeleton h-2.5 w-full" />
                <div className="skeleton h-2.5 w-4/5" />
                <div className="skeleton h-2.5 w-2/5" />
              </div>
            ))}
          </div>
        ) : trendingError ? (
          <div className="panel mt-4 flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-[var(--text)]">
                  Trending is not available right now
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {trendingError} You can still open any repository above.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setTrendingLoading(true);
                setTrendingError(null);
                setTrendingNonce((value) => value + 1);
              }}
              className="btn-secondary-pill shrink-0 px-3 py-1.5 text-[11px]"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : trending && trending.items.length > 0 ? (
          <div className="mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--border-faint)] sm:grid-cols-2 lg:grid-cols-3">
            {trending.items.map((item, index) => {
              const { owner, repo } = splitFullName(item.fullName);
              return (
                <Link
                  key={item.fullName}
                  href={repoPath(owner, repo)}
                  className="group flex flex-col gap-3 bg-[var(--bg-card)] p-4 no-underline transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-[var(--text-subtle)]">
                          #{index + 1}
                        </span>
                        <span className="truncate font-mono text-xs text-[var(--text)]">
                          <span className="text-[var(--text-subtle)]">{owner}/</span>
                          <span className="font-semibold">{repo}</span>
                        </span>
                      </div>
                      <p className="mt-2 line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-[var(--text-muted)]">
                        {item.description}
                      </p>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </div>

                  <div className="mt-auto flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-subtle)]">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: languageColor(item.language) }}
                      />
                      <span className="truncate">{item.language}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-3">
                      <span className="tnum inline-flex items-center gap-1">
                        <Star className="h-3 w-3" aria-hidden="true" />
                        {formatCount(item.stars)}
                      </span>
                      <span className="tnum inline-flex items-center gap-1">
                        <GitFork className="h-3 w-3" aria-hidden="true" />
                        {formatCount(item.forks)}
                      </span>
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="panel-quiet mt-4 p-5 text-xs text-[var(--text-muted)]">
            No repositories matched this filter yet. Try another language or period.
          </div>
        )}

        <p className="mt-4 max-w-[68ch] text-[11px] leading-relaxed text-[var(--text-subtle)]">
          These lists come from GitHub&apos;s search API and are refreshed once a
          day. Trending never uses your repository or question quotas. Opening a
          card counts as one repository for the day.
        </p>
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
