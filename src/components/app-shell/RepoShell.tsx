"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowUpRight,
  ChevronRight,
  FileCode2,
  FileText,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { CommandPalette } from "@/components/app-shell/CommandPalette";
import {
  HistoryButton,
  QuotaMeter,
  RepoExternalLink,
  RepoSwitchDialog,
  ShareButton,
  UtilityLinks,
  useQuotaData,
} from "@/components/app-shell/RepoPanels";
import {
  ShellPageActionProvider,
  useCurrentPageAction,
  type PageAction,
} from "@/components/app-shell/page-action";
import {
  MOBILE_PRIMARY_TABS,
  REPO_TABS,
  activeRepoTab,
  shellBreadcrumb,
  tabDefinition,
  tabDisabledReason,
  tabHref,
} from "@/lib/shell-nav";
import { useRepoSession } from "@/components/repo/RepoSessionProvider";
import { StarPrompt } from "@/components/repo/StarPrompt";
import { useFocusTrap } from "@/components/app-shell/use-focus-trap";

const TAB_ICONS = {
  overview: LayoutDashboard,
  chat: MessageSquare,
  files: FileCode2,
  digest: FileText,
  diagram: Network,
} as const;

const ACTION_ICONS = {
  ask: ArrowUpRight,
  new: Plus,
  generate: Sparkles,
  refresh: RefreshCw,
  file: FileCode2,
} as const;

const SIDEBAR_KEY = "replore.sidebar.collapsed";

function persistCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0");
  } catch {
    // Storage can be unavailable in private or sandboxed contexts.
  }
  try {
    document.cookie = `replore.sidebar=${collapsed ? "collapsed" : "expanded"}; Path=/; Max-Age=31536000; SameSite=Lax`;
  } catch {
    // Cookie writes can be blocked independently of localStorage.
  }
}

