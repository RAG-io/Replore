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
    <section className="relative z-10 max-w-[1120px] mx-auto px-6 -mt-4 mb-24">
      {/* Product Card Container */}
      <div className="product-card">
        {/* Window Chrome Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border)] bg-[var(--bg-elevated)]/50 backdrop-blur-sm">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-white/15 inline-block" />
            <span className="w-3 h-3 rounded-full bg-white/15 inline-block" />
            <span className="w-3 h-3 rounded-full bg-white/15 inline-block" />
            <span className="ml-3 text-xs font-mono text-[var(--text-subtle)]">
              replore.dev/facebook/react
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-subtle)]">
              Sample data
            </span>
          </div>
        </div>

        {/* Content Area: Grid with Overview (left) and Chat with Citations (right) */}
        <div className="p-6 md:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 bg-[var(--bg)]/60">
          {/* Left Column: Overview Facts, Languages, Code Structure */}
          <div className="lg:col-span-7 space-y-6">
            {/* Repo Header Mini */}
            <div className="flex items-start justify-between pb-4 border-b border-[var(--border)]">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold text-[var(--text)] tracking-tight">
                    facebook/react
                  </h3>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--primary-soft)] text-[var(--primary-hover)] border border-[var(--primary)]/20">
                    main
                  </span>
                </div>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  The library for web and native user interfaces.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[var(--text-subtle)]">
                <span className="w-2 h-2 rounded-full bg-[var(--success)]" />
                <span>Indexed</span>
              </div>
            </div>

            {/* Stat Cards Grid (5 facts) */}
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
              {[
                { label: "Stars", value: "228k", icon: Star },
                { label: "Forks", value: "46k", icon: GitFork },
                { label: "Files", value: "1,420", icon: FileCode2 },
                { label: "Directories", value: "184", icon: Folder },
                { label: "Size", value: "34 MB", icon: Layers },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] text-center"
                >
                  <div className="text-[11px] text-[var(--text-subtle)] flex items-center justify-center gap-1 mb-1">
                    <stat.icon className="w-3 h-3 text-[var(--text-subtle)]" />
                    <span>{stat.label}</span>
                  </div>
                  <div className="text-sm font-bold text-[var(--text)] font-mono">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Language Breakdown */}
            <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text)]">Languages</span>
                <span className="text-[var(--text-subtle)] font-mono text-[11px]">88% TypeScript</span>
              </div>
              {/* Stacked Bar */}
              <div className="h-2 rounded-[var(--radius-pill)] overflow-hidden flex bg-[var(--bg-elevated)] w-full">
                <div style={{ width: "88%" }} className="bg-[var(--primary)]" />
                <div style={{ width: "10%" }} className="bg-[#f7df1e]" />
                <div style={{ width: "2%" }} className="bg-[var(--text-subtle)]" />
              </div>
              <div className="flex items-center gap-4 text-[11px] font-mono text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[var(--primary)] inline-block" />
                  TypeScript 88%
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#f7df1e] inline-block" />
                  JavaScript 10%
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[var(--text-subtle)] inline-block" />
                  Other 2%
                </span>
              </div>
            </div>

            {/* Code Structure Mini */}
            <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--text)] mb-1">
                <span>Code Structure</span>
                <span className="text-[11px] text-[var(--text-subtle)] font-mono font-normal">Top packages</span>
              </div>
              {[
                { name: "packages/react", count: "42 files", lang: "TypeScript" },
                { name: "packages/react-dom", count: "86 files", lang: "TypeScript" },
                { name: "packages/react-reconciler", count: "58 files", lang: "TypeScript" },
                { name: "packages/scheduler", count: "18 files", lang: "JavaScript" },
              ].map((row) => (
                <div
                  key={row.name}
                  className="flex items-center justify-between py-1.5 px-2 rounded-md hover:bg-[var(--bg-hover)] text-xs text-[var(--text-muted)]"
                >
                  <div className="flex items-center gap-2">
                    <Folder className="w-3.5 h-3.5 text-[var(--primary)]" />
                    <span className="font-mono text-[var(--text)] text-xs">{row.name}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[var(--text-subtle)] font-mono">
                    <span>{row.count}</span>
                    <ChevronRight className="w-3 h-3" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Column: Chat with Verified Citations */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-4">
            {/* Chat Thread */}
            <div className="space-y-4">
              {/* Question */}
              <div className="flex justify-end">
                <div className="max-w-[90%] p-3 px-4 rounded-[16px] rounded-tr-sm bg-[var(--bg-elevated)] border border-[var(--border)] text-xs text-[var(--text)] leading-relaxed">
                  How does React&apos;s scheduler schedule prioritized tasks?
                </div>
              </div>

              {/* Answer Card */}
              <div className="p-4 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border-strong)] space-y-3">
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded-md bg-[var(--primary)] flex items-center justify-center text-[10px] font-bold text-white">
                    R
                  </div>
                  <span className="text-xs font-semibold text-[var(--text)]">Replore Assistant</span>
                  <span className="text-[10px] font-mono text-[var(--success)] ml-auto flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--success)]" />
                    Verified citations
                  </span>
                </div>

                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  React&apos;s scheduler assigns priority levels using execution lanes defined in{" "}
                  <span className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--primary-soft)] border border-[var(--primary)]/30 text-[var(--primary-hover)] font-mono text-[11px] mx-0.5">
                    packages/react-reconciler/src/ReactFiberLane.js:24-58
                  </span>
                  . The internal work loop schedules callbacks via a min-heap task queue and yields execution to the host browser when the per-frame deadline expires{" "}
                  <span className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--primary-soft)] border border-[var(--primary)]/30 text-[var(--primary-hover)] font-mono text-[11px] mx-0.5">
                    packages/scheduler/src/forks/Scheduler.js:142-180
                  </span>
                  .
                </p>

                {/* Citation Drawer Preview Chip */}
                <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border)] text-[11px] font-mono text-[var(--text-subtle)] flex items-center justify-between">
                  <span>2 sources verified against AST</span>
                  <span className="text-[var(--primary)] hover:underline flex items-center gap-1">
                    View in drawer <ExternalLink className="w-3 h-3" />
                  </span>
                </div>
              </div>
            </div>

            {/* Mock Composer */}
            <div className="p-2 rounded-[var(--radius-pill)] bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-between">
              <span className="text-xs text-[var(--text-subtle)] pl-3">
                Ask anything about this repository...
              </span>
              <div className="w-7 h-7 rounded-full bg-[var(--primary)] flex items-center justify-center text-white">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
            </div>
          </div>
        </div>

        {/* Subtle Fade at Bottom */}
        <div className="h-8 bg-gradient-to-t from-[var(--bg)] to-transparent pointer-events-none" />
      </div>
    </section>
  );
}
