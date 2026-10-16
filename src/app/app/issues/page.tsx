"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import { GitHubIssueSummary } from "@/core/github/issues";
import { IssueExplanation } from "@/core/issues/explain";
import { ContributionPlan } from "@/core/contribute/plan";
import {
  CircleAlert,
  Search,
  MessageSquare,
  Sparkles,
  GitPullRequest,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  AlertTriangle,
  X,
  FileCode,
  ArrowRight,
  ShieldAlert,
} from "lucide-react";

export default function IssuesPage() {
  const { owner, repo } = useActiveRepo();
  const [issues, setIssues] = useState<GitHubIssueSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [activeTab, setActiveTab] = useState<"all" | "good_first" | "help_wanted">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Drawers
  const [selectedIssueForExplain, setSelectedIssueForExplain] = useState<number | null>(null);
  const [explanation, setExplanation] = useState<IssueExplanation | null>(null);
  const [loadingExplain, setLoadingExplain] = useState(false);

  const [selectedIssueForPlan, setSelectedIssueForPlan] = useState<number | null>(null);
  const [plan, setPlan] = useState<ContributionPlan | null>(null);
  const [loadingPlan, setLoadingPlan] = useState(false);

  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Search debounce
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 400);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        let url = `/api/repos/${owner}/${repo}/issues?state=open`;
        if (activeTab === "good_first") {
          url += "&preset=good_first";
        } else if (activeTab === "help_wanted") {
          url += "&labels=help%20wanted";
        }
        if (debouncedSearch) {
          url += `&q=${encodeURIComponent(debouncedSearch)}`;
        }

        const res = await fetch(url);
        const data = await res.json();
        if (!ignore) {
          if (!res.ok) throw new Error(data.error?.message || "Failed to load issues");
          setIssues(data.issues || []);
          setLoading(false);
        }
      } catch (err: unknown) {
        if (!ignore) {
          setError((err as Error).message);
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      ignore = true;
    };
  }, [owner, repo, activeTab, debouncedSearch]);

  const fetchIssues = async () => {
    setLoading(true);
    setError(null);
    try {
      let url = `/api/repos/${owner}/${repo}/issues?state=open`;
      if (activeTab === "good_first") {
        url += "&preset=good_first";
      } else if (activeTab === "help_wanted") {
        url += "&labels=help%20wanted";
      }
      if (debouncedSearch) {
        url += `&q=${encodeURIComponent(debouncedSearch)}`;
      }

      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to load issues");
      }
      setIssues(data.issues || []);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenExplain = async (issueNumber: number) => {
    setSelectedIssueForExplain(issueNumber);
    setSelectedIssueForPlan(null);
    setLoadingExplain(true);
    setExplanation(null);

    try {
      const res = await fetch(`/api/repos/${owner}/${repo}/issues/${issueNumber}/explain`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || "Explanation failed");
      setExplanation(data);
    } catch (err: unknown) {
      console.error(err);
    } finally {
      setLoadingExplain(false);
    }
  };

  const handleOpenPlan = async (issueNumber: number) => {
    setSelectedIssueForPlan(issueNumber);
    setSelectedIssueForExplain(null);
    setLoadingPlan(true);
    setPlan(null);

    try {
      const res = await fetch(`/api/repos/${owner}/${repo}/issues/${issueNumber}/plan`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || "Plan generation failed");
      setPlan(data);
    } catch (err: unknown) {
      console.error(err);
    } finally {
      setLoadingPlan(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    setTimeout(() => setCopiedText(null), 2000);
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono text-[var(--primary)] uppercase tracking-wider">
            <CircleAlert className="w-4 h-4" />
            <span>Feature F2 — Real GitHub Issues</span>
          </div>
          <h1 className="text-2xl font-bold text-white">
            Issues & Contribution: {owner}/{repo}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Explore live issues from the GitHub API (PRs excluded), get AI explanations, and generate step-by-step contribution plans.
          </p>
        </div>

        <button
          onClick={fetchIssues}
          disabled={loading}
          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] text-xs text-[var(--text-muted)] hover:text-white transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        {/* Preset Tabs */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)] text-xs">
          <button
            onClick={() => setActiveTab("all")}
            className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
              activeTab === "all"
                ? "bg-[var(--primary)] text-white shadow-sm"
                : "text-[var(--text-muted)] hover:text-white"
            }`}
          >
            All Open Issues
          </button>
          <button
            onClick={() => setActiveTab("good_first")}
            className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${
              activeTab === "good_first"
                ? "bg-[var(--primary)] text-white shadow-sm"
                : "text-[var(--text-muted)] hover:text-white"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Good First Issues</span>
          </button>
          <button
            onClick={() => setActiveTab("help_wanted")}
            className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
              activeTab === "help_wanted"
                ? "bg-[var(--primary)] text-white shadow-sm"
                : "text-[var(--text-muted)] hover:text-white"
            }`}
          >
            Help Wanted
          </button>
        </div>

        {/* Search */}
        <div className="relative flex-1 max-w-xs">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search issues by title or keyword..."
            className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-[var(--text-subtle)] focus:outline-none focus:border-[var(--primary)]"
          />
        </div>
      </div>

      {/* Issues List */}
      {loading ? (
        <div className="p-12 text-center space-y-3 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)]">
          <RefreshCw className="w-7 h-7 mx-auto text-[var(--primary)] animate-spin" />
          <div className="text-sm font-semibold text-white">Fetching live issues from GitHub...</div>
          <div className="text-xs text-[var(--text-muted)]">Filtering out pull requests and calculating claim signals.</div>
        </div>
      ) : error ? (
        error.toLowerCase().includes("rate limit") || error.includes("GITHUB_RATE_LIMITED") ? (
          <div className="p-6 rounded-2xl bg-amber-950/30 border border-amber-600/40 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center flex-shrink-0">
                <ShieldAlert className="w-5 h-5 text-amber-400" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-semibold text-amber-200">GitHub API Rate Limit Reached</div>
                <p className="text-xs text-amber-300/80">
                  Unauthenticated GitHub API requests are limited to <strong>60 req/hr</strong>. Add a personal access token to unlock 5,000 req/hr.
                </p>
              </div>
            </div>
            <div className="rounded-xl bg-amber-950/50 border border-amber-800/30 p-4 space-y-2">
              <div className="text-xs font-semibold text-amber-300 uppercase tracking-wider">Fix: Add your GitHub token</div>
              <div className="font-mono text-xs text-amber-100 bg-black/30 rounded-lg p-3 space-y-1">
                <div className="text-amber-500/70"># Create .env.local in your project root:</div>
                <div>echo &apos;GITHUB_TOKEN=ghp_your_token_here&apos; &gt;&gt; .env.local</div>
                <div className="text-amber-500/70"># Then restart the dev server: pnpm dev</div>
              </div>
              <p className="text-xs text-amber-400/70">
                Generate a token at{" "}
                <a href="https://github.com/settings/tokens/new" target="_blank" rel="noreferrer" className="underline hover:text-amber-300">
                  github.com/settings/tokens/new
                </a>{" "}
                — only <code className="bg-black/30 px-1 rounded">public_repo</code> scope is needed.
              </p>
            </div>
            <button
              onClick={fetchIssues}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-800/30 border border-amber-700/40 text-xs text-amber-300 hover:text-white transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : (
          <div className="p-6 rounded-2xl bg-red-950/30 border border-red-800/40 text-red-300 text-sm space-y-2">
            <div className="font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400" />
              <span>Failed to load issues</span>
            </div>
            <p className="text-xs opacity-90">{error}</p>
          </div>
        )
      ) : issues.length === 0 ? (
        <div className="p-12 text-center space-y-2 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)]">
          <CircleAlert className="w-8 h-8 mx-auto text-[var(--text-subtle)]" />
          <div className="text-sm font-semibold text-white">No open issues found</div>
          <div className="text-xs text-[var(--text-muted)]">Try selecting a different filter or clearing your search.</div>
        </div>
      ) : (
        <div className="space-y-3">
          {issues.map((issue) => (
            <div
              key={issue.number}
              className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-all space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-semibold text-cyan-400">
                      #{issue.number}
                    </span>
                    <Link
                      href={issue.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-semibold text-white hover:text-[var(--primary)] transition-colors inline-flex items-center gap-1.5"
                    >
                      <span>{issue.title}</span>
                      <ExternalLink className="w-3 h-3 text-[var(--text-subtle)]" />
                    </Link>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-[var(--text-muted)] flex-wrap">
                    <span>opened by @{issue.user.login}</span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <MessageSquare className="w-3.5 h-3.5" />
                      {issue.commentsCount} comments
                    </span>
                    {issue.assignees.length === 0 ? (
                      <span className="text-emerald-400 font-mono text-[11px] px-1.5 py-0.5 rounded bg-emerald-950/40 border border-emerald-800/40">
                        Unclaimed
                      </span>
                    ) : (
                      <span className="text-amber-400 font-mono text-[11px] px-1.5 py-0.5 rounded bg-amber-950/40 border border-amber-800/40">
                        Assigned to @{issue.assignees[0]?.login}
                      </span>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    onClick={() => handleOpenExplain(issue.number)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--primary)] text-xs font-medium text-white transition-all"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[var(--primary)]" />
                    <span>Explain Issue</span>
                  </button>
                  <button
                    onClick={() => handleOpenPlan(issue.number)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-xs font-medium text-white transition-all shadow-sm"
                  >
                    <GitPullRequest className="w-3.5 h-3.5" />
                    <span>Contribution Plan</span>
                  </button>
                </div>
              </div>

              {/* Labels */}
              {issue.labels.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  {issue.labels.map((label, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 rounded-full text-[11px] font-mono border"
                      style={{
                        backgroundColor: `#${label.color}15`,
                        borderColor: `#${label.color}40`,
                        color: `#${label.color}`,
                      }}
                    >
                      {label.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* AI Explanation Drawer Modal */}
      {selectedIssueForExplain !== null && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-2xl w-full max-w-3xl max-h-[85vh] overflow-y-auto p-6 shadow-2xl space-y-6">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--primary)]" />
                <h3 className="text-base font-bold text-white">
                  AI Issue Explanation: #{selectedIssueForExplain}
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--primary)]/10 text-[var(--primary)] border border-[var(--primary)]/20 font-mono">
                  AI-generated — verify
                </span>
              </div>
              <button
                onClick={() => setSelectedIssueForExplain(null)}
                className="p-1 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingExplain ? (
              <div className="py-12 text-center space-y-3">
                <RefreshCw className="w-7 h-7 mx-auto text-[var(--primary)] animate-spin" />
                <div className="text-sm font-semibold text-white">
                  Analyzing issue and checking repository files...
                </div>
              </div>
            ) : explanation ? (
              <div className="space-y-6">
                {/* Summary */}
                <div className="space-y-1.5">
                  <div className="text-xs font-mono font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Plain English Summary
                  </div>
                  <p className="text-sm text-white leading-relaxed bg-[var(--bg-card)] p-4 rounded-xl border border-[var(--border)]">
                    {explanation.plain_summary}
                  </p>
                </div>

                {/* What's Wrong vs Expected */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-red-950/20 border border-red-800/30 space-y-1">
                    <div className="text-xs font-mono font-semibold text-red-400 uppercase">
                      What is going wrong
                    </div>
                    <div className="text-xs text-red-200/90 leading-relaxed">
                      {explanation.whats_wrong}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-800/30 space-y-1">
                    <div className="text-xs font-mono font-semibold text-emerald-400 uppercase">
                      Expected Behavior
                    </div>
                    <div className="text-xs text-emerald-200/90 leading-relaxed">
                      {explanation.expected_behavior}
                    </div>
                  </div>
                </div>

                {/* Likely Affected Files */}
                <div className="space-y-2">
                  <div className="text-xs font-mono font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Likely Affected Files (Validated Against Repository)
                  </div>
                  <div className="space-y-2">
                    {explanation.likely_affected_files.map((file, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="font-mono text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                            <FileCode className="w-3.5 h-3.5 text-[var(--primary)]" />
                            <span>{file.path}</span>
                          </div>
                          <div className="text-xs text-[var(--text-muted)]">{file.why}</div>
                        </div>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--bg-active)] text-cyan-400 border border-[var(--border)] whitespace-nowrap">
                          {Math.round(file.confidence * 100)}% confidence
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Investigation Steps */}
                <div className="space-y-2">
                  <div className="text-xs font-mono font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Investigation Steps for Contributors
                  </div>
                  <ul className="space-y-1.5 text-xs text-[var(--text)] bg-[var(--bg-card)] p-4 rounded-xl border border-[var(--border)]">
                    {explanation.investigation_steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-[var(--primary)] font-bold">{idx + 1}.</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Difficulty & Next Step */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border)]">
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">Estimated Difficulty</div>
                    <div className="text-sm font-semibold capitalize text-white">
                      {explanation.difficulty} ({explanation.difficulty_reason})
                    </div>
                  </div>
                  <button
                    onClick={() => handleOpenPlan(selectedIssueForExplain!)}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-xs font-semibold text-white transition-all shadow-sm"
                  >
                    <span>View Step-by-Step Contribution Plan</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Contribution Plan Drawer Modal */}
      {selectedIssueForPlan !== null && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-2xl w-full max-w-3xl max-h-[85vh] overflow-y-auto p-6 shadow-2xl space-y-6">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <GitPullRequest className="w-4 h-4 text-[var(--primary)]" />
                <h3 className="text-base font-bold text-white">
                  Contribution Plan: Issue #{selectedIssueForPlan}
                </h3>
              </div>
              <button
                onClick={() => setSelectedIssueForPlan(null)}
                className="p-1 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingPlan ? (
              <div className="py-12 text-center space-y-3">
                <RefreshCw className="w-7 h-7 mx-auto text-[var(--primary)] animate-spin" />
                <div className="text-sm font-semibold text-white">
                  Generating verified contribution steps...
                </div>
              </div>
            ) : plan ? (
              <div className="space-y-6">
                {/* Warnings if any */}
                {plan.warnings.length > 0 && (
                  <div className="space-y-2">
                    {plan.warnings.map((w, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-amber-950/30 border border-amber-800/40 text-xs text-amber-200 flex items-start gap-2"
                      >
                        <ShieldAlert className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* 10-step contribution checklist */}
                <div className="space-y-3">
                  <div className="text-xs font-mono font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Step-by-Step Contribution Flow
                  </div>

                  <div className="space-y-3">
                    {plan.steps.map((step, idx) => (
                      <div
                        key={idx}
                        className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] space-y-2.5"
                      >
                        <div className="text-xs font-bold text-white">{step.title}</div>
                        <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                          {step.detail}
                        </div>

                        {step.commands && step.commands.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            {step.commands.map((cmd, cIdx) => (
                              <div
                                key={cIdx}
                                className="p-2.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] font-mono text-xs text-cyan-300 flex items-center justify-between gap-2"
                              >
                                <span className="break-all">{cmd.command}</span>
                                <button
                                  onClick={() => copyToClipboard(cmd.command)}
                                  className="text-[var(--text-muted)] hover:text-white p-1"
                                  title="Copy command"
                                >
                                  {copiedText === cmd.command ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="text-[11px] text-[var(--text-subtle)] font-mono">
                          ✓ Done when: {step.doneWhen}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* PR Description Draft */}
                <div className="p-4 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono text-[var(--text-muted)] uppercase">
                      Draft PR Description (Markdown)
                    </span>
                    <button
                      onClick={() => copyToClipboard(plan.prDescriptionMarkdown)}
                      className="flex items-center gap-1 text-xs text-[var(--primary)] hover:underline"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy Markdown</span>
                    </button>
                  </div>
                  <pre className="p-3 rounded-lg bg-[var(--bg-elevated)] font-mono text-xs text-[var(--text)] whitespace-pre-wrap overflow-x-auto">
                    {plan.prDescriptionMarkdown}
                  </pre>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
