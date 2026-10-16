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
      <div className="space-y-4">
        <div>
          <span className="section-eyebrow">Code Intelligence for Builders</span>
        </div>
        <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-tight">
          Understand any repository.{" "}
          <span className="text-gradient-hero block sm:inline">Find meaningful contributions.</span>
        </h1>
        <p className="text-sm sm:text-base text-slate-400 max-w-xl mx-auto leading-relaxed">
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
          className="flex items-center gap-2 p-2 rounded-2xl bg-[#0b1325]/90 border border-white/[0.08] focus-within:border-cyan-400 focus-within:shadow-[0_0_25px_rgba(0,180,216,0.18)] shadow-xl transition-all"
        >
          <FolderGit2 className="w-5 h-5 ml-2.5 text-slate-400 flex-shrink-0" />
          <input
            type="text"
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            placeholder="github.com/owner/repo or owner/repo"
            className="flex-1 bg-transparent border-none outline-none text-xs sm:text-sm text-white placeholder-slate-500 font-mono py-2"
          />
          <button
            type="submit"
            disabled={!repoInput.trim() || loading}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#00b4d8] to-[#0077b6] hover:from-[#48cae4] hover:to-[#0096c7] text-white text-xs font-semibold disabled:opacity-50 transition-all shadow-[0_0_15px_rgba(0,180,216,0.25)] flex-shrink-0"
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
        <div className="flex items-center justify-center gap-2 flex-wrap text-xs text-slate-400 pt-1">
          <span className="font-medium text-slate-400">Popular:</span>
          {POPULAR_SUGGESTIONS.map((sug) => (
            <button
              key={sug}
              onClick={() => handleOpen(sug)}
              disabled={loading}
              className="px-3 py-1 rounded-full bg-[#0d1629] border border-white/[0.08] hover:border-cyan-400 hover:bg-[#12203c] text-cyan-300 font-mono text-xs transition-all shadow-sm cursor-pointer"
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
          className="p-6 rounded-2xl bg-[#0b1325]/80 border border-white/[0.08] hover:border-cyan-500/40 hover:bg-[#0f1b33] hover:shadow-[0_0_25px_rgba(0,180,216,0.12)] text-left space-y-3 group transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-[#00b4d8] group-hover:scale-105 group-hover:shadow-[0_0_15px_rgba(0,180,216,0.25)] transition-all">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div className="text-sm font-semibold text-white group-hover:text-cyan-200 transition-colors">F1 — Chat with Repo</div>
          <div className="text-xs text-slate-400 leading-relaxed">
            Answer questions about architecture, algorithms, and logic with strictly verified code citations.
          </div>
        </Link>

        <Link
          href="/app/issues"
          className="p-6 rounded-2xl bg-[#0b1325]/80 border border-white/[0.08] hover:border-cyan-500/40 hover:bg-[#0f1b33] hover:shadow-[0_0_25px_rgba(0,180,216,0.12)] text-left space-y-3 group transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-[#00b4d8] group-hover:scale-105 group-hover:shadow-[0_0_15px_rgba(0,180,216,0.25)] transition-all">
            <CircleAlert className="w-4 h-4" />
          </div>
          <div className="text-sm font-semibold text-white group-hover:text-cyan-200 transition-colors">F2 — Explore Issues</div>
          <div className="text-xs text-slate-400 leading-relaxed">
            Filter real GitHub issues (PRs excluded), detect claim signals, and view beginner-friendly AI explanations.
          </div>
        </Link>

        <Link
          href="/app/playbook"
          className="p-6 rounded-2xl bg-[#0b1325]/80 border border-white/[0.08] hover:border-cyan-500/40 hover:bg-[#0f1b33] hover:shadow-[0_0_25px_rgba(0,180,216,0.12)] text-left space-y-3 group transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-[#00b4d8] group-hover:scale-105 group-hover:shadow-[0_0_15px_rgba(0,180,216,0.25)] transition-all">
            <FileText className="w-4 h-4" />
          </div>
          <div className="text-sm font-semibold text-white group-hover:text-cyan-200 transition-colors">F3 — Contribution Guide</div>
          <div className="text-xs text-slate-400 leading-relaxed">
            Per-repo Playbooks with verbatim verified commands and step-by-step contribution plans.
          </div>
        </Link>
      </div>
    </div>
  );
}
