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
    <header className="flex items-center justify-between px-5 h-14 flex-shrink-0 bg-[var(--bg-elevated)] border-b border-[var(--border)] relative z-20">
      {/* Left: repo info + switch button */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => setShowSwitchModal(true)}
          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--primary)] text-sm transition-all text-left group"
        >
          <FolderGit2 className="w-4 h-4 text-[var(--primary)]" />
          <span className="text-[var(--text-muted)] group-hover:text-white font-medium">{owner}</span>
          <span className="text-[var(--text-subtle)]">/</span>
          <span className="text-white font-semibold">{repo}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-active)] text-cyan-400 font-mono ml-1">
            Change ▾
          </span>
        </button>

        <Link
          href={`https://github.com/${owner}/${repo}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--text-muted)] hover:text-white transition-colors"
          title="Open repository on GitHub"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>

        {/* Branch pill */}
        <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono text-[var(--text-muted)] bg-[var(--bg-input)] border border-[var(--border)]">
          <GitBranch className="w-3 h-3 text-[var(--primary)]" />
          <span>{defaultBranch}</span>
        </div>
      </div>

      {/* Right side: GitHub button */}
      <div className="flex items-center gap-3">
        <Link
          href={`https://github.com/${owner}/${repo}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-all"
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
          <div className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Open Any Public Repository</h3>
              <button
                onClick={() => setShowSwitchModal(false)}
                className="text-[var(--text-muted)] hover:text-white text-sm"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Enter any public GitHub repository name (e.g. <code className="text-cyan-400">expressjs/express</code>, <code className="text-cyan-400">colinhacks/zod</code>) or full GitHub URL.
            </p>

            <form onSubmit={handleSwitch} className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-3 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="e.g. colinhacks/zod"
                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl pl-9 pr-3 py-2.5 text-sm text-white placeholder-[var(--text-subtle)] focus:outline-none focus:border-[var(--primary)]"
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
                  className="px-4 py-2 rounded-xl text-xs text-[var(--text-muted)] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || !customInput.trim()}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white disabled:opacity-50"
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
