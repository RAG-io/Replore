"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Command, CommandDialog } from "cmdk";
import { toast } from "sonner";
import {
  ArrowRight,
  Copy,
  Download,
  FileCode2,
  FileText,
  Hash,
  LayoutDashboard,
  Network,
  Loader2,
  MessageSquare,
  Search,
  Trash2,
} from "lucide-react";

import { repoPath } from "@/lib/repo-params";
import { githubByokHeaders } from "@/lib/byok";
import { clearAllSessions } from "@/lib/chat-store";
import { buildMarkdownReport } from "@/core/report/markdown-report";
import type { OverviewData } from "@/core/analysis/overview";
import {
  buildPaletteIndex,
  fetchSearchIndex,
  searchPalette,
  type PaletteIndex,
} from "@/lib/search-index";

const indexCache = new Map<string, PaletteIndex>();

interface PaletteAction {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
}

function formatRange(start: number, end: number): string {
  return start === end ? String(start) : `${start}-${end}`;
}

export function CommandPalette({
  open,
  onOpenChange,
  owner,
  repo,
  commitSha,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  owner?: string;
  repo?: string;
  commitSha?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<PaletteIndex | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  const hasRepo = Boolean(owner && repo);
  const cacheKey = hasRepo ? `${owner}/${repo}@${commitSha ?? "latest"}` : "";

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next) setQuery("");
      onOpenChange(next);
    },
    [onOpenChange]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        handleOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleOpenChange]);

  useEffect(() => {
    if (!open || !hasRepo || !owner || !repo) return;
    if (loadedKey === cacheKey) return;

    const cached = indexCache.get(cacheKey);
    if (cached) {
      queueMicrotask(() => {
        setIndex(cached);
        setLoadedKey(cacheKey);
        setError(null);
      });
      return;
    }

    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setLoading(true);
      setError(null);
      setIndex(null);
    });

    fetchSearchIndex(owner, repo, commitSha, controller.signal)
      .then((payload) => {
        const built = buildPaletteIndex(payload);
        indexCache.set(cacheKey, built);
        setIndex(built);
        setLoadedKey(cacheKey);
      })
      .catch((err: unknown) => {
        if ((err as Error).name !== "AbortError") {
          setError((err as Error).message);
        }
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [open, hasRepo, owner, repo, commitSha, cacheKey, loadedKey]);

  const results = useMemo(
    () => (index && query.trim() ? searchPalette(index, query) : { files: [], symbols: [] }),
    [index, query]
  );

  const go = useCallback(
    (path: string) => {
      handleOpenChange(false);
      router.push(path);
    },
    [handleOpenChange, router]
  );

  const copyShareLink = useCallback(async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Link copied");
    } catch {
      toast.error("The link could not be copied.");
    }
  }, []);

  const exportReport = useCallback(async () => {
    if (!owner || !repo) return;
    try {
      const shaQuery = commitSha ? `?sha=${encodeURIComponent(commitSha)}` : "";
      const base = `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
      const [overviewResponse, diagramResponse] = await Promise.all([
        fetch(`${base}/overview${shaQuery}`, { headers: githubByokHeaders() }),
        fetch(`${base}/diagram/system${shaQuery}`, { headers: githubByokHeaders() }).catch(() => null),
      ]);
      if (!overviewResponse.ok) throw new Error("Report unavailable");
      const data = (await overviewResponse.json()) as OverviewData;

      let systemDiagram: { title: string; summary: string; mermaid: string } | null = null;
      if (diagramResponse?.ok) {
        try {
          const diagramData = (await diagramResponse.json()) as {
            available?: boolean;
            mermaid?: string;
            diagram?: { title?: string; summary?: string };
          };
          if (diagramData.available && diagramData.mermaid && diagramData.diagram?.title) {
            systemDiagram = {
              title: diagramData.diagram.title,
              summary: diagramData.diagram.summary ?? "",
              mermaid: diagramData.mermaid,
            };
          }
        } catch {
          systemDiagram = null;
        }
      }

      const markdown = buildMarkdownReport(data, new Date(), systemDiagram);
      const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${owner}-${repo}-replore-report.md`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success("Report downloaded");
    } catch {
      toast.error("The report could not be exported.");
    }
  }, [owner, repo, commitSha]);

  const clearHistory = useCallback(() => {
    clearAllSessions();
    toast.success("Chat history cleared");
  }, []);

  const actions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [];
    if (owner && repo) {
      list.push(
        {
          id: "overview",
          label: "Go to Overview",
          hint: "Repository facts and structure",
          keywords: "repo home summary",
          icon: <LayoutDashboard className="h-4 w-4" />,
          run: () => go(repoPath(owner, repo, "overview")),
        },
        {
          id: "chat",
          label: "Go to Chat",
          hint: "Ask about this repository",
          keywords: "ask question",
          icon: <MessageSquare className="h-4 w-4" />,
          run: () => go(repoPath(owner, repo, "chat")),
        },
        {
          id: "files",
          label: "Go to Files",
          hint: "Browse the repository tree",
          keywords: "browse tree source",
          icon: <FileCode2 className="h-4 w-4" />,
          run: () => go(repoPath(owner, repo, "files")),
        },
        {
          id: "diagram",
          label: "Go to Diagram",
          hint: "Dependencies and system design",
          keywords: "graph architecture layers",
          icon: <Network className="h-4 w-4" />,
          run: () => go(repoPath(owner, repo, "diagram")),
        },
        {
          id: "digest",
          label: "Go to Digest",
          hint: "ASCII tree and token-budget digest",
          keywords: "tree export text",
          icon: <FileText className="h-4 w-4" />,
          run: () => go(repoPath(owner, repo, "digest")),
        },
        {
          id: "export-report",
          label: "Export report",
          hint: "Download a Markdown report",
          keywords: "markdown download",
          icon: <Download className="h-4 w-4" />,
          run: () => exportReport(),
        }
      );
    }
    list.push(
      {
        id: "copy-share",
        label: "Copy share link",
        hint: "Copy this page URL",
        keywords: "url clipboard",
        icon: <Copy className="h-4 w-4" />,
        run: () => copyShareLink(),
      },
      {
        id: "clear-history",
        label: "Clear all chat history",
        hint: "Stored in this browser only",
        keywords: "delete local reset",
        icon: <Trash2 className="h-4 w-4" />,
        run: () => clearHistory(),
      }
    );
    return list;
  }, [owner, repo, go, exportReport, copyShareLink, clearHistory]);

  const visibleActions = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return actions;
    return actions.filter((action) =>
      `${action.label} ${action.hint} ${action.keywords}`.toLowerCase().includes(normalized)
    );
  }, [actions, query]);

  const hasResults =
    results.files.length > 0 || results.symbols.length > 0 || visibleActions.length > 0;

  const selectAction = (action: PaletteAction) => {
    handleOpenChange(false);
    void action.run();
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={handleOpenChange}
      label="Command palette"
      shouldFilter={false}
      loop
      overlayClassName="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm"
      contentClassName="fixed left-1/2 top-[12vh] z-[81] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl"
    >
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-4">
        <Search className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" />
        <Command.Input
          value={query}
          onValueChange={setQuery}
          placeholder={hasRepo ? "Search files, symbols, or actions..." : "Search actions..."}
          className="h-11 w-full bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)]"
        />
        {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--primary)]" />}
        <kbd className="hidden shrink-0 rounded border border-[var(--border)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-subtle)] sm:inline">
          esc
        </kbd>
      </div>

      <Command.List className="max-h-[min(60vh,460px)] overflow-y-auto p-2">
        {!hasResults && (
          <Command.Empty className="px-3 py-10 text-center text-xs text-[var(--text-subtle)]">
            {loading ? "Indexing repository files…" : "No matches found."}
          </Command.Empty>
        )}

        {error && (
          <p className="mx-2 mb-2 rounded-[var(--radius-sm)] border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2 text-[11px] text-[var(--danger)]">
            {error}
          </p>
        )}

        {results.files.length > 0 && (
          <Command.Group
            heading="Files"
            className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[9px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-[var(--text-subtle)]"
          >
            {results.files.map((file) => (
              <Command.Item
                key={`file:${file.path}`}
                value={`file:${file.path}`}
                onSelect={() => go(repoPath(owner!, repo!, "files", { path: file.path }))}
                className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-xs text-[var(--text-muted)] data-[selected=true]:bg-[var(--bg-hover)] data-[selected=true]:text-[var(--text)]"
              >
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                <span className="min-w-0 flex-1 truncate font-mono">{file.path}</span>
                {file.lang && (
                  <span className="shrink-0 font-mono text-[10px] text-[var(--text-subtle)]">
                    {file.lang}
                  </span>
                )}
                <ArrowRight className="h-3 w-3 shrink-0 opacity-0" />
              </Command.Item>
            ))}
          </Command.Group>
        )}

        {results.symbols.length > 0 && (
          <Command.Group
            heading="Symbols"
            className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[9px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-[var(--text-subtle)]"
          >
            {results.symbols.map((symbol) => (
              <Command.Item
                key={`symbol:${symbol.path}:${symbol.name}:${symbol.start}:${symbol.symbolKind}`}
                value={`symbol:${symbol.path}:${symbol.name}:${symbol.start}:${symbol.symbolKind}`}
                onSelect={() =>
                  go(
                    repoPath(owner!, repo!, "files", {
                      path: symbol.path,
                      lines: formatRange(symbol.start, symbol.end),
                    })
                  )
                }
                className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-xs text-[var(--text-muted)] data-[selected=true]:bg-[var(--bg-hover)] data-[selected=true]:text-[var(--text)]"
              >
                <Hash className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                <span className="shrink-0 font-mono text-[11px] text-[var(--text)]">{symbol.name}</span>
                <span className="rounded border border-[var(--border)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-subtle)]">
                  {symbol.symbolKind}
                </span>
                <span className="min-w-0 flex-1 truncate text-right font-mono text-[10px] text-[var(--text-subtle)]">
                  {symbol.path}:{symbol.start}
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        )}

        {visibleActions.length > 0 && (
          <>
            {(results.files.length > 0 || results.symbols.length > 0) && (
              <Command.Separator className="my-1 h-px bg-[var(--border)]" alwaysRender />
            )}
            <Command.Group
              heading="Actions"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[9px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-[var(--text-subtle)]"
            >
              {visibleActions.map((action) => (
                <Command.Item
                  key={action.id}
                  value={action.id}
                  onSelect={() => selectAction(action)}
                  className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-xs text-[var(--text-muted)] data-[selected=true]:bg-[var(--bg-hover)] data-[selected=true]:text-[var(--text)]"
                >
                  <span className="shrink-0 text-[var(--primary)]">{action.icon}</span>
                  <span className="shrink-0 text-[var(--text)]">{action.label}</span>
                  <span className="min-w-0 flex-1 truncate text-[10px] text-[var(--text-subtle)]">
                    {action.hint}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          </>
        )}
      </Command.List>
    </CommandDialog>
  );
}
