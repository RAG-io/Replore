"use client";

import { useState } from "react";
import Link from "next/link";

interface Issue {
  id: number;
  number: number;
  title: string;
  author: string;
  createdAt: string;
  commentsCount: number;
  labels: Array<{ name: string; color: string }>;
  difficulty: "Beginner" | "Intermediate" | "Advanced";
  claimStatus: "Unclaimed" | "Discussing" | "Claimed";
  prLinked: number;
  explanation: {
    summary: string;
    whyItMatters: string;
    affectedFiles: string[];
    investigationSteps: string[];
    contributionPlan: {
      reproduce: string;
      fixSnippet: string;
      tests: string;
      prTitleDraft: string;
    };
  };
}

const ISSUES_DATA: Issue[] = [
  {
    id: 1,
    number: 28192,
    title: "Improve TypeScript definition for Activity / Offscreen component props",
    author: "sophiebits",
    createdAt: "2 days ago",
    commentsCount: 4,
    labels: [
      { name: "good first issue", color: "7057ff" },
      { name: "TypeScript", color: "3178c6" },
      { name: "Component: Core", color: "e11d48" },
    ],
    difficulty: "Beginner",
    claimStatus: "Unclaimed",
    prLinked: 0,
    explanation: {
      summary:
        "The current `@types/react` and internal `.d.ts` declarations lack the `mode` prop definition ('visible' | 'hidden') on the experimental `<Activity>` component, causing TypeScript compiler errors in strict mode.",
      whyItMatters:
        "React 19 applications using concurrent Offscreen prerendering get false negative type errors even though the runtime code works as intended.",
      affectedFiles: [
        "packages/react/index.d.ts",
        "packages/react/src/ReactActivity.js",
      ],
      investigationSteps: [
        "Locate `packages/react/index.d.ts` and search for the `ActivityProps` interface.",
        "Compare with runtime argument checking in `ReactActivity.js`.",
        "Add `mode?: 'visible' | 'hidden';` and export the updated types.",
      ],
      contributionPlan: {
        reproduce: "Run `pnpm test-types` to see the missing prop warning.",
        fixSnippet: "interface ActivityProps { mode?: 'visible' | 'hidden'; children?: ReactNode; }",
        tests: "pnpm test-types && pnpm test packages/react",
        prTitleDraft: "[TypeScript] Add mode prop to Activity component typings",
      },
    },
  },
  {
    id: 2,
    number: 27814,
    title: "Clarify useEffect cleanup timing when hydration fails in React SSR",
    author: "gaearon",
    createdAt: "4 days ago",
    commentsCount: 9,
    labels: [
      { name: "good first issue", color: "7057ff" },
      { name: "documentation", color: "0075ca" },
      { name: "SSR", color: "d97706" },
    ],
    difficulty: "Beginner",
    claimStatus: "Discussing",
    prLinked: 0,
    explanation: {
      summary:
        "When an SSR mismatch occurs, React discards the client tree and renders a fresh DOM tree. Contributors need documentation explaining whether cleanups run before or after the client recovery pass.",
      whyItMatters:
        "Third-party library authors rely on deterministic cleanup cycles to prevent memory leaks in analytics and WebGL contexts.",
      affectedFiles: [
        "packages/react-dom/src/server/ReactPartialRenderer.js",
        "docs/hydration-cleanup-guarantees.md",
      ],
      investigationSteps: [
        "Check `ReactFiberWorkLoop.js` handling of `HydrationFailed` error code.",
        "Verify existing test cases in `packages/react-dom/src/__tests__/ReactDOMServer-test.js`.",
        "Draft the clarifying explanation in the markdown documentation and code comments.",
      ],
      contributionPlan: {
        reproduce: "Check `ReactDOMServer-test.js` for hydration error tests.",
        fixSnippet: "// Ensure documentation notes that unmount effects trigger before full re-render",
        tests: "pnpm test packages/react-dom",
        prTitleDraft: "[Docs] Document useEffect cleanup guarantees during SSR hydration recovery",
      },
    },
  },
  {
    id: 3,
    number: 27402,
    title: "Add development warning when custom hook is invoked inside loop or conditional",
    author: "acdlite",
    createdAt: "1 week ago",
    commentsCount: 15,
    labels: [
      { name: "help wanted", color: "008672" },
      { name: "Component: Reconciler", color: "e11d48" },
      { name: "DX", color: "8b5cf6" },
    ],
    difficulty: "Intermediate",
    claimStatus: "Unclaimed",
    prLinked: 0,
    explanation: {
      summary:
        "Calling Hooks conditionally breaks the fiber hook linked list. While eslint-plugin-react-hooks catches this statically, a runtime dev check provides immediate stack traces when dynamic imports or eval are involved.",
      whyItMatters:
        "Prevents cryptic 'Rendered fewer hooks than expected' errors by giving an exact hook name and invocation line.",
      affectedFiles: [
        "packages/react-reconciler/src/ReactFiberHooks.js",
        "packages/react-reconciler/src/__tests__/ReactHooks-test.js",
      ],
      investigationSteps: [
        "Inspect `updateWorkInProgressHook()` in `ReactFiberHooks.js`.",
        "Detect when `currentHook !== null && workInProgressHook === null` in non-mount cycles.",
        "Format dev console warning using `console.error` with component name stack.",
      ],
      contributionPlan: {
        reproduce: "Create a fixture component with `if (Math.random() > 0.5) useState(1);`",
        fixSnippet: "if (__DEV__) { console.error('Hooks cannot be called conditionally.'); }",
        tests: "pnpm test packages/react-reconciler",
        prTitleDraft: "[Reconciler] Improve diagnostic message for conditional hook calls in __DEV__",
      },
    },
  },
  {
    id: 4,
    number: 26991,
    title: "Passive event listener unmount memory leak in synthetic event bridge",
    author: "sebmarkbage",
    createdAt: "2 weeks ago",
    commentsCount: 11,
    labels: [
      { name: "bug", color: "d73a4a" },
      { name: "Component: DOM", color: "e11d48" },
    ],
    difficulty: "Advanced",
    claimStatus: "Discussing",
    prLinked: 1,
    explanation: {
      summary:
        "In touch/scroll event delegators with `{ passive: true }`, detaching root containers before unmount does not remove the passive wrapper listener from window/document.",
      whyItMatters:
        "Long-lived Single Page Apps accumulate stale event listeners over time when mounting and unmounting microfrontends.",
      affectedFiles: [
        "packages/react-dom/src/events/DOMPluginEventSystem.js",
        "packages/react-dom/src/events/EventListener.js",
      ],
      investigationSteps: [
        "Review `clearEventHandlers` in `DOMPluginEventSystem.js`.",
        "Check weak reference maps holding listener delegates.",
      ],
      contributionPlan: {
        reproduce: "Mount root, dispatch wheel event, unmount root, inspect window listeners.",
        fixSnippet: "removeEventListener(target, eventType, listener, options);",
        tests: "pnpm test packages/react-dom/src/events",
        prTitleDraft: "[Events] Detach passive root listeners on container unmount",
      },
    },
  },
];

