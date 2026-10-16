"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import {
  Folder,
  FileCode,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  MessageSquare,
  AlertTriangle,
  Code2,
  ChevronRight,
  ChevronDown,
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

export default function CodebasePage() {
  const { owner, repo, defaultBranch } = useActiveRepo();
  const [tree, setTree] = useState<FileNode[]>([]);
  const [loadingTree, setLoadingTree] = useState(true);
  const [treeError, setTreeError] = useState<string | null>(null);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileData, setFileData] = useState<LoadedFile | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);

  const loadFileContent = useCallback(async (path: string) => {
    setSelectedPath(path);
    setLoadingFile(true);
    setFileError(null);
    try {
      const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
      const headers: Record<string, string> = {};
      if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

      const res = await fetch(`/api/repos/${owner}/${repo}/file?path=${encodeURIComponent(path)}`, { headers });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to load file content");
      }
      setFileData(data);
    } catch (err: unknown) {
      setFileError((err as Error).message);
    } finally {
      setLoadingFile(false);
    }
  }, [owner, repo]);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
        const headers: Record<string, string> = {};
        if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

        const res = await fetch(`/api/repos/${owner}/${repo}/tree`, { headers });
        const data = await res.json();
        if (ignore) return;
        if (!res.ok) {
          throw new Error(data.error?.message || "Failed to load repository tree");
        }
        setTree(data.tree || []);

        // Auto-expand first level and pick the first file (or README)
        const initialExpanded: Record<string, boolean> = {};
        let firstFilePath: string | null = null;

        for (const node of data.tree || []) {
          if (node.type === "dir") {
            initialExpanded[node.path] = true;
            if (!firstFilePath && node.children) {
              for (const child of node.children) {
                if (child.type === "file") {
                  firstFilePath = child.path;
                  break;
                }
              }
            }
          } else if (!firstFilePath) {
            firstFilePath = node.path;
          }
        }

        setExpandedFolders(initialExpanded);

        // Prefer README if available
        const readmeNode = (data.tree || []).find((n: FileNode) =>
          n.name.toLowerCase().startsWith("readme")
        );
        const chosenPath = readmeNode?.path || firstFilePath;
        if (chosenPath) {
          loadFileContent(chosenPath);
        }
        setLoadingTree(false);
      } catch (err: unknown) {
        if (!ignore) {
          setTreeError((err as Error).message);
          setLoadingTree(false);
        }
      }
    }

    load();
    return () => {
      ignore = true;
    };
  }, [owner, repo, loadFileContent]);

  // Fetch repository tree manually (refresh button)
  const fetchTree = async () => {
    setLoadingTree(true);
    setTreeError(null);
    try {
      const ghToken = typeof window !== "undefined" ? localStorage.getItem("replore_github_token") : null;
      const headers: Record<string, string> = {};
      if (ghToken) headers["Authorization"] = `Bearer ${ghToken}`;

      const res = await fetch(`/api/repos/${owner}/${repo}/tree`, { headers });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to load repository tree");
      }
      setTree(data.tree || []);
    } catch (err: unknown) {
      setTreeError((err as Error).message);
    } finally {
      setLoadingTree(false);
    }
  };

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [path]: !prev[path],
    }));
  };

  const copyCode = () => {
    if (!fileData?.content) return;
    navigator.clipboard.writeText(fileData.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const renderNodes = (nodes: FileNode[], depth = 0) => {
    return nodes.map((node) => {
      const isExpanded = !!expandedFolders[node.path];
      const isSelected = selectedPath === node.path;

      if (node.type === "dir") {
        return (
          <div key={node.path} className="select-none">
            <button
              onClick={() => toggleFolder(node.path)}
              className="w-full flex items-center gap-1.5 py-1 px-2 rounded-md hover:bg-[var(--color-bg-hover)] text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer transition-colors text-left"
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
            >
              <span className="text-[10px] text-[var(--color-text-tertiary)] flex-shrink-0">
                {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              </span>
              <Folder className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
              <span className="font-mono text-xs truncate">{node.name}</span>
            </button>
            {isExpanded && node.children && (
              <div>{renderNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      return (
        <button
          key={node.path}
          onClick={() => loadFileContent(node.path)}
          className={`w-full flex items-center gap-1.5 py-1 px-2 rounded-md text-xs cursor-pointer transition-colors text-left truncate ${
            isSelected
              ? "bg-[rgba(0,180,216,0.15)] text-[var(--color-brand-primary)] font-medium border border-[rgba(0,180,216,0.3)]"
              : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] border border-transparent"
          }`}
          style={{ paddingLeft: `${depth * 12 + 20}px` }}
        >
          <FileCode className="w-3.5 h-3.5 text-[var(--color-text-tertiary)] flex-shrink-0" />
          <span className="font-mono text-xs truncate">{node.name}</span>
        </button>
      );
    });
  };

  const codeLines = fileData?.content ? fileData.content.split("\n") : [];

  return (
    <div className="flex h-full bg-[var(--color-bg-base)] overflow-hidden">
      {/* Left Column: File Tree */}
      <div className="w-72 flex-shrink-0 border-r border-[var(--color-border-default)] flex flex-col bg-[var(--color-bg-sidebar)] select-none">
        <div className="p-3.5 border-b border-[var(--color-border-default)] flex items-center justify-between">
          <div className="truncate">
            <span className="text-xs font-semibold text-white uppercase tracking-wider block truncate">
              {owner}/{repo}
            </span>
            <span className="text-[10px] text-[var(--color-text-tertiary)] font-mono">
              Branch: {defaultBranch}
            </span>
          </div>
          <button
            onClick={fetchTree}
            disabled={loadingTree}
            className="p-1 rounded hover:bg-[var(--color-bg-hover)] text-[var(--color-text-secondary)] hover:text-white transition-colors"
            title="Refresh file tree"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingTree ? "animate-spin" : ""}`} />
          </button>
        </div>

        {/* File Tree List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {loadingTree ? (
            <div className="p-6 text-center space-y-2">
              <RefreshCw className="w-5 h-5 mx-auto text-cyan-400 animate-spin" />
              <p className="text-xs text-[var(--color-text-tertiary)]">Loading tree...</p>
            </div>
          ) : treeError ? (
            treeError.toLowerCase().includes("rate limit") || treeError.includes("GITHUB_RATE_LIMITED") ? (
              <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-600/40 space-y-2.5 text-xs">
                <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                  <span>Rate Limit Reached</span>
                </div>
                <p className="text-[11px] text-amber-200/80 leading-relaxed">
                  GitHub 60 req/hr anonymous cap reached. Add a token in Settings for 5,000 req/hr.
                </p>
                <Link
                  href="/app/settings"
                  className="inline-block px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-semibold transition-all"
                >
                  Configure Token →
                </Link>
              </div>
            ) : (
              <div className="p-4 text-xs text-red-400 space-y-1">
                <div className="font-semibold flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Tree Error</span>
                </div>
                <p className="text-[11px] opacity-80">{treeError}</p>
              </div>
            )
          ) : (
            renderNodes(tree)
          )}
        </div>
      </div>

      {/* Right Column: Code Viewer & Symbols */}
      <div className="flex-1 flex flex-col min-w-0 bg-[var(--color-bg-surface)] overflow-hidden">
        {/* Top File Action Bar */}
        <div className="p-3.5 border-b border-[var(--color-border-default)] flex items-center justify-between bg-[var(--color-bg-surface)] flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode className="w-4 h-4 text-cyan-400 flex-shrink-0" />
            <span className="text-xs font-mono font-medium text-white truncate">
              {selectedPath || "Select a file from the explorer"}
            </span>
            {fileData && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--color-bg-input)] text-cyan-300 font-mono flex-shrink-0">
                {fileData.lines} lines
              </span>
            )}
          </div>

          {selectedPath && (
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={copyCode}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--color-bg-card)] border border-[var(--color-border-default)] hover:border-cyan-500 text-[var(--color-text-secondary)] hover:text-white transition-all"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>

              <Link
                href={`/app/chat?file=${encodeURIComponent(selectedPath)}`}
                className="btn-brand text-xs py-1.5 px-3 no-underline flex items-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Ask AI About File</span>
              </Link>

              <Link
                href={`https://github.com/${owner}/${repo}/blob/${defaultBranch}/${selectedPath}`}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:text-white hover:bg-[var(--color-bg-hover)] transition-colors"
                title="Open on GitHub"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>

        {/* Code Content & AST Symbols Pane */}
        <div className="flex-1 flex overflow-hidden">
          {/* Main Code View */}
          <div className="flex-1 overflow-auto bg-[#070b14] font-mono text-xs">
            {loadingFile ? (
              <div className="p-12 text-center space-y-2">
                <RefreshCw className="w-6 h-6 mx-auto text-cyan-400 animate-spin" />
                <p className="text-xs text-[var(--color-text-tertiary)]">Loading {selectedPath}...</p>
              </div>
            ) : fileError ? (
              <div className="p-8 text-center space-y-2">
                <AlertTriangle className="w-6 h-6 mx-auto text-amber-400" />
                <p className="text-xs text-red-300">{fileError}</p>
              </div>
            ) : fileData ? (
              <table className="w-full border-collapse">
                <tbody>
                  {codeLines.map((line, idx) => (
                    <tr key={idx} className="hover:bg-cyan-500/5 group">
                      <td className="w-12 text-right pr-4 pl-2 py-0.5 select-none text-[#484f58] group-hover:text-[#8b949e] border-r border-[#162032] font-mono text-[11px]">
                        {idx + 1}
                      </td>
                      <td className="pl-4 pr-4 py-0.5 whitespace-pre font-mono text-[#f0f6fc] text-[11px] leading-5">
                        {line || " "}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-12 text-center text-xs text-[var(--color-text-tertiary)]">
                Select a file from the repository tree to view its contents.
              </div>
            )}
          </div>

          {/* AST Symbols Sidebar (if symbols exist) */}
          {fileData?.symbols && fileData.symbols.length > 0 && (
            <div className="w-64 border-l border-[var(--color-border-default)] bg-[var(--color-bg-card)] flex flex-col flex-shrink-0 select-none">
              <div className="p-3 border-b border-[var(--color-border-default)] flex items-center gap-1.5 text-xs font-semibold text-white">
                <Code2 className="w-3.5 h-3.5 text-cyan-400" />
                <span>Parsed Symbols ({fileData.symbols.length})</span>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {fileData.symbols.map((sym, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded-lg bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono font-semibold text-cyan-300 truncate">
                        {sym.name}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--color-bg-chip)] text-[var(--color-brand-primary)] uppercase font-mono">
                        {sym.kind}
                      </span>
                    </div>
                    <span className="text-[10px] text-[var(--color-text-tertiary)] font-mono block">
                      Lines {sym.startLine}–{sym.endLine}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
