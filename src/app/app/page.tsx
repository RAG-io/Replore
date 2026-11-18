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
    <div className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_top,rgba(47,107,255,0.14),transparent_65%)]"
      />

      <div className="relative max-w-[1120px] mx-auto px-6 pt-14 pb-20 space-y-14">
        {/* Hero */}
        <section className="text-center space-y-5 max-w-2xl mx-auto">
          <span className="eyebrow-pill text-xs inline-flex">Repository Directory</span>
          <h1 className="font-display text-[clamp(34px,5vw,58px)] text-[var(--text)] tracking-tight leading-[1.02]">
            Open any public repository.
          </h1>
          <p className="text-sm md:text-base text-[var(--text-muted)] leading-relaxed">
            Replore indexes the code, maps its structure, and answers questions
            with citations checked against the exact lines it read.
          </p>

          <div className="pt-2 space-y-3">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                openRepo(repoInput);
              }}
              className="relative flex items-center p-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-input)] border border-[var(--border)] focus-within:border-[var(--primary)] transition-colors shadow-lg"
            >
              <Search className="w-5 h-5 ml-3.5 mr-2 text-[var(--text-subtle)] shrink-0" />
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
                className="w-full bg-transparent text-sm text-[var(--text)] placeholder-[var(--text-subtle)] outline-none py-2 pr-2"
              />
              <button
                type="submit"
                disabled={loading}
                className="btn-cta text-xs py-2.5 px-6 shrink-0 disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <RotateCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <>
                    <span>Open</span>
                    <ArrowRight className="w-3.5 h-3.5 ml-1 inline" />
                  </>
                )}
              </button>
            </form>

            {inputError ? (
              <p className="text-xs text-[var(--danger)] text-left pl-4" role="alert">
                {inputError}
              </p>
            ) : null}

            <p className="text-[11px] text-[var(--text-subtle)] font-mono">{quotaHint}</p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="text-xs text-[var(--text-subtle)] font-mono mr-1">Try:</span>
            {EXAMPLE_REPOS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => openRepo(sample)}
                className="text-xs font-mono py-1 px-3 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                {sample}
              </button>
            ))}
          </div>
        </section>

        {/* Trending */}
        <section className="space-y-5" aria-labelledby="trending-title">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 id="trending-title" className="text-xl font-bold tracking-tight text-[var(--text)]">
                Trending repositories
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Ranked by GitHub stars among recently created repositories (or the most-starred active ones) — not GitHub&apos;s own Trending page.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div
                className="inline-flex p-1 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)]"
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
                    className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap rounded-[var(--radius-pill)] transition-colors cursor-pointer ${
                      period === item.value
                        ? "bg-[var(--text)] text-[var(--bg)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div ref={languageBoxRef} className="relative w-full sm:w-[190px]">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-input)] border border-[var(--border)] focus-within:border-[var(--primary)] transition-colors">
                  <Search className="w-3.5 h-3.5 text-[var(--text-subtle)] shrink-0" />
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
                    className="w-full bg-transparent text-xs text-[var(--text)] placeholder-[var(--text-muted)] outline-none"
                  />
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--text-subtle)] shrink-0" />
                </div>

                {languageOpen ? (
                  <ul
                    id="trending-language-list"
                    role="listbox"
                    className="absolute z-20 mt-2 w-full max-h-64 overflow-y-auto p-1 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl"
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
                            className={`w-full text-left px-3 py-1.5 text-xs rounded-[8px] transition-colors cursor-pointer ${
                              language === item
                                ? "bg-[var(--primary-soft)] text-[var(--text)]"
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

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[var(--text-subtle)] min-h-4">
            {trendingLoading ? <span>Loading snapshot…</span> : null}
            {!trendingLoading && trending?.stale ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 text-[var(--warning)]">
                <Clock className="w-3 h-3" />
                Stale snapshot
              </span>
            ) : null}
            {!trendingLoading && snapshotLabel ? <span>{snapshotLabel}</span> : null}
            <span>Updated once a day.</span>
          </div>

          {trendingLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={index}
                  className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-card)] border border-[var(--border)] space-y-3 animate-pulse"
                >
                  <div className="h-4 w-1/2 rounded bg-[var(--bg-hover)]" />
                  <div className="h-3 w-full rounded bg-[var(--bg-hover)]" />
                  <div className="h-3 w-4/5 rounded bg-[var(--bg-hover)]" />
                  <div className="h-3 w-2/5 rounded bg-[var(--bg-hover)]" />
                </div>
              ))}
            </div>
          ) : trendingError ? (
            <div className="p-5 rounded-[var(--radius-md)] bg-[var(--bg-card)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-[var(--text)]">
                    Trending is not available right now
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-1">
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
                className="btn-secondary-pill text-xs shrink-0"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>
          ) : trending && trending.items.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {trending.items.map((item, index) => {
                const { owner, repo } = splitFullName(item.fullName);
                return (
                  <Link
                    key={item.fullName}
                    href={repoPath(owner, repo)}
                    className="group p-4 rounded-[var(--radius-md)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors no-underline flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono text-[var(--text-subtle)]">
                            #{index + 1}
                          </span>
                          <span className="font-mono text-xs text-[var(--text)] truncate">
                            <span className="text-[var(--text-subtle)]">{owner}/</span>
                            <span className="font-semibold">{repo}</span>
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-muted)] leading-relaxed mt-2 line-clamp-2 min-h-[2.5rem]">
                          {item.description}
                        </p>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--text-subtle)] group-hover:text-[var(--text)] group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>

                    <div className="mt-auto flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-subtle)]">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: languageColor(item.language) }}
                        />
                        <span className="truncate">{item.language}</span>
                      </span>
                      <span className="inline-flex items-center gap-3 shrink-0">
                        <span className="inline-flex items-center gap-1">
                          <Star className="w-3 h-3" />
                          {formatCount(item.stars)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <GitFork className="w-3 h-3" />
                          {formatCount(item.forks)}
                        </span>
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="p-5 rounded-[var(--radius-md)] bg-[var(--bg-card)] border border-[var(--border)] text-xs text-[var(--text-muted)]">
              No repositories matched this filter yet. Try another language or period.
            </div>
          )}

          <p className="text-[11px] text-[var(--text-subtle)] leading-relaxed">
            These lists come from GitHub&apos;s search API and are refreshed once a
            day. Trending never uses your repository or question quotas. Opening a
            card counts as one repository for the day.
          </p>
        </section>

        {/* Recently viewed */}
        {recents.length > 0 ? (
          <section className="border-t border-[var(--border)] pt-8 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>Recently viewed</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearRecents();
                  setRecents([]);
                }}
                className="text-xs text-[var(--text-subtle)] hover:text-[var(--danger)] flex items-center gap-1 transition-colors"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {recents.map((item) => (
                <Link
                  key={`${item.owner}/${item.repo}`}
                  href={repoPath(item.owner, item.repo)}
                  className="p-3.5 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors flex items-center justify-between no-underline group"
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <FolderGit2 className="w-4 h-4 text-[var(--primary)] shrink-0" />
                    <span className="font-mono text-xs text-[var(--text)] truncate">
                      <span className="text-[var(--text-subtle)]">{item.owner}/</span>
                      <span className="font-semibold">{item.repo}</span>
                    </span>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--text-subtle)] group-hover:text-[var(--text)] group-hover:translate-x-0.5 transition-all shrink-0 ml-2" />
                </Link>
              ))}
            </div>

            <p className="text-[11px] text-[var(--text-subtle)]">
              Stored in this browser only, up to 12 repositories.
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}
