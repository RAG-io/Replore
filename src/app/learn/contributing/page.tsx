import Link from "next/link";
import { ArrowLeft, BookOpen, GitPullRequest, Terminal } from "lucide-react";
import { BEGINNER_CONTRIBUTION_GUIDE } from "@/core/contribute/static-guide";

export default function LearnContributingPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-50 border-b border-[var(--border)] bg-[var(--bg)]/80 backdrop-blur-md px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link
            href="/app/chat"
            className="flex items-center gap-2 text-sm text-[var(--text-muted)] hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to App</span>
          </Link>
          <div className="h-4 w-px bg-[var(--border)]" />
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--primary)]" />
            <span className="font-semibold text-sm">Open Source Contribution Guide</span>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="max-w-4xl mx-auto px-6 py-12">
        <div className="mb-12">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono tracking-widest text-[var(--primary)] bg-[var(--primary)]/10 border border-[var(--primary)]/20 mb-4 uppercase">
            Beginner&apos;s Handbook
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4">
            How to Contribute to Any Open Source Project
          </h1>
          <p className="text-[var(--text-muted)] text-base leading-relaxed max-w-2xl">
            Never contributed to open source before? This step-by-step guide walks you through Git workflows,
            pull requests, and best practices so you can make your first pull request with confidence.
          </p>
        </div>

        {/* Guide Sections */}
        <div className="space-y-12">
          {BEGINNER_CONTRIBUTION_GUIDE.map((section) => (
            <section
              key={section.id}
              className="p-6 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] space-y-6"
            >
              <div>
                <h2 className="text-xl font-semibold text-white mb-2">{section.title}</h2>
                <p className="text-sm text-[var(--text-muted)]">{section.summary}</p>
              </div>

              {/* Concepts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {section.concepts.map((concept) => (
                  <div
                    key={concept.term}
                    className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] space-y-1"
                  >
                    <div className="font-mono text-xs font-semibold text-[var(--accent-text)]">
                      {concept.term}
                    </div>
                    <div className="text-sm text-[var(--text-muted)] leading-relaxed">
                      {concept.explanation}
                    </div>
                  </div>
                ))}
              </div>

              {/* Commands */}
              {section.commands && section.commands.length > 0 && (
                <div className="space-y-3 pt-2">
                  <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-muted)]">
                    <Terminal className="w-3.5 h-3.5" />
                    <span>COMMON COMMANDS</span>
                  </div>
                  <div className="space-y-2">
                    {section.commands.map((cmd) => (
                      <div
                        key={cmd.command}
                        className="p-3 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] font-mono text-xs text-[var(--text)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <code className="text-cyan-400">{cmd.command}</code>
                        <span className="text-[var(--text-subtle)] text-[11px] sm:text-xs">
                          {cmd.explanation}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          ))}
        </div>

        {/* Bottom CTA */}
        <div className="mt-12 p-8 rounded-2xl bg-gradient-to-r from-[var(--bg-elevated)] to-[var(--bg-active)] border border-[var(--primary)]/30 text-center space-y-4">
          <h3 className="text-xl font-bold text-white">Ready to find an issue to solve?</h3>
          <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
            Head to the Issues tab to filter by Good First Issues and get an instant AI explanation and step-by-step contribution plan.
          </p>
          <div className="pt-2">
            <Link
              href="/app/issues"
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-sm font-medium transition-all shadow-lg shadow-[var(--primary)]/20"
            >
              <GitPullRequest className="w-4 h-4" />
              <span>Browse Real Issues</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
