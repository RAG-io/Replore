"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { githubByokHeaders } from "@/lib/byok";
import {
  Check,
  ExternalLink,
  History,
  Loader2,
  PieChart,
  Settings,
  Share2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { GithubIcon } from "@/components/brand/GithubIcon";
import {
  QUOTA_UPDATED_EVENT,
  RECENTS_UPDATED_EVENT,
  clearRecents,
  getRecents,
  type RecentRepo,
} from "@/lib/recents";
import {
  CHAT_UPDATED_EVENT,
  clearAllSessions,
  loadChatSessions,
  type ChatSession,
} from "@/lib/chat-store";
import { repoPath } from "@/lib/repo-params";
import { useFocusTrap } from "@/components/app-shell/use-focus-trap";

export interface QuotaData {
  repos: { used: number; limit: number; remaining: number };
  questions: { used: number; limit: number; remaining: number };
  aiExtras: { used: number; limit: number; remaining: number };
  digests: { used: number; limit: number; remaining: number };
  cacheBytes: { used: number; limit: number; remaining: number };
  resetAt: string;
}

const POPULAR_REPOS = [
  "colinhacks/zod",
  "psf/requests",
  "tailwindlabs/tailwindcss",
  "expressjs/express",
  "pmndrs/zustand",
];

function resetLabel(iso?: string): string {
  if (!iso) return "Midnight UTC";
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "Midnight UTC";
  }
}

export function useQuotaData() {
  const [quota, setQuota] = useState<QuotaData | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/quota");
      if (!response.ok) return;
      setQuota((await response.json()) as QuotaData);
    } catch {
      // The meter stays useful as a static control when the API is unavailable.
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (!ignore) void refresh();
    });
    const onQuota = (event: Event) => {
      const detail = (event as CustomEvent<QuotaData | undefined>).detail;
      if (detail?.repos) setQuota(detail);
      else void refresh();
    };
    window.addEventListener(QUOTA_UPDATED_EVENT, onQuota);
    return () => {
      ignore = true;
      window.removeEventListener(QUOTA_UPDATED_EVENT, onQuota);
    };
  }, [refresh]);

  return { quota, refresh };
}

function useDismiss(
  ref: React.RefObject<HTMLElement | null>,
  open: boolean,
  close: () => void
) {
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [close, open, ref]);
}

