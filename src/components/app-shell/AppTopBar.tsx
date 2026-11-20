"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "@/components/brand/Logo";
import { repoPath, RepoTab } from "@/lib/repo-params";
import { getRecents, clearRecents, RecentRepo, RECENTS_UPDATED_EVENT, QUOTA_UPDATED_EVENT } from "@/lib/recents";
import {
  loadChatSessions,
  clearAllSessions,
  ChatSession,
  CHAT_UPDATED_EVENT,
} from "@/lib/chat-store";
import {
  ExternalLink,
  Share2,
  Check,
  History,
  Settings,
  X,
  Search,
  PieChart,
  Trash2,
  MessageSquare,
  FileCode2,
  FileText,
  LayoutDashboard,
  Network,
} from "lucide-react";
import { GithubIcon } from "@/components/brand/GithubIcon";
import { CommandPalette } from "@/components/app-shell/CommandPalette";
import { useOptionalRepoSession } from "@/components/repo/RepoSessionProvider";

interface QuotaData {
  repos: { used: number; limit: number; remaining: number };
  questions: { used: number; limit: number; remaining: number };
  aiExtras: { used: number; limit: number; remaining: number };
  digests: { used: number; limit: number; remaining: number };
  cacheBytes: { used: number; limit: number; remaining: number };
  resetAt: string;
}

const POPULAR_REPOS = [
  "facebook/react",
  "colinhacks/zod",
  "tailwindlabs/tailwindcss",
  "vercel/next.js",
  "expressjs/express",
];

