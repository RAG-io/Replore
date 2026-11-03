"use client";

import { Search, Cpu, ArrowUpRight } from "lucide-react";

const STEPS = [
  {
    number: "01",
    title: "Paste any public repository",
    description: "Enter an owner/repo slug (e.g. facebook/react) or paste any GitHub URL directly into the hero input.",
    icon: Search,
  },
  {
    number: "02",
    title: "Replore indexes structure & imports",
    description: "In seconds, the indexer resolves directories, treesitter symbol outlines, and internal module dependency edges.",
    icon: Cpu,
  },
  {
    number: "03",
    title: "Explore, visualize & ask",
    description: "Review repository facts, browse files with deep links, inspect dependency graphs, and chat with citations checked against source lines read.",
    icon: ArrowUpRight,
  },
] as const;

export function HowItWorks() {
  return (
    <section id="how-it-works" className="py-20 md:py-28 border-t border-[var(--border)] relative bg-[var(--bg)]">
      <div className="max-w-[1120px] mx-auto px-6">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <span className="eyebrow-pill text-xs mb-3">Workflow</span>
          <h2 className="font-display text-[clamp(28px,4vw,44px)] text-[var(--text)] tracking-tight leading-[1.15] mb-4">
            How Replore works
          </h2>
          <p className="text-sm md:text-base text-[var(--text-muted)] leading-relaxed">
            Zero configuration. No OAuth sign-in. Go from a GitHub link to architectural understanding in three steps.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {STEPS.map((step) => (
            <div
              key={step.number}
              className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] relative space-y-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-2xl font-bold font-mono text-[var(--primary)]">
                  {step.number}
                </span>
                <div className="w-9 h-9 rounded-full bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)]">
                  <step.icon className="w-4 h-4" />
                </div>
              </div>

              <h3 className="text-base font-bold text-[var(--text)] pt-2">
                {step.title}
              </h3>
              <p className="text-xs md:text-sm text-[var(--text-muted)] leading-relaxed">
                {step.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
