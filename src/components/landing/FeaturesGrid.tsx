"use client";

import { FolderGit2, MessageSquare, Network, Sparkles, Check } from "lucide-react";

export function FeaturesGrid() {
  return (
    <section id="features" className="py-20 md:py-28 relative">
      <div className="max-w-[1120px] mx-auto px-6">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-16">
          <span className="eyebrow-pill text-xs mb-3">Core capabilities</span>
          <h2 className="font-display text-[clamp(28px,4vw,44px)] text-[var(--text)] tracking-tight leading-[1.15] mb-4">
            Everything you need to navigate unfamiliar code.
          </h2>
          <p className="text-sm md:text-base text-[var(--text-muted)] leading-relaxed">
            From top-level directory architecture to citations checked against the source lines read, Replore
            turns public repositories into navigable knowledge.
          </p>
        </div>

        {/* Bento Grid (4 Cards) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Card 1: Explore structure */}
          <div className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors flex flex-col justify-between space-y-6">
            <div>
              <div className="w-10 h-10 rounded-xl bg-[var(--primary-soft)] border border-[var(--primary)]/20 flex items-center justify-center text-[var(--primary-hover)] mb-4">
                <FolderGit2 className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-[var(--text)] mb-2">Explore structure</h3>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                Instant breakdown of repository languages, directory counts, files, and package hierarchies.
              </p>
            </div>

            {/* Tiny Visual: Language bar & directory tags */}
            <div className="p-3.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-subtle)]">
                <span>Language distribution</span>
                <span className="text-[var(--text)]">TypeScript 88%</span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden flex bg-[var(--bg)] w-full">
                <div style={{ width: "88%" }} className="bg-[var(--primary)]" />
                <div style={{ width: "12%" }} className="bg-[#f7df1e]" />
              </div>
              <div className="flex gap-2 pt-1">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)]">
                  packages/core (32 files)
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)]">
                  packages/cli (14 files)
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: Understand code */}
          <div className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors flex flex-col justify-between space-y-6">
            <div>
              <div className="w-10 h-10 rounded-xl bg-[var(--primary-soft)] border border-[var(--primary)]/20 flex items-center justify-center text-[var(--primary-hover)] mb-4">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-[var(--text)] mb-2">Understand code</h3>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                Natural-language Q&A backed by real source files with verified citations you can click to inspect.
              </p>
            </div>

            {/* Tiny Visual: Verified citation chip */}
            <div className="p-3.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[var(--success)]" />
                <span className="text-xs font-mono text-[var(--primary-hover)]">
                  src/core/router.ts:18-42
                </span>
              </div>
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--success)] flex items-center gap-1">
                <Check className="w-3 h-3" />
                Source-line checked
              </span>
            </div>
          </div>

          {/* Card 3: See the architecture */}
          <div className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors flex flex-col justify-between space-y-6">
            <div>
              <div className="w-10 h-10 rounded-xl bg-[var(--primary-soft)] border border-[var(--primary)]/20 flex items-center justify-center text-[var(--primary-hover)] mb-4">
                <Network className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-[var(--text)] mb-2">See the architecture</h3>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                Interactive SVG dependency graph mapping internal imports, module boundaries, and relationships.
              </p>
            </div>

            {/* Tiny Visual: Mini graph preview */}
            <div className="p-3.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-around h-16">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-[var(--primary)] ring-4 ring-[var(--primary-soft)]" />
                <span className="text-[11px] font-mono text-[var(--text-muted)]">api</span>
              </div>
              <div className="w-8 h-[1px] bg-[var(--primary)]" />
              <div className="flex items-center gap-2">
                <div className="w-3.5 h-3.5 rounded-full bg-[#f7df1e] ring-4 ring-[#f7df1e]/20" />
                <span className="text-[11px] font-mono text-[var(--text-muted)]">core</span>
              </div>
              <div className="w-8 h-[1px] bg-[var(--border-strong)]" />
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-[var(--text-subtle)]" />
                <span className="text-[11px] font-mono text-[var(--text-subtle)]">utils</span>
              </div>
            </div>
          </div>

          {/* Card 4: Free, no sign-up */}
          <div className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors flex flex-col justify-between space-y-6">
            <div>
              <div className="w-10 h-10 rounded-xl bg-[var(--primary-soft)] border border-[var(--primary)]/20 flex items-center justify-center text-[var(--primary-hover)] mb-4">
                <Sparkles className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-[var(--text)] mb-2">Free, no sign-up</h3>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                Anonymous visitor identity via secure cookie. Explore up to 3 public repos and 15 questions per day.
              </p>
            </div>

            {/* Tiny Visual: Usage meter pills */}
            <div className="p-3.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-between">
              <span className="text-[11px] font-mono text-[var(--text-subtle)]">Daily limits</span>
              <div className="flex gap-2">
                <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text)]">
                  Repos 1/3
                </span>
                <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text)]">
                  Questions 3/15
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
