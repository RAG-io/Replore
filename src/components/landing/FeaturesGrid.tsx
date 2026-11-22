"use client";

import { FolderGit2, MessageSquare, Network, Sparkles, Check } from "lucide-react";

const FEATURES = [
  {
    icon: FolderGit2,
    title: "Explore structure",
    body: "Instant breakdown of repository languages, directory counts, files, and package hierarchies.",
    visual: (
      <div className="space-y-2">
        <div className="flex items-center justify-between font-mono text-[10px] text-[var(--text-subtle)]">
          <span>Language distribution</span>
          <span className="text-[var(--text)]">TypeScript 88%</span>
        </div>
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-active)]">
          <div style={{ width: "88%" }} className="bg-[var(--primary)]" />
          <div style={{ width: "12%" }} className="bg-[#f7df1e]" />
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <span className="rounded-[3px] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-muted)]">
            packages/core · 32 files
          </span>
          <span className="rounded-[3px] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-muted)]">
            packages/cli · 14 files
          </span>
        </div>
      </div>
    ),
  },
  {
    icon: MessageSquare,
    title: "Understand code",
    body: "Natural-language Q&A backed by real source files with verified citations you can click to inspect.",
    visual: (
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--success)]" />
          <span className="truncate font-mono text-[10px] text-[var(--primary-hover)]">
            src/core/router.ts:18-42
          </span>
        </div>
        <span className="flex shrink-0 items-center gap-1 font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--success)]">
          <Check className="h-3 w-3" />
          Source-checked
        </span>
      </div>
    ),
  },
  {
    icon: Network,
    title: "See the architecture",
    body: "Interactive SVG dependency graph mapping internal imports, module boundaries, and relationships.",
    visual: (
      <div className="flex h-12 items-center justify-around">
        <div className="flex items-center gap-2">
          <div className="h-2.5 w-2.5 rounded-full bg-[var(--primary)] ring-4 ring-[var(--primary-soft)]" />
          <span className="font-mono text-[10px] text-[var(--text-muted)]">api</span>
        </div>
        <div className="h-px w-8 bg-[var(--primary)]" />
        <div className="flex items-center gap-2">
          <div className="h-3 w-3 rounded-full bg-[#f7df1e] ring-4 ring-[#f7df1e]/15" />
          <span className="font-mono text-[10px] text-[var(--text-muted)]">core</span>
        </div>
        <div className="h-px w-8 bg-[var(--border-strong)]" />
        <div className="flex items-center gap-2">
          <div className="h-2 w-2 rounded-full bg-[var(--text-subtle)]" />
          <span className="font-mono text-[10px] text-[var(--text-subtle)]">utils</span>
        </div>
      </div>
    ),
  },
  {
    icon: Sparkles,
    title: "Free, no sign-up",
    body: "Anonymous visitor identity via secure cookie. Explore up to 3 public repos and 15 questions per day.",
    visual: (
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] text-[var(--text-subtle)]">Daily limits</span>
        <div className="flex gap-1.5">
          <span className="rounded-[3px] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text)]">
            Repos 1/3
          </span>
          <span className="rounded-[3px] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text)]">
            Questions 3/15
          </span>
        </div>
      </div>
    ),
  },
] as const;

export function FeaturesGrid() {
  return (
    <section id="features" className="relative border-t border-[var(--border)] py-16 md:py-24">
      <div className="mx-auto grid max-w-[1240px] gap-8 px-5 sm:px-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
        <div className="lg:pt-1">
          <p className="eyebrow-pill">Core capabilities</p>
          <h2 className="mt-3 max-w-[18ch] font-display text-[clamp(1.8rem,3.2vw,2.4rem)] font-semibold leading-[1.06] tracking-[-0.04em] text-[var(--text)]">
            Everything you need to navigate unfamiliar code.
          </h2>
          <p className="mt-4 max-w-[36ch] text-xs leading-relaxed text-[var(--text-muted)]">
            From top-level directory architecture to citations checked against the source
            lines read, Replore turns public repositories into navigable knowledge.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <div
              key={feature.title}
              className="flex flex-col justify-between gap-5 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-card)] p-5 transition-colors hover:border-[var(--border-strong)]"
            >
              <div>
                <div className="flex items-center gap-2">
                  <feature.icon className="h-3.5 w-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
                  <h3 className="text-[13px] font-semibold text-[var(--text)]">{feature.title}</h3>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                  {feature.body}
                </p>
              </div>
              <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] p-3">
                {feature.visual}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
