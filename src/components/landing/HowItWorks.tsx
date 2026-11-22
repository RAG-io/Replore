"use client";

import { Search, Cpu, ArrowUpRight } from "lucide-react";

const STEPS = [
  {
    number: "01",
    title: "Paste any public repository",
    description:
      "Enter an owner/repo slug (e.g. facebook/react) or paste any GitHub URL directly into the hero input.",
    icon: Search,
  },
  {
    number: "02",
    title: "Replore indexes structure & imports",
    description:
      "In seconds, the indexer resolves directories, tree-sitter symbol outlines, and internal module dependency edges.",
    icon: Cpu,
  },
  {
    number: "03",
    title: "Explore, visualize & ask",
    description:
      "Review repository facts, browse files with deep links, inspect dependency graphs, and chat with citations checked against source lines read.",
    icon: ArrowUpRight,
  },
] as const;

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className="relative border-t border-[var(--border)] py-16 md:py-24"
    >
      <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="eyebrow-pill">Workflow</p>
            <h2 className="mt-3 font-display text-[clamp(1.8rem,3.2vw,2.4rem)] font-semibold leading-[1.06] tracking-[-0.04em] text-[var(--text)]">
              How Replore works
            </h2>
          </div>
          <p className="max-w-[38ch] text-xs leading-relaxed text-[var(--text-muted)]">
            Zero configuration. No OAuth sign-in. Go from a GitHub link to
            architectural understanding in three steps.
          </p>
        </div>

        <ol className="mt-8 divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {STEPS.map((step) => (
            <li
              key={step.number}
              className="grid grid-cols-[40px_minmax(0,1fr)] gap-4 py-5 sm:grid-cols-[56px_minmax(0,1fr)_minmax(0,1.1fr)] sm:items-baseline sm:gap-6"
            >
              <span className="font-mono text-[11px] text-[var(--text-subtle)]">
                {step.number}
              </span>
              <div className="flex items-center gap-2">
                <step.icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                <h3 className="text-[13px] font-semibold text-[var(--text)]">{step.title}</h3>
              </div>
              <p className="col-start-2 text-xs leading-relaxed text-[var(--text-muted)] sm:col-start-3">
                {step.description}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