export function QuotaMeter({
  quota,
  refresh,
  collapsed = false,
}: {
  quota: QuotaData | null;
  refresh: () => void;
  collapsed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(rootRef, open, close);

  const used = quota?.repos.used ?? 0;
  const limit = quota?.repos.limit ?? 3;
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          void refresh();
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Daily usage: ${used} of ${limit} repositories`}
        title={collapsed ? `Usage: ${used}/${limit} repos` : undefined}
        className={`w-full rounded-[8px] text-left transition-colors hover:bg-[var(--bg-hover)] ${
          collapsed
            ? "flex h-9 items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)]"
            : "px-2.5 py-2.5"
        }`}
      >
        {collapsed ? (
          <span className="relative">
            <PieChart className="h-4 w-4" />
            {used > 0 ? (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-[var(--primary)]"
              />
            ) : null}
          </span>
        ) : (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className="label">Daily usage</span>
              <span className="tnum text-[10px] text-[var(--text-muted)]">
                {used}/{limit} repos
              </span>
            </span>
            <span className="mt-2 flex h-1 w-full overflow-hidden rounded-full bg-[var(--bg-active)]">
              <span
                className="h-full rounded-full bg-[var(--primary)] transition-[width] duration-200"
                style={{ width: `${percent}%` }}
              />
            </span>
            <span className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-subtle)]">
              <span>Resets {resetLabel(quota?.resetAt)}</span>
              <span>{Math.max(0, limit - used)} left</span>
            </span>
          </>
        )}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Daily quotas"
          className={`absolute z-50 w-72 rounded-[var(--radius-card)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4 text-xs shadow-[var(--shadow-2)] ${
            collapsed
              ? "bottom-0 left-full ml-3"
              : "bottom-full left-0 mb-2"
          }`}
        >
          <div className="mb-3 flex items-center justify-between border-b border-[var(--border)] pb-2">
            <span className="text-sm font-semibold text-[var(--text)]">Daily quotas</span>
            <button
              type="button"
              onClick={close}
              aria-label="Close quotas"
              className="rounded p-1 text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <dl className="space-y-2 text-[var(--text-muted)]">
            {[
              ["Repositories", quota?.repos],
              ["Chat questions", quota?.questions],
              ["AI extras", quota?.aiExtras],
              ["Digests", quota?.digests],
            ].map(([label, row]) => {
              const value = row as { used: number; limit: number } | undefined;
              return (
                <div key={String(label)} className="flex items-center justify-between gap-3">
                  <dt>{label as string}</dt>
                  <dd className="tnum text-[var(--text)]">
                    {value?.used ?? 0} / {value?.limit ?? 0}
                  </dd>
                </div>
              );
            })}
            <div className="flex items-center justify-between gap-3">
              <dt>File cache</dt>
              <dd className="tnum text-[var(--text)]">
                {Math.round((quota?.cacheBytes.used ?? 0) / (1024 * 1024))} MB / 10 MB
              </dd>
            </div>
          </dl>
          <div className="mt-3 flex items-center justify-between rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] px-2.5 py-2 text-[10px] text-[var(--text-subtle)]">
            <span>Resets at</span>
            <span className="tnum text-[var(--text)]">{resetLabel(quota?.resetAt)} local</span>
          </div>
          <Link
            href="/settings"
            className="mt-2 flex items-center gap-1.5 text-[10px] text-[var(--text-subtle)] hover:text-[var(--text)]"
          >
            <ShieldCheck className="h-3 w-3" />
            Add your own API key in Settings
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function HistoryButton({ collapsed = false }: { collapsed?: boolean }) {
  const [open, setOpen] = useState(false);
  const [recents, setRecents] = useState<RecentRepo[]>([]);
  const [chats, setChats] = useState<ChatSession[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(rootRef, open, close);

  useEffect(() => {
    let ignore = false;
    const update = () => {
      setRecents(getRecents());
      setChats(loadChatSessions());
    };
    queueMicrotask(() => {
      if (!ignore) update();
    });
    window.addEventListener(RECENTS_UPDATED_EVENT, update);
    window.addEventListener(CHAT_UPDATED_EVENT, update);
    return () => {
      ignore = true;
      window.removeEventListener(RECENTS_UPDATED_EVENT, update);
      window.removeEventListener(CHAT_UPDATED_EVENT, update);
    };
  }, []);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Recent activity"
        title={collapsed ? "History" : undefined}
        className={`w-full rounded-[8px] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)] ${
          collapsed
            ? "flex h-9 items-center justify-center text-[var(--text-muted)]"
            : "flex items-center gap-2.5 px-2.5 py-2 text-left text-[13px] text-[var(--text-muted)]"
        }`}
      >
        <History className="h-4 w-4 shrink-0" />
        {!collapsed ? <span>History</span> : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Recent activity"
          className={`absolute z-50 w-80 rounded-[var(--radius-card)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4 text-xs shadow-[var(--shadow-2)] ${
            collapsed ? "bottom-0 left-full ml-3" : "bottom-full left-0 mb-2"
          }`}
        >
          <div className="mb-3 flex items-center justify-between border-b border-[var(--border)] pb-2">
            <span className="text-sm font-semibold text-[var(--text)]">Recent activity</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  clearRecents();
                  clearAllSessions();
                  setRecents([]);
                  setChats([]);
                }}
                className="flex items-center gap-1 text-[10px] text-[var(--danger)] hover:underline"
              >
                <Trash2 className="h-3 w-3" /> Clear
              </button>
              <button
                type="button"
                onClick={close}
                aria-label="Close history"
                className="rounded p-1 text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <p className="label mb-2">Repositories</p>
          {recents.length === 0 ? (
            <p className="mb-3 text-[11px] text-[var(--text-subtle)]">No recent repositories.</p>
          ) : (
            <div className="mb-3 max-h-36 space-y-0.5 overflow-y-auto">
              {recents.map((item) => (
                <Link
                  key={`${item.owner}/${item.repo}`}
                  href={repoPath(item.owner, item.repo)}
                  onClick={close}
                  className="flex items-center justify-between gap-3 rounded-[6px] px-2 py-1.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                >
                  <span className="truncate">
                    {item.owner} / <strong className="font-semibold text-[var(--text)]">{item.repo}</strong>
                  </span>
                  <span className="shrink-0 text-[10px] text-[var(--text-subtle)]">
                    {new Date(item.ts).toLocaleDateString([], { month: "short", day: "numeric" })}
                  </span>
                </Link>
              ))}
            </div>
          )}

          <p className="label mb-2">Chats</p>
          {chats.length === 0 ? (
            <p className="text-[11px] text-[var(--text-subtle)]">No recent chats.</p>
          ) : (
            <div className="max-h-36 space-y-0.5 overflow-y-auto">
              {chats.slice(0, 6).map((chat) => {
                const [chatOwner = "", chatRepo = ""] = chat.repo.includes("/")
                  ? chat.repo.split("/")
                  : ["", chat.repo];
                return (
                  <Link
                    key={chat.id}
                    href={
                      chatOwner && chatRepo
                        ? repoPath(chatOwner, chatRepo, "chat", { id: chat.id })
                        : "#"
                    }
                    onClick={close}
                    className="flex items-center justify-between gap-3 rounded-[6px] px-2 py-1.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                  >
                    <span className="truncate">{chat.title || chat.repo}</span>
                    <span className="shrink-0 text-[10px] text-[var(--text-subtle)]">
                      {new Date(chat.updatedAt).toLocaleDateString([], {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ShareButton({ collapsed = false }: { collapsed?: boolean }) {
  const [copied, setCopied] = useState(false);

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void share()}
      aria-label={copied ? "Link copied" : "Copy page link"}
      title={collapsed ? "Share" : undefined}
      className={`w-full rounded-[8px] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)] ${
        collapsed
          ? "flex h-9 items-center justify-center text-[var(--text-muted)]"
          : "flex items-center gap-2.5 px-2.5 py-2 text-left text-[13px] text-[var(--text-muted)]"
      }`}
    >
      {copied ? (
        <Check className="h-4 w-4 shrink-0 text-[var(--success)]" />
      ) : (
        <Share2 className="h-4 w-4 shrink-0" />
      )}
      {!collapsed ? <span>{copied ? "Link copied" : "Share"}</span> : null}
    </button>
  );
}

export function UtilityLinks({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <>
      <a
        href="https://github.com/RAG-io/Replore"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Replore on GitHub"
        title={collapsed ? "GitHub" : undefined}
        className={`w-full rounded-[8px] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)] ${
          collapsed
            ? "flex h-9 items-center justify-center text-[var(--text-muted)]"
            : "flex items-center gap-2.5 px-2.5 py-2 text-left text-[13px] text-[var(--text-muted)]"
        }`}
      >
        <GithubIcon className="h-4 w-4 shrink-0" />
        {!collapsed ? <span>GitHub</span> : null}
      </a>
      <Link
        href="/settings"
        aria-label="Settings"
        title={collapsed ? "Settings" : undefined}
        className={`w-full rounded-[8px] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)] ${
          collapsed
            ? "flex h-9 items-center justify-center text-[var(--text-muted)]"
            : "flex items-center gap-2.5 px-2.5 py-2 text-left text-[13px] text-[var(--text-muted)]"
        }`}
      >
        <Settings className="h-4 w-4 shrink-0" />
        {!collapsed ? <span>Settings</span> : null}
      </Link>
    </>
  );
}

export function RepoSwitchDialog({
  open,
  onClose,
  current,
}: {
  open: boolean;
  onClose: () => void;
  current?: { owner: string; repo: string };
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setValue("");
    setError("");
    setResolving(false);
    onClose();
  }, [onClose]);
  useFocusTrap(panelRef, open, close);

  const resolve = async (input: string) => {
    const trimmed = input.trim();
    if (!trimmed || resolving) return;
    setResolving(true);
    setError("");
    try {
      const response = await fetch(`/api/repos/resolve?input=${encodeURIComponent(trimmed)}`, {
        headers: githubByokHeaders(),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error?.message || "This repository could not be resolved.");
      }
      close();
      router.push(`/${data.owner}/${data.repo}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setResolving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/75 backdrop-blur-sm animate-fade-in"
        onClick={close}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="switch-repo-title"
        className="relative w-full max-w-lg rounded-[var(--radius-card)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-6 text-[var(--text)] shadow-[var(--shadow-2)] animate-rise"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute right-4 top-4 rounded p-1.5 text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
        >
          <X className="h-4 w-4" />
        </button>

        <p className="label">Repository</p>
        <h2 id="switch-repo-title" className="mt-1 text-lg font-semibold tracking-tight">
          {current ? "Open another repository" : "Open a public repository"}
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
          Use <span className="font-mono text-[var(--text)]">owner/repo</span> or paste a GitHub URL.
          Opening a new repository uses one daily repository credit.
        </p>

        <form
          className="mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void resolve(value);
          }}
        >
          <label className="label mb-1.5 block" htmlFor="repo-switch-input">
            Repository
          </label>
          <div className="flex items-center gap-2">
            <input
              id="repo-switch-input"
              type="text"
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                if (error) setError("");
              }}
              placeholder="colinhacks/zod"
              className="field font-mono"
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="submit"
              disabled={resolving || !value.trim()}
              className="btn-cta shrink-0 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {resolving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {resolving ? "Opening" : "Open"}
            </button>
          </div>
          {error ? (
            <p className="mt-2 text-[11px] text-[var(--danger)]" role="alert">
              {error}
            </p>
          ) : null}
        </form>

        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <p className="label mb-2">Popular</p>
          <div className="flex flex-wrap gap-1.5">
            {POPULAR_REPOS.filter((item) => item !== `${current?.owner}/${current?.repo}`).map(
              (sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => void resolve(sample)}
                  disabled={resolving}
                  className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] disabled:opacity-50"
                >
                  {sample}
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RepoExternalLink({ owner, repo }: { owner: string; repo: string }) {
  return (
    <a
      href={`https://github.com/${owner}/${repo}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${owner}/${repo} on GitHub`}
      title="Open on GitHub"
      className="shrink-0 rounded p-1 text-[var(--text-subtle)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
    >
      <ExternalLink className="h-3.5 w-3.5" />
    </a>
  );
}
