"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActiveRepo } from "@/lib/repo-context";
import {
  FolderGit2,
  ArrowRight,
  MessageSquare,
  CircleAlert,
  FileText,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";

const POPULAR_SUGGESTIONS = [
  "facebook/react",
  "colinhacks/zod",
  "expressjs/express",
  "tailwindlabs/tailwindcss",
];

export default function AppHomePage() {
  const router = useRouter();
  const { setActiveRepo } = useActiveRepo();
  const [repoInput, setRepoInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleOpen = async (inputStr: string) => {
    if (!inputStr.trim()) return;
    setLoading(true);
    setErrorMsg("");

    try {
      const res = await fetch(`/api/repos/resolve?input=${encodeURIComponent(inputStr.trim())}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to resolve repository");
      }
      setActiveRepo(data.owner, data.repo, data.metadata?.defaultBranch || "main");
      router.push("/app/chat");
    } catch (err: unknown) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-12 flex flex-col items-center justify-center min-h-[80vh] text-center space-y-10">
      {/* Hero Header */}
      <div className="space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono tracking-wider text-[var(--primary)] bg-[var(--primary)]/10 border border-[var(--primary)]/20 uppercase">
          Code Intelligence for Builders
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
          Understand any repository. <span className="text-[var(--accent-text)]">Find meaningful contributions.</span>
        </h1>
        <p className="text-sm text-[var(--text-muted)] max-w-lg mx-auto leading-relaxed">
          Chat with any public GitHub codebase with verifiable citations, inspect real issues with AI explanations, and follow guided contribution plans.
        </p>
      </div>

      {/* Large Input Box */}
      <div className="w-full max-w-xl space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleOpen(repoInput);
          }}
          className="flex items-center gap-2 p-2 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] focus-within:border-[var(--primary)] shadow-xl transition-all"
        >
          <FolderGit2 className="w-5 h-5 ml-2.5 text-[var(--text-muted)] flex-shrink-0" />
          <input
            type="text"
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            placeholder="github.com/owner/repo or owner/repo"
            className="flex-1 bg-transparent border-none outline-none text-xs sm:text-sm text-white placeholder-[var(--text-subtle)] font-mono py-2"
          />
          <button
            type="submit"
            disabled={!repoInput.trim() || loading}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-xs font-semibold disabled:opacity-50 transition-all shadow-md flex-shrink-0"
          >
            {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
            <span>Open</span>
          </button>
        </form>

        {errorMsg && (
          <div className="text-xs text-red-400 bg-red-950/40 border border-red-800/40 rounded-xl p-2.5 flex items-center justify-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Quick Suggestion Chips */}
        <div className="flex items-center justify-center gap-2 flex-wrap text-xs text-[var(--text-muted)] pt-1">
          <span>Popular:</span>
          {POPULAR_SUGGESTIONS.map((sug) => (
            <button
              key={sug}
              onClick={() => handleOpen(sug)}
              disabled={loading}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--primary)] text-cyan-300 font-mono text-xs transition-colors"
            >
              {sug}
            </button>
          ))}
        </div>
      </div>

      {/* Core Feature Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full pt-4">
        <Link
          href="/app/chat"
          className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--primary)] text-left space-y-2.5 group transition-all"
        >
          <div className="w-9 h-9 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/20 flex items-center justify-center text-[var(--primary)] group-hover:scale-105 transition-transform">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div className="text-sm font-semibold text-white">F1 — Chat with Repo</div>
          <div className="text-xs text-[var(--text-muted)] leading-relaxed">
            Answer questions about architecture, algorithms, and logic with strictly verified code citations.
          </div>
        </Link>

        <Link
          href="/app/issues"
          className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--primary)] text-left space-y-2.5 group transition-all"
        >
          <div className="w-9 h-9 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/20 flex items-center justify-center text-[var(--primary)] group-hover:scale-105 transition-transform">
            <CircleAlert className="w-4 h-4" />
          </div>
          <div className="text-sm font-semibold text-white">F2 — Explore Issues</div>
          <div className="text-xs text-[var(--text-muted)] leading-relaxed">
            Filter real GitHub issues (PRs excluded), detect claim signals, and view beginner-friendly AI explanations.
          </div>
        </Link>

        <Link
          href="/app/playbook"
          className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--primary)] text-left space-y-2.5 group transition-all"
        >
          <div className="w-9 h-9 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/20 flex items-center justify-center text-[var(--primary)] group-hover:scale-105 transition-transform">
            <FileText className="w-4 h-4" />
          </div>
          <div className="text-sm font-semibold text-white">F3 — Contribution Guide</div>
          <div className="text-xs text-[var(--text-muted)] leading-relaxed">
            Per-repo Playbooks with verbatim verified commands and step-by-step contribution plans.
          </div>
        </Link>
      </div>
    </div>
  );
}
