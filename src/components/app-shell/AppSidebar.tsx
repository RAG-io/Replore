"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "@/components/brand/Logo";
import {
  MessageSquare,
  CircleAlert,
  BookOpen,
  FileText,
  FolderGit2,
  BarChart3,
  FileCode2,
  Settings,
  PanelLeftClose,
  Plus,
  GitCommit,
  Trash2,
  MessageCircleQuestion,
  GitPullRequest,
  LogIn,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import {
  loadChatSessions,
  deleteChatSession,
  CHAT_UPDATED_EVENT,
  ChatSession,
} from "@/lib/chat-store";

const NAV_ITEMS = [
  {
    href: "/app/chat",
    label: "Chat with Repo",
    icon: <MessageSquare className="w-4 h-4" />,
  },
  {
    href: "/app/issues",
    label: "Explore Issues",
    icon: <CircleAlert className="w-4 h-4" />,
  },
  {
    href: "/app/pull-requests",
    label: "Pull Requests",
    icon: <GitPullRequest className="w-4 h-4" />,
  },
  {
    href: "/app/playbook",
    label: "Contribution Playbook",
    icon: <FileText className="w-4 h-4" />,
  },
  {
    href: "/learn/contributing",
    label: "Beginner Guide",
    icon: <BookOpen className="w-4 h-4" />,
  },
  {
    href: "/app/repositories",
    label: "Repositories",
    icon: <FolderGit2 className="w-4 h-4" />,
  },
  {
    href: "/app/analysis",
    label: "Analysis",
    icon: <BarChart3 className="w-4 h-4" />,
  },
  {
    href: "/app/codebase",
    label: "Codebase",
    icon: <FileCode2 className="w-4 h-4" />,
  },
  {
    href: "/app/settings",
    label: "Settings",
    icon: <Settings className="w-4 h-4" />,
  },
];

export function AppSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const [currentChatId, setCurrentChatId] = useState<string | null>(null);

  const [collapsed, setCollapsed] = useState(false);
  const [recentSessions, setRecentSessions] = useState<ChatSession[]>([]);

  // Track active chat id on route changes
  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (ignore) return;
      if (typeof window !== "undefined") {
        const id = new URLSearchParams(window.location.search).get("id");
        setCurrentChatId(id);
      }
    });
    return () => {
      ignore = true;
    };
  }, [pathname]);

  // Load real user chat sessions from localStorage
  useEffect(() => {
    const refreshSessions = () => {
      setRecentSessions(loadChatSessions());
    };

    refreshSessions();

    window.addEventListener(CHAT_UPDATED_EVENT, refreshSessions);
    window.addEventListener("storage", refreshSessions);
    return () => {
      window.removeEventListener(CHAT_UPDATED_EVENT, refreshSessions);
      window.removeEventListener("storage", refreshSessions);
    };
  }, []);

  const handleDeleteSession = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    deleteChatSession(id);
    if (currentChatId === id) {
      router.push("/app/chat");
    }
  };

  return (
    <aside
      className="flex flex-col h-full transition-all duration-200 select-none bg-[var(--bg-sidebar)] border-r border-white/[0.08]"
      style={{
        width: collapsed ? "68px" : "250px",
        minWidth: collapsed ? "68px" : "250px",
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 h-14 border-b border-white/[0.08]">
        {!collapsed && (
          <Link href="/app" className="flex items-center gap-2.5">
            <Logo size="sm" showText={false} />
            <span className="font-semibold text-sm tracking-tight text-white">Replore</span>
          </Link>
        )}
        {collapsed && (
          <div className="mx-auto">
            <Logo size="sm" showText={false} />
          </div>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-1.5 rounded-md hover:bg-white/[0.05] text-slate-400 hover:text-white transition-colors"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <PanelLeftClose className={`w-4 h-4 transition-transform ${collapsed ? "rotate-180" : ""}`} />
        </button>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const isActive = pathname === item.href && (item.href !== "/app/chat" || !currentChatId);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                isActive
                  ? "bg-gradient-to-r from-[#0d2246] to-[#143264] text-white border border-cyan-500/35 shadow-[0_0_15px_rgba(0,180,216,0.15)]"
                  : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
              }`}
              title={collapsed ? item.label : undefined}
            >
              <span className={isActive ? "text-[#00b4d8]" : "text-slate-400 group-hover:text-slate-200"}>
                {item.icon}
              </span>
              {!collapsed && (
                <div className="flex items-center justify-between flex-1">
                  <span>{item.label}</span>
                </div>
              )}
            </Link>
          );
        })}

        {/* User-specific Recent Chats Section */}
        {!collapsed && (
          <div className="pt-6">
            <div className="flex items-center justify-between px-3 pb-2 text-[10px] font-mono uppercase tracking-wider text-slate-500">
              <span>Recent Chats</span>
              <Link
                href="/app/chat"
                className="hover:text-cyan-400 p-0.5 rounded hover:bg-white/[0.06] transition-colors"
                title="Start a new chat"
              >
                <Plus className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="space-y-0.5">
              {recentSessions.length > 0 ? (
                recentSessions.slice(0, 10).map((session) => {
                  const isCurrent = currentChatId === session.id;
                  return (
                    <div
                      key={session.id}
                      className={`group flex items-center justify-between gap-1 px-3 py-1.5 rounded-lg text-xs transition-colors ${
                        isCurrent
                          ? "bg-[#0f2142] text-cyan-200 border border-cyan-500/25"
                          : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
                      }`}
                    >
                      <Link
                        href={`/app/chat?id=${session.id}`}
                        className="flex items-center gap-2 min-w-0 flex-1 truncate"
                        title={session.title}
                      >
                        <GitCommit
                          className={`w-3.5 h-3.5 flex-shrink-0 ${
                            isCurrent ? "text-cyan-400" : "text-slate-500 group-hover:text-slate-400"
                          }`}
                        />
                        <span className="truncate">{session.title}</span>
                      </Link>

                      <button
                        type="button"
                        onClick={(e) => handleDeleteSession(e, session.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 text-slate-500 hover:text-red-400 transition-opacity rounded"
                        title="Delete chat"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="px-3 py-3 text-center rounded-xl bg-white/[0.02] border border-white/[0.04] space-y-1.5 my-1">
                  <MessageCircleQuestion className="w-4 h-4 mx-auto text-slate-600" />
                  <div className="text-[11px] text-slate-400">No chats yet</div>
                  <p className="text-[10px] text-slate-500 leading-tight">
                    Questions you ask will appear here.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* User Footer */}
      <div className="p-3 border-t border-white/[0.08]">
        {!collapsed ? (
          user ? (
            <div className="flex items-center justify-between p-2 rounded-xl bg-[#0b1325] border border-white/[0.08]">
              <div className="flex items-center gap-2.5 min-w-0">
                {user.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.avatarUrl}
                    alt={user.login}
                    className="w-7 h-7 rounded-lg object-cover border border-cyan-500/40 shadow-sm shadow-cyan-500/20 flex-shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#00b4d8] to-[#0077b6] flex items-center justify-center text-xs font-bold text-white shadow-sm shadow-cyan-500/20 flex-shrink-0">
                    {user.login[0]?.toUpperCase() || "U"}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate" title={user.name || user.login}>
                    {user.name || user.login}
                  </div>
                  <div className="text-[10px] text-cyan-400 font-mono truncate">
                    @{user.login}
                  </div>
                </div>
              </div>
              <Link
                href="/app/settings"
                className="text-slate-400 hover:text-white p-1 transition-colors flex-shrink-0"
                title="Settings"
              >
                <Settings className="w-3.5 h-3.5" />
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between p-2 rounded-xl bg-[#0b1325] border border-white/[0.08]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#00b4d8] to-[#0077b6] flex items-center justify-center text-xs font-bold text-white shadow-sm shadow-cyan-500/20 flex-shrink-0">
                    G
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">Guest User</div>
                    <div className="text-[10px] text-slate-400 truncate">Free (60 req/hr)</div>
                  </div>
                </div>
                <Link
                  href="/app/settings"
                  className="text-slate-400 hover:text-white p-1 transition-colors flex-shrink-0"
                  title="Settings"
                >
                  <Settings className="w-3.5 h-3.5" />
                </Link>
              </div>
              <Link
                href="/auth/signin"
                className="w-full py-1.5 px-2.5 rounded-lg text-xs font-medium bg-[#162238] hover:bg-[#1e2f4d] border border-cyan-500/30 text-cyan-200 flex items-center justify-center gap-1.5 transition-all text-center"
              >
                <LogIn className="w-3.5 h-3.5 text-cyan-400" />
                <span>Sign in with GitHub</span>
              </Link>
            </div>
          )
        ) : (
          user ? (
            user.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatarUrl}
                alt={user.login}
                title={`Signed in as @${user.login}`}
                className="w-8 h-8 mx-auto rounded-lg object-cover border border-cyan-500/40 shadow-sm shadow-cyan-500/20"
              />
            ) : (
              <div
                title={`Signed in as @${user.login}`}
                className="w-8 h-8 mx-auto rounded-lg bg-gradient-to-br from-[#00b4d8] to-[#0077b6] flex items-center justify-center text-xs font-bold text-white shadow-sm shadow-cyan-500/20"
              >
                {user.login[0]?.toUpperCase() || "U"}
              </div>
            )
          ) : (
            <Link
              href="/auth/signin"
              title="Sign in with GitHub"
              className="w-8 h-8 mx-auto rounded-lg bg-gradient-to-br from-[#00b4d8] to-[#0077b6] flex items-center justify-center text-xs font-bold text-white shadow-sm shadow-cyan-500/20 hover:scale-105 transition-transform"
            >
              G
            </Link>
          )
        )}
      </div>
    </aside>
  );
}
