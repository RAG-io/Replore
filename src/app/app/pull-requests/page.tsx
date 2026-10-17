"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import {
  GitPullRequest,
  CheckCircle2,
  XCircle,
  ExternalLink,
  MessageSquare,
  Sparkles,
  RefreshCw,
  Search,
  FileCode,
  ShieldAlert,
  GraduationCap,
  Users,
  ChevronRight,
  GitBranch,
} from "lucide-react";
import { PullRequestSummary, PullRequestDetail, PullRequestFile } from "@/core/prs/client";
import { PrExplanation } from "@/core/prs/explain";

export default function PullRequestsPage() {
  const { owner, repo } = useActiveRepo();

  const [tab, setTab] = useState<"open" | "merged" | "closed" | "learn_from_merged">("open");
  const [searchQuery, setSearchQuery] = useState("");
  const [pullRequests, setPullRequests] = useState<PullRequestSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [rateLimitError, setRateLimitError] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Selected PR state
  const [selectedPRSummary, setSelectedPRSummary] = useState<PullRequestSummary | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<PullRequestDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // AI Explanation state
  const [explanation, setExplanation] = useState<PrExplanation | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);

  const fetchPullRequests = async () => {
    setLoading(true);
    setErrorMsg(null);
    setRateLimitError(false);

    try {
      const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
      const headers: Record<string, string> = {};
      if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

      const res = await fetch(`/api/repos/${owner}/${repo}/pulls?tab=${tab}`, { headers });
      const data = await res.json();

      if (!res.ok) {
        if (res.status === 429 || data.error?.code === "GITHUB_RATE_LIMITED") {
          setRateLimitError(true);
          return;
        }
        throw new Error(data.error?.message || "Failed to load pull requests");
      }

      setPullRequests(data.pullRequests || []);
    } catch (err: unknown) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
        const headers: Record<string, string> = {};
        if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

        const res = await fetch(`/api/repos/${owner}/${repo}/pulls?tab=${tab}`, { headers });
        const data = await res.json();
        if (ignore) return;

        if (!res.ok) {
          if (res.status === 429 || data.error?.code === "GITHUB_RATE_LIMITED") {
            setRateLimitError(true);
            return;
          }
          throw new Error(data.error?.message || "Failed to load pull requests");
        }

        setPullRequests(data.pullRequests || []);
      } catch (err: unknown) {
        if (!ignore) setErrorMsg((err as Error).message);
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [owner, repo, tab]);

  // Load detail and changed files when a PR is selected
  const handleSelectPR = async (pr: PullRequestSummary) => {
    setSelectedPRSummary(pr);
    setSelectedDetail(null);
    setExplanation(null);
    setExplainError(null);
    setLoadingDetail(true);

    try {
      const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
      const headers: Record<string, string> = {};
      if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

      const res = await fetch(`/api/repos/${owner}/${repo}/pulls/${pr.number}`, { headers });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to load PR details");
      }

      setSelectedDetail(data);
    } catch (err: unknown) {
      console.error(err);
    } finally {
      setLoadingDetail(false);
    }
  };

  // Generate AI PR Explanation
  const handleExplainPR = async (prNumber: number) => {
    setExplaining(true);
    setExplainError(null);

    try {
      const customApiKey =
        typeof window !== "undefined" ? localStorage.getItem("replore_gemini_api_key") || undefined : undefined;
      const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

      const res = await fetch(`/api/repos/${owner}/${repo}/pulls/${prNumber}/explain`, {
        method: "POST",
        headers,
        body: JSON.stringify({ apiKey: customApiKey }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to generate AI explanation");
      }

      setExplanation(data);
    } catch (err: unknown) {
      setExplainError((err as Error).message);
    } finally {
      setExplaining(false);
    }
  };

  const filteredPRs = pullRequests.filter((pr) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      pr.title.toLowerCase().includes(q) ||
      pr.user.login.toLowerCase().includes(q) ||
      String(pr.number).includes(q)
    );
  });

  return (
    <div className="flex h-[calc(100vh-56px)] overflow-hidden bg-[var(--bg-base)]">
      {/* Left/Main Column: Pull Requests List */}
      <div className="flex-1 flex flex-col min-w-0 border-r border-white/[0.08] overflow-hidden">
        {/* Header Banner */}
        <div className="p-5 border-b border-white/[0.08] bg-[#070c18]/80 backdrop-blur-sm space-y-4 flex-shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-[#00b4d8] uppercase tracking-wider mb-1">
                <GitPullRequest className="w-4 h-4" />
                <span>Pull Requests Explorer</span>
              </div>
              <h1 className="text-xl font-bold text-white tracking-tight">
                {owner}/{repo}
              </h1>
            </div>

            <button
              onClick={fetchPullRequests}
              disabled={loading}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0b1325] border border-white/[0.08] hover:border-cyan-500/40 text-xs text-slate-300 hover:text-white transition-all self-start sm:self-auto cursor-pointer"
              title="Refresh pull requests"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#00b4d8]" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>

          {/* Filter Tabs & Search Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "open", label: "Open" },
                { id: "merged", label: "Merged" },
                { id: "closed", label: "Closed" },
                { id: "learn_from_merged", label: "🎓 Learn from Merged" },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setTab(t.id as typeof tab);
                    setSelectedPRSummary(null);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-all ${
                    tab === t.id
                      ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 shadow-[0_0_12px_rgba(0,180,216,0.15)]"
                      : "bg-[#0b1325] text-slate-400 border border-white/[0.06] hover:text-white hover:bg-white/[0.04]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="relative min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by title, #, or author..."
                className="w-full bg-[#0b1325] border border-white/[0.08] rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>
        </div>

        {/* Rate Limit Alert */}
        {rateLimitError && (
          <div className="m-4 p-4 rounded-2xl bg-amber-950/40 border border-amber-600/40 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <div className="font-semibold text-amber-200">GitHub API Rate Limit Exceeded</div>
              <p className="text-amber-300/80">
                Unauthenticated requests are limited to 60 req/hr. Add your personal GitHub token in{" "}
                <Link href="/app/settings" className="underline text-amber-300 hover:text-white">
                  Settings
                </Link>{" "}
                to unlock 5,000 req/hr.
              </p>
            </div>
          </div>
        )}

        {/* Error Alert */}
        {errorMsg && (
          <div className="m-4 p-3 rounded-xl bg-red-950/40 border border-red-800/40 text-xs text-red-300">
            {errorMsg}
          </div>
        )}

        {/* PR List Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {loading ? (
            <div className="flex flex-col items-center justify-center h-64 text-slate-500 space-y-3">
              <RefreshCw className="w-6 h-6 animate-spin text-[#00b4d8]" />
              <span className="text-xs font-mono">Fetching pull requests from GitHub...</span>
            </div>
          ) : filteredPRs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-slate-500 space-y-2 text-center">
              <GitPullRequest className="w-8 h-8 text-slate-600" />
              <div className="text-sm font-medium text-slate-400">No pull requests found</div>
              <p className="text-xs text-slate-500 max-w-sm">
                {tab === "learn_from_merged"
                  ? "No merged PRs with <= 5 files and linked issue signals were found on recent pages."
                  : `There are currently no ${tab} pull requests in ${owner}/${repo}.`}
              </p>
            </div>
          ) : (
            filteredPRs.map((pr) => {
              const isSelected = selectedPRSummary?.id === pr.id;

              return (
                <div
                  key={pr.id}
                  onClick={() => handleSelectPR(pr)}
                  className={`p-4 rounded-2xl border transition-all cursor-pointer group ${
                    isSelected
                      ? "bg-[#0e1d38] border-cyan-500/50 shadow-[0_0_20px_rgba(0,180,216,0.15)]"
                      : "bg-[#0b1325]/80 border-white/[0.06] hover:border-cyan-500/30 hover:bg-[#0f1b33]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {/* State Icon */}
                      <div className="mt-0.5 flex-shrink-0">
                        {pr.state === "merged" ? (
                          <div className="w-6 h-6 rounded-lg bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </div>
                        ) : pr.state === "open" ? (
                          <div className="w-6 h-6 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                            <GitPullRequest className="w-3.5 h-3.5" />
                          </div>
                        ) : (
                          <div className="w-6 h-6 rounded-lg bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                            <XCircle className="w-3.5 h-3.5" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono text-cyan-400 font-semibold">#{pr.number}</span>
                          <h3 className="text-sm font-semibold text-white group-hover:text-cyan-200 transition-colors line-clamp-1">
                            {pr.title}
                          </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                          <span className="flex items-center gap-1.5 text-slate-300">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={pr.user.avatarUrl}
                              alt={pr.user.login}
                              className="w-4 h-4 rounded-full border border-white/[0.1]"
                            />
                            <span>{pr.user.login}</span>
                          </span>
                          <span>•</span>
                          <span className="text-slate-400 text-[11px]">
                            {pr.baseBranch} ← {pr.branch}
                          </span>
                          <span>•</span>
                          <span className="text-[11px] text-slate-500">
                            {new Date(pr.updatedAt).toLocaleDateString()}
                          </span>
                        </div>

                        {/* Labels & Badges */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {pr.isAwaitingReview && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                              <Users className="w-3 h-3" />
                              <span>Review requested</span>
                            </span>
                          )}

                          {pr.isLearnFromMerged && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                              <GraduationCap className="w-3 h-3" />
                              <span>Good for beginners</span>
                            </span>
                          )}

                          {pr.labels.slice(0, 3).map((l, i) => (
                            <span
                              key={i}
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.04] text-slate-400 border border-white/[0.08]"
                            >
                              {l.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span
                        className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border uppercase ${
                          pr.state === "merged"
                            ? "bg-purple-500/15 text-purple-300 border-purple-500/30"
                            : pr.state === "open"
                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                            : "bg-red-500/15 text-red-300 border-red-500/30"
                        }`}
                      >
                        {pr.state}
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-slate-300 transition-colors" />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right Column: Pull Request Detail & AI Explainer */}
      {selectedPRSummary ? (
        <div className="w-full md:w-[480px] lg:w-[560px] flex-shrink-0 flex flex-col bg-[#070c18] overflow-y-auto animate-in fade-in duration-200">
          {/* Detail Header */}
          <div className="p-5 border-b border-white/[0.08] bg-[#0a1122] sticky top-0 z-10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <GitPullRequest className="w-4 h-4 text-[#00b4d8]" />
              <span className="text-xs font-mono font-bold text-white uppercase tracking-wider">
                PR #{selectedPRSummary.number} Details
              </span>
            </div>
            <button
              onClick={() => setSelectedPRSummary(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.05] transition-colors"
              title="Close panel"
            >
              ✕
            </button>
          </div>

          <div className="p-6 space-y-6">
            {/* Title & Metadata */}
            <div className="space-y-2">
              <h2 className="text-base font-bold text-white leading-snug">
                {selectedPRSummary.title}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                <span className="text-slate-200 font-medium">@{selectedPRSummary.user.login}</span>
                <span>•</span>
                <span className="flex items-center gap-1 text-cyan-300">
                  <GitBranch className="w-3 h-3" />
                  {selectedPRSummary.baseBranch} ← {selectedPRSummary.branch}
                </span>
              </div>
            </div>

            {/* AI Explanation Trigger Button */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-[#0c1a36] to-[#081226] border border-cyan-500/30 shadow-lg space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300 uppercase tracking-wider font-mono">
                  <Sparkles className="w-4 h-4 text-[#00b4d8]" />
                  <span>AI PR Intelligence</span>
                </div>
                {explanation && (
                  <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-800/40">
                    Ready
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">
                Generate a structured summary of changes, architectural impact, and lessons for contributors based on the actual git diff.
              </p>

              <button
                onClick={() => handleExplainPR(selectedPRSummary.number)}
                disabled={explaining}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gradient-to-r from-[#00b4d8] to-[#0077b6] hover:from-[#48cae4] hover:to-[#0096c7] text-xs font-semibold text-white shadow-md shadow-cyan-500/25 transition-all disabled:opacity-50 cursor-pointer"
              >
                {explaining ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Analyzing git diff & architecture...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Explain this Pull Request</span>
                  </>
                )}
              </button>

              {explainError && (
                <div className="text-xs text-red-300 bg-red-950/40 p-2.5 rounded-lg border border-red-800/40">
                  {explainError}
                </div>
              )}
            </div>

            {/* AI Explanation Results */}
            {explanation && (
              <div className="space-y-4 animate-in fade-in duration-200">
                {/* Summary */}
                <div className="p-4 rounded-xl bg-[#0b1325] border border-white/[0.08] space-y-2">
                  <h4 className="text-xs font-mono font-semibold text-cyan-300 uppercase tracking-wider">
                    📖 Summary of Changes
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed font-sans">
                    {explanation.summary}
                  </p>
                </div>

                {/* Key Changes */}
                <div className="p-4 rounded-xl bg-[#0b1325] border border-white/[0.08] space-y-2">
                  <h4 className="text-xs font-mono font-semibold text-white uppercase tracking-wider">
                    🛠️ Core Technical Changes
                  </h4>
                  <ul className="text-xs text-slate-300 space-y-1.5 list-disc pl-4 font-sans leading-relaxed">
                    {explanation.keyChanges.map((kc, i) => (
                      <li key={i}>{kc}</li>
                    ))}
                  </ul>
                </div>

                {/* Architectural Impact */}
                <div className="p-4 rounded-xl bg-[#0b1325] border border-white/[0.08] space-y-2">
                  <h4 className="text-xs font-mono font-semibold text-amber-300 uppercase tracking-wider">
                    🏗️ Architectural Impact
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed font-sans">
                    {explanation.architecturalImpact}
                  </p>
                </div>

                {/* Lessons for Beginners */}
                <div className="p-4 rounded-xl bg-purple-950/30 border border-purple-500/30 space-y-2">
                  <h4 className="text-xs font-mono font-semibold text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                    <GraduationCap className="w-4 h-4 text-purple-400" />
                    <span>Lessons for Open Source Contributors</span>
                  </h4>
                  <ul className="text-xs text-purple-200/90 space-y-1.5 list-disc pl-4 font-sans leading-relaxed">
                    {explanation.lessonsForBeginners.map((lb, i) => (
                      <li key={i}>{lb}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* Changed Files Breakdown */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-mono font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <FileCode className="w-3.5 h-3.5 text-[#00b4d8]" />
                  <span>Changed Files ({selectedDetail?.changedFilesCount || "..."})</span>
                </h3>
                {selectedDetail && (
                  <div className="text-[11px] font-mono">
                    <span className="text-emerald-400">+{selectedDetail.additions}</span>{" "}
                    <span className="text-red-400">-{selectedDetail.deletions}</span>
                  </div>
                )}
              </div>

              {loadingDetail ? (
                <div className="p-6 text-center text-xs text-slate-500 font-mono flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#00b4d8]" />
                  <span>Loading changed files diff...</span>
                </div>
              ) : selectedDetail?.files && selectedDetail.files.length > 0 ? (
                <div className="space-y-2">
                  {selectedDetail.files.map((file: PullRequestFile, i: number) => (
                    <div
                      key={i}
                      className="p-3 rounded-xl bg-[#0b1325] border border-white/[0.06] space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-slate-200 truncate max-w-[320px] font-medium" title={file.filename}>
                          {file.filename}
                        </span>
                        <div className="flex items-center gap-2 flex-shrink-0 text-[10px]">
                          <span className="text-emerald-400">+{file.additions}</span>
                          <span className="text-red-400">-{file.deletions}</span>
                        </div>
                      </div>

                      {/* Diff patch snippet preview if available */}
                      {file.patch && (
                        <div className="p-2.5 rounded-lg bg-black/50 border border-white/[0.04] overflow-x-auto">
                          <pre className="text-[10px] font-mono text-slate-400 whitespace-pre leading-tight">
                            {file.patch.slice(0, 500)}
                            {file.patch.length > 500 ? "\n..." : ""}
                          </pre>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500 font-mono p-4 text-center">
                  No changed files loaded.
                </div>
              )}
            </div>

            {/* External Links */}
            <div className="pt-2 flex items-center gap-3">
              <Link
                href={`https://github.com/${owner}/${repo}/pull/${selectedPRSummary.number}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#0b1325] border border-white/[0.08] hover:border-cyan-500/40 text-xs font-semibold text-white transition-all shadow-sm"
              >
                <span>View on GitHub</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>

              <Link
                href="/app/chat"
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gradient-to-r from-[#00b4d8] to-[#0077b6] hover:from-[#48cae4] hover:to-[#0096c7] text-xs font-semibold text-white transition-all shadow-md shadow-cyan-500/20"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Chat About Repo</span>
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="hidden lg:flex w-80 xl:w-96 items-center justify-center p-8 text-center bg-[#070c18]">
          <div className="space-y-3 max-w-xs">
            <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-cyan-500/10 border border-cyan-500/25 text-[#00b4d8]">
              <GitPullRequest className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-white">Select a Pull Request</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Click any pull request from the list to view its changed files, diffs, and generate an AI technical breakdown.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
