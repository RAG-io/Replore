"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface RepoItem {
  owner: string;
  name: string;
  description: string;
  language: string;
  stars: string;
  forks: string;
  defaultBranch: string;
  status: "Ready" | "Indexing" | "Cached";
  indexedFiles: number;
}

const POPULAR_REPOS: RepoItem[] = [
  {
    owner: "facebook",
    name: "react",
    description: "The library for web and native user interfaces.",
    language: "TypeScript",
    stars: "229k",
    forks: "45.7k",
    defaultBranch: "main",
    status: "Ready",
    indexedFiles: 2840,
  },
  {
    owner: "vercel",
    name: "next.js",
    description: "The React Framework for the Web.",
    language: "TypeScript",
    stars: "126k",
    forks: "26.1k",
    defaultBranch: "canary",
    status: "Ready",
    indexedFiles: 3410,
  },
  {
    owner: "microsoft",
    name: "vscode",
    description: "Visual Studio Code editor.",
    language: "TypeScript",
    stars: "164k",
    forks: "34.2k",
    defaultBranch: "main",
    status: "Cached",
    indexedFiles: 5820,
  },
  {
    owner: "tailwindlabs",
    name: "tailwindcss",
    description: "A utility-first CSS framework for rapid UI development.",
    language: "TypeScript",
    stars: "83k",
    forks: "4.2k",
    defaultBranch: "main",
    status: "Ready",
    indexedFiles: 890,
  },
];

export default function RepositoriesPage() {
  const router = useRouter();
  const [repoInput, setRepoInput] = useState("");
  const [repos, setRepos] = useState<RepoItem[]>(POPULAR_REPOS);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const handleAnalyze = () => {
    const input = repoInput.trim();
    if (!input) return;

    // Parse owner/repo or full url
    const clean = input
      .replace(/^https?:\/\/github\.com\//, "")
      .replace(/\/$/, "");
    const parts = clean.split("/");

    if (parts.length >= 2) {
      const owner = parts[0] || "github";
      const name = parts[1] || "repo";

      setIsAnalyzing(true);
      setTimeout(() => {
        setRepos((prev) => [
          {
            owner,
            name,
            description: `Analyzed repository from ${clean}`,
            language: "TypeScript",
            stars: "1.2k",
            forks: "240",
            defaultBranch: "main",
            status: "Ready",
            indexedFiles: 420,
          },
          ...prev,
        ]);
        setIsAnalyzing(false);
        setRepoInput("");
        router.push("/app/chat");
      }, 900);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--color-bg-base)] overflow-y-auto p-6 max-w-7xl mx-auto w-full space-y-8">
      {/* Page Title & Quota */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold m-0" style={{ color: "var(--color-text-primary)" }}>
            Repositories
          </h1>
          <p className="text-xs text-[var(--color-text-secondary)] mt-1">
            Open, analyze, and switch between public GitHub repositories.
          </p>
        </div>

        {/* Daily Repo Quota Indicator */}
        <div
          className="px-3.5 py-2 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] flex items-center gap-3 text-xs"
        >
          <div className="flex flex-col">
            <span className="text-[10px] text-[var(--color-text-tertiary)] uppercase font-semibold">
              Daily Repo Slots
            </span>
            <span className="font-semibold text-[var(--color-text-primary)]">
              1 / 10 Repos Opened
            </span>
          </div>
          <div className="w-16 h-2 rounded-full bg-[var(--color-bg-overlay)] overflow-hidden">
            <div className="w-[10%] h-full bg-[var(--color-brand-primary)]" />
          </div>
        </div>
      </div>

      {/* Input Box to Open ANY Public Repo */}
      <div
        className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-3"
        style={{ boxShadow: "var(--shadow-md)" }}
      >
        <h2 className="text-sm font-semibold m-0 text-[var(--color-text-primary)]">
          Analyze Any Public GitHub Repository
        </h2>
        <div className="flex flex-col sm:flex-row items-stretch gap-3">
          <div className="flex-1 relative">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--color-text-tertiary)]"
            >
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
            <input
              type="text"
              placeholder="github.com/owner/repo or owner/repo"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAnalyze();
              }}
              className="w-full pl-10 pr-3 py-2.5 rounded-xl text-xs bg-[var(--color-bg-input)] border border-[var(--color-border-default)] outline-none text-[var(--color-text-primary)] font-mono placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-brand-primary)]"
            />
          </div>

          <button
            onClick={handleAnalyze}
            disabled={!repoInput.trim() || isAnalyzing}
            className="btn-brand text-xs py-2.5 px-5 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isAnalyzing ? (
              <>
                <span className="w-3 h-3 rounded-full border-2 border-white border-t-transparent animate-spin" />
                <span>Indexing...</span>
              </>
            ) : (
              <>
                <span>Analyze Repository</span>
                <span>→</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Repositories Grid */}
      <div className="space-y-4">
        <h3 className="text-sm font-semibold m-0 text-[var(--color-text-tertiary)] uppercase tracking-wider">
          Active & Popular Repositories
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {repos.map((repo) => (
            <div
              key={`${repo.owner}/${repo.name}`}
              className="p-5 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] hover:border-[var(--color-border-accent)] transition-all space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--color-bg-overlay)] border border-[var(--color-border-default)] flex items-center justify-center text-lg flex-shrink-0">
                    📦
                  </div>
                  <div>
                    <h4 className="text-base font-bold m-0 text-[var(--color-text-primary)]">
                      {repo.owner}/{repo.name}
                    </h4>
                    <p className="text-xs text-[var(--color-text-secondary)] mt-1 line-clamp-2">
                      {repo.description}
                    </p>
                  </div>
                </div>

                <span
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[rgba(0,180,216,0.12)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.3)] flex-shrink-0"
                >
                  {repo.status}
                </span>
              </div>

              {/* Stats Row */}
              <div className="flex items-center gap-4 text-xs text-[var(--color-text-tertiary)] pt-2 border-t border-[var(--color-border-muted)]">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[var(--color-brand-primary)] inline-block" />
                  {repo.language}
                </span>
                <span>⭐ {repo.stars}</span>
                <span>🍴 {repo.forks}</span>
                <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
                  {repo.indexedFiles} files
                </span>
              </div>

              {/* Action Links */}
              <div className="grid grid-cols-3 gap-2 pt-2">
                <Link
                  href="/app/chat"
                  className="btn-brand text-center text-xs py-1.5 px-2 no-underline truncate"
                >
                  Chat
                </Link>
                <Link
                  href="/app/issues"
                  className="btn-outline text-center text-xs py-1.5 px-2 no-underline truncate"
                >
                  Issues
                </Link>
                <Link
                  href="/app/analysis"
                  className="btn-outline text-center text-xs py-1.5 px-2 no-underline truncate"
                >
                  Analysis
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
