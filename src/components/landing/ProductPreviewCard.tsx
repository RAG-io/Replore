"use client";

import {
  Star,
  GitFork,
  FileCode2,
  Folder,
  Layers,
  ChevronRight,
  ExternalLink,
  Sparkles,
} from "lucide-react";

export function ProductPreviewCard() {
  return (
    <section className="relative z-10 mx-auto max-w-[1240px] px-5 py-16 sm:px-8 md:py-24">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow-pill">Inside a repository</p>
          <h2 className="mt-3 max-w-xl font-display text-[clamp(1.75rem,3.4vw,2.5rem)] font-semibold leading-[1.05] tracking-[-0.04em] text-[var(--text)]">
            Facts first. Answers with receipts.
          </h2>
        </div>
        <p className="max-w-[34ch] text-xs leading-relaxed text-[var(--text-subtle)]">
          Every number comes from the indexed tree. Every answer cites the source
          lines it was checked against.
        </p>
      </div>

      {/* Product Card Container */}
      <div className="product-card">
        {/* Window Chrome Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2.5">
          <span className="font-mono text-[10px] text-[var(--text-subtle)]">
            replore.dev/facebook/react
          </span>

          <div className="flex items-center gap-2">
            <span className="rounded-[3px] border border-[var(--border)] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--text-subtle)]">
              Sample data
            </span>
          </div>
        </div>

        {/* Content Area: Grid with Overview (left) and Chat with Citations (right) */}
        <div className="grid grid-cols-1 gap-5 bg-[var(--bg)]/60 p-4 md:p-6 lg:grid-cols-12">
          {/* Left Column: Overview Facts, Languages, Code Structure */}
          <div className="space-y-4 lg:col-span-7">
            {/* Repo Header Mini */}
            <div className="flex items-start justify-between border-b border-[var(--border)] pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-mono text-[15px] font-semibold tracking-[-0.02em] text-[var(--text)]">
                    facebook/react
                  </h3>
                  <span className="rounded-[3px] border border-[var(--border)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-subtle)]">
                    main
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  The library for web and native user interfaces.
                </p>
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
                Indexed
              </div>
            </div>

            {/* Stat Cards Grid (5 facts) */}
            <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--border-faint)] sm:grid-cols-5">
              {[
                { label: "Stars", value: "228k", icon: Star },
                { label: "Forks", value: "46k", icon: GitFork },
                { label: "Files", value: "1,420", icon: FileCode2 },
                { label: "Dirs", value: "184", icon: Folder },
                { label: "Size", value: "34 MB", icon: Layers },
              ].map((stat) => (
                <div key={stat.label} className="bg-[var(--bg-card)] px-2.5 py-2.5">
                  <div className="flex items-center gap-1 text-[8px] font-medium uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                    <stat.icon className="h-2.5 w-2.5" aria-hidden="true" />
                    <span>{stat.label}</span>
                  </div>
                  <div className="mt-1 font-mono text-[13px] text-[var(--text)]">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Language Breakdown */}
            <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-card)] p-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-[var(--text)]">Languages</span>
                <span className="font-mono text-[10px] text-[var(--text-subtle)]">88% TypeScript</span>
              </div>
              {/* Stacked Bar */}
              <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-active)]">
                <div style={{ width: "88%" }} className="bg-[var(--primary)]" />
                <div style={{ width: "10%" }} className="bg-[#f7df1e]" />
                <div style={{ width: "2%" }} className="bg-[var(--text-subtle)]" />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--primary)]" />
                  TypeScript 88%
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#f7df1e]" />
                  JavaScript 10%
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-subtle)]" />
                  Other 2%
                </span>
              </div>
            </div>

            {/* Code Structure Mini */}
            <div className="overflow-hidden rounded-[6px] border border-[var(--border)] bg-[var(--bg-card)]">
              <div className="flex items-center justify-between border-b border-[var(--border-faint)] px-3 py-2 text-[11px]">
                <span className="font-medium text-[var(--text)]">Code structure</span>
                <span className="font-mono text-[10px] text-[var(--text-subtle)]">Top packages</span>
              </div>
              {[
                { name: "packages/react", count: "42 files" },
                { name: "packages/react-dom", count: "86 files" },
                { name: "packages/react-reconciler", count: "58 files" },
                { name: "packages/scheduler", count: "18 files" },
              ].map((row) => (
                <div
                  key={row.name}
                  className="flex items-center justify-between border-b border-[var(--border-faint)] px-3 py-1.5 text-[11px] last:border-b-0"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Folder className="h-3 w-3 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                    <span className="truncate font-mono text-[var(--text-muted)]">{row.name}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-[var(--text-subtle)]">
                    <span>{row.count}</span>
                    <ChevronRight className="h-3 w-3" aria-hidden="true" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Column: Chat with Verified Citations */}
          <div className="flex flex-col justify-between space-y-3 lg:col-span-5">
            {/* Chat Thread */}
            <div className="space-y-3">
              {/* Question */}
              <div className="flex justify-end">
                <div className="max-w-[90%] rounded-[12px] rounded-tr-[3px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text)]">
                  How does React&apos;s scheduler schedule prioritized tasks?
                </div>
              </div>

              {/* Answer Card */}
              <div className="space-y-2.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-card)] p-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-5 w-5 items-center justify-center rounded-[5px] border border-[var(--border)] bg-[var(--bg-elevated)] font-mono text-[9px] font-semibold text-[var(--text)]">
                    R
                  </div>
                  <span className="text-[11px] font-medium text-[var(--text)]">Replore</span>
                  <span className="ml-auto flex items-center gap-1 font-mono text-[9px] text-[var(--success)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
                    Verified
                  </span>
                </div>

                <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                  The scheduler assigns priority lanes in{" "}
                  <span className="rounded-[3px] border border-[var(--primary)]/30 bg-[var(--primary-soft)] px-1 py-0.5 font-mono text-[10px] text-[var(--primary-hover)]">
                    ReactFiberLane.js:24-58
                  </span>{" "}
                  and yields to the host browser when the per-frame deadline expires{" "}
                  <span className="rounded-[3px] border border-[var(--primary)]/30 bg-[var(--primary-soft)] px-1 py-0.5 font-mono text-[10px] text-[var(--primary-hover)]">
                    Scheduler.js:142-180
                  </span>
                  .
                </p>

                {/* Citation Drawer Preview Chip */}
                <div className="flex items-center justify-between rounded-[5px] border border-[var(--border)] bg-[var(--bg-inset)] px-2.5 py-2 font-mono text-[9px] text-[var(--text-subtle)]">
                  <span>2 sources checked</span>
                  <span className="flex items-center gap-1 text-[var(--text-muted)]">
                    Open drawer <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </span>
                </div>
              </div>
            </div>

            {/* Mock Composer */}
            <div className="flex items-center justify-between rounded-[8px] border border-[var(--border)] bg-[var(--bg-inset)] p-1.5 pl-3">
              <span className="text-[11px] text-[var(--text-subtle)]">
                Ask anything about this repository...
              </span>
              <div className="flex h-6 w-6 items-center justify-center rounded-[5px] bg-[var(--primary)] text-[var(--primary-ink)]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
