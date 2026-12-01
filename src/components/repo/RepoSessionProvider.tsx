"use client";

import React, { createContext, useContext, useEffect, useState, useMemo, useCallback, useRef } from "react";
import { addRecent, getRecents, QUOTA_UPDATED_EVENT } from "@/lib/recents";
import { friendlyErrorMessage, formatResetTimeLocal } from "@/lib/error-messages";
import { repoPath } from "@/lib/repo-params";
import { githubByokHeaders } from "@/lib/byok";
import { Clock, X } from "lucide-react";
import Link from "next/link";

export interface RepoSessionState {
  owner: string;
  repo: string;
  status: "idle" | "opening" | "ready" | "failed";
  progressStage?: string;
  commitSha?: string;
  defaultBranch?: string;
  mode: "full" | "light" | "facts_only";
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

/** Returns null outside a repository layout instead of throwing. */
export function useOptionalRepoSession(): RepoSessionState | null {
  return useContext(RepoSessionContext);
}

interface OpenStatusEvent {
  type: "status";
  stage: "resolving" | "fetching_tree" | "downloading" | "parsing" | "saving";
  detail?: string;
}

interface OpenReadyEvent {
  type: "ready";
  commitSha: string;
  defaultBranch: string;
  mode: "full" | "light" | "facts_only";
  quota?: unknown;
}

interface OpenErrorEvent {
  type: "error";
  error: { code: string; message: string; resetAt?: string; limit?: number };
}

type OpenEvent = OpenStatusEvent | OpenReadyEvent | OpenErrorEvent;

const STAGE_LABELS: Record<OpenStatusEvent["stage"], string> = {
  resolving: "Resolving repository...",
  fetching_tree: "Fetching repository tree...",
  downloading: "Downloading repository files...",
  parsing: "Parsing source files...",
  saving: "Saving the index...",
};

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
  const [mode, setMode] = useState<"full" | "light" | "facts_only">("full");
  const [error, setError] = useState<{ code: string; message: string; friendlyMessage: string; resetAt?: string } | undefined>();
  const [showQuotaModal, setShowQuotaModal] = useState(false);
  const [reposLimit, setReposLimit] = useState<number | undefined>();
  const [recentRepo, setRecentRepo] = useState<{ owner: string; repo: string } | null>(null);
  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSlowTimer = useCallback(() => {
    if (slowTimerRef.current) {
      clearTimeout(slowTimerRef.current);
      slowTimerRef.current = null;
    }
  }, []);

