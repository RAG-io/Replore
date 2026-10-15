"use client";

import { useState } from "react";
import Link from "next/link";

export default function AnalysisPage() {
  const [activeTab, setActiveTab] = useState<
    "overview" | "structure" | "graph" | "issues"
  >("overview");

  return (
    <div className="flex flex-col h-full bg-[var(--color-bg-base)] overflow-y-auto">
      {/* Header */}
      <div
        className="p-6 border-b border-[var(--color-border-default)] flex-shrink-0"
        style={{ background: "var(--color-bg-surface)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold" style={{ color: "var(--color-text-primary)" }}>
                facebook/react
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-[var(--color-bg-chip)] text-[var(--color-brand-primary)] border border-[var(--color-border-accent)]">
                Analysis (Branch: main)
              </span>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)] mt-1">
              Deterministic AST indexing, directory-level architecture import graph, hotspots, and OSV security check.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/app/chat"
              className="btn-brand text-xs py-1.5 px-3.5 no-underline flex items-center gap-1.5"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              Chat About Analysis
            </Link>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 mt-5 border-t border-[var(--color-border-muted)] pt-3 overflow-x-auto">
          {[
            { id: "overview", label: "Overview & Languages" },
            { id: "structure", label: "Code Structure & Hotspots" },
            { id: "graph", label: "Architecture Import Graph" },
            { id: "issues", label: "Potential Issues & OSV Advisories" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.35)]"
                  : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] border border-transparent"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Tab Content */}
      <div className="p-6 max-w-7xl mx-auto w-full space-y-6">
        {/* Quick KPI stats row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: "Total Files", value: "2,840", icon: "📄" },
            { label: "Lines of Code", value: "412,000", icon: "💻" },
            { label: "Indexed Symbols", value: "18,492", icon: "🏷️" },
            { label: "Package Modules", value: "12", icon: "📦" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="p-4 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-bg-surface)]"
            >
              <div className="flex items-center justify-between text-xs text-[var(--color-text-tertiary)] mb-1">
                <span>{stat.label}</span>
                <span>{stat.icon}</span>
              </div>
              <p className="text-xl font-bold m-0" style={{ color: "var(--color-text-primary)" }}>
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {/* Tab 1: Overview & Languages */}
        {activeTab === "overview" && (
          <div className="space-y-6 animate-fade-in">
            {/* Language Breakdown Bar */}
            <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                  Language Distribution
                </h3>
                <span className="text-xs text-[var(--color-text-tertiary)]">
                  100% computed from tree-sitter file index
                </span>
              </div>

              {/* Segmented bar */}
              <div className="h-3 w-full rounded-full overflow-hidden flex bg-[var(--color-bg-overlay)]">
                <div style={{ width: "78.4%", background: "#3178c6" }} title="TypeScript: 78.4%" />
                <div style={{ width: "16.2%", background: "#f7df1e" }} title="JavaScript: 16.2%" />
                <div style={{ width: "2.8%", background: "#563d7c" }} title="CSS: 2.8%" />
                <div style={{ width: "2.6%", background: "#8b949e" }} title="Other: 2.6%" />
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-6 text-xs text-[var(--color-text-secondary)]">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#3178c6" }} />
                  <span className="font-medium text-[var(--color-text-primary)]">TypeScript</span>
                  <span>78.4%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#f7df1e" }} />
                  <span className="font-medium text-[var(--color-text-primary)]">JavaScript</span>
                  <span>16.2%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#563d7c" }} />
                  <span className="font-medium text-[var(--color-text-primary)]">CSS</span>
                  <span>2.8%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#8b949e" }} />
                  <span className="font-medium text-[var(--color-text-primary)]">Other / Config</span>
                  <span>2.6%</span>
                </div>
              </div>
            </div>

            {/* AI Labelled Summary */}
            <div className="p-5 rounded-2xl border border-[var(--color-border-accent)] bg-[rgba(0,180,216,0.04)] space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-base">✨</span>
                <h4 className="text-sm font-bold text-[var(--color-brand-primary)] m-0">
                  AI Structural Summary (Labelled Suggestion)
                </h4>
              </div>
              <p className="text-xs sm:text-sm text-[var(--color-text-secondary)] leading-relaxed m-0">
                React is structured as a high-performance monorepo with strict package boundaries.
                The public `react` API package is decoupled from runtime rendering hosts (`react-dom`),
                allowing the concurrent fiber reconciler (`react-reconciler`) to be shared seamlessly
                across Web, React Native, and custom canvas renderers.
              </p>
            </div>
          </div>
        )}

        {/* Tab 2: Code Structure & Hotspots */}
        {activeTab === "structure" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
            {/* Monorepo Directory Modules */}
            <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
              <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                Top-Level Directory Modules
              </h3>
              <div className="space-y-2">
                {[
                  { name: "packages/react", count: "48 files", purpose: "Public React API, hooks, element creation" },
                  { name: "packages/react-reconciler", count: "186 files", purpose: "Fiber scheduling, work loop, diffing engine" },
                  { name: "packages/react-dom", count: "214 files", purpose: "DOM renderer, event plugin system, hydration" },
                  { name: "packages/scheduler", count: "32 files", purpose: "Cooperative task prioritisation & frame yielding" },
                  { name: "packages/shared", count: "74 files", purpose: "Internal symbols, shared flags, invariant assertions" },
                ].map((item) => (
                  <div
                    key={item.name}
                    className="p-3 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-[var(--color-brand-primary-light)] font-semibold">
                        {item.name}
                      </span>
                      <span className="text-[11px] text-[var(--color-text-tertiary)]">
                        {item.count}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--color-text-secondary)] m-0">
                      {item.purpose}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Complexity & Churn Hotspots */}
            <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
              <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                Complexity & Churn Hotspots
              </h3>
              <div className="space-y-2">
                {[
                  {
                    path: "packages/react-reconciler/src/ReactFiberWorkLoop.js",
                    churn: "840 commits",
                    complexity: "High (42)",
                    risk: "Requires thorough unit test coverage when modifying",
                  },
                  {
                    path: "packages/react-dom/src/events/DOMPluginEventSystem.js",
                    churn: "410 commits",
                    complexity: "Medium (28)",
                    risk: "Synthetic event delegation bridge across browser quirks",
                  },
                  {
                    path: "packages/react-reconciler/src/ReactFiberHooks.js",
                    churn: "320 commits",
                    complexity: "High (35)",
                    risk: "Linked-list hook execution order state machine",
                  },
                ].map((hotspot) => (
                  <div
                    key={hotspot.path}
                    className="p-3.5 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] space-y-1.5"
                  >
                    <span className="text-xs font-mono text-[var(--color-text-primary)] font-medium block truncate">
                      {hotspot.path}
                    </span>
                    <div className="flex items-center gap-3 text-[11px]">
                      <span className="text-[var(--color-warning)]">🔥 {hotspot.churn}</span>
                      <span className="text-[var(--color-info)]">⚡ Complexity: {hotspot.complexity}</span>
                    </div>
                    <p className="text-[11px] text-[var(--color-text-tertiary)] m-0">
                      {hotspot.risk}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Architecture Import Graph */}
        {activeTab === "graph" && (
          <div className="p-6 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4 animate-fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                  Directory-Level Dependency Graph
                </h3>
                <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                  Computed deterministically via static import declarations (rendered with native SVG)
                </p>
              </div>
              <span className="text-xs px-2.5 py-1 rounded-full bg-[rgba(0,180,216,0.12)] text-[var(--color-brand-primary)]">
                Acyclic Architecture
              </span>
            </div>

            {/* SVG Interactive Visualizer */}
            <div className="w-full h-80 rounded-xl bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] flex items-center justify-center relative overflow-hidden">
              <svg className="w-full h-full" viewBox="0 0 600 280">
                <defs>
                  <marker
                    id="arrowhead"
                    markerWidth="8"
                    markerHeight="6"
                    refX="7"
                    refY="3"
                    orient="auto"
                  >
                    <polygon points="0 0, 8 3, 0 6" fill="#00b4d8" />
                  </marker>
                </defs>

                {/* Connecting Lines */}
                <line x1="140" y1="140" x2="280" y2="80" stroke="#00b4d8" strokeWidth="2" strokeDasharray="4 2" markerEnd="url(#arrowhead)" />
                <line x1="280" y1="80" x2="440" y2="140" stroke="#00b4d8" strokeWidth="2" markerEnd="url(#arrowhead)" />
                <line x1="280" y1="200" x2="440" y2="140" stroke="#00b4d8" strokeWidth="2" markerEnd="url(#arrowhead)" />
                <line x1="140" y1="140" x2="280" y2="200" stroke="#00b4d8" strokeWidth="2" markerEnd="url(#arrowhead)" />
                <line x1="440" y1="140" x2="520" y2="140" stroke="#00b4d8" strokeWidth="2" markerEnd="url(#arrowhead)" />

                {/* Nodes */}
                {/* Node: react */}
                <g transform="translate(140, 140)">
                  <circle r="36" fill="#0c1220" stroke="#00b4d8" strokeWidth="2" />
                  <text y="4" textAnchor="middle" fill="#f0f6fc" fontSize="12" fontWeight="bold">react</text>
                  <text y="18" textAnchor="middle" fill="#8b949e" fontSize="9">Client API</text>
                </g>

                {/* Node: react-reconciler */}
                <g transform="translate(280, 80)">
                  <circle r="40" fill="#0c1220" stroke="#48cae4" strokeWidth="2" />
                  <text y="-2" textAnchor="middle" fill="#f0f6fc" fontSize="11" fontWeight="bold">reconciler</text>
                  <text y="12" textAnchor="middle" fill="#8b949e" fontSize="9">Fiber Engine</text>
                </g>

                {/* Node: scheduler */}
                <g transform="translate(280, 200)">
                  <circle r="36" fill="#0c1220" stroke="#48cae4" strokeWidth="2" />
                  <text y="4" textAnchor="middle" fill="#f0f6fc" fontSize="11" fontWeight="bold">scheduler</text>
                  <text y="18" textAnchor="middle" fill="#8b949e" fontSize="9">Cooperative</text>
                </g>

                {/* Node: react-dom */}
                <g transform="translate(440, 140)">
                  <circle r="40" fill="#0c1220" stroke="#00e5ff" strokeWidth="2" />
                  <text y="-2" textAnchor="middle" fill="#f0f6fc" fontSize="11" fontWeight="bold">react-dom</text>
                  <text y="12" textAnchor="middle" fill="#8b949e" fontSize="9">Web Renderer</text>
                </g>

                {/* Node: shared */}
                <g transform="translate(530, 140)">
                  <circle r="26" fill="#0c1220" stroke="#6e7681" strokeWidth="1.5" />
                  <text y="4" textAnchor="middle" fill="#8b949e" fontSize="9">shared</text>
                </g>
              </svg>
            </div>
          </div>
        )}

        {/* Tab 4: Potential Issues & OSV Advisories */}
        {activeTab === "issues" && (
          <div className="space-y-5 animate-fade-in">
            {/* Advisory Status Banner */}
            <div className="p-4 rounded-xl border border-[rgba(63,185,80,0.3)] bg-[rgba(63,185,80,0.06)] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="text-xl">🛡️</span>
                <div>
                  <h4 className="text-sm font-bold text-[var(--color-success)] m-0">
                    OSV.dev Advisory Database Status: Clean
                  </h4>
                  <p className="text-xs text-[var(--color-text-secondary)] m-0">
                    Direct dependencies have 0 recorded CVEs in the Open Source Vulnerabilities database.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono text-[var(--color-text-tertiary)]">
                Cached per commit
              </span>
            </div>

            {/* Suspected Code Patterns Table */}
            <div className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-4">
              <div>
                <h3 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
                  Deterministic AST Antipattern Findings (Suspected)
                </h3>
                <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                  Flagged by static heuristics. Always verified against tests before filing.
                </p>
              </div>

              <div className="space-y-3">
                {[
                  {
                    type: "Unmounted Listener Leak",
                    severity: "Low",
                    file: "packages/react-dom/src/events/DOMPluginEventSystem.js",
                    lines: "L142-168",
                    detail: "Synthetic event delegator does not explicitly detach passive window listener when host container is destroyed.",
                  },
                  {
                    type: "Recursive Stack Depth",
                    severity: "Medium",
                    file: "packages/react-reconciler/src/ReactFiberWorkLoop.js",
                    lines: "L892-915",
                    detail: "Deeply nested ErrorBoundary recovery loop could exceed V8 call stack size on low-memory mobile runtimes.",
                  },
                ].map((item, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-bg-surface)] space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-amber-400 text-xs">⚠️</span>
                        <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                          {item.type}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[rgba(210,153,34,0.15)] text-[var(--color-warning)] font-medium">
                          {item.severity}
                        </span>
                      </div>
                      <span className="text-xs font-mono text-[var(--color-brand-primary-light)]">
                        {item.lines}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-[var(--color-text-tertiary)] m-0">
                      {item.file}
                    </p>
                    <p className="text-xs text-[var(--color-text-secondary)] m-0 leading-normal">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
