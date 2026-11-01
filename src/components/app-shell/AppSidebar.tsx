"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "@/components/brand/Logo";
import {
  MessageSquare,
  Compass,
  Settings,
  PanelLeftClose,
  Plus,
  GitCommit,
  Trash2,
} from "lucide-react";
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
    href: "/app/explore",
    label: "Explore",
    icon: <Compass className="w-4 h-4" />,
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

    const handleUpdate = () => refreshSessions();
    window.addEventListener(CHAT_UPDATED_EVENT, handleUpdate);

    return () => {
      window.removeEventListener(CHAT_UPDATED_EVENT, handleUpdate);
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

  const handleStartNewChat = () => {
    router.push("/app/chat");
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

        {/* Recent Chat Sessions Section */}
        {!collapsed && (
          <div className="pt-4 mt-3 border-t border-white/[0.08]">
            <div className="flex items-center justify-between px-3 mb-2">
              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Recent Chats
              </span>
              <button
                onClick={handleStartNewChat}
                className="p-1 hover:bg-white/[0.08] text-slate-400 hover:text-white rounded-md transition-colors"
                title="Start new chat"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-0.5">
              {recentSessions.length > 0 ? (
                recentSessions.map((session) => {
                  const isCurrent = currentChatId === session.id;
                  return (
                    <div
                      key={session.id}
                      onClick={() => router.push(`/app/chat?id=${session.id}`)}
                      className={`group flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-all cursor-pointer ${
                        isCurrent
                          ? "bg-white/[0.08] text-white font-medium border border-white/[0.1]"
                          : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <GitCommit className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                        <div className="truncate">
                          <div className="truncate leading-tight text-slate-200">{session.title}</div>
                          <div className="text-[10px] text-slate-400 truncate">{session.repo}</div>
                        </div>
                      </div>

                      <button
                        onClick={(e) => handleDeleteSession(e, session.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 hover:text-red-400 text-slate-400 transition-all ml-1 flex-shrink-0"
                        title="Delete chat"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="px-3 py-4 text-center">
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
          <div className="flex items-center justify-between p-2 rounded-xl bg-[#0b1325] border border-white/[0.08]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#00b4d8] to-[#0077b6] flex items-center justify-center text-xs font-bold text-white shadow-sm shadow-cyan-500/20 flex-shrink-0">
                G
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">Guest Explorer</div>
                <div className="text-[10px] text-slate-400 truncate">Free Tier</div>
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
          <Link
            href="/app/settings"
            title="Settings"
            className="w-8 h-8 mx-auto rounded-lg bg-gradient-to-br from-[#00b4d8] to-[#0077b6] flex items-center justify-center text-xs font-bold text-white shadow-sm shadow-cyan-500/20 hover:scale-105 transition-transform"
          >
            G
          </Link>
        )}
      </div>
    </aside>
  );
}