  const fail = useCallback((code: string, message: string, resetAt?: string, limit?: number) => {
    clearSlowTimer();
    const friendlyMessage = friendlyErrorMessage(code, { resetAt, limit });
    setError({ code, message, friendlyMessage, resetAt });
    setStatus("failed");
    if (limit) setReposLimit(limit);
    if (code === "QUOTA_REPOS_EXHAUSTED") {
      // Offer a repository the visitor already opened today: re-opening it is
      // free, and its digest has its own separate daily allowance.
      const previous = getRecents().find(
        (item) =>
          item.owner.toLowerCase() !== owner.toLowerCase() ||
          item.repo.toLowerCase() !== repo.toLowerCase()
      );
      setRecentRepo(previous ? { owner: previous.owner, repo: previous.repo } : null);
      setShowQuotaModal(true);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(QUOTA_UPDATED_EVENT));
      }
    }
  }, [clearSlowTimer, owner, repo]);

  const openRepo = useCallback(async () => {
    setStatus("opening");
    setError(undefined);
    setProgressStage("Resolving repository...");
    clearSlowTimer();
    slowTimerRef.current = setTimeout(() => {
      // Cold database or serverless start: keep the progress UI honest.
      setProgressStage("Waking up the server...");
    }, 2500);

    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/open`, {
        method: "POST",
        headers: githubByokHeaders(),
      });

      if (!res.ok && !res.headers.get("content-type")?.includes("ndjson")) {
        const data = await res.json().catch(() => null);
        const code = data?.error?.code || (res.status === 429 ? "QUOTA_REPOS_EXHAUSTED" : "INDEX_FAILED");
        fail(code, data?.error?.message || "Failed to open repository", data?.error?.resetAt, data?.error?.limit);
        return;
      }

      if (!res.body) {
        fail("INTERNAL", "The repository stream could not be read.");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let ready = false;
      let errorSeen = false;

      const handleEvent = (event: OpenEvent) => {
        if (event.type === "status") {
          clearSlowTimer();
          setProgressStage(event.detail || STAGE_LABELS[event.stage] || "Preparing repository...");
          return;
        }
        if (event.type === "error") {
          errorSeen = true;
          fail(event.error.code, event.error.message, event.error.resetAt, event.error.limit);
          return;
        }
        ready = true;
        clearSlowTimer();
        setCommitSha(event.commitSha);
        if (event.defaultBranch) setDefaultBranch(event.defaultBranch);
        if (event.mode) setMode(event.mode);
        setStatus("ready");
        setProgressStage("Ready");
        addRecent(owner, repo);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(QUOTA_UPDATED_EVENT, { detail: event.quota }));
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            handleEvent(JSON.parse(line) as OpenEvent);
          } catch {
            // Ignore malformed progress lines; the stream may end with a partial line.
          }
        }
      }

      if (buffer.trim()) {
        try {
          handleEvent(JSON.parse(buffer) as OpenEvent);
        } catch {
          // ignore trailing partial line
        }
      }

      if (!ready && !errorSeen) {
        fail("INDEX_FAILED", "The repository index did not finish.");
      }
    } catch (err: unknown) {
      const rawMessage = (err as Error).message || "Network error while opening repository";
      fail("INTERNAL", rawMessage);
    } finally {
      clearSlowTimer();
    }
  }, [owner, repo, clearSlowTimer, fail]);

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (!ignore) {
        void openRepo();
      }
    });
    return () => {
      ignore = true;
      clearSlowTimer();
    };
  }, [openRepo, clearSlowTimer]);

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

  const formattedResetTime = useMemo(
    () => formatResetTimeLocal(error?.resetAt),
    [error]
  );

  return (
    <RepoSessionContext.Provider value={value}>
      {children}

      {/* Quota Exhausted Modal */}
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

            <div className="w-12 h-12 mb-4 rounded-full bg-[var(--warning)]/10 border border-[var(--warning)]/20 flex items-center justify-center text-[var(--warning)]">
              <Clock className="w-6 h-6" />
            </div>

            <h3 id="quota-modal-title" className="text-lg font-bold tracking-tight mb-2">
              Daily Repository Limit Reached
            </h3>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed mb-4">
              You have opened your daily allowance of{" "}
              <strong>{reposLimit ?? "the available"} distinct repositories</strong> today. Replore runs entirely on free-tier infrastructure.
            </p>

            <p className="text-sm text-[var(--text-muted)] leading-relaxed mb-4">
              {recentRepo
                ? "Repositories you already opened today stay free to revisit. You can still build a digest from one of them — digests use a separate allowance and do not need a new repository."
                : "Repositories you already opened today stay free to revisit from your recents."}
            </p>

            <div className="p-3 mb-5 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] flex items-center justify-between gap-3 text-xs">
              <span className="text-[var(--text-muted)]">Quota resets:</span>
              <span className="font-mono font-semibold text-[var(--text)] text-right">{formattedResetTime}</span>
            </div>

            <div className="flex items-center gap-3">
              <Link
                href={recentRepo ? repoPath(recentRepo.owner, recentRepo.repo, "digest") : "/"}
                className="flex-1 btn-cta"
              >
                {recentRepo ? "Generate a digest" : "Explore Replore"}
              </Link>
              <Link
                href="/pricing"
                className="btn-secondary-pill"
              >
                View limits
              </Link>
            </div>
            {recentRepo && (
              <p className="mt-3 text-center font-mono text-[10px] text-[var(--text-subtle)]">
                Digest source: {recentRepo.owner}/{recentRepo.repo}
              </p>
            )}
          </div>
        </div>
      )}
    </RepoSessionContext.Provider>
  );
}
