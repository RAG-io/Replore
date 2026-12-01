"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { githubByokHeaders } from "@/lib/byok";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  Folder,
  Link2,
  List,
  Loader2,
  MessageSquare,
  Search,
  Share2,
} from "lucide-react";

import { repoPath } from "@/lib/repo-params";
import { formatLineRange, parseFileDeepLink, type LineRange } from "@/lib/file-links";
import { githubPermalink } from "@/lib/citation-tokens";
import type { LoadedFile } from "@/lib/file-types";
import { useRepoSession } from "@/components/repo/RepoSessionProvider";
import { useShellPageAction } from "@/components/app-shell/page-action";
import { ProvenanceBadge } from "@/components/ui/ProvenanceBadge";
import { FILES_SURFACE } from "@/lib/provenance";
import { CodeViewer } from "./CodeViewer";

interface TreeNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: TreeNode[];
  size?: number;
}

const MAX_CHILDREN = 500;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isMarkdown(path: string): boolean {
  const extension = path.split(".").pop()?.toLowerCase();
  return extension === "md" || extension === "mdx" || extension === "markdown";
}

type TreeRow =
  | { kind: "node"; node: TreeNode; depth: number }
  | { kind: "more"; parent: string; depth: number; hidden: number };

function subtreeMatches(node: TreeNode, query: string): boolean {
  if (node.path.toLowerCase().includes(query)) return true;
  if (!node.children) return false;
  return node.children.some((child) => subtreeMatches(child, query));
}

function flattenVisible(
  nodes: TreeNode[],
  expanded: Record<string, boolean>,
  filter: string,
  showAll: Record<string, boolean>
): TreeRow[] {
  const query = filter.trim().toLowerCase();
  const rows: TreeRow[] = [];

  const walk = (list: TreeNode[], depth: number, parent: string) => {
    const matched = query ? list.filter((node) => subtreeMatches(node, query)) : list;
    const visibleList =
      query || showAll[parent] ? matched : matched.slice(0, MAX_CHILDREN);

    for (const node of visibleList) {
      rows.push({ kind: "node", node, depth });
      if (node.type === "dir" && node.children && node.children.length > 0) {
        if (query || expanded[node.path] === true) {
          walk(node.children, depth + 1, node.path);
        }
      }
    }

    const hidden = matched.length - visibleList.length;
    if (hidden > 0) {
      rows.push({ kind: "more", parent, depth, hidden });
    }
  };

  walk(nodes, 0, "");
  return rows;
}