export function AppTopBar({
  owner,
  repo,
}: {
  owner?: string;
  repo?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const repoSession = useOptionalRepoSession();

  // Modals and popovers
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const [showQuotaPopover, setShowQuotaPopover] = useState(false);
  const [showHistoryPopover, setShowHistoryPopover] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Data states
  const [quota, setQuota] = useState<QuotaData | null>(null);
  const [recents, setRecents] = useState<RecentRepo[]>([]);
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [copied, setCopied] = useState(false);

  // Switch modal input
  const [customInput, setCustomInput] = useState("");
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState("");

  const quotaRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);

  // Determine current active tab
  const currentTab: RepoTab = React.useMemo(() => {
    if (!owner || !repo) return "overview";
    if (pathname.endsWith("/chat")) return "chat";
    if (pathname.endsWith("/files")) return "files";
    if (pathname.endsWith("/diagram")) return "diagram";
    if (pathname.endsWith("/digest")) return "digest";
    return "overview";
  }, [pathname, owner, repo]);

  // Fetch quota snapshot
  const refreshQuota = React.useCallback(async () => {
    try {
      const res = await fetch("/api/quota");
      if (res.ok) {
        const data = await res.json();
        setQuota(data);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (!ignore) {
        void refreshQuota();
      }
    });
    return () => {
      ignore = true;
    };
  }, [refreshQuota]);

  // Load recents and chats
  useEffect(() => {
    let ignore = false;
    const updateLists = () => {
      setRecents(getRecents());
      setChats(loadChatSessions());
    };
    queueMicrotask(() => {
      if (!ignore) {
        updateLists();
      }
    });

    const handleQuotaUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<QuotaData | undefined>;
      if (customEvent.detail && customEvent.detail.repos) {
        setQuota(customEvent.detail);
      } else {
        void refreshQuota();
      }
    };

    window.addEventListener(RECENTS_UPDATED_EVENT, updateLists);
    window.addEventListener(CHAT_UPDATED_EVENT, updateLists);
    window.addEventListener(QUOTA_UPDATED_EVENT, handleQuotaUpdated);
    return () => {
      ignore = true;
      window.removeEventListener(RECENTS_UPDATED_EVENT, updateLists);
      window.removeEventListener(CHAT_UPDATED_EVENT, updateLists);
      window.removeEventListener(QUOTA_UPDATED_EVENT, handleQuotaUpdated);
    };
  }, [refreshQuota]);

  // Close popovers on click outside or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (quotaRef.current && !quotaRef.current.contains(e.target as Node)) {
        setShowQuotaPopover(false);
      }
      if (historyRef.current && !historyRef.current.contains(e.target as Node)) {
        setShowHistoryPopover(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowSwitchModal(false);
        setShowQuotaPopover(false);
        setShowHistoryPopover(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleShare = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleResolveAndOpen = async (targetRepo: string) => {
    const trimmed = targetRepo.trim();
    if (!trimmed) return;
    setResolving(true);
    setResolveError("");

    try {
      const res = await fetch(`/api/repos/resolve?input=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to resolve repository");
      }
      setShowSwitchModal(false);
      setCustomInput("");
      router.push(`/${data.owner}/${data.repo}`);
    } catch (err: unknown) {
      setResolveError((err as Error).message);
    } finally {
      setResolving(false);
    }
  };

  const formatResetTime = (iso?: string) => {
    if (!iso) return "Midnight UTC";
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "Midnight UTC";
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 flex flex-col w-full border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur-md">
        {/* Main Top Row */}
        <div className="flex items-center justify-between h-16 px-4 md:px-6 gap-3">
          {/* Left: Brand + Repo Chip + Navigation Tabs (desktop) */}
          <div className="flex items-center gap-4 min-w-0">
            <Link href="/" className="flex items-center shrink-0 hover:opacity-90 transition-opacity">
              <Logo size="sm" showText={false} />
            </Link>

            {owner && repo ? (
              <div className="flex items-center gap-2 min-w-0">
                {/* Repo chip */}
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-elevated)] border border-[var(--border)] text-xs md:text-sm shadow-sm truncate">
                  <span className="text-[var(--text-muted)] font-normal truncate max-w-[100px] md:max-w-[140px]">
                    {owner}
                  </span>
                  <span className="text-[var(--text-subtle)]">/</span>
                  <span className="text-[var(--text)] font-semibold truncate max-w-[120px] md:max-w-[180px]">
                    {repo}
                  </span>
                  <a
                    href={`https://github.com/${owner}/${repo}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text)] transition-colors ml-0.5"
                    title="View on GitHub"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setResolveError("");
                      setCustomInput("");
                      setShowSwitchModal(true);
                    }}
                    className="ml-1 text-[11px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--primary-soft)] text-[#79a2ff] hover:bg-[var(--primary)] hover:text-white transition-all cursor-pointer"
                  >
                    Change ▾
                  </button>
                </div>

                {/* Desktop Tabs */}
                <nav className="hidden md:flex items-center gap-1 ml-2">
                  <Link
                    href={repoPath(owner, repo, "overview")}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium transition-colors border-b-2 ${
                      currentTab === "overview"
                        ? "border-[var(--primary)] text-[var(--text)]"
                        : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    <LayoutDashboard className="w-4 h-4" />
                    Overview
                  </Link>

                  {repoSession?.mode === "facts_only" ? (
                    <span
                      title="Chat is unavailable in facts-only mode: repository tree was truncated by GitHub."
                      className="flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-[var(--text-muted)] opacity-40 cursor-not-allowed border-b-2 border-transparent select-none"
                    >
                      <MessageSquare className="w-4 h-4" />
                      Chat
                    </span>
                  ) : (
                    <Link
                      href={repoPath(owner, repo, "chat")}
                      className={`flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium transition-colors border-b-2 ${
                        currentTab === "chat"
                          ? "border-[var(--primary)] text-[var(--text)]"
                          : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      <MessageSquare className="w-4 h-4" />
                      Chat
                    </Link>
                  )}

                  {repoSession?.mode === "facts_only" ? (
                    <span
                      title="Files viewer is unavailable in facts-only mode: repository tree was truncated by GitHub."
                      className="flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-[var(--text-muted)] opacity-40 cursor-not-allowed border-b-2 border-transparent select-none"
                    >
                      <FileCode2 className="w-4 h-4" />
                      Files
                    </span>
                  ) : (
                    <Link
                      href={repoPath(owner, repo, "files")}
                      className={`flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium transition-colors border-b-2 ${
                        currentTab === "files"
                          ? "border-[var(--primary)] text-[var(--text)]"
                          : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      <FileCode2 className="w-4 h-4" />
                      Files
                    </Link>
                  )}

                  {repoSession?.mode === "facts_only" ? (
                    <span
                      title="Diagram is unavailable in facts-only mode: repository tree was truncated by GitHub."
                      className="flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-[var(--text-muted)] opacity-40 cursor-not-allowed border-b-2 border-transparent select-none"
                    >
                      <Network className="w-4 h-4" />
                      Diagram
                    </span>
                  ) : (
                    <Link
                      href={repoPath(owner, repo, "diagram")}
                      className={`flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium transition-colors border-b-2 ${
                        currentTab === "diagram"
                          ? "border-[var(--primary)] text-[var(--text)]"
                          : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      <Network className="w-4 h-4" />
                      Diagram
                    </Link>
                  )}

                  {repoSession?.mode === "facts_only" ? (
                    <span
                      title="Digest is unavailable in facts-only mode: repository tree was truncated by GitHub."
                      className="flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-[var(--text-muted)] opacity-40 cursor-not-allowed border-b-2 border-transparent select-none"
                    >
                      <FileText className="w-4 h-4" />
                      Digest
                    </span>
                  ) : (
                    <Link
                      href={repoPath(owner, repo, "digest")}
                      className={`flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium transition-colors border-b-2 ${
                        currentTab === "digest"
                          ? "border-[var(--primary)] text-[var(--text)]"
                          : "border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      <FileText className="w-4 h-4" />
                      Digest
                    </Link>
                  )}
                </nav>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setResolveError("");
                  setCustomInput("");
                  setShowSwitchModal(true);
                }}
                className="flex items-center gap-2 px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-elevated)] border border-[var(--border)] text-xs text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Enter a GitHub repository...</span>
              </button>
            )}
          </div>

          {/* Right: Usage Meter + Share + GitHub + History + Settings */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Search repository and actions"
              aria-label="Open command palette"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-elevated)] border border-[var(--border)] text-xs text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] transition-all cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[var(--primary)]" />
              <span className="hidden lg:inline">Search</span>
              <kbd className="hidden lg:inline rounded border border-[var(--border)] px-1 font-mono text-[10px] text-[var(--text-subtle)]">
                ⌘K
              </kbd>
            </button>

            {/* Usage meter pill */}
            <div className="relative" ref={quotaRef}>
              <button
                type="button"
                onClick={() => {
                  setShowQuotaPopover((prev) => !prev);
                  refreshQuota();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-elevated)] border border-[var(--border)] text-xs text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] transition-all cursor-pointer"
                title="View daily quota status"
                aria-label="Usage meter"
              >
                <PieChart className="w-3.5 h-3.5 text-[var(--primary)]" />
                <span className="hidden sm:inline">
                  Repos {quota?.repos.used ?? 0}/{quota?.repos.limit ?? 3}
                </span>
              </button>

              {showQuotaPopover && (
                <div className="absolute right-0 top-full mt-2 w-72 p-4 bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-[var(--radius-card)] shadow-xl z-50 text-xs">
                  <div className="flex items-center justify-between pb-2 mb-3 border-b border-[var(--border)]">
                    <span className="font-semibold text-sm text-[var(--text)]">Daily Free Quotas</span>
                    <button
                      type="button"
                      onClick={() => setShowQuotaPopover(false)}
                      className="text-[var(--text-subtle)] hover:text-[var(--text)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2.5 mb-4 text-[var(--text-muted)]">
                    <div className="flex justify-between items-center">
                      <span>Repositories</span>
                      <span className="font-mono text-[var(--text)]">
                        {quota?.repos.used ?? 0} / {quota?.repos.limit ?? 3}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>Chat Questions</span>
                      <span className="font-mono text-[var(--text)]">
                        {quota?.questions.used ?? 0} / {quota?.questions.limit ?? 15}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>AI Extras (Overview/Diagram)</span>
                      <span className="font-mono text-[var(--text)]">
                        {quota?.aiExtras.used ?? 0} / {quota?.aiExtras.limit ?? 6}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>Digests</span>
                      <span className="font-mono text-[var(--text)]">
                        {quota?.digests.used ?? 0} / {quota?.digests.limit ?? 10}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>File Cache</span>
                      <span className="font-mono text-[var(--text)]">
                        {Math.round((quota?.cacheBytes.used ?? 0) / (1024 * 1024))} MB / 10 MB
                      </span>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] text-[11px] text-[var(--text-subtle)] flex items-center justify-between">
                    <span>Resets today at:</span>
                    <span className="font-mono text-[var(--text)] font-medium">
                      {formatResetTime(quota?.resetAt)} (Local)
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Share button */}
            <button
              type="button"
              onClick={handleShare}
              className="p-2 rounded-[var(--radius-pill)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors"
              title="Copy share link"
              aria-label="Share"
            >
              {copied ? <Check className="w-4 h-4 text-[var(--success)]" /> : <Share2 className="w-4 h-4" />}
            </button>

            {/* GitHub link */}
            <a
              href="https://github.com/RAG-io/Replore"
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-[var(--radius-pill)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors"
              title="Replore on GitHub"
              aria-label="GitHub Repository"
            >
              <GithubIcon className="w-4 h-4" />
            </a>

            {/* History Popover */}
            <div className="relative" ref={historyRef}>
              <button
                type="button"
                onClick={() => setShowHistoryPopover((prev) => !prev)}
                className="p-2 rounded-[var(--radius-pill)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors"
                title="History"
                aria-label="History"
              >
                <History className="w-4 h-4" />
              </button>

              {showHistoryPopover && (
                <div className="absolute right-0 top-full mt-2 w-80 p-4 bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-[var(--radius-card)] shadow-xl z-50 text-xs">
                  <div className="flex items-center justify-between pb-2 mb-3 border-b border-[var(--border)]">
                    <span className="font-semibold text-sm text-[var(--text)]">Recent Activity</span>
                    <button
                      type="button"
                      onClick={() => {
                        clearRecents();
                        clearAllSessions();
                        setRecents([]);
                        setChats([]);
                      }}
                      className="text-[11px] text-[var(--danger)] hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> Clear all
                    </button>
                  </div>

                  {/* Recently viewed repos */}
                  <div className="mb-4">
                    <div className="text-[10px] uppercase font-mono tracking-wider text-[var(--text-subtle)] mb-1.5">
                      Recently Viewed Repos
                    </div>
                    {recents.length === 0 ? (
                      <div className="text-[var(--text-subtle)] py-1.5 text-center">No recent repos</div>
                    ) : (
                      <div className="max-h-36 overflow-y-auto space-y-1">
                        {recents.map((r) => (
                          <Link
                            key={`${r.owner}/${r.repo}`}
                            href={`/${r.owner}/${r.repo}`}
                            onClick={() => setShowHistoryPopover(false)}
                            className="flex items-center justify-between p-1.5 rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
                          >
                            <span className="truncate">{r.owner} / <strong className="text-[var(--text)]">{r.repo}</strong></span>
                            <span className="text-[10px] text-[var(--text-subtle)] shrink-0 ml-2">
                              {new Date(r.ts).toLocaleDateString([], { month: "short", day: "numeric" })}
                            </span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Recent chats */}
                  <div>
                    <div className="text-[10px] uppercase font-mono tracking-wider text-[var(--text-subtle)] mb-1.5">
                      Recent Chats
                    </div>
                    {chats.length === 0 ? (
                      <div className="text-[var(--text-subtle)] py-1.5 text-center">No recent chats</div>
                    ) : (
                      <div className="max-h-36 overflow-y-auto space-y-1">
                        {chats.slice(0, 6).map((c) => {
                          const [cOwner = "", cRepo = ""] = c.repo.includes("/") ? c.repo.split("/") : ["", c.repo];
                          return (
                            <Link
                              key={c.id}
                              href={cOwner && cRepo ? repoPath(cOwner, cRepo, "chat", { id: c.id }) : "#"}
                              onClick={() => setShowHistoryPopover(false)}
                              className="flex items-center justify-between p-1.5 rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
                            >
                              <span className="truncate">{c.title || c.repo}</span>
                              <span className="text-[10px] text-[var(--text-subtle)] shrink-0 ml-2">
                                {new Date(c.updatedAt).toLocaleDateString([], { month: "short", day: "numeric" })}
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Settings Link */}
            <Link
              href="/settings"
              className="p-2 rounded-[var(--radius-pill)] text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)] transition-colors"
              title="Settings"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* Mobile Sub-Navigation Bar for Tabs (390px responsive) */}
        {owner && repo && (
          <div className="flex md:hidden overflow-x-auto px-4 py-1.5 gap-2 border-t border-[var(--border)] bg-[var(--bg)] scrollbar-none">
            <Link
              href={repoPath(owner, repo, "overview")}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap transition-colors ${
                currentTab === "overview"
                  ? "bg-[var(--primary)] text-white"
                  : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              Overview
            </Link>
            {repoSession?.mode === "facts_only" ? (
              <span
                title="Chat is unavailable in facts-only mode: repository tree was truncated by GitHub."
                className="flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap bg-[var(--bg-elevated)] text-[var(--text-muted)] opacity-40 cursor-not-allowed select-none"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Chat
              </span>
            ) : (
              <Link
                href={repoPath(owner, repo, "chat")}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap transition-colors ${
                  currentTab === "chat"
                    ? "bg-[var(--primary)] text-white"
                    : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Chat
              </Link>
            )}
            {repoSession?.mode === "facts_only" ? (
              <span
                title="Files viewer is unavailable in facts-only mode: repository tree was truncated by GitHub."
                className="flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap bg-[var(--bg-elevated)] text-[var(--text-muted)] opacity-40 cursor-not-allowed select-none"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                Files
              </span>
            ) : (
              <Link
                href={repoPath(owner, repo, "files")}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap transition-colors ${
                  currentTab === "files"
                    ? "bg-[var(--primary)] text-white"
                    : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5" />
                Files
              </Link>
            )}
            {repoSession?.mode === "facts_only" ? (
              <span
                title="Diagram is unavailable in facts-only mode: repository tree was truncated by GitHub."
                className="flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap bg-[var(--bg-elevated)] text-[var(--text-muted)] opacity-40 cursor-not-allowed select-none"
              >
                <Network className="w-3.5 h-3.5" />
                Diagram
              </span>
            ) : (
              <Link
                href={repoPath(owner, repo, "diagram")}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap transition-colors ${
                  currentTab === "diagram"
                    ? "bg-[var(--primary)] text-white"
                    : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                }`}
              >
                <Network className="w-3.5 h-3.5" />
                Diagram
              </Link>
            )}
            {repoSession?.mode === "facts_only" ? (
              <span
                title="Digest is unavailable in facts-only mode: repository tree was truncated by GitHub."
                className="flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap bg-[var(--bg-elevated)] text-[var(--text-muted)] opacity-40 cursor-not-allowed select-none"
              >
                <FileText className="w-3.5 h-3.5" />
                Digest
              </span>
            ) : (
              <Link
                href={repoPath(owner, repo, "digest")}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] text-xs font-medium whitespace-nowrap transition-colors ${
                  currentTab === "digest"
                    ? "bg-[var(--primary)] text-white"
                    : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Digest
              </Link>
            )}
          </div>
        )}
      </header>

      {/* Switch / Open Repo Modal */}
      {showSwitchModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <div className="relative w-full max-w-lg p-6 bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-[var(--radius-card)] shadow-2xl text-[var(--text)]">
            <button
              type="button"
              onClick={() => setShowSwitchModal(false)}
              className="absolute top-4 right-4 p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded-full hover:bg-[var(--bg-hover)] transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-lg font-bold tracking-tight mb-1">Open a GitHub Repository</h3>
            <p className="text-xs text-[var(--text-muted)] mb-4">
              Enter any public repository in format <code>owner/repo</code> or paste a GitHub link.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleResolveAndOpen(customInput);
              }}
              className="mb-4"
            >
              <div className="relative flex items-center">
                <input
                  type="text"
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="e.g. facebook/react or https://github.com/..."
                  className="w-full pl-4 pr-24 py-3 bg-[var(--bg-input)] border border-[var(--border)] focus:border-[var(--primary)] rounded-[var(--radius-pill)] text-sm text-[var(--text)] placeholder-[var(--text-subtle)] outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={resolving || !customInput.trim()}
                  className="absolute right-1.5 btn-cta py-2 px-4 text-xs disabled:opacity-50"
                >
                  {resolving ? "Resolving..." : "Explore"}
                </button>
              </div>
              {resolveError && (
                <p className="mt-2 text-xs text-[var(--danger)]">{resolveError}</p>
              )}
            </form>

            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-subtle)] mb-2">
                Popular Repositories
              </div>
              <div className="flex flex-wrap gap-1.5">
                {POPULAR_REPOS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => handleResolveAndOpen(sample)}
                    disabled={resolving}
                    className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-card)] border border-[var(--border)] hover:border-[var(--primary)] text-xs text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        owner={owner}
        repo={repo}
        commitSha={repoSession?.commitSha}
      />
    </>
  );
}