function RepoShellFrame({
  owner,
  repo,
  defaultCollapsed,
  children,
}: {
  owner: string;
  repo: string;
  defaultCollapsed: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const session = useRepoSession();
  const mode = session.mode;
  const activeTab = activeRepoTab(pathname);
  const { quota, refresh } = useQuotaData();

  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const drawerRef = useRef<HTMLDivElement>(null);
  const closeDrawer = () => setDrawerOpen(false);
  useFocusTrap(drawerRef, drawerOpen, closeDrawer);

  const pageAction = useCurrentPageAction();

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(SIDEBAR_KEY);
      if (stored !== null) {
        queueMicrotask(() => setCollapsed(stored === "1"));
      }
    } catch {
      // Keep the server-rendered preference when storage is blocked.
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => setDrawerOpen(false));
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [drawerOpen]);

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      const next = !value;
      persistCollapsed(next);
      return next;
    });
  };

  const breadcrumb = shellBreadcrumb(owner, repo, activeTab);

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <a href="#repo-content" className="skip-link">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside
        className="shell-sidebar"
        data-collapsed={collapsed}
        aria-label="Repository navigation"
      >
        <div
          className={`flex h-14 shrink-0 items-center border-b border-[var(--border)] ${
            collapsed ? "justify-center px-2" : "justify-between px-3"
          }`}
        >
          <Link
            href="/"
            aria-label="Replore home"
            className="flex items-center gap-2.5 rounded-[6px] focus-visible:outline-offset-4"
          >
            <Logo size="sm" showText={false} />
            {!collapsed ? (
              <span className="text-[15px] font-semibold tracking-[-0.03em]">Replore</span>
            ) : null}
          </Link>
          {!collapsed ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Collapse sidebar"
              aria-pressed={collapsed}
              title="Collapse sidebar"
              className="rounded-[6px] p-1.5 text-[var(--text-subtle)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className={`shrink-0 border-b border-[var(--border)] ${collapsed ? "p-2" : "p-2.5"}`}>
          {collapsed ? (
            <button
              type="button"
              onClick={() => setSwitchOpen(true)}
              aria-label={`Current repository ${owner}/${repo}. Change repository.`}
              title={`${owner}/${repo} — change repository`}
              className="flex h-10 w-full items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text)] transition-colors hover:border-[var(--border-strong)]"
            >
              <span className="text-[15px] font-semibold uppercase">{repo.slice(0, 1)}</span>
            </button>
          ) : (
            <div className="rounded-[8px] border border-[var(--border)] bg-[var(--bg-card)] p-2">
              <div className="flex items-start justify-between gap-2">
                <a
                  href={`https://github.com/${owner}/${repo}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 flex-1 rounded-[4px]"
                >
                  <span className="label block">Repository</span>
                  <span className="mt-0.5 block truncate font-mono text-[12px] leading-5">
                    <span className="text-[var(--text-subtle)]">{owner}/</span>
                    <span className="font-semibold text-[var(--text)]">{repo}</span>
                  </span>
                </a>
                <RepoExternalLink owner={owner} repo={repo} />
              </div>
              <button
                type="button"
                onClick={() => setSwitchOpen(true)}
                className="mt-1.5 flex w-full items-center justify-between rounded-[5px] px-1.5 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
              >
                <span>Change repository</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        <nav aria-label="Repository sections" className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {!collapsed ? <p className="label mb-2 px-2">Sections</p> : null}
          <div className="space-y-0.5">
            {REPO_TABS.map((item) => {
              const Icon = TAB_ICONS[item.id];
              const reason = tabDisabledReason(item.id, mode);
              const active = item.id === activeTab;
              const label = item.label;

              if (reason) {
                return (
                  <span
                    key={item.id}
                    role="link"
                    aria-disabled="true"
                    aria-label={`${label}. ${reason}`}
                    tabIndex={0}
                    title={reason}
                    className="nav-link"
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {!collapsed ? (
                      <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                        <span className="truncate">{label}</span>
                        <span className="rounded-[3px] border border-[var(--border)] px-1 text-[8px] uppercase tracking-wider">
                          off
                        </span>
                      </span>
                    ) : null}
                  </span>
                );
              }

              return (
                <Link
                  key={item.id}
                  href={tabHref(owner, repo, item.id)}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? label : undefined}
                  onClick={() => setDrawerOpen(false)}
                  className="nav-link"
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {!collapsed ? <span className="truncate">{label}</span> : null}
                  {!collapsed && active ? (
                    <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--primary)]" />
                  ) : null}
                </Link>
              );
            })}
          </div>
        </nav>

        <div className={`shrink-0 border-t border-[var(--border)] ${collapsed ? "p-2" : "p-2.5"}`}>
          <QuotaMeter quota={quota} refresh={refresh} collapsed={collapsed} />
          <div className="my-1.5 h-px bg-[var(--border)]" />
          <div className="space-y-0.5">
            <ShareButton collapsed={collapsed} />
            <HistoryButton collapsed={collapsed} />
            <UtilityLinks collapsed={collapsed} />
          </div>
          {collapsed ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Expand sidebar"
              aria-pressed={collapsed}
              title="Expand sidebar"
              className="mt-1 flex h-9 w-full items-center justify-center rounded-[8px] text-[var(--text-subtle)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </aside>

      {/* Content column */}
      <div className="shell-main min-w-0" data-collapsed={collapsed}>
        <header className="shell-topbar">
          {/* Mobile identity */}
          <div className="flex min-w-0 items-center gap-1.5 lg:hidden">
            <Link href="/" aria-label="Replore home" className="shrink-0 rounded-[6px]">
              <Logo size="sm" showText={false} />
            </Link>
            <span className="min-w-0 truncate font-mono text-[11px] text-[var(--text-subtle)]">
              <span>{owner}/</span>
              <span className="font-semibold text-[var(--text)]">{repo}</span>
            </span>
          </div>

          {/* Desktop breadcrumb */}
          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 lg:flex">
            {breadcrumb.map((part, index) => (
              <React.Fragment key={`${part}-${index}`}>
                {index > 0 ? (
                  <ChevronRight
                    className="h-3 w-3 shrink-0 text-[var(--text-subtle)]"
                    aria-hidden="true"
                  />
                ) : null}
                <span
                  className={`truncate text-xs ${
                    index === breadcrumb.length - 1
                      ? "font-medium text-[var(--text)]"
                      : "text-[var(--text-subtle)]"
                  }`}
                  aria-current={index === breadcrumb.length - 1 ? "page" : undefined}
                >
                  {part}
                </span>
              </React.Fragment>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search repository and actions"
              className="flex h-8 items-center gap-2 rounded-[7px] border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
            >
              <Search className="h-3.5 w-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="kbd hidden md:inline-flex" data-combo="⌘K" aria-hidden="true" />
            </button>

            <PageActionButton action={pageAction} />

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open repository menu"
              aria-expanded={drawerOpen}
              aria-controls="repo-mobile-drawer"
              className="flex h-8 w-8 items-center justify-center rounded-[7px] border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition-colors hover:text-[var(--text)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main id="repo-content" tabIndex={-1} className="min-w-0 outline-none">
          {children}
        </main>
      </div>

      {/* Mobile bottom tabs */}
      <nav
        aria-label="Repository sections"
        className="shell-bottomnav fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--bg-inset)]/95 backdrop-blur-md lg:hidden"
      >
        <div className="grid h-16 grid-cols-5">
          {MOBILE_PRIMARY_TABS.map((id) => {
            const item = tabDefinition(id);
            const Icon = TAB_ICONS[id];
            const reason = tabDisabledReason(id, mode);
            const active = id === activeTab;
            if (reason) {
              return (
                <span
                  key={id}
                  role="link"
                  aria-disabled="true"
                  aria-label={`${item.shortLabel}. ${reason}`}
                  title={reason}
                  tabIndex={0}
                  className="relative flex flex-col items-center justify-center gap-1 text-[var(--text-subtle)] opacity-50"
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  <span className="text-[9px] font-medium">{item.shortLabel}</span>
                </span>
              );
            }
            return (
              <Link
                key={id}
                href={tabHref(owner, repo, id)}
                aria-current={active ? "page" : undefined}
                className="relative flex flex-col items-center justify-center gap-1 text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-5 top-0 h-px bg-[var(--primary)]"
                  />
                ) : null}
                <Icon
                  className={`h-[18px] w-[18px] ${
                    active ? "text-[var(--primary)]" : "text-[var(--text-subtle)]"
                  }`}
                  aria-hidden="true"
                />
                <span
                  className={`text-[9px] font-medium ${
                    active ? "text-[var(--text)]" : ""
                  }`}
                >
                  {item.shortLabel}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Mobile drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <button
            type="button"
            aria-label="Close repository menu"
            onClick={closeDrawer}
            className="absolute inset-0 bg-black/70 backdrop-blur-[2px] animate-fade-in"
          />
          <div
            ref={drawerRef}
            id="repo-mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Repository menu"
            className="animate-drawer-in relative flex h-full w-[min(84vw,320px)] flex-col overflow-hidden border-r border-[var(--border-strong)] bg-[var(--bg-inset)] shadow-[var(--shadow-2)]"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
              <Link href="/" className="flex items-center gap-2" aria-label="Replore home">
                <Logo size="sm" showText={false} />
                <span className="text-[15px] font-semibold tracking-[-0.03em]">Replore</span>
              </Link>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close repository menu"
                className="rounded-[6px] p-1.5 text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="shrink-0 border-b border-[var(--border)] p-3">
              <div className="rounded-[8px] border border-[var(--border)] bg-[var(--bg-card)] p-2.5">
                <div className="flex items-start justify-between gap-2">
                  <a
                    href={`https://github.com/${owner}/${repo}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 flex-1"
                  >
                    <span className="label block">Repository</span>
                    <span className="mt-0.5 block truncate font-mono text-[12px]">
                      <span className="text-[var(--text-subtle)]">{owner}/</span>
                      <span className="font-semibold text-[var(--text)]">{repo}</span>
                    </span>
                  </a>
                  <RepoExternalLink owner={owner} repo={repo} />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    closeDrawer();
                    setSwitchOpen(true);
                  }}
                  className="mt-2 flex w-full items-center justify-between rounded-[5px] px-1.5 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                >
                  <span>Change repository</span>
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
            </div>

            <nav aria-label="Repository sections" className="min-h-0 flex-1 overflow-y-auto p-3">
              <p className="label mb-2 px-2">Sections</p>
              <div className="space-y-0.5">
                {REPO_TABS.map((item) => {
                  const Icon = TAB_ICONS[item.id];
                  const reason = tabDisabledReason(item.id, mode);
                  const active = item.id === activeTab;
                  if (reason) {
                    return (
                      <span
                        key={item.id}
                        role="link"
                        aria-disabled="true"
                        aria-label={`${item.label}. ${reason}`}
                        title={reason}
                        tabIndex={0}
                        className="nav-link"
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                          <span className="truncate">{item.label}</span>
                          <span className="rounded-[3px] border border-[var(--border)] px-1 text-[8px] uppercase tracking-wider">
                            off
                          </span>
                        </span>
                      </span>
                    );
                  }
                  return (
                    <Link
                      key={item.id}
                      href={tabHref(owner, repo, item.id)}
                      aria-current={active ? "page" : undefined}
                      onClick={closeDrawer}
                      className="nav-link"
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                      {active ? (
                        <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--primary)]" />
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </nav>

            <div className="shrink-0 border-t border-[var(--border)] p-3">
              <QuotaMeter quota={quota} refresh={refresh} />
              <div className="my-1.5 h-px bg-[var(--border)]" />
              <div className="space-y-0.5">
                <ShareButton />
                <HistoryButton />
                <UtilityLinks />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <RepoSwitchDialog
        open={switchOpen}
        onClose={() => setSwitchOpen(false)}
        current={{ owner, repo }}
      />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        owner={owner}
        repo={repo}
        commitSha={session.commitSha}
      />

      <StarPrompt />
    </div>
  );
}

function PageActionButton({ action }: { action: PageAction | null }) {
  if (!action) {
    return null;
  }

  const Icon = ACTION_ICONS[action.icon ?? "ask"];
  const classes =
    "inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-[rgba(255,255,255,0.08)] bg-[var(--primary)] px-2.5 text-[11px] font-semibold text-[var(--primary-ink)] shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50";
  const content = (
    <>
      <Icon className={`h-3.5 w-3.5 ${action.busy ? "animate-spin" : ""}`} aria-hidden="true" />
      <span className="hidden sm:inline">{action.label}</span>
    </>
  );

  if (action.disabled) {
    return (
      <span
        aria-disabled="true"
        aria-label={action.label}
        title={action.title ?? action.label}
        className={`${classes} opacity-50`}
      >
        {content}
      </span>
    );
  }

  if (action.href) {
    return (
      <Link href={action.href} title={action.title} aria-label={action.label} className={classes}>
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={action.onClick}
      title={action.title}
      aria-label={action.label}
      className={classes}
      disabled={action.busy}
    >
      {content}
    </button>
  );
}

export function RepoShell({
  owner,
  repo,
  defaultCollapsed = false,
  children,
}: {
  owner: string;
  repo: string;
  defaultCollapsed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <ShellPageActionProvider>
      <RepoShellFrame
        owner={owner}
        repo={repo}
        defaultCollapsed={defaultCollapsed}
      >
        {children}
      </RepoShellFrame>
    </ShellPageActionProvider>
  );
}
