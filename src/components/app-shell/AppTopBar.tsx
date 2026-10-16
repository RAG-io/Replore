"use client";

import { useState } from "react";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import { FolderGit2, ExternalLink, GitBranch, Search } from "lucide-react";

export function AppTopBar() {
  const { owner, repo, defaultBranch, setActiveRepo } = useActiveRepo();
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const [customInput, setCustomInput] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customInput.trim()) return;

    setLoading(true);
    setErrorMsg("");

    try {
      const res = await fetch(`/api/repos/resolve?input=${encodeURIComponent(customInput.trim())}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to resolve repository");
      }
      setActiveRepo(data.owner, data.repo, data.metadata?.defaultBranch || "main");
      setShowSwitchModal(false);
      setCustomInput("");
    } catch (err: unknown) {
      setErrorMsg((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <header className="flex items-center justify-between px-5 h-14 flex-shrink-0 bg-[#070c18]/90 backdrop-blur-md border-b border-white/[0.08] relative z-20">
      {/* Left: repo info + switch button */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => setShowSwitchModal(true)}
          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0b1325] border border-white/[0.08] hover:border-cyan-500/40 text-sm transition-all text-left group shadow-sm"
        >
          <FolderGit2 className="w-4 h-4 text-[#00b4d8]" />
          <span className="text-slate-400 group-hover:text-slate-200 font-medium">{owner}</span>
          <span className="text-slate-600">/</span>
          <span className="text-white font-semibold">{repo}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-mono ml-1">
            Change ▾
          </span>
        </button>

        <Link
          href={`https://github.com/${owner}/${repo}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-slate-400 hover:text-white transition-colors"
          title="Open repository on GitHub"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>

        {/* Branch pill */}
        <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono text-slate-300 bg-[#080d1c] border border-white/[0.08]">
          <GitBranch className="w-3 h-3 text-[#00b4d8]" />
          <span>{defaultBranch}</span>
        </div>
      </div>

      {/* Right side: GitHub button */}
      <div className="flex items-center gap-3">
        <Link
          href={`https://github.com/${owner}/${repo}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-slate-200 bg-[#0b1325] border border-white/[0.08] hover:border-cyan-500/40 hover:text-white transition-all shadow-sm"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
          </svg>
          <span className="hidden sm:inline">GitHub</span>
        </Link>
      </div>

      {/* Switch Repo Modal */}
      {showSwitchModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0a1122] border border-white/[0.1] rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Open Any Public Repository</h3>
              <button
                onClick={() => setShowSwitchModal(false)}
                className="text-slate-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Enter any public GitHub repository name (e.g. <code className="text-cyan-400">expressjs/express</code>, <code className="text-cyan-400">colinhacks/zod</code>) or full GitHub URL.
            </p>

            <form onSubmit={handleSwitch} className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="e.g. colinhacks/zod"
                  className="w-full bg-[#070c18] border border-white/[0.08] rounded-xl pl-9 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  autoFocus
                />
              </div>

              {errorMsg && (
                <div className="text-xs text-red-400 bg-red-950/40 border border-red-800/40 rounded-lg p-2.5">
                  {errorMsg}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSwitchModal(false)}
                  className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || !customInput.trim()}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#00b4d8] to-[#0077b6] hover:from-[#48cae4] hover:to-[#0096c7] text-white disabled:opacity-50 shadow-md shadow-cyan-500/20"
                >
                  {loading ? "Resolving..." : "Open Repository"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
}
