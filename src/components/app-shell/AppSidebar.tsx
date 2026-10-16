"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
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
} from "lucide-react";

const NAV_ITEMS = [
  {
    href: "/app/chat",
    label: "Chat with Repo",
    badge: "F1",
    icon: <MessageSquare className="w-4 h-4" />,
  },
  {
    href: "/app/issues",
    label: "Explore Issues",
    badge: "F2",
    icon: <CircleAlert className="w-4 h-4" />,
  },
  {
    href: "/app/playbook",
    label: "Contribution Playbook",
    badge: "F3",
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

const RECENT_CHATS = [
  { title: "Analyze React repository", type: "chat" },
  { title: "Memory leak in event listener", type: "github" },
  { title: "Explain useEffect cleanup", type: "github" },
  { title: "Find good first issues", type: "github" },
  { title: "Set up contribution plan", type: "github" },
];

export function AppSidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <aside
      className="flex flex-col h-full transition-all duration-200 select-none bg-[var(--bg-elevated)] border-r border-[var(--border)]"
      style={{
        width: collapsed ? "68px" : "250px",
        minWidth: collapsed ? "68px" : "250px",
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 h-14 border-b border-[var(--border)]">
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
          className="p-1.5 rounded-md hover:bg-[var(--bg-active)] text-[var(--text-muted)] hover:text-white transition-colors"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <PanelLeftClose className={`w-4 h-4 transition-transform ${collapsed ? "rotate-180" : ""}`} />
        </button>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                isActive
                  ? "bg-[var(--bg-active)] text-white border border-[var(--primary)]/40 shadow-sm shadow-[var(--primary)]/10"
                  : "text-[var(--text-muted)] hover:text-white hover:bg-[var(--bg-card)]"
              }`}
              title={collapsed ? item.label : undefined}
            >
              <span className={isActive ? "text-[var(--primary)]" : "text-[var(--text-muted)]"}>
                {item.icon}
              </span>
              {!collapsed && (
                <div className="flex items-center justify-between flex-1">
                  <span>{item.label}</span>
                  {item.badge && (
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[var(--primary)]/10 text-[var(--primary)] border border-[var(--primary)]/20">
                      {item.badge}
                    </span>
                  )}
                </div>
              )}
            </Link>
          );
        })}

        {/* Recent Chats Section */}
        {!collapsed && (
          <div className="pt-6">
            <div className="flex items-center justify-between px-3 pb-2 text-[10px] font-mono uppercase tracking-wider text-[var(--text-subtle)]">
              <span>Recent Chats</span>
              <Link href="/app/chat" className="hover:text-white transition-colors" title="New Chat">
                <Plus className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="space-y-0.5">
              {RECENT_CHATS.map((chat, idx) => (
                <Link
                  key={idx}
                  href="/app/chat"
                  className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs text-[var(--text-muted)] hover:text-white hover:bg-[var(--bg-card)] transition-colors truncate"
                >
                  <GitCommit className="w-3.5 h-3.5 flex-shrink-0 text-[var(--text-subtle)]" />
                  <span className="truncate">{chat.title}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* User Footer */}
      <div className="p-3 border-t border-[var(--border)]">
        {!collapsed ? (
          <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[var(--primary)]/20 border border-[var(--primary)]/30 flex items-center justify-center text-xs font-bold text-[var(--primary)]">
                G
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">Guest User</div>
                <div className="text-[10px] text-[var(--text-muted)] truncate">Free Tier</div>
              </div>
            </div>
            <Link
              href="/app/settings"
              className="text-[var(--text-subtle)] hover:text-white p-1"
              title="Settings"
            >
              <Settings className="w-3.5 h-3.5" />
            </Link>
          </div>
        ) : (
          <div className="w-8 h-8 mx-auto rounded-lg bg-[var(--primary)]/20 border border-[var(--primary)]/30 flex items-center justify-center text-xs font-bold text-[var(--primary)]">
            G
          </div>
        )}
      </div>
    </aside>
  );
}
