"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";

/* ─── Types ─── */
interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  sections?: MessageSection[];
}

interface MessageSection {
  type: "heading" | "text" | "stats" | "list" | "areas" | "issues" | "playbook" | "code";
  icon?: string;
  title?: string;
  content?: string;
  items?: Array<{ label: string; value: string; icon?: string }>;
  listItems?: string[];
  issues?: Array<{
    number: number;
    title: string;
    difficulty: "Beginner" | "Intermediate" | "Advanced";
    status: string;
    files: string[];
  }>;
  codeSnippet?: {
    filename: string;
    code: string;
  };
}

/* ─── Suggestion Chips ─── */
const SUGGESTION_CHIPS = [
  ["Summarize this repository", "Find potential bugs", "Explain this file"],
  [
    "Show architecture overview",
    "Find good first issues",
    "How can I contribute?",
  ],
] as const;

/* ─── Pre-computed Responses for Chips ─── */
const RESPONSES_BY_PROMPT: Record<string, MessageSection[]> = {
  "Summarize this repository": [
    {
      type: "text",
      content: "Here's an overview of the **facebook/react** repository:",
    },
    {
      type: "heading",
      icon: "book",
      title: "Repository Overview",
      content:
        "React is a JavaScript library for building user interfaces. It is maintained by Meta and is widely used in web and native applications.",
    },
    {
      type: "stats",
      items: [
        { label: "Language", value: "TypeScript", icon: "bullet" },
        { label: "Stars", value: "229k", icon: "star" },
        { label: "Forks", value: "45.7k", icon: "fork" },
        { label: "Default branch", value: "main", icon: "branch" },
      ],
    },
    {
      type: "areas",
      icon: "star",
      title: "Key Areas",
      items: [
        {
          label: "packages/",
          value: "Core React packages (react, react-dom, scheduler, etc.)",
          icon: "folder",
        },
        {
          label: "apps/",
          value: "Examples, fixtures, and demo applications",
          icon: "folder",
        },
        {
          label: "scripts/",
          value: "Build, testing, and release scripts",
          icon: "folder",
        },
        {
          label: "fixtures/",
          value: "Test fixtures for different environments",
          icon: "folder",
        },
      ],
    },
    {
      type: "list",
      icon: "shield",
      title: "Potential Areas to Explore",
      listItems: [
        "Good first issues in documentation and testing",
        "Open issues related to performance and concurrent features",
        "Ongoing work in React 19 and server components",
        "Tooling and developer experience improvements",
      ],
    },
  ],
  "Find potential bugs": [
    {
      type: "text",
      content: "Scanned **facebook/react** using deterministic AST detectors and OSV.dev advisories:",
    },
    {
      type: "heading",
      icon: "shield",
      title: "Automated Codebase Inspection (Suspected Issues)",
      content:
        "Deterministic detectors found 3 potential edge cases. Verified against known advisory databases; none are confirmed security vulnerabilities.",
    },
    {
      type: "areas",
      icon: "alert",
      title: "Suspected Code Patterns",
      items: [
        {
          label: "packages/react-reconciler/src/ReactFiberWorkLoop.js",
          value: "Potential unhandled promise rejection in concurrent hydration fallback",
          icon: "warning",
        },
        {
          label: "packages/react-dom/src/events/DOMPluginEventSystem.js",
          value: "Passive event listener leak during unmount in synthetic event bridge",
          icon: "warning",
        },
        {
          label: "packages/use-sync-external-store/src/useSyncExternalStoreShim.js",
          value: "Missing equality comparator check when selector returns mutated reference",
          icon: "warning",
        },
      ],
    },
    {
      type: "list",
      icon: "shield",
      title: "OSV Dependency Advisory Check",
      listItems: [
        "Direct dependencies: 0 known CVEs in current release tag",
        "Dev dependencies: 1 low-severity rollup advisory (does not affect runtime bundle)",
        "Recommendation: Safe to build and run locally without security flags",
      ],
    },
  ],
  "Explain this file": [
    {
      type: "text",
      content: "Analysis for `packages/react/src/React.js` [[packages/react/src/React.js:1-68]]:",
    },
    {
      type: "heading",
      icon: "book",
      title: "File Role & Purpose",
      content:
        "This file serves as the main public entry point for the core `react` npm package. It exports the primary API surface consumed by React application developers.",
    },
    {
      type: "list",
      icon: "star",
      title: "Key Exported APIs & Citations",
      listItems: [
        "`useState`, `useEffect`, `useReducer`, `useCallback` — Hook accessors delegates to ReactCurrentDispatcher [[packages/react/src/ReactHooks.js:23-45]]",
        "`createElement`, `cloneElement`, `isValidElement` — Element factory functions [[packages/react/src/ReactElement.js:112-140]]",
        "`Component`, `PureComponent` — Legacy class component primitives [[packages/react/src/ReactBaseClasses.js:10-38]]",
        "`createContext`, `forwardRef`, `memo` — Higher order utilities for component composition",
      ],
    },
    {
      type: "list",
      icon: "shield",
      title: "Beginner Tips for this File",
      listItems: [
        "Notice that `React.js` does NOT contain the reconciliation engine; that lives in `react-reconciler`",
        "DOM-specific behaviors are isolated in `react-dom` to keep `react` universal (usable in React Native)",
      ],
    },
  ],
  "Show architecture overview": [
    {
      type: "text",
      content: "Architecture breakdown of the **facebook/react** monorepo:",
    },
    {
      type: "heading",
      icon: "book",
      title: "Monorepo Topology",
      content:
        "React uses a multi-package architecture separating the client API, the fiber reconciler, platform renderers, and runtime schedulers.",
    },
    {
      type: "areas",
      icon: "star",
      title: "Core Architecture Layers",
      items: [
        {
          label: "1. Public API (react)",
          value: "Defines elements, hooks interfaces, and shared types",
          icon: "folder",
        },
        {
          label: "2. Reconciler (react-reconciler)",
          value: "Fiber tree algorithm, work loop, concurrent diffing, priority lanes",
          icon: "folder",
        },
        {
          label: "3. Renderers (react-dom, react-art)",
          value: "Platform hosts: attaches fiber nodes to real DOM elements and synthetic events",
          icon: "folder",
        },
        {
          label: "4. Scheduler (scheduler)",
          value: "Cooperative multitasking and priority queue for yielding to browser main thread",
          icon: "folder",
        },
      ],
    },
  ],
  "Find good first issues": [
    {
      type: "text",
      content: "Found 3 beginner-friendly open issues on GitHub with clear scopes:",
    },
    {
      type: "issues",
      title: "Curated Good First Issues",
      issues: [
        {
          number: 28192,
          title: "Improve TypeScript definition for Activity / Offscreen component props",
          difficulty: "Beginner",
          status: "Unclaimed (0 PRs linked)",
          files: ["packages/react/index.d.ts", "packages/react/src/ReactActivity.js"],
        },
        {
          number: 27814,
          title: "Clarify useEffect cleanup timing when hydration fails in React SSR",
          difficulty: "Beginner",
          status: "Discussing (1 maintainer reply)",
          files: ["packages/react-dom/src/server/ReactPartialRenderer.js"],
        },
        {
          number: 27402,
          title: "Add error boundary warning when hook is invoked inside loop in Dev mode",
          difficulty: "Intermediate",
          status: "Help Wanted (Open)",
          files: ["packages/react-reconciler/src/ReactFiberHooks.js"],
        },
      ],
    },
  ],
  "How can I contribute?": [
    {
      type: "text",
      content: "Here is the **Contribution Playbook** for **facebook/react**:",
    },
    {
      type: "heading",
      icon: "book",
      title: "Contribution Playbook & Setup Instructions",
      content:
        "Extracted verbatim from repo configuration (`CONTRIBUTING.md`, `package.json`). Follow these steps to prepare your local environment:",
    },
    {
      type: "list",
      icon: "star",
      title: "Step 1: Clone & Setup Commands",
      listItems: [
        "git clone https://github.com/facebook/react.git",
        "cd react",
        "pnpm install (or yarn install --frozen-lockfile)",
        "pnpm build (compiles all monorepo packages)",
      ],
    },
    {
      type: "list",
      icon: "shield",
      title: "Step 2: Verification & Test Commands",
      listItems: [
        "pnpm test (runs Jest test suite across core packages)",
        "pnpm lint (runs ESLint with custom React rules)",
        "pnpm flow (typecheck with Flow)",
      ],
    },
    {
      type: "list",
      icon: "star",
      title: "Step 3: Pull Request Checklist",
      listItems: [
        "Sign the Meta Contributor License Agreement (CLA) on your first PR",
        "Commit messages should follow: [package] Brief description of change",
        "Always link the relevant issue: Fixes #<issue-number>",
      ],
    },
  ],
};

