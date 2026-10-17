"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import { FolderGit2, ExternalLink, GitBranch, Search, X, Loader2, Sparkles } from "lucide-react";

const emptySubscribe = () => () => {};

const SUGGESTED_REPOS = [
  "facebook/react",
  "colinhacks/zod",
  "expressjs/express",
  "tailwindlabs/tailwindcss",
  "shadcn-ui/ui",
];

export function AppTopBar() {
  const { owner, repo, defaultBranch, setActiveRepo } = useActiveRepo();
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const [customInput, setCustomInput] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  // Close modal on Escape key press
  useEffect(() => {
    if (!showSwitchModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowSwitchModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showSwitchModal]);

  const handleResolveAndSwitch = async (targetRepo: string) => {
    const inputToUse = targetRepo.trim();
    if (!inputToUse) return;

    setLoading(true);
    setErrorMsg("");

    try {
      const res = await fetch(`/api/repos/resolve?input=${encodeURIComponent(inputToUse)}`);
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleResolveAndSwitch(customInput);
  };

  return (
    <>
      <header className="flex items-center justify-between px-4 sm:px-6 h-14 flex-shrink-0 bg-[#070c18]/90 backdrop-blur-md border-b border-white/[0.08] relative z-20">
        {/* Left: repo selector + links */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setCustomInput("");
              setErrorMsg("");
              setShowSwitchModal(true);
            }}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0b1325] border border-white/[0.08] hover:border-cyan-500/40 hover:bg-[#0f1b33] text-sm transition-all text-left group shadow-sm cursor-pointer"
            title="Change active repository"
          >
            <FolderGit2 className="w-4 h-4 text-[#00b4d8] flex-shrink-0" />
            <span className="text-slate-400 group-hover:text-slate-200 font-medium truncate max-w-[110px] sm:max-w-none">
              {owner}
            </span>
            <span className="text-slate-600">/</span>
            <span className="text-white font-semibold truncate max-w-[130px] sm:max-w-none">
              {repo}
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-mono ml-0.5 flex-shrink-0">
              Change ▾
            </span>
          </button>

          <Link
            href={`https://github.com/${owner}/${repo}`}
            target="_blank"
            rel="noopener noreferrer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.05] transition-colors"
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

        {/* Right side: GitHub link */}
        <div className="flex items-center gap-3 flex-shrink-0">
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
      </header>

      {/* Switch Repo Modal - Portalled directly to document.body to avoid header backdrop-blur containing block */}
      {mounted &&
        showSwitchModal &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowSwitchModal(false);
              }
            }}
          >
            <div
              className="bg-[#0a1122] border border-white/[0.12] rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-5 text-left"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-[#00b4d8]">
                    <FolderGit2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-white">Switch Repository</h3>
                    <p className="text-xs text-slate-400">
                      Explore architecture, code, and live issues for any public repo.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSwitchModal(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.05] transition-colors"
                  title="Close modal (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Repository Identifier or URL
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={customInput}
                      onChange={(e) => setCustomInput(e.target.value)}
                      placeholder="e.g. facebook/react or https://github.com/owner/repo"
                      className="w-full bg-[#070c18] border border-white/[0.1] rounded-xl pl-10 pr-9 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/50 font-mono transition-all"
                      autoFocus
                    />
                    {customInput && (
                      <button
                        type="button"
                        onClick={() => setCustomInput("")}
                        className="absolute right-3 top-3 text-slate-500 hover:text-slate-300"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Popular Repository Quick Picks */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                    <Sparkles className="w-3 h-3 text-cyan-400" />
                    <span>Or quick-pick a popular repository:</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SUGGESTED_REPOS.map((slug) => (
                      <button
                        key={slug}
                        type="button"
                        onClick={() => {
                          setCustomInput(slug);
                          handleResolveAndSwitch(slug);
                        }}
                        disabled={loading}
                        className="text-xs px-2.5 py-1 rounded-lg bg-[#0d162a] border border-white/[0.08] hover:border-cyan-500/40 hover:text-cyan-200 text-slate-300 font-mono transition-all disabled:opacity-50"
                      >
                        {slug}
                      </button>
                    ))}
                  </div>
                </div>

                {errorMsg && (
                  <div className="text-xs text-red-300 bg-red-950/40 border border-red-800/40 rounded-xl p-3">
                    {errorMsg}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setShowSwitchModal(false)}
                    className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-white/[0.04] transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading || !customInput.trim()}
                    className="flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#00b4d8] to-[#0077b6] hover:from-[#48cae4] hover:to-[#0096c7] text-white disabled:opacity-50 transition-all shadow-md shadow-cyan-500/20 cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Resolving...</span>
                      </>
                    ) : (
                      <span>Open Repository</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