export function FilesView({ owner, repo }: { owner: string; repo: string }) {
  const searchParams = useSearchParams();
  const session = useRepoSession();
  const deepPath = searchParams.get("path") ?? "";
  const deepLines = searchParams.get("lines") ?? "";

  const [tree, setTree] = useState<TreeNode[]>([]);
  const [loadingTree, setLoadingTree] = useState(true);
  const [treeError, setTreeError] = useState<string | null>(null);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [range, setRange] = useState<LineRange | null>(null);
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [preview, setPreview] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const treeRef = useRef<HTMLDivElement>(null);
  const appliedDeepLink = useRef("");

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (ignore) return;
      setLoadingTree(true);
      setTreeError(null);
    });

    fetch(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tree`, {
      headers: githubByokHeaders(),
    })
      .then(async (response) => {
        const payload = (await response.json()) as {
          tree?: TreeNode[];
          error?: { message?: string };
        };
        if (!response.ok) throw new Error(payload.error?.message ?? "The file tree could not be loaded.");
        if (ignore) return;
        setTree(payload.tree ?? []);
      })
      .catch((err: unknown) => {
        if (!ignore) setTreeError((err as Error).message);
      })
      .finally(() => {
        if (!ignore) setLoadingTree(false);
      });

    return () => {
      ignore = true;
    };
  }, [owner, repo]);

  const loadFile = useCallback(
    async (path: string, nextRange: LineRange | null) => {
      setSelectedPath(path);
      setRange(nextRange);
      setLoadingFile(true);
      setFileError(null);
      setFile(null);
      setPreview(false);

      try {
        const response = await fetch(
          `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/file?path=${encodeURIComponent(path)}`,
          { headers: githubByokHeaders() }
        );
        const payload = (await response.json()) as LoadedFile & {
          error?: { message?: string };
        };
        if (!response.ok) throw new Error(payload.error?.message ?? "The file could not be loaded.");
        setFile(payload);
        setPreview(isMarkdown(path));
        if (typeof window !== "undefined") {
          window.history.replaceState(
            null,
            "",
            repoPath(owner, repo, "files", { path, lines: formatLineRange(nextRange) })
          );
        }
      } catch (err: unknown) {
        setFileError((err as Error).message);
      } finally {
        setLoadingFile(false);
      }
    },
    [owner, repo]
  );

  // Apply a deep link once per distinct path/lines pair.
  useEffect(() => {
    const link = parseFileDeepLink({ path: deepPath, lines: deepLines });
    if (!link.path) return;
    const key = `${link.path}|${formatLineRange(link.range) ?? ""}`;
    if (appliedDeepLink.current === key) return;
    appliedDeepLink.current = key;
    void loadFile(link.path, link.range);
  }, [deepPath, deepLines, loadFile]);

  // Expand the ancestors of a deep-linked file so the tree shows it.
  useEffect(() => {
    if (!selectedPath) return;
    const parts = selectedPath.split("/");
    if (parts.length < 2) return;
    queueMicrotask(() => {
      setExpanded((current) => {
        const next = { ...current };
        let prefix = "";
        for (const part of parts.slice(0, -1)) {
          prefix = prefix ? `${prefix}/${part}` : part;
          next[prefix] = true;
        }
        return next;
      });
    });
  }, [selectedPath]);

  const visible = useMemo(
    () => flattenVisible(tree, expanded, filter, showAll),
    [tree, expanded, filter, showAll]
  );

  useEffect(() => {
    const row = visible[activeIndex];
    if (!row || row.kind !== "node") return;
    const element = treeRef.current?.querySelector<HTMLElement>(
      `[data-tree-path="${CSS.escape(row.node.path)}"]`
    );
    element?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, visible]);

  const toggleFolder = (path: string) => {
    setExpanded((current) => ({ ...current, [path]: !current[path] }));
  };

  const applyRange = (next: LineRange | null) => {
    setRange(next);
    if (selectedPath && typeof window !== "undefined") {
      window.history.replaceState(
        null,
        "",
        repoPath(owner, repo, "files", { path: selectedPath, lines: formatLineRange(next) })
      );
    }
  };

  const copy = async (value: string, key: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1600);
      toast.success(message);
    } catch {
      toast.error("Nothing was copied.");
    }
  };

  const onTreeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (visible.length === 0) return;
    const row = visible[activeIndex];

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, visible.length - 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (!row) return;

    if (row.kind === "more") {
      if (event.key === "Enter") {
        event.preventDefault();
        setShowAll((current) => ({ ...current, [row.parent]: true }));
      }
      return;
    }

    if (event.key === "ArrowRight" && row.node.type === "dir") {
      event.preventDefault();
      setExpanded((current) => ({ ...current, [row.node.path]: true }));
      return;
    }
    if (event.key === "ArrowLeft" && row.node.type === "dir") {
      event.preventDefault();
      setExpanded((current) => ({ ...current, [row.node.path]: false }));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (row.node.type === "dir") toggleFolder(row.node.path);
      else void loadFile(row.node.path, null);
    }
  };

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    const isExpanded = filter.trim() ? true : expanded[node.path] === true;
    const activeRow = visible[activeIndex];
    const isActive = activeRow?.kind === "node" && activeRow.node.path === node.path;

    if (node.type === "dir") {
      return (
        <button
          key={node.path}
          type="button"
          data-tree-path={node.path}
          onClick={() => toggleFolder(node.path)}
          style={{ paddingLeft: `${depth * 14 + 10}px` }}
          className={`flex w-full items-center gap-1.5 rounded-[5px] px-2 py-1 text-left text-xs transition-colors ${
            isActive
              ? "bg-[var(--bg-hover)] text-[var(--text)]"
              : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
          }`}
        >
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
          )}
          <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
          <span className="truncate font-mono">{node.name}</span>
        </button>
      );
    }

    const selected = selectedPath === node.path;
    return (
      <button
        key={node.path}
        type="button"
        data-tree-path={node.path}
        onClick={() => {
          void loadFile(node.path, null);
        }}
        style={{ paddingLeft: `${depth * 14 + 24}px` }}
        className={`flex w-full items-center justify-between gap-2 rounded-[5px] px-2 py-1 text-left font-mono text-xs transition-colors ${
          selected
            ? "bg-[var(--primary-soft)] font-medium text-[var(--primary-hover)]"
            : isActive
              ? "bg-[var(--bg-hover)] text-[var(--text)]"
              : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
        }`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
          <span className="truncate">{node.name}</span>
        </span>
        {node.size !== undefined && (
          <span className="ml-2 shrink-0 text-[10px] text-[var(--text-subtle)]">
            {node.size > 1024 ? `${Math.round(node.size / 1024)}k` : `${node.size}b`}
          </span>
        )}
      </button>
    );
  };

  const currentRange = range;
  const sha = file?.commitSha ?? session.commitSha;
  const permalink = selectedPath ? githubPermalink(owner, repo, sha, selectedPath, currentRange?.start, currentRange?.end) : null;
  const githubUrl = permalink ?? (sha && selectedPath ? `https://github.com/${owner}/${repo}/blob/${sha}/${selectedPath}` : null);
  const pageUrl =
    typeof window !== "undefined"
      ? window.location.href
      : repoPath(owner, repo, "files", { path: selectedPath ?? undefined, lines: formatLineRange(currentRange) });

  useShellPageAction(
    selectedPath
      ? {
          label: "Ask about file",
          href: repoPath(owner, repo, "chat", { pinned: selectedPath }),
          icon: "file",
          title: `Ask a question about ${selectedPath}`,
        }
      : null
  );

  return (
    <div className="shell-pane mx-auto flex w-full max-w-[1280px] min-w-0 flex-col px-4 py-4 sm:px-6">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-12">
        <section className="panel flex min-h-0 flex-col p-2.5 md:col-span-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="label">Repository files</p>
            <ProvenanceBadge kind={FILES_SURFACE} compact />
          </div>
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
            <input
              type="search"
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  treeRef.current?.focus();
                  setActiveIndex(0);
                }
                if (event.key === "Escape") {
                  setFilter("");
                  setActiveIndex(0);
                }
              }}
              placeholder="Filter files…"
              className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg-input)] py-1.5 pl-8 pr-3 font-mono text-xs text-[var(--text)] outline-none transition-colors placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)]"
            />
          </div>

          <div
            ref={treeRef}
            tabIndex={0}
            role="tree"
            aria-label="Repository files"
            onKeyDown={onTreeKeyDown}
            className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1 outline-none focus-visible:ring-1 focus-visible:ring-[var(--ring)]"
          >
            {loadingTree ? (
              <div className="flex h-40 items-center justify-center gap-2 font-mono text-xs text-[var(--text-subtle)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--primary)]" />
                Loading tree…
              </div>
            ) : treeError ? (
              <div className="rounded-lg bg-[var(--danger)]/10 p-3 text-xs text-[var(--danger)]">
                {treeError}
              </div>
            ) : visible.length === 0 ? (
              <div className="py-8 text-center font-mono text-xs text-[var(--text-subtle)]">
                No files found.
              </div>
            ) : (
              visible.map((row) =>
                row.kind === "node" ? (
                  renderNode(row.node, row.depth)
                ) : (
                  <button
                    key={`more:${row.parent || "root"}`}
                    type="button"
                    onClick={() => setShowAll((current) => ({ ...current, [row.parent]: true }))}
                    style={{ paddingLeft: `${row.depth * 14 + 24}px` }}
                    className="flex w-full items-center py-1 text-left font-mono text-[10px] text-[var(--primary-hover)] hover:underline"
                  >
                    Show {row.hidden.toLocaleString()} more
                  </button>
                )
              )
            )}
          </div>
          <p className="mt-2 hidden font-mono text-[9px] text-[var(--text-subtle)] md:block">
            ↑ ↓ move · → expand · ← collapse · Enter open
          </p>
        </section>

        <section className="panel flex min-h-0 flex-col p-2.5 md:col-span-8">
          {selectedPath ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileCode2 className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" />
                    <Breadcrumb path={selectedPath} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--text-subtle)]">
                    {file?.language && <span>{file.language}</span>}
                    {file && <span>{formatBytes(file.size)}</span>}
                    {file && file.lines > 0 && <span>{file.lines.toLocaleString()} lines</span>}
                    {currentRange && (
                      <span className="rounded-[4px] border border-[var(--primary)]/25 bg-[var(--primary-soft)] px-1.5 py-0.5 text-[var(--primary-hover)]">
                        L{currentRange.start}–{currentRange.end}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {isMarkdown(selectedPath) && file?.content && (
                    <div className="mr-1 flex overflow-hidden rounded-[5px] border border-[var(--border)]">
                      <button
                        type="button"
                        onClick={() => setPreview(true)}
                        className={`flex items-center gap-1 px-2 py-1 text-[10px] transition-colors ${
                          preview ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        <Eye className="h-3 w-3" /> Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreview(false)}
                        className={`flex items-center gap-1 px-2 py-1 text-[10px] transition-colors ${
                          !preview ? "bg-[var(--bg-active)] text-[var(--text)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        <Code2 className="h-3 w-3" /> Source
                      </button>
                    </div>
                  )}

                  <IconButton
                    label="Outline"
                    active={outlineOpen}
                    onClick={() => setOutlineOpen((current) => !current)}
                  >
                    <List className="h-3.5 w-3.5" />
                  </IconButton>
                  <IconButton
                    label="Copy path"
                    onClick={() => void copy(selectedPath, "path", "Path copied")}
                  >
                    {copied === "path" ? <Check className="h-3.5 w-3.5 text-[var(--success)]" /> : <Copy className="h-3.5 w-3.5" />}
                  </IconButton>
                  <IconButton
                    label="Copy permalink"
                    onClick={() => permalink && void copy(permalink, "permalink", "Permalink copied")}
                  >
                    {copied === "permalink" ? <Check className="h-3.5 w-3.5 text-[var(--success)]" /> : <Link2 className="h-3.5 w-3.5" />}
                  </IconButton>
                  <IconButton
                    label="Share"
                    onClick={() => void copy(pageUrl, "share", "Link copied")}
                  >
                    <Share2 className="h-3.5 w-3.5" />
                  </IconButton>
                  {githubUrl && (
                    <a
                      href={githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Open on GitHub"
                      title="Open on GitHub"
                      className="rounded-[5px] p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <Link
                    href={repoPath(owner, repo, "chat", { pinned: selectedPath })}
                    className="ml-1 inline-flex items-center gap-1 rounded-[5px] border border-[var(--border)] px-2 py-1 text-[10px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                  >
                    <MessageSquare className="h-3 w-3" />
                    Explain
                  </Link>
                </div>
              </header>

              <div className="mt-2 flex min-h-0 flex-1 gap-2">
                <div className="min-w-0 flex-1 overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-elevated)]">
                  {loadingFile ? (
                    <div className="flex h-full items-center justify-center gap-2 text-xs text-[var(--text-subtle)]">
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />
                      Loading file…
                    </div>
                  ) : fileError ? (
                    <div className="flex items-center gap-2 p-4 text-xs text-[var(--danger)]">
                      <AlertTriangle className="h-4 w-4" />
                      {fileError}
                    </div>
                  ) : file?.binary ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-[var(--text-muted)]">
                      <FileCode2 className="h-7 w-7 text-[var(--text-subtle)]" />
                      <p>Binary file — view it on GitHub.</p>
                      {githubUrl && (
                        <a href={githubUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--primary-hover)] hover:underline">
                          Open on GitHub
                        </a>
                      )}
                    </div>
                  ) : file?.tooLarge ? (
                    <div className="h-full overflow-y-auto p-4">
                      <p className="text-xs text-[var(--text-muted)]">
                        This file is larger than the viewer limit. The symbol outline is shown below.
                      </p>
                      <div className="mt-3 space-y-1">
                        {file.symbols.length === 0 && (
                          <p className="text-xs text-[var(--text-subtle)]">No symbols were detected.</p>
                        )}
                        {file.symbols.map((symbol, index) => (
                          <button
                            key={`${symbol.name}-${index}`}
                            type="button"
                            onClick={() => applyRange({ start: symbol.startLine, end: symbol.endLine })}
                            className="flex w-full items-center justify-between rounded px-2 py-1 font-mono text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                          >
                            <span className="truncate">{symbol.name}</span>
                            <span className="shrink-0 text-[var(--text-subtle)]">L{symbol.startLine}</span>
                          </button>
                        ))}
                      </div>
                      {githubUrl && (
                        <a href={githubUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-xs text-[var(--primary-hover)] hover:underline">
                          View the full file on GitHub
                        </a>
                      )}
                    </div>
                  ) : preview && file?.content ? (
                    <div className="h-full overflow-y-auto p-6">
                      <div className="prose-invert max-w-none text-sm text-[var(--text)]">
                        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                          {file.content}
                        </ReactMarkdown>
                      </div>
                    </div>
                  ) : file?.content ? (
                    <CodeViewer
                      content={file.content}
                      highlightedLines={file.highlightedLines}
                      range={currentRange}
                      idPrefix="files"
                      className="h-full"
                    />
                  ) : (
                    <div className="p-4 text-xs text-[var(--text-muted)]">Nothing to display.</div>
                  )}
                </div>

                {outlineOpen && file && (
                  <aside className="hidden w-56 shrink-0 overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-elevated)] p-2 lg:block">
                    <div className="px-1 pb-1 font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
                      Outline
                    </div>
                    {file.symbols.length === 0 ? (
                      <p className="px-1 py-2 text-[11px] text-[var(--text-subtle)]">No symbols detected.</p>
                    ) : (
                      <ul className="space-y-0.5">
                        {file.symbols.map((symbol, index) => (
                          <li key={`${symbol.name}-${index}`}>
                            <button
                              type="button"
                              onClick={() => applyRange({ start: symbol.startLine, end: symbol.endLine })}
                              className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left font-mono text-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                            >
                              <span className="truncate">{symbol.name}</span>
                              <span className="shrink-0 text-[var(--text-subtle)]">{symbol.startLine}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </aside>
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-[var(--text-subtle)]">
              <FileCode2 className="h-6 w-6 text-[var(--text-subtle)]" aria-hidden="true" />
              <p className="max-w-[28ch] leading-relaxed">
                Select a file to view its contents and symbols.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Breadcrumb({ path }: { path: string }) {
  const parts = path.split("/");
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1 font-mono text-xs">
      {parts.map((part, index) => (
        <React.Fragment key={`${part}-${index}`}>
          {index > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-subtle)]" />}
          <span className={index === parts.length - 1 ? "font-semibold text-[var(--text)]" : "text-[var(--text-muted)]"}>
            {part}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

function IconButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`rounded-[5px] p-1.5 transition-colors hover:bg-[var(--bg-hover)] ${
        active ? "bg-[var(--primary-soft)] text-[var(--primary-hover)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"
      }`}
    >
      {children}
    </button>
  );
}