/* ─── Default Initial Messages ─── */
const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: "1",
    role: "user",
    content: "Can you analyze this repository and give me an overview?",
    timestamp: "10:24 AM",
  },
  {
    id: "2",
    role: "assistant",
    content: "",
    timestamp: "10:24 AM",
    sections: RESPONSES_BY_PROMPT["Summarize this repository"],
  },
];

/* ─── Chat Message Bubble Component ─── */
function ChatMessageBubble({
  message,
  onCopy,
}: {
  message: ChatMessage;
  onCopy?: () => void;
}) {
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);
  const [copied, setCopied] = useState(false);

  if (message.role === "user") {
    return (
      <div className="flex justify-end mb-6 animate-fade-in">
        <div className="flex items-end gap-3 max-w-[80%] sm:max-w-[70%]">
          <div>
            <div
              className="px-4 py-3 rounded-2xl text-sm leading-relaxed"
              style={{
                background: "rgba(0, 119, 182, 0.45)",
                border: "1px solid rgba(0, 180, 216, 0.3)",
                color: "var(--color-text-primary)",
              }}
            >
              <p className="m-0">{message.content}</p>
            </div>
            <p
              className="text-[11px] text-right mt-1.5 mr-1"
              style={{ color: "var(--color-text-muted)" }}
            >
              {message.timestamp}
            </p>
          </div>
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
            style={{
              background:
                "linear-gradient(135deg, var(--color-brand-primary), var(--color-brand-primary-dark))",
              color: "white",
            }}
          >
            R
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start mb-6 animate-fade-in">
      <div className="flex items-start gap-3 max-w-[95%] sm:max-w-[85%]">
        {/* App Logo Avatar */}
        <div className="flex-shrink-0 mt-0.5">
          <div className="w-8 h-8 rounded-lg overflow-hidden border border-[var(--color-border-accent)] flex items-center justify-center shadow-sm">
            <Image
              src="/favicon.png"
              alt="Replore"
              width={64}
              height={64}
              className="w-full h-full object-cover"
              unoptimized
            />
          </div>
        </div>

        {/* Content Box */}
        <div className="flex-1 min-w-0">
          {message.content && !message.sections && (
            <div
              className="p-4 rounded-xl text-sm leading-relaxed mb-2"
              style={{
                background: "var(--color-bg-card)",
                border: "1px solid var(--color-border-default)",
                color: "var(--color-text-primary)",
              }}
            >
              <p className="m-0">{message.content}</p>
            </div>
          )}

          {message.sections && (
            <div className="space-y-3">
              {message.sections
                .filter((s) => s.type === "text")
                .map((section, idx) => (
                  <p
                    key={idx}
                    className="text-sm m-0"
                    style={{ color: "var(--color-text-secondary)" }}
                  >
                    {section.content?.split("**").map((chunk, i) =>
                      i % 2 === 1 ? (
                        <strong
                          key={i}
                          style={{ color: "var(--color-text-primary)" }}
                        >
                          {chunk}
                        </strong>
                      ) : (
                        chunk
                      )
                    )}
                  </p>
                ))}

              {/* Main structured response card */}
              <div
                className="p-5 rounded-2xl space-y-5"
                style={{
                  background: "var(--color-bg-card)",
                  border: "1px solid var(--color-border-default)",
                  boxShadow: "var(--shadow-md)",
                }}
              >
                {message.sections
                  .filter((s) => s.type !== "text")
                  .map((section, i) => (
                    <MessageSectionRenderer key={i} section={section} />
                  ))}
              </div>
            </div>
          )}

          {/* Action buttons bar */}
          <div className="flex items-center gap-2 mt-2 ml-1 text-xs">
            <button
              onClick={() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
                if (onCopy) onCopy();
              }}
              className="p-1.5 rounded-md hover:bg-[var(--color-bg-hover)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
              title={copied ? "Copied!" : "Copy"}
              aria-label="Copy message"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
            </button>

            <button
              className="p-1.5 rounded-md hover:bg-[var(--color-bg-hover)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
              title="Share"
              aria-label="Share response"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
              </svg>
            </button>

            <button
              onClick={() => setFeedback(feedback === "up" ? null : "up")}
              className={`p-1.5 rounded-md hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer ${
                feedback === "up"
                  ? "text-[var(--color-brand-primary)] bg-[var(--color-bg-hover)]"
                  : "text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]"
              }`}
              title="Helpful"
              aria-label="Thumbs up"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
              </svg>
            </button>

            <button
              onClick={() => setFeedback(feedback === "down" ? null : "down")}
              className={`p-1.5 rounded-md hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer ${
                feedback === "down"
                  ? "text-[var(--color-danger)] bg-[var(--color-bg-hover)]"
                  : "text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]"
              }`}
              title="Not helpful"
              aria-label="Thumbs down"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3" />
              </svg>
            </button>

            <button
              className="p-1.5 rounded-md hover:bg-[var(--color-bg-hover)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
              title="More actions"
              aria-label="More"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="2" />
                <circle cx="12" cy="12" r="2" />
                <circle cx="12" cy="19" r="2" />
              </svg>
            </button>

            <span
              className="text-[11px] ml-auto"
              style={{ color: "var(--color-text-muted)" }}
            >
              {message.timestamp}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Section Renderers ─── */
function MessageSectionRenderer({ section }: { section: MessageSection }) {
  switch (section.type) {
    case "heading":
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded flex items-center justify-center text-[var(--color-brand-primary)]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
            </div>
            <h3
              className="text-base font-semibold m-0"
              style={{ color: "var(--color-text-primary)" }}
            >
              {section.title}
            </h3>
          </div>
          {section.content && (
            <p
              className="text-sm leading-relaxed m-0"
              style={{ color: "var(--color-text-secondary)" }}
            >
              {section.content}
            </p>
          )}
        </div>
      );

    case "stats":
      return (
        <div
          className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-3.5 rounded-xl"
          style={{
            background: "var(--color-bg-overlay)",
            border: "1px solid var(--color-border-muted)",
          }}
        >
          {section.items?.map((item) => (
            <div key={item.label} className="text-left">
              <p
                className="text-[11px] mb-1 font-medium"
                style={{ color: "var(--color-text-tertiary)", margin: 0 }}
              >
                {item.label}
              </p>
              <div
                className="text-sm font-semibold flex items-center gap-1.5"
                style={{ color: "var(--color-text-primary)" }}
              >
                {item.icon === "bullet" && (
                  <span className="w-2 h-2 rounded-full bg-[var(--color-brand-primary)] inline-block" />
                )}
                {item.icon === "star" && (
                  <span className="text-xs text-amber-400">★</span>
                )}
                {item.icon === "fork" && (
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="6" y1="3" x2="6" y2="15" />
                    <circle cx="18" cy="6" r="3" />
                    <circle cx="6" cy="18" r="3" />
                    <path d="M18 9a9 9 0 0 1-9 9" />
                  </svg>
                )}
                <span>{item.value}</span>
              </div>
            </div>
          ))}
        </div>
      );

    case "areas":
      return (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="text-amber-400 text-sm">★</span>
            <h4
              className="text-sm font-semibold m-0"
              style={{ color: "var(--color-text-primary)" }}
            >
              {section.title}
            </h4>
          </div>
          <div className="space-y-1.5">
            {section.items?.map((item) => (
              <div
                key={item.label}
                className="flex items-start sm:items-center gap-2.5 p-2.5 rounded-lg text-xs"
                style={{
                  background: "var(--color-bg-surface)",
                  border: "1px solid var(--color-border-muted)",
                }}
              >
                <span className="text-sm">📁</span>
                <span
                  className="font-medium flex-shrink-0"
                  style={{
                    color: "var(--color-brand-primary-light)",
                    fontFamily: "var(--font-jetbrains-mono), monospace",
                  }}
                >
                  {item.label}
                </span>
                <span
                  className="text-xs leading-normal"
                  style={{ color: "var(--color-text-secondary)" }}
                >
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      );

    case "list":
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-amber-500 text-sm">⬡</span>
            <h4
              className="text-sm font-semibold m-0"
              style={{ color: "var(--color-text-primary)" }}
            >
              {section.title}
            </h4>
          </div>
          <ul className="space-y-1.5 m-0 pl-5">
            {section.listItems?.map((item, i) => (
              <li
                key={i}
                className="text-xs sm:text-sm leading-relaxed"
                style={{ color: "var(--color-text-secondary)" }}
              >
                {item}
              </li>
            ))}
          </ul>
        </div>
      );

    case "issues":
      return (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-emerald-400 text-sm">●</span>
            <h4
              className="text-sm font-semibold m-0"
              style={{ color: "var(--color-text-primary)" }}
            >
              {section.title}
            </h4>
          </div>
          <div className="space-y-2">
            {section.issues?.map((issue) => (
              <div
                key={issue.number}
                className="p-3.5 rounded-xl space-y-2"
                style={{
                  background: "var(--color-bg-surface)",
                  border: "1px solid var(--color-border-default)",
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="text-sm font-medium" style={{ color: "var(--color-text-primary)" }}>
                    #{issue.number} {issue.title}
                  </span>
                  <span
                    className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
                    style={{
                      background: "rgba(63, 185, 80, 0.15)",
                      color: "var(--color-success)",
                      border: "1px solid rgba(63, 185, 80, 0.3)",
                    }}
                  >
                    {issue.difficulty}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: "var(--color-text-tertiary)" }}>
                  <span>Status: {issue.status}</span>
                  <span>•</span>
                  <span>Files: {issue.files.join(", ")}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      );

    default:
      return null;
  }
}

let globalMessageCounter = 100;
function createMessageId(): string {
  globalMessageCounter += 1;
  return `msg-${globalMessageCounter}`;
}

function getFormattedTime(): string {
  const now = new Date();
  return now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/* ─── Main Chat Page Component ─── */
export default function ChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [inputValue, setInputValue] = useState("");
  const [activeToggle, setActiveToggle] = useState<"codebase" | "web" | "files">("codebase");
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  const handleSendPrompt = (text: string) => {
    const prompt = text.trim();
    if (!prompt) return;

    const userMsg: ChatMessage = {
      id: createMessageId(),
      role: "user",
      content: prompt,
      timestamp: getFormattedTime(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setIsTyping(true);

    setTimeout(() => {
      let sections = RESPONSES_BY_PROMPT[prompt];

      if (!sections) {
        // Fallback or dynamic response with citations
        sections = [
          {
            type: "text",
            content: `I've analyzed your question regarding **facebook/react**: "${prompt}"`,
          },
          {
            type: "heading",
            title: "Analysis & Findings",
            content:
              "Based on the indexed symbols and repository map for facebook/react, the relevant implementation resides in the core reconciliation and dispatch layer.",
          },
          {
            type: "list",
            title: "Relevant Code Locations & Citations",
            listItems: [
              "`packages/react/src/React.js` [[packages/react/src/React.js:20-55]] — Public export declarations",
              "`packages/react-reconciler/src/ReactFiberWorkLoop.js` [[packages/react-reconciler/src/ReactFiberWorkLoop.js:140-185]] — Fiber scheduling and update queue",
              "Check the 'Analysis' and 'Codebase' tabs in the left sidebar for deep structural inspection",
            ],
          },
        ];
      }

      const assistantMsg: ChatMessage = {
        id: createMessageId(),
        role: "assistant",
        content: "",
        timestamp: getFormattedTime(),
        sections,
      };

      setIsTyping(false);
      setMessages((prev) => [...prev, assistantMsg]);
    }, 700);
  };

  return (
    <div className="flex flex-col h-full bg-[var(--color-bg-base)]">
      {/* Top Banner / Welcome Info */}
      <div
        className="px-6 py-6 text-center flex-shrink-0"
        style={{ borderBottom: "1px solid var(--color-border-muted)" }}
      >
        <h1
          className="text-2xl font-bold mb-1.5"
          style={{ color: "var(--color-text-primary)" }}
        >
          Chat with your codebase
        </h1>
        <p
          className="text-sm max-w-xl mx-auto"
          style={{ color: "var(--color-text-secondary)" }}
        >
          Ask questions, analyze issues, explore architecture, and get guidance
          for contributions.
        </p>

        {/* Suggestion chips */}
        <div className="mt-4 space-y-2">
          {SUGGESTION_CHIPS.map((row, rowIdx) => (
            <div
              key={rowIdx}
              className="flex flex-wrap justify-center gap-2"
            >
              {row.map((chip) => (
                <button
                  key={chip}
                  onClick={() => handleSendPrompt(chip)}
                  className="px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer hover:border-[var(--color-brand-primary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]"
                  style={{
                    background: "var(--color-bg-surface)",
                    border: "1px solid var(--color-border-default)",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  {chip}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-4xl mx-auto">
          {messages.map((msg) => (
            <ChatMessageBubble key={msg.id} message={msg} />
          ))}

          {isTyping && (
            <div className="flex items-center gap-3 mb-6 animate-pulse">
              <div className="w-8 h-8 rounded-lg overflow-hidden border border-[var(--color-border-accent)] flex items-center justify-center">
                <Image src="/favicon.png" alt="Replore" width={64} height={64} className="w-full h-full object-cover" unoptimized />
              </div>
              <div
                className="px-4 py-3 rounded-2xl text-xs flex items-center gap-2"
                style={{
                  background: "var(--color-bg-card)",
                  border: "1px solid var(--color-border-default)",
                  color: "var(--color-text-secondary)",
                }}
              >
                <span className="w-2 h-2 rounded-full bg-[var(--color-brand-primary)] animate-ping" />
                Analyzing repository files and building answer...
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Composer Container */}
      <div className="flex-shrink-0 px-4 sm:px-8 pb-5 pt-2">
        <div className="max-w-4xl mx-auto">
          <div
            className="rounded-2xl p-2.5 transition-all"
            style={{
              background: "var(--color-bg-input)",
              border: "1px solid var(--color-border-default)",
              boxShadow: "var(--shadow-md)",
            }}
          >
            {/* Top row: input */}
            <div className="flex items-center gap-3 px-2">
              <span className="text-[var(--color-text-tertiary)] text-base font-light select-none">
                +
              </span>
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendPrompt(inputValue);
                  }
                }}
                placeholder="Ask anything about this repository..."
                className="flex-1 bg-transparent border-none outline-none text-sm py-2 placeholder:text-[var(--color-text-muted)]"
                style={{ color: "var(--color-text-primary)" }}
              />
            </div>

            {/* Bottom row: controls */}
            <div className="flex items-center justify-between pt-2 px-1 border-t border-[var(--color-border-muted)] mt-1">
              <div className="flex items-center gap-2">
                {/* Plus button */}
                <button
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer border border-[var(--color-border-default)]"
                  title="Attach file, issue or PR"
                  aria-label="Attach"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </button>

                {/* Toggles */}
                <button
                  onClick={() => setActiveToggle("codebase")}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    activeToggle === "codebase"
                      ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.35)]"
                      : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] border border-transparent"
                  }`}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="4 17 10 11 4 5" />
                    <line x1="12" y1="19" x2="20" y2="19" />
                  </svg>
                  Codebase
                </button>

                <button
                  onClick={() => setActiveToggle("web")}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    activeToggle === "web"
                      ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.35)]"
                      : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] border border-transparent"
                  }`}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="2" y1="12" x2="22" y2="12" />
                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                  </svg>
                  Web
                </button>

                <button
                  onClick={() => setActiveToggle("files")}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    activeToggle === "files"
                      ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.35)]"
                      : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] border border-transparent"
                  }`}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                  </svg>
                  Files
                </button>
              </div>

              {/* Send button */}
              <button
                onClick={() => handleSendPrompt(inputValue)}
                disabled={!inputValue.trim()}
                className="w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  background: inputValue.trim()
                    ? "var(--color-brand-primary)"
                    : "rgba(0, 180, 216, 0.2)",
                  color: inputValue.trim() ? "white" : "var(--color-text-muted)",
                  boxShadow: inputValue.trim() ? "0 0 14px rgba(0, 180, 216, 0.4)" : "none",
                }}
                aria-label="Send message"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ transform: "rotate(45deg) translate(-1px, 1px)" }}
                >
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" fill="currentColor" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
