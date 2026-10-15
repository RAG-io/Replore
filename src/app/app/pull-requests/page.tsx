"use client";

import { useState } from "react";
import Link from "next/link";

interface PullRequest {
  id: number;
  number: number;
  title: string;
  author: string;
  state: "open" | "merged" | "closed";
  createdAt: string;
  branch: string;
  baseBranch: string;
  additions: number;
  deletions: number;
  changedFilesCount: number;
  explanation: {
    summary: string;
    keyChanges: string[];
    lessonsForBeginners: string[];
    changedFiles: Array<{ name: string; adds: number; dels: number }>;
  };
}

const PR_DATA: PullRequest[] = [
  {
    id: 1,
    number: 28410,
    title: "Support async transition dispatchers in React Server Actions",
    author: "sebmarkbage",
    state: "open",
    createdAt: "yesterday",
    branch: "seb/async-action-dispatch",
    baseBranch: "main",
    additions: 142,
    deletions: 18,
    changedFilesCount: 4,
    explanation: {
      summary:
        "Extends the transition queue to allow async action dispatchers without locking up concurrent priority lanes.",
      keyChanges: [
        "Adds async queue resolution in `ReactFiberWorkLoop.js`",
        "Updates TransitionDispatcher type interfaces in `packages/react`",
        "Adds automated regression test for concurrent fallback state",
      ],
      lessonsForBeginners: [
        "Notice how backwards compatibility is maintained with a feature flag fallback",
        "Test coverage includes both happy paths and network timeout rejections",
      ],
      changedFiles: [
        { name: "packages/react-reconciler/src/ReactFiberWorkLoop.js", adds: 88, dels: 12 },
        { name: "packages/react/src/ReactActionQueue.js", adds: 42, dels: 4 },
        { name: "packages/react-reconciler/src/__tests__/ReactAsyncActions-test.js", adds: 12, dels: 2 },
      ],
    },
  },
  {
    id: 2,
    number: 28315,
    title: "Fix Offscreen mode visibility hydration mismatch on first client paint",
    author: "sophiebits",
    state: "merged",
    createdAt: "3 days ago",
    branch: "fix/offscreen-hydration",
    baseBranch: "main",
    additions: 54,
    deletions: 8,
    changedFilesCount: 2,
    explanation: {
      summary:
        "Ensures offscreen container elements do not flicker into view before client hydration reconciles the hidden display style.",
      keyChanges: [
        "Sets initial hidden attribute during SSR markup output generation",
        "Preserves fiber alternate reference during hydration recovery",
      ],
      lessonsForBeginners: [
        "PR title is clear and concise with component tag prefix",
        "The fix is minimal and focused, avoiding extraneous refactoring",
      ],
      changedFiles: [
        { name: "packages/react-dom/src/server/ReactPartialRenderer.js", adds: 38, dels: 6 },
        { name: "packages/react-dom/src/__tests__/ReactDOMOffscreen-test.js", adds: 16, dels: 2 },
      ],
    },
  },
  {
    id: 3,
    number: 28104,
    title: "Add ESLint rule for missing useActionState return value destructuring",
    author: "gaearon",
    state: "merged",
    createdAt: "1 week ago",
    branch: "eslint/action-state-rule",
    baseBranch: "main",
    additions: 96,
    deletions: 4,
    changedFilesCount: 3,
    explanation: {
      summary:
        "Provides early static feedback when developers forget to destructure the second or third tuple element from `useActionState`.",
      keyChanges: [
        "Added rule logic to `packages/eslint-plugin-react-hooks`",
        "Added comprehensive unit test fixtures covering valid & invalid code snippets",
      ],
      lessonsForBeginners: [
        "When contributing linter rules, testing both positive and false-positive cases is critical",
        "Follow the established rule file naming conventions of the repository",
      ],
      changedFiles: [
        { name: "packages/eslint-plugin-react-hooks/src/Rules.js", adds: 64, dels: 2 },
        { name: "packages/eslint-plugin-react-hooks/__tests__/Rules-test.js", adds: 32, dels: 2 },
      ],
    },
  },
];

