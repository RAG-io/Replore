"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseRepoInput } from "@/core/github/validate";
import { CURATED_REPOS, curatedSlug } from "@/core/config/curated";
import { repoPath } from "@/lib/repo-params";
import { ArrowRight, Play, Search } from "lucide-react";

const EXAMPLE_REPOS = CURATED_REPOS.slice(0, 3);
const EXAMPLE_SLUGS = EXAMPLE_REPOS.map((entry) => curatedSlug(entry));

const SAMPLE_STATS = [
  { label: "Files", value: "746" },
  { label: "Directories", value: "86" },
  { label: "Languages", value: "2" },
  { label: "Indexed", value: "9s" },
] as const;

export function HeroSection() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleExplore = (target?: string) => {
    const raw = (target ?? input).trim();
    if (!raw) {
      setError(`Enter a public GitHub repository, for example ${EXAMPLE_SLUGS[0]}.`);
      return;
    }

    try {
      const parsed = parseRepoInput(raw);
      setError(null);
      router.push(repoPath(parsed.owner, parsed.repo));
    } catch {
      setError(`Use owner/repo or a github.com URL, for example ${EXAMPLE_SLUGS[0]}.`);
    }
  };

  const demoVideoUrl = process.env.NEXT_PUBLIC_DEMO_VIDEO_URL;

  return (
    <section className="relative overflow-hidden border-b border-[var(--border)] pb-14 pt-28 md:pb-20 md:pt-36">
      <div className="hero-glow" aria-hidden="true" />
      <div className="relative z-10 mx-auto grid max-w-[1240px] gap-10 px-5 sm:px-8 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-center lg:gap-16">
        <div className="max-w-[640px]">
          <p className="eyebrow-pill">Code intelligence for builders</p>

          <h1 className="mt-5 font-display text-[clamp(2.5rem,6vw,4.4rem)] font-semibold leading-[0.98] tracking-[-0.045em] text-[var(--text)]">
            Understand any repository.
          </h1>

          <p className="mt-5 max-w-[52ch] text-sm leading-relaxed text-[var(--text-muted)] sm:text-[15px]">
            Explore its structure, languages and architecture. Paste a public GitHub
            repository and get an overview, answers with citations checked against the
            source, a file explorer and a dependency graph — free, no sign-up.
          </p>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              handleExplore();
            }}
            className="mt-8 w-full max-w-[560px]"
          >
            <label htmlFor="hero-repo-input" className="sr-only">
              Public GitHub repository
            </label>
            <div className="flex items-center gap-2 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 pl-3 shadow-[var(--shadow-1)] transition-colors focus-within:border-[var(--primary)] focus-within:ring-2 focus-within:ring-[var(--primary-soft)]">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
              <input
                id="hero-repo-input"
                type="text"
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  if (error) setError(null);
                }}
                placeholder={`${EXAMPLE_SLUGS[0]} or github.com/...`}
                className="min-w-0 flex-1 bg-transparent py-2 text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)]"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "hero-repo-error" : undefined}
              />
              <button type="submit" className="btn-cta shrink-0 px-4 py-2 text-xs">
                Explore
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            {error && (
              <p id="hero-repo-error" role="alert" className="mt-2 text-xs text-[var(--danger)]">
                {error}
              </p>
            )}
          </form>

          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-subtle)]">
              Try
            </span>
            {EXAMPLE_REPOS.map((entry) => {
              const sample = curatedSlug(entry);
              return (
                <Link
                  key={sample}
                  href={repoPath(entry.owner, entry.repo)}
                  className="rounded-[4px] border border-[var(--border)] bg-transparent px-2 py-1 font-mono text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                >
                  {sample}
                </Link>
              );
            })}
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--border-faint)] pt-4 font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--text-subtle)]">
            <span>No account</span>
            <span className="text-[var(--border-strong)]">/</span>
            <span>3 repositories a day</span>
            <span className="text-[var(--border-strong)]">/</span>
            <span>Citations checked in source</span>
          </div>

          {demoVideoUrl ? (
            <a
              href={demoVideoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary-pill mt-6 inline-flex px-3 py-1.5 text-[11px] no-underline"
            >
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              Watch demo
            </a>
          ) : null}
        </div>

        <div className="product-card lg:justify-self-end">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5">
            <span className="font-mono text-[10px] text-[var(--text-subtle)]">
              replore / colinhacks / zod
            </span>
            <span className="rounded-[3px] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--text-subtle)]">
              Sample data
            </span>
          </div>

          <div className="p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-mono text-[12px] font-semibold text-[var(--text)]">
                colinhacks<span className="text-[var(--text-subtle)]">/</span>zod
              </span>
              <span className="font-mono text-[10px] text-[var(--text-subtle)]">main</span>
            </div>

            <div className="mt-3 grid grid-cols-4 gap-px overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--border-faint)]">
              {SAMPLE_STATS.map((stat) => (
                <div key={stat.label} className="bg-[var(--bg-card)] px-2 py-2">
                  <div className="text-[8px] font-medium uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                    {stat.label}
                  </div>
                  <div className="mt-0.5 font-mono text-[12px] text-[var(--text)]">{stat.value}</div>
                </div>
              ))}
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between font-mono text-[9px] text-[var(--text-subtle)]">
                <span>TypeScript 98%</span>
                <span>Other 2%</span>
              </div>
              <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-[var(--bg-active)]">
                <span className="h-full w-[98%] bg-[var(--primary)]" />
                <span className="h-full w-[2%] bg-[var(--text-subtle)]" />
              </div>
            </div>

            <div className="mt-3 rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] p-3">
              <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                A schema stores its definition in{" "}
                <span className="rounded-[3px] bg-[var(--primary-soft)] px-1 py-0.5 font-mono text-[10px] text-[var(--primary-hover)]">
                  core/schemas.ts:120-168
                </span>{" "}
                and validates input through the shared parse pipeline.
              </p>
              <div className="mt-2 flex items-center justify-between border-t border-[var(--border-faint)] pt-2 font-mono text-[9px] text-[var(--text-subtle)]">
                <span>2 sources checked</span>
                <span className="text-[var(--success)]">verified</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
