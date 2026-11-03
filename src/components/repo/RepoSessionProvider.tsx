"use client";

import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from "react";
import { addRecent, QUOTA_UPDATED_EVENT } from "@/lib/recents";
import { Clock, X } from "lucide-react";
import Link from "next/link";

export interface RepoSessionState {
  owner: string;
  repo: string;
  status: "idle" | "opening" | "ready" | "failed";
  progressStage?: string;
  commitSha?: string;
  defaultBranch?: string;
  mode: "full" | "light";
  error?: {
    code: string;
    message: string;
    friendlyMessage: string;
    resetAt?: string;
  };
  retry: () => void;
}

const RepoSessionContext = createContext<RepoSessionState | null>(null);

export function useRepoSession(): RepoSessionState {
  const ctx = useContext(RepoSessionContext);
  if (!ctx) {
    throw new Error("useRepoSession must be used within a RepoSessionProvider");
  }
  return ctx;
}

function mapErrorCodeToFriendly(code: string, rawMessage: string): string {
  switch (code) {
    case "QUOTA_REPOS_EXHAUSTED":
      return "You've reached your daily quota of 3 repositories. Replore runs entirely on free-tier infrastructure.";
    case "REPO_NOT_FOUND":
      return "This repository was not found on GitHub. Please check the spelling or verify that the repository is public.";
    case "REPO_PRIVATE_UNSUPPORTED":
      return "Replore supports only public GitHub repositories. Private repositories cannot be opened without login.";
    case "REPO_TOO_LARGE":
      return "This repository exceeds the maximum size limit for free-tier indexing (over 50 MB compressed or 20,000 files).";
    case "GITHUB_BUSY":
    case "GITHUB_RATE_LIMITED":
      return "The shared GitHub API rate limit has been temporarily reached. You can add a personal token in Settings or try again shortly.";
    case "QUOTA_BACKEND_DOWN":
      return "The quota management service is temporarily waking up or unreachable. Please try again in a few moments.";
    case "INVALID_INPUT":
      return "The repository name contains invalid characters or does not exist.";
    default:
      if (rawMessage.includes("rate limit")) {
        return "The shared GitHub API rate limit has been reached. Please try again shortly or configure a personal access token in Settings.";
      }
      return rawMessage || "Unable to open repository. Please try again.";
  }
}

export function RepoSessionProvider({
  owner,
  repo,
  children,
}: {
  owner: string;
  repo: string;
  children: React.ReactNode;
}) {
  const [status, setStatus] = useState<"idle" | "opening" | "ready" | "failed">("opening");
  const [progressStage, setProgressStage] = useState<string>("Resolving repository...");
  const [commitSha, setCommitSha] = useState<string | undefined>();
  const [defaultBranch, setDefaultBranch] = useState<string>("main");
  const [mode, setMode] = useState<"full" | "light">("full");
  const [error, setError] = useState<{ code: string; message: string; friendlyMessage: string; resetAt?: string } | undefined>();
  const [showQuotaModal, setShowQuotaModal] = useState(false);

  const openRepo = useCallback(async () => {
    setStatus("opening");
    setError(undefined);
    setProgressStage("Connecting to GitHub & checking cache...");

    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/open`, {
        method: "POST",
      });

      const data = await res.json();

      if (!res.ok) {
        const code = data.error?.code || (res.status === 429 ? "QUOTA_REPOS_EXHAUSTED" : "OPEN_FAILED");
        const rawMessage = data.error?.message || "Failed to open repository";
        const friendlyMessage = mapErrorCodeToFriendly(code, rawMessage);
        const errObj = {
          code,
          message: rawMessage,
          friendlyMessage,
          resetAt: data.error?.resetAt,
        };
        setError(errObj);
        setStatus("failed");
        if (code === "QUOTA_REPOS_EXHAUSTED") {
          setShowQuotaModal(true);
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent(QUOTA_UPDATED_EVENT));
          }
        }
        return;
      }

      setCommitSha(data.commitSha);
      if (data.defaultBranch) setDefaultBranch(data.defaultBranch);
      if (data.mode) setMode(data.mode);
      setStatus("ready");
      setProgressStage("Ready");

      // Save to recently viewed list
      addRecent(owner, repo);

      // Refresh quota meter immediately after reserving repo slot
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(QUOTA_UPDATED_EVENT, { detail: data.quota })
        );
      }
    } catch (err: unknown) {
      const rawMessage = (err as Error).message || "Network error while opening repository";
      const code = "NETWORK_ERROR";
      setError({
        code,
        message: rawMessage,
        friendlyMessage: mapErrorCodeToFriendly(code, rawMessage),
      });
      setStatus("failed");
    }
  }, [owner, repo]);

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (!ignore) {
        openRepo();
      }
    });
    return () => {
      ignore = true;
    };
  }, [openRepo]);

  const value = useMemo<RepoSessionState>(
    () => ({
      owner,
      repo,
      status,
      progressStage,
      commitSha,
      defaultBranch,
      mode,
      error,
      retry: openRepo,
    }),
    [owner, repo, status, progressStage, commitSha, defaultBranch, mode, error, openRepo]
  );

  // Format local reset time
  const formattedResetTime = useMemo(() => {
    if (!error?.resetAt) {
      // Default to next UTC midnight in local format
      const tomorrow = new Date();
      tomorrow.setUTCHours(24, 0, 0, 0);
      return tomorrow.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    try {
      const d = new Date(error.resetAt);
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "00:00 UTC";
    }
  }, [error]);

  return (
    <RepoSessionContext.Provider value={value}>
      {children}

      {/* Quota Exhausted Modal (§13.6, §3.2) */}
      {showQuotaModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="quota-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in"
        >
          <div className="relative w-full max-w-md p-6 bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-[var(--radius-card)] shadow-2xl text-[var(--text)]">
            <button
              type="button"
              onClick={() => setShowQuotaModal(false)}
              className="absolute top-4 right-4 p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded-full hover:bg-[var(--bg-hover)] transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="w-12 h-12 mb-4 rounded-full bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <Clock className="w-6 h-6" />
            </div>

            <h3 id="quota-modal-title" className="text-lg font-bold tracking-tight mb-2">
              Daily Repository Limit Reached
            </h3>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed mb-4">
              You have opened your daily allowance of <strong>3 distinct repositories</strong> today. Replore runs 100% on free-tier infrastructure.
            </p>

            <div className="p-3 mb-5 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] flex items-center justify-between text-xs">
              <span className="text-[var(--text-muted)]">Quota resets today at:</span>
              <span className="font-mono font-semibold text-[var(--text)]">{formattedResetTime} (Local)</span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowQuotaModal(false)}
                className="flex-1 btn-cta"
              >
                Got it
              </button>
              <Link
                href="/pricing"
                className="btn-secondary-pill"
              >
                View Limits
              </Link>
            </div>
          </div>
        </div>
      )}
    </RepoSessionContext.Provider>
  );
}