export default function PullRequestsPage() {
  const [selectedPR, setSelectedPR] = useState<PullRequest | null>(null);
  const [filterState, setFilterState] = useState<"all" | "open" | "merged">("all");

  const filteredPRs = PR_DATA.filter((pr) => {
    if (filterState === "all") return true;
    return pr.state === filterState;
  });

  return (
    <div className="flex h-full bg-[var(--color-bg-base)] overflow-hidden">
      {/* Left/Main Column: PR List */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Header */}
        <div
          className="p-6 border-b border-[var(--color-border-default)] flex-shrink-0"
          style={{ background: "var(--color-bg-surface)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div>
              <h1 className="text-xl font-bold m-0" style={{ color: "var(--color-text-primary)" }}>
                Pull Requests — facebook/react
              </h1>
              <p className="text-xs text-[var(--color-text-secondary)] mt-1">
                Explore open and merged pull requests. Learn how experienced maintainers structure changes and write tests.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[rgba(138,43,226,0.15)] text-purple-400 border border-[rgba(138,43,226,0.3)]">
                🎓 Learn From Merged PRs
              </span>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="flex items-center gap-2">
            {[
              { id: "all", label: "All PRs" },
              { id: "open", label: "Open (1)" },
              { id: "merged", label: "Merged (2)" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilterState(tab.id as typeof filterState)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                  filterState === tab.id
                    ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.35)]"
                    : "bg-[var(--color-bg-overlay)] text-[var(--color-text-secondary)] border border-[var(--color-border-default)] hover:text-[var(--color-text-primary)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* PR List */}
        <div className="p-6 space-y-3 flex-1">
          {filteredPRs.map((pr) => {
            const isSelected = selectedPR?.id === pr.id;

            return (
              <div
                key={pr.id}
                onClick={() => setSelectedPR(pr)}
                className={`p-4 rounded-xl border transition-all cursor-pointer ${
                  isSelected
                    ? "bg-[var(--color-bg-card)] border-[var(--color-brand-primary)] shadow-md"
                    : "bg-[var(--color-bg-surface)] border-[var(--color-border-default)] hover:border-[var(--color-border-accent)] hover:bg-[var(--color-bg-card)]"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`text-sm mt-0.5 ${
                        pr.state === "merged"
                          ? "text-purple-400"
                          : pr.state === "open"
                          ? "text-[var(--color-success)]"
                          : "text-[var(--color-danger)]"
                      }`}
                    >
                      {pr.state === "merged" ? "🟣" : "🟢"}
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold leading-snug m-0 text-[var(--color-text-primary)] hover:text-[var(--color-brand-primary)] transition-colors">
                        #{pr.number} {pr.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-[var(--color-text-tertiary)] font-mono">
                        <span>by {pr.author}</span>
                        <span>•</span>
                        <span className="text-[var(--color-text-secondary)]">
                          {pr.baseBranch} ← {pr.branch}
                        </span>
                        <span>•</span>
                        <span>{pr.createdAt}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-[11px] font-mono font-medium text-[var(--color-success)]">
                      +{pr.additions}
                    </span>
                    <span className="text-[11px] font-mono font-medium text-[var(--color-danger)]">
                      -{pr.deletions}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                        pr.state === "merged"
                          ? "bg-[rgba(138,43,226,0.15)] text-purple-400 border-[rgba(138,43,226,0.3)]"
                          : "bg-[rgba(63,185,80,0.15)] text-[var(--color-success)] border-[rgba(63,185,80,0.3)]"
                      }`}
                    >
                      {pr.state === "merged" ? "Merged" : "Open"}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between mt-3 pt-3 border-t border-[var(--color-border-muted)] text-xs">
                  <span className="text-[var(--color-text-tertiary)]">
                    {pr.changedFilesCount} files changed
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedPR(pr);
                    }}
                    className="text-xs font-medium text-[var(--color-brand-primary)] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    ✨ Explain PR & Changes →
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Drawer: PR Explanation */}
      {selectedPR ? (
        <div
          className="w-full md:w-[480px] lg:w-[540px] flex-shrink-0 border-l border-[var(--color-border-default)] flex flex-col bg-[var(--color-bg-card)] overflow-y-auto animate-fade-in"
        >
          {/* Header */}
          <div className="p-5 border-b border-[var(--color-border-default)] flex items-center justify-between sticky top-0 bg-[var(--color-bg-card)] z-10">
            <div className="flex items-center gap-2">
              <span className="text-base">✨</span>
              <h2 className="text-sm font-bold m-0" style={{ color: "var(--color-text-primary)" }}>
                AI Pull Request Explanation
              </h2>
            </div>
            <button
              onClick={() => setSelectedPR(null)}
              className="p-1.5 rounded-md text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              aria-label="Close panel"
            >
              ✕
            </button>
          </div>

          {/* Content */}
          <div className="p-6 space-y-6 text-xs leading-relaxed">
            <div>
              <span className="text-[11px] font-mono text-[var(--color-brand-primary)]">
                PR #{selectedPR.number}
              </span>
              <h3 className="text-base font-bold text-[var(--color-text-primary)] mt-1">
                {selectedPR.title}
              </h3>
              <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
                Author: {selectedPR.author} • Branches: {selectedPR.baseBranch} ← {selectedPR.branch}
              </p>
            </div>

            {/* Summary */}
            <div className="p-4 rounded-xl bg-[var(--color-bg-surface)] border border-[var(--color-border-default)] space-y-2">
              <h4 className="text-xs font-semibold text-[var(--color-text-primary)] uppercase tracking-wider">
                📖 Plain English Summary
              </h4>
              <p className="text-[var(--color-text-secondary)] m-0 leading-normal">
                {selectedPR.explanation.summary}
              </p>
            </div>

            {/* Key Changes */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[var(--color-text-primary)]">
                Key Architectural Changes
              </h4>
              <ul className="m-0 pl-4 space-y-1 text-[var(--color-text-secondary)]">
                {selectedPR.explanation.keyChanges.map((change, i) => (
                  <li key={i}>{change}</li>
                ))}
              </ul>
            </div>

            {/* Lessons for Beginners */}
            <div className="p-4 rounded-xl bg-[rgba(138,43,226,0.08)] border border-[rgba(138,43,226,0.25)] space-y-2">
              <h4 className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                🎓 Lessons for Open Source Beginners
              </h4>
              <ul className="m-0 pl-4 space-y-1 text-[var(--color-text-secondary)]">
                {selectedPR.explanation.lessonsForBeginners.map((lesson, i) => (
                  <li key={i}>{lesson}</li>
                ))}
              </ul>
            </div>

            {/* Changed Files Breakdown */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[var(--color-text-primary)]">
                Changed Files Breakdown
              </h4>
              <div className="space-y-1.5">
                {selectedPR.explanation.changedFiles.map((file) => (
                  <div
                    key={file.name}
                    className="p-2.5 rounded-lg bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] flex items-center justify-between text-xs"
                  >
                    <span className="font-mono text-[var(--color-brand-primary-light)] truncate max-w-[300px]">
                      {file.name}
                    </span>
                    <div className="flex items-center gap-2 font-mono text-[10px]">
                      <span className="text-[var(--color-success)]">+{file.adds}</span>
                      <span className="text-[var(--color-danger)]">-{file.dels}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Action buttons */}
            <div className="pt-2 flex items-center gap-3">
              <Link
                href="/app/chat"
                className="flex-1 btn-brand text-center text-xs py-2.5 no-underline"
              >
                Chat About this PR
              </Link>
              <Link
                href={`https://github.com/facebook/react/pull/${selectedPR.number}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-outline text-center text-xs py-2.5 no-underline"
              >
                View on GitHub ↗
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="hidden lg:flex w-80 xl:w-96 border-l border-[var(--color-border-default)] items-center justify-center p-8 text-center bg-[var(--color-bg-card)]">
          <div className="space-y-3">
            <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-[var(--color-bg-chip)] border border-[var(--color-border-accent)] text-lg">
              🔀
            </div>
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
              Select a Pull Request
            </h3>
            <p className="text-xs text-[var(--color-text-tertiary)] max-w-xs">
              Inspect AI explanations, changed files breakdown, and review lessons learned from merged pull requests.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