export default function IssuesPage() {
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [activeFilter, setActiveFilter] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredIssues = ISSUES_DATA.filter((issue) => {
    const matchesSearch =
      issue.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      issue.number.toString().includes(searchQuery) ||
      issue.labels.some((l) => l.name.toLowerCase().includes(searchQuery.toLowerCase()));

    if (!matchesSearch) return false;

    if (activeFilter === "All") return true;
    if (activeFilter === "Good First Issue") {
      return issue.labels.some((l) => l.name === "good first issue");
    }
    if (activeFilter === "Bug") {
      return issue.labels.some((l) => l.name === "bug");
    }
    if (activeFilter === "Help Wanted") {
      return issue.labels.some((l) => l.name === "help wanted");
    }
    return true;
  });

  return (
    <div className="flex h-full bg-[var(--color-bg-base)] overflow-hidden">
      {/* Left/Main Column: Issues List */}
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Header */}
        <div
          className="p-6 border-b border-[var(--color-border-default)] flex-shrink-0"
          style={{ background: "var(--color-bg-surface)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div>
              <h1 className="text-xl font-bold m-0" style={{ color: "var(--color-text-primary)" }}>
                Repository Issues — facebook/react
              </h1>
              <p className="text-xs text-[var(--color-text-secondary)] mt-1">
                Browse real GitHub issues with AI-assisted beginner explanations & contribution playbooks.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[rgba(63,185,80,0.15)] text-[var(--color-success)] border border-[rgba(63,185,80,0.3)]">
                {ISSUES_DATA.filter((i) => i.claimStatus === "Unclaimed").length} Unclaimed Issues
              </span>
            </div>
          </div>

          {/* Search + Filter Row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="flex-1 relative">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-tertiary)]"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                placeholder="Filter by issue title, #number, or label..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-[var(--color-bg-input)] border border-[var(--color-border-default)] outline-none text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-brand-primary)]"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {["All", "Good First Issue", "Bug", "Help Wanted"].map((filter) => (
                <button
                  key={filter}
                  onClick={() => setActiveFilter(filter)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    activeFilter === filter
                      ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.35)]"
                      : "bg-[var(--color-bg-overlay)] text-[var(--color-text-secondary)] border border-[var(--color-border-default)] hover:text-[var(--color-text-primary)]"
                  }`}
                >
                  {filter}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Issues List Container */}
        <div className="p-6 space-y-3 flex-1">
          {filteredIssues.map((issue) => {
            const isSelected = selectedIssue?.id === issue.id;

            return (
              <div
                key={issue.id}
                onClick={() => setSelectedIssue(issue)}
                className={`p-4 rounded-xl border transition-all cursor-pointer ${
                  isSelected
                    ? "bg-[var(--color-bg-card)] border-[var(--color-brand-primary)] shadow-md"
                    : "bg-[var(--color-bg-surface)] border-[var(--color-border-default)] hover:border-[var(--color-border-accent)] hover:bg-[var(--color-bg-card)]"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="text-emerald-400 text-sm mt-0.5">●</span>
                    <div>
                      <h3 className="text-sm font-semibold leading-snug m-0 text-[var(--color-text-primary)] hover:text-[var(--color-brand-primary)] transition-colors">
                        #{issue.number} {issue.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-[var(--color-text-tertiary)]">
                        <span>by {issue.author}</span>
                        <span>•</span>
                        <span>{issue.createdAt}</span>
                        <span>•</span>
                        <span>💬 {issue.commentsCount} comments</span>
                      </div>
                    </div>
                  </div>

                  {/* Badges Column */}
                  <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 flex-shrink-0">
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                        issue.difficulty === "Beginner"
                          ? "bg-[rgba(63,185,80,0.15)] text-[var(--color-success)] border-[rgba(63,185,80,0.3)]"
                          : issue.difficulty === "Intermediate"
                          ? "bg-[rgba(210,153,34,0.15)] text-[var(--color-warning)] border-[rgba(210,153,34,0.3)]"
                          : "bg-[rgba(248,81,73,0.15)] text-[var(--color-danger)] border-[rgba(248,81,73,0.3)]"
                      }`}
                    >
                      {issue.difficulty}
                    </span>

                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                        issue.claimStatus === "Unclaimed"
                          ? "bg-[rgba(0,180,216,0.12)] text-[var(--color-brand-primary)] border-[rgba(0,180,216,0.3)]"
                          : "bg-[rgba(255,255,255,0.06)] text-[var(--color-text-secondary)] border-[var(--color-border-default)]"
                      }`}
                    >
                      {issue.claimStatus}
                    </span>
                  </div>
                </div>

                {/* Labels row */}
                <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-3 border-t border-[var(--color-border-muted)]">
                  {issue.labels.map((label) => (
                    <span
                      key={label.name}
                      className="text-[10px] px-2 py-0.5 rounded-md font-medium"
                      style={{
                        background: `#${label.color}20`,
                        color: `#${label.color}`,
                        border: `1px solid #${label.color}40`,
                      }}
                    >
                      {label.name}
                    </span>
                  ))}

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedIssue(issue);
                    }}
                    className="ml-auto text-xs font-medium text-[var(--color-brand-primary)] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    ✨ Explain with AI →
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Drawer / Explanation Panel */}
      {selectedIssue ? (
        <div
          className="w-full md:w-[480px] lg:w-[540px] flex-shrink-0 border-l border-[var(--color-border-default)] flex flex-col bg-[var(--color-bg-card)] overflow-y-auto animate-fade-in"
        >
          {/* Drawer Header */}
          <div className="p-5 border-b border-[var(--color-border-default)] flex items-center justify-between sticky top-0 bg-[var(--color-bg-card)] z-10">
            <div className="flex items-center gap-2">
              <span className="text-base">✨</span>
              <h2 className="text-sm font-bold m-0" style={{ color: "var(--color-text-primary)" }}>
                AI Issue Explanation & Contribution Plan
              </h2>
            </div>
            <button
              onClick={() => setSelectedIssue(null)}
              className="p-1.5 rounded-md text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              aria-label="Close panel"
            >
              ✕
            </button>
          </div>

          {/* Drawer Content */}
          <div className="p-6 space-y-6 text-xs leading-relaxed">
            {/* Issue Header Info */}
            <div>
              <span className="text-[11px] font-mono text-[var(--color-brand-primary)]">
                Issue #{selectedIssue.number}
              </span>
              <h3 className="text-base font-bold text-[var(--color-text-primary)] mt-1">
                {selectedIssue.title}
              </h3>
              <div className="flex items-center gap-2 mt-2">
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[rgba(63,185,80,0.15)] text-[var(--color-success)] border border-[rgba(63,185,80,0.3)]">
                  {selectedIssue.difficulty} Difficulty
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.3)]">
                  {selectedIssue.claimStatus} ({selectedIssue.prLinked} open PRs)
                </span>
              </div>
            </div>

            {/* Beginner-friendly Summary */}
            <div className="p-4 rounded-xl bg-[var(--color-bg-surface)] border border-[var(--color-border-default)] space-y-2">
              <h4 className="text-xs font-semibold text-[var(--color-text-primary)] flex items-center gap-1.5 uppercase tracking-wider">
                📖 Beginner-Friendly Explanation
              </h4>
              <p className="text-[var(--color-text-secondary)] m-0 leading-normal">
                {selectedIssue.explanation.summary}
              </p>
            </div>

            {/* Why It Matters */}
            <div className="space-y-1.5">
              <h4 className="text-xs font-semibold text-[var(--color-text-primary)]">
                Why It Matters
              </h4>
              <p className="text-[var(--color-text-secondary)] m-0">
                {selectedIssue.explanation.whyItMatters}
              </p>
            </div>

            {/* Likely Affected Files */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[var(--color-text-primary)] flex items-center gap-1.5">
                📁 Likely Affected Files
              </h4>
              <div className="space-y-1.5">
                {selectedIssue.explanation.affectedFiles.map((file) => (
                  <div
                    key={file}
                    className="p-2.5 rounded-lg bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] flex items-center justify-between"
                  >
                    <span className="font-mono text-[var(--color-brand-primary-light)]">
                      {file}
                    </span>
                    <Link
                      href="/app/codebase"
                      className="text-[10px] text-[var(--color-text-tertiary)] hover:text-[var(--color-brand-primary)]"
                    >
                      View in Codebase →
                    </Link>
                  </div>
                ))}
              </div>
            </div>

            {/* Step-by-Step Investigation */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[var(--color-text-primary)]">
                🛠️ Investigation Steps
              </h4>
              <ol className="m-0 pl-4 space-y-1 text-[var(--color-text-secondary)]">
                {selectedIssue.explanation.investigationSteps.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            </div>

            {/* Step-by-Step Contribution Plan */}
            <div className="p-4 rounded-xl bg-[var(--color-bg-overlay)] border border-[var(--color-border-accent)] space-y-3">
              <h4 className="text-xs font-bold text-[var(--color-brand-primary)] flex items-center gap-1.5">
                🚀 Step-by-Step Contribution Plan
              </h4>

              <div className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--color-text-tertiary)] uppercase">
                  1. Reproduction Command:
                </span>
                <p className="font-mono p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] text-[var(--color-text-primary)] m-0">
                  {selectedIssue.explanation.contributionPlan.reproduce}
                </p>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--color-text-tertiary)] uppercase">
                  2. Suggested Fix Concept:
                </span>
                <pre className="font-mono p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] text-[var(--color-brand-primary-light)] m-0 overflow-x-auto">
                  {selectedIssue.explanation.contributionPlan.fixSnippet}
                </pre>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--color-text-tertiary)] uppercase">
                  3. Verification Test Command:
                </span>
                <p className="font-mono p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] text-[var(--color-text-primary)] m-0">
                  {selectedIssue.explanation.contributionPlan.tests}
                </p>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] font-semibold text-[var(--color-text-tertiary)] uppercase">
                  4. Recommended PR Title:
                </span>
                <p className="font-mono p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] text-[var(--color-success)] m-0">
                  {selectedIssue.explanation.contributionPlan.prTitleDraft}
                </p>
              </div>
            </div>

            {/* Bottom Actions */}
            <div className="pt-2 flex items-center gap-3">
              <Link
                href="/app/chat"
                className="flex-1 btn-brand text-center text-xs py-2.5 no-underline"
              >
                Chat About this Issue
              </Link>
              <Link
                href={`https://github.com/facebook/react/issues/${selectedIssue.number}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-outline text-center text-xs py-2.5 no-underline"
              >
                Open on GitHub ↗
              </Link>
            </div>
          </div>
        </div>
      ) : (
        /* Empty State on Desktop */
        <div className="hidden lg:flex w-80 xl:w-96 border-l border-[var(--color-border-default)] items-center justify-center p-8 text-center bg-[var(--color-bg-card)]">
          <div className="space-y-3">
            <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-[var(--color-bg-chip)] border border-[var(--color-border-accent)] text-lg">
              ✨
            </div>
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
              Select an issue
            </h3>
            <p className="text-xs text-[var(--color-text-tertiary)] max-w-xs">
              Click any issue to inspect the AI beginner explanation, affected files, difficulty rating, and step-by-step contribution plan.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
