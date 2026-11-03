"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseRepoInput } from "@/core/github/validate";
import { repoPath } from "@/lib/repo-params";
import { ArrowRight, Play, Search } from "lucide-react";

const EXAMPLE_REPOS = [
  "facebook/react",
  "vercel/next.js",
  "colinhacks/zod",
] as const;

export function HeroSection() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleExplore = (target?: string) => {
    const raw = (target ?? input).trim();
    if (!raw) return;

    const parsed = parseRepoInput(raw);
    if (!parsed) {
      setError("Please enter a valid owner/repo (e.g. facebook/react) or GitHub URL.");
      return;
    }

    setError(null);
    router.push(repoPath(parsed.owner, parsed.repo));
  };

  const demoVideoUrl = process.env.NEXT_PUBLIC_DEMO_VIDEO_URL;

  return (
    <section className="relative pt-32 pb-16 md:pt-40 md:pb-24 overflow-hidden text-center flex flex-col items-center justify-center">
      {/* Background recipe: single hero glow & faint grid (§13.1) */}
      <div className="hero-glow" aria-hidden="true" />
      <div className="faint-grid" aria-hidden="true" />

      <div className="relative z-10 max-w-[1120px] mx-auto px-6 flex flex-col items-center">
        {/* Eyebrow pill */}
        <div className="mb-6">
          <span className="eyebrow-pill text-xs">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] inline-block" />
            Code intelligence for builders
          </span>
        </div>

        {/* Headline (H1 line 1 <= 2 lines, H2 line 2 soft gradient, <= 4 lines total §13.2) */}
        <h1 className="max-w-4xl mx-auto mb-6">
          <span className="block font-display text-[clamp(44px,7vw,84px)] text-[var(--text)] font-bold tracking-tight leading-[1.05]">
            Understand any repository.
          </span>
          <span className="block font-display text-[clamp(24px,3.5vw,40px)] text-gradient-hero font-bold tracking-tight leading-[1.15] mt-3">
            Explore its structure, languages and architecture.
          </span>
        </h1>

        {/* Muted Paragraph */}
        <p className="text-base md:text-lg text-[var(--text-muted)] max-w-2xl mx-auto leading-relaxed mb-10">
          Paste any public GitHub repo and get an overview, answers with citations checked
          against source lines read, a file explorer and a dependency graph — free, no sign-up.
        </p>

        {/* Primary Control: Large Pill Repo Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleExplore();
          }}
          className="w-full max-w-xl mx-auto mb-4"
        >
          <div className="relative flex items-center p-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-input)] border border-[var(--border)] focus-within:border-[var(--primary)] transition-colors shadow-lg">
            <Search className="w-5 h-5 text-[var(--text-subtle)] ml-3.5 mr-2 shrink-0" />
            <input
              type="text"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. facebook/react or github.com/..."
              className="w-full bg-transparent text-sm text-[var(--text)] placeholder-[var(--text-subtle)] outline-none py-2 pr-2"
              aria-label="GitHub repository input"
            />
            <button
              type="submit"
              className="btn-cta text-xs py-2.5 px-6 shrink-0 cursor-pointer"
            >
              <span>Explore</span>
              <ArrowRight className="w-3.5 h-3.5 ml-1 inline" />
            </button>
          </div>
          {error && (
            <p className="text-xs text-[var(--danger)] text-left mt-2 pl-4">
              {error}
            </p>
          )}
        </form>

        {/* Example chips */}
        <div className="flex flex-wrap items-center justify-center gap-2 mb-8">
          <span className="text-xs text-[var(--text-subtle)] font-mono mr-1">Examples:</span>
          {EXAMPLE_REPOS.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setInput(sample);
                handleExplore(sample);
              }}
              className="text-xs font-mono py-1 px-3 rounded-[var(--radius-pill)] bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>

        {/* Optional "Watch demo" button if NEXT_PUBLIC_DEMO_VIDEO_URL is set */}
        {demoVideoUrl && (
          <div className="mb-8">
            <a
              href={demoVideoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary-pill text-xs py-2 px-4 inline-flex items-center gap-2"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Watch demo</span>
            </a>
          </div>
        )}
      </div>
    </section>
  );
}
