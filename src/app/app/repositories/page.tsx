"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useActiveRepo } from "@/lib/repo-context";
import {
  FolderGit2,
  Search,
  Star,
  GitFork,
  ArrowRight,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";

interface RepoItem {
  owner: string;
  name: string;
  description: string;
  language: string;
  stars: string;
  forks: string;
  defaultBranch: string;
}

const POPULAR_REPOS: RepoItem[] = [
  {
    owner: "facebook",
    name: "react",
    description: "The library for web and native user interfaces.",
    language: "JavaScript / Flow",
    stars: "229k",
    forks: "45.7k",
    defaultBranch: "main",
  },
  {
    owner: "colinhacks",
    name: "zod",
    description: "TypeScript-first schema validation with static type inference.",
    language: "TypeScript",
    stars: "34k",
    forks: "1.2k",
    defaultBranch: "master",
  },
  {
    owner: "expressjs",
    name: "express",
    description: "Fast, unopinionated, minimalist web framework for node.",
    language: "JavaScript",
    stars: "65k",
    forks: "14.5k",
    defaultBranch: "master",
  },
  {
    owner: "tailwindlabs",
    name: "tailwindcss",
    description: "A utility-first CSS framework for rapid UI development.",
    language: "TypeScript",
    stars: "83k",
    forks: "4.2k",
    defaultBranch: "main",
  },
];

export default function RepositoriesPage() {
  const router = useRouter();
  const { owner: activeOwner, repo: activeRepo, setActiveRepo } = useActiveRepo();
  const [repoInput, setRepoInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleOpenRepo = async (owner: string, name: string) => {
    setLoading(true);
    setErrorMsg("");

    try {
      const res = await fetch(`/api/repos/resolve?input=${encodeURIComponent(`${owner}/${name}`)}`);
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoInput.trim()) return;

    const clean = repoInput.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\/$/, "");
    const parts = clean.split("/");
    if (parts.length >= 2) {
      handleOpenRepo(parts[0]!, parts[1]!);
    } else {
      setErrorMsg("Please enter owner/repo format (e.g. facebook/react)");
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      {/* Header Banner */}
      <div className="p-6 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] space-y-2">
        <div className="flex items-center gap-2 text-xs font-mono text-[var(--primary)] uppercase tracking-wider">
          <FolderGit2 className="w-4 h-4" />
          <span>Repository Selector</span>
        </div>
        <h1 className="text-2xl font-bold text-white">Open Any Public GitHub Repository</h1>
        <p className="text-xs text-[var(--text-muted)] max-w-xl leading-relaxed">
          Replore indexes public GitHub repositories to provide accurate, grounded code intelligence, real issue explanations, and contribution plans.
        </p>

        {/* Search Input */}
        <form onSubmit={handleSubmit} className="pt-4 flex flex-col sm:flex-row gap-2 max-w-xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-3 text-[var(--text-muted)]" />
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="e.g. colinhacks/zod or https://github.com/expressjs/express"
              className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl pl-9 pr-3 py-2.5 text-xs sm:text-sm text-white placeholder-[var(--text-subtle)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !repoInput.trim()}
            className="px-5 py-2.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-xs font-semibold disabled:opacity-50 transition-all flex items-center justify-center gap-2 shadow-sm"
          >
            {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
            <span>Open & Analyze</span>
          </button>
        </form>

        {errorMsg && (
          <div className="pt-2 text-xs text-red-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Currently Active Repo */}
      <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-3 h-3 rounded-full bg-emerald-400 animate-pulse" />
          <div className="text-xs">
            <span className="text-[var(--text-muted)]">Currently Active: </span>
            <span className="font-mono text-cyan-300 font-semibold">{activeOwner}/{activeRepo}</span>
          </div>
        </div>
        <button
          onClick={() => router.push("/app/chat")}
          className="px-3 py-1.5 rounded-lg bg-[var(--primary)]/10 text-[var(--primary)] hover:bg-[var(--primary)]/20 border border-[var(--primary)]/20 text-xs font-medium transition-colors"
        >
          Go to Chat →
        </button>
      </div>

      {/* Suggested Repositories */}
      <div className="space-y-4">
        <h2 className="text-sm font-mono font-semibold text-[var(--text-muted)] uppercase tracking-wider">
          Suggested Public Repositories
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {POPULAR_REPOS.map((item) => {
            const isCurrent = activeOwner === item.owner && activeRepo === item.name;
            return (
              <div
                key={`${item.owner}/${item.name}`}
                className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--primary)] transition-all space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-white">
                      {item.owner} / <span className="text-cyan-400">{item.name}</span>
                    </span>
                    {isCurrent && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/40 text-emerald-400 border border-emerald-800/40">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{item.description}</p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-xs text-[var(--text-muted)]">
                  <div className="flex items-center gap-3 font-mono text-[11px]">
                    <span className="flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 text-amber-400" />
                      {item.stars}
                    </span>
                    <span className="flex items-center gap-1">
                      <GitFork className="w-3.5 h-3.5 text-blue-400" />
                      {item.forks}
                    </span>
                  </div>

                  <button
                    onClick={() => handleOpenRepo(item.owner, item.name)}
                    disabled={loading}
                    className="px-3 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--primary)] text-xs text-white transition-colors"
                  >
                    Select
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
