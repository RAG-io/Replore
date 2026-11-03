"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseRepoInput } from "@/core/github/validate";
import { repoPath } from "@/lib/repo-params";
import { getRecents, clearRecents, RecentRepo, RECENTS_UPDATED_EVENT } from "@/lib/recents";
import {
  FolderGit2,
  ArrowRight,
  Search,
  RotateCw,
  Clock,
  Trash2,
} from "lucide-react";

const POPULAR_REPOS = [
  "facebook/react",
  "colinhacks/zod",
  "tailwindlabs/tailwindcss",
  "vercel/next.js",
  "expressjs/express",
];

export default function DirectoryHubPage() {
  const router = useRouter();
  const [repoInput, setRepoInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [recents, setRecents] = useState<RecentRepo[]>([]);

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (!ignore) {
        setRecents(getRecents());
      }
    });
    const handleUpdate = () => {
      setRecents(getRecents());
    };
    window.addEventListener(RECENTS_UPDATED_EVENT, handleUpdate);
    return () => {
      ignore = true;
      window.removeEventListener(RECENTS_UPDATED_EVENT, handleUpdate);
    };
  }, []);

  const handleOpen = (inputStr: string) => {
    const raw = inputStr.trim();
    if (!raw) return;

    setErrorMsg("");
    const parsed = parseRepoInput(raw);
    if (!parsed) {
      setErrorMsg("Please enter a valid owner/repo (e.g. facebook/react) or GitHub URL.");
      return;
    }

    setLoading(true);
    router.push(repoPath(parsed.owner, parsed.repo));
  };

  return (
    <div className="max-w-[1120px] mx-auto px-6 py-16 flex flex-col items-center justify-center min-h-[calc(100vh-64px)] text-center space-y-12">
      {/* Hero Header */}
      <div className="space-y-4 max-w-2xl mx-auto">
        <div>
          <span className="eyebrow-pill text-xs">Repository Directory</span>
        </div>
        <h1 className="font-display text-[clamp(32px,5vw,56px)] text-[var(--text)] tracking-tight leading-[1.05]">
          Explore any repository.
        </h1>
        <p className="text-sm md:text-base text-[var(--text-muted)] leading-relaxed">
          Enter any public GitHub repository to index structure, inspect files, and chat with citations checked against the source lines read.
        </p>
      </div>

      {/* Input Box */}
      <div className="w-full max-w-xl mx-auto space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleOpen(repoInput);
          }}
          className="relative flex items-center p-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-input)] border border-[var(--border)] focus-within:border-[var(--primary)] transition-colors shadow-lg"
        >
          <Search className="w-5 h-5 ml-3.5 mr-2 text-[var(--text-subtle)] shrink-0" />
          <input
            type="text"
            value={repoInput}
            onChange={(e) => {
              setRepoInput(e.target.value);
              if (errorMsg) setErrorMsg("");
            }}
            placeholder="e.g. facebook/react or github.com/..."
            className="w-full bg-transparent text-sm text-[var(--text)] placeholder-[var(--text-subtle)] outline-none py-2 pr-2"
            autoFocus
          />
          <button
            type="submit"
            disabled={!repoInput.trim() || loading}
            className="btn-cta text-xs py-2.5 px-6 shrink-0 disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <RotateCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <>
                <span>Explore</span>
                <ArrowRight className="w-3.5 h-3.5 ml-1 inline" />
              </>
            )}
          </button>
        </form>

        {errorMsg && (
          <p className="text-xs text-[var(--danger)] text-left pl-4">
            {errorMsg}
          </p>
        )}

        <p className="text-[11px] text-[var(--text-subtle)] font-mono">
          Opening a new repository uses 1 of your 3 daily quota slots.
        </p>
      </div>

      {/* Example Chips */}
      <div className="flex flex-wrap items-center justify-center gap-2 max-w-2xl">
        <span className="text-xs text-[var(--text-subtle)] font-mono mr-1">Popular:</span>
        {POPULAR_REPOS.map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => handleOpen(sample)}
            className="text-xs font-mono py-1 px-3 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            {sample}
          </button>
        ))}
      </div>

      {/* Recently Viewed Repositories */}
      {recents.length > 0 && (
        <div className="w-full max-w-2xl text-left border-t border-[var(--border)] pt-8 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
              <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>Recently Viewed</span>
            </div>
            <button
              type="button"
              onClick={() => {
                clearRecents();
                setRecents([]);
              }}
              className="text-xs text-[var(--text-subtle)] hover:text-[var(--danger)] flex items-center gap-1 transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear recents</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {recents.map((item) => (
              <Link
                key={`${item.owner}/${item.repo}`}
                href={repoPath(item.owner, item.repo)}
                className="p-3.5 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors flex items-center justify-between no-underline group"
              >
                <div className="flex items-center gap-2.5 truncate">
                  <FolderGit2 className="w-4 h-4 text-[var(--primary)] shrink-0" />
                  <span className="font-mono text-xs text-[var(--text)] truncate">
                    <span className="text-[var(--text-subtle)]">{item.owner}/</span>
                    <span className="font-semibold">{item.repo}</span>
                  </span>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-[var(--text-subtle)] group-hover:text-[var(--text)] group-hover:translate-x-0.5 transition-all shrink-0 ml-2" />
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
