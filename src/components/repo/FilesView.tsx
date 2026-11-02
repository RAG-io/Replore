"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { repoPath } from "@/lib/repo-params";
import {
  Folder,
  FileCode2,
  ChevronRight,
  ChevronDown,
  Copy,
  Check,
  ExternalLink,
  MessageSquare,
  Search,
  RotateCw,
  AlertTriangle,
} from "lucide-react";

interface FileNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: FileNode[];
  size?: number;
}

interface LoadedFile {
  path: string;
  content: string;
  lines: number;
  size: number;
  symbols?: { name: string; kind: string; startLine: number; endLine: number }[];
  language?: string;
}

export function FilesView({ owner, repo }: { owner: string; repo: string }) {
  const searchParams = useSearchParams();
  const initialPath = searchParams.get("path") || "";
  const initialLines = searchParams.get("lines") || "";

  const [tree, setTree] = useState<FileNode[]>([]);
  const [loadingTree, setLoadingTree] = useState(true);
  const [treeError, setTreeError] = useState<string | null>(null);

  const [selectedPath, setSelectedPath] = useState<string | null>(initialPath || null);
  const [highlightLines, setHighlightLines] = useState<string>(initialLines);
  const [fileData, setFileData] = useState<LoadedFile | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [filterText, setFilterText] = useState("");
  const [copied, setCopied] = useState(false);

  // Parse lines range e.g. "10-25" -> { start: 10, end: 25 }
  const parsedLineRange = useMemo(() => {
    if (!highlightLines) return null;
    const parts = highlightLines.split("-").map((p) => parseInt(p.trim(), 10));
    if (parts.length === 2 && !isNaN(parts[0]!) && !isNaN(parts[1]!)) {
      return { start: Math.min(parts[0]!, parts[1]!), end: Math.max(parts[0]!, parts[1]!) };
    }
    if (parts.length === 1 && !isNaN(parts[0]!)) {
      return { start: parts[0]!, end: parts[0]! };
    }
    return null;
  }, [highlightLines]);

  // Load Tree
  useEffect(() => {
    let ignore = false;

    async function loadTree() {
      setLoadingTree(true);
      setTreeError(null);
      try {
        const res = await fetch(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tree`);
        const data = await res.json();
        if (ignore) return;
        if (!res.ok) throw new Error(data.error?.message || "Failed to load directory tree");
        setTree(data.tree || []);

        // Auto expand root folders
        const exp: Record<string, boolean> = {};
        for (const node of data.tree || []) {
          if (node.type === "dir") exp[node.path] = true;
        }
        setExpandedFolders(exp);
      } catch (err) {
        if (!ignore) {
          setTreeError((err as Error).message || "Failed to load directory tree");
        }
      } finally {
        if (!ignore) {
          setLoadingTree(false);
        }
      }
    }

    loadTree();
    return () => {
      ignore = true;
    };
  }, [owner, repo]);

  // Load File Content
  const loadFile = useCallback(
    async (filePath: string) => {
      setSelectedPath(filePath);
      setLoadingFile(true);
      setFileError(null);

      try {
        const res = await fetch(
          `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/file?path=${encodeURIComponent(filePath)}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || "Failed to load file content");
        setFileData(data);

        // Update URL query params without navigation
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", repoPath(owner, repo, "files", { path: filePath }));
        }
      } catch (err) {
        setFileError((err as Error).message || "Failed to load file");
      } finally {
        setLoadingFile(false);
      }
    },
    [owner, repo]
  );

  // Load initialPath on mount if provided
  useEffect(() => {
    if (initialPath) {
      let ignore = false;
      queueMicrotask(() => {
        if (!ignore) {
          loadFile(initialPath);
        }
      });
      return () => {
        ignore = true;
      };
    }
  }, [initialPath, loadFile]);

  const toggleFolder = (folderPath: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [folderPath]: !prev[folderPath],
    }));
  };

  const copyPath = () => {
    if (!selectedPath) return;
    navigator.clipboard.writeText(selectedPath);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Render tree node recursively
  const renderNode = (node: FileNode, depth = 0) => {
    if (filterText && !node.path.toLowerCase().includes(filterText.toLowerCase())) {
      if (node.type === "file") return null;
      // If dir, only hide if none of its children match
      const hasMatch = (n: FileNode): boolean =>
        n.path.toLowerCase().includes(filterText.toLowerCase()) ||
        Boolean(n.children?.some(hasMatch));
      if (!hasMatch(node)) return null;
    }

    if (node.type === "dir") {
      const isExpanded = expandedFolders[node.path] ?? false;
      return (
        <div key={node.path}>
          <button
            type="button"
            onClick={() => toggleFolder(node.path)}
            style={{ paddingLeft: `${depth * 14 + 10}px` }}
            className="w-full flex items-center gap-1.5 py-1 px-2 hover:bg-[var(--bg-hover)] text-xs text-[var(--text-muted)] hover:text-[var(--text)] transition-colors text-left"
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--text-subtle)]" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--text-subtle)]" />
            )}
            <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--primary)]" />
            <span className="font-mono truncate">{node.name}</span>
          </button>
          {isExpanded && node.children && (
            <div>{node.children.map((child) => renderNode(child, depth + 1))}</div>
          )}
        </div>
      );
    }

    const isSelected = selectedPath === node.path;
    return (
      <button
        key={node.path}
        type="button"
        onClick={() => {
          setHighlightLines("");
          loadFile(node.path);
        }}
        style={{ paddingLeft: `${depth * 14 + 24}px` }}
        className={`w-full flex items-center justify-between py-1 px-2 text-xs font-mono transition-colors text-left ${
          isSelected
            ? "bg-[var(--primary-soft)] text-[var(--primary-hover)] font-medium"
            : "text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--bg-hover)]"
        }`}
      >
        <div className="flex items-center gap-1.5 truncate">
          <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
          <span className="truncate">{node.name}</span>
        </div>
        {node.size !== undefined && (
          <span className="text-[10px] text-[var(--text-subtle)] shrink-0 ml-2">
            {node.size > 1024 ? `${Math.round(node.size / 1024)}k` : `${node.size}b`}
          </span>
        )}
      </button>
    );
  };

  const fileLines = useMemo(() => {
    const content = fileData?.content;
    if (!content) return [];
    return content.split("\n");
  }, [fileData]);

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-6 h-[calc(100vh-64px)] flex flex-col">
      <div className="flex-1 grid grid-cols-1 md:grid-cols-12 gap-6 min-h-0">
        {/* Left Pane: Tree & Search (4 cols) */}
        <div className="md:col-span-4 flex flex-col p-4 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] min-h-0">
          <div className="relative mb-3">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--text-subtle)]" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter files..."
              className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--bg-input)] border border-[var(--border)] focus:border-[var(--primary)] text-xs text-[var(--text)] placeholder-[var(--text-subtle)] outline-none font-mono"
            />
          </div>

          <div className="flex-1 overflow-y-auto pr-1 space-y-0.5">
            {loadingTree ? (
              <div className="flex items-center justify-center h-40 text-xs font-mono text-[var(--text-subtle)] gap-2">
                <RotateCw className="w-3.5 h-3.5 animate-spin text-[var(--primary)]" />
                <span>Loading tree…</span>
              </div>
            ) : treeError ? (
              <div className="p-3 rounded-lg bg-[var(--danger)]/10 text-[var(--danger)] text-xs">
                {treeError}
              </div>
            ) : tree.length === 0 ? (
              <div className="text-center py-8 text-xs text-[var(--text-subtle)] font-mono">
                No files found.
              </div>
            ) : (
              tree.map((node) => renderNode(node))
            )}
          </div>
        </div>

        {/* Right Pane: File Viewer (8 cols) */}
        <div className="md:col-span-8 flex flex-col p-4 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] min-h-0">
          {selectedPath ? (
            <div className="flex flex-col h-full min-h-0">
              {/* File Header Bar */}
              <div className="flex items-center justify-between pb-3 border-b border-[var(--border)] mb-3">
                <div className="flex items-center gap-2 truncate">
                  <FileCode2 className="w-4 h-4 text-[var(--primary)] shrink-0" />
                  <span className="font-mono text-xs font-semibold text-[var(--text)] truncate">
                    {selectedPath}
                  </span>
                  {fileData?.language && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-subtle)]">
                      {fileData.language}
                    </span>
                  )}
                  {parsedLineRange && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--primary-soft)] text-[var(--primary-hover)] border border-[var(--primary)]/20">
                      L{parsedLineRange.start}–{parsedLineRange.end}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={copyPath}
                    className="p-1.5 rounded-[var(--radius-pill)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
                    title="Copy file path"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[var(--success)]" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>

                  <a
                    href={`https://github.com/${owner}/${repo}/blob/main/${selectedPath}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 rounded-[var(--radius-pill)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
                    title="Open on GitHub"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <Link
                    href={repoPath(owner, repo, "chat")}
                    className="btn-secondary-pill text-[11px] py-1 px-3 ml-1"
                  >
                    <MessageSquare className="w-3 h-3 mr-1" />
                    <span>Explain file</span>
                  </Link>
                </div>
              </div>

              {/* Code Content */}
              <div className="flex-1 overflow-auto rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] font-mono text-xs">
                {loadingFile ? (
                  <div className="flex items-center justify-center h-full text-[var(--text-subtle)] gap-2">
                    <RotateCw className="w-4 h-4 animate-spin text-[var(--primary)]" />
                    <span>Loading file content…</span>
                  </div>
                ) : fileError ? (
                  <div className="p-4 text-[var(--danger)] text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" />
                    <span>{fileError}</span>
                  </div>
                ) : (
                  <table className="w-full border-collapse">
                    <tbody>
                      {fileLines.map((line, idx) => {
                        const lineNum = idx + 1;
                        const isHighlighted =
                          parsedLineRange &&
                          lineNum >= parsedLineRange.start &&
                          lineNum <= parsedLineRange.end;

                        return (
                          <tr
                            key={lineNum}
                            className={isHighlighted ? "bg-[var(--primary-soft)]" : "hover:bg-[var(--bg-hover)]"}
                          >
                            <td className="w-12 py-0.5 pr-3 text-right select-none text-[var(--text-subtle)] opacity-50 border-r border-[var(--border)] text-[11px]">
                              {lineNum}
                            </td>
                            <td className="py-0.5 pl-4 pr-2 whitespace-pre text-[var(--text)]">
                              {line || " "}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center text-xs text-[var(--text-subtle)] space-y-2">
              <FileCode2 className="w-8 h-8 opacity-40 text-[var(--primary)]" />
              <p>Select a file from the tree to view its contents and symbols.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
