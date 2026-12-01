"use client";

import React, { useEffect, useMemo, useState } from "react";
import { FileCode2, Search, X } from "lucide-react";
import { githubByokHeaders } from "@/lib/byok";

interface TreeNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: TreeNode[];
}

function flattenFiles(nodes: TreeNode[], output: string[] = []): string[] {
  for (const node of nodes) {
    if (node.type === "file") output.push(node.path);
    else if (node.children) flattenFiles(node.children, output);
  }
  return output;
}

export function FilePickerDialog({
  open,
  owner,
  repo,
  multiple = false,
  onClose,
  onPick,
}: {
  open: boolean;
  owner: string;
  repo: string;
  multiple?: boolean;
  onClose: () => void;
  onPick: (paths: string[]) => void;
}) {
  const [files, setFiles] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setQuery("");
      setSelected([]);
      setError(null);
      setLoading(true);
    });

    fetch(`/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tree`, {
      signal: controller.signal,
      headers: githubByokHeaders(),
    })
      .then(async (response) => {
        const payload = (await response.json()) as {
          tree?: TreeNode[];
          error?: { message?: string };
        };
        if (!response.ok) throw new Error(payload.error?.message ?? "The file tree could not be loaded.");
        setFiles(flattenFiles(payload.tree ?? []));
      })
      .catch((err: unknown) => {
        if ((err as Error).name !== "AbortError") setError((err as Error).message);
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [open, owner, repo]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const list = normalized
      ? files.filter((path) => path.toLowerCase().includes(normalized))
      : files;
    return list.slice(0, 200);
  }, [files, query]);

  if (!open) return null;

  const pick = (path: string) => {
    if (!multiple) {
      onPick([path]);
      onClose();
      return;
    }
    setSelected((current) =>
      current.includes(path)
        ? current.filter((item) => item !== path)
        : current.length >= 5
          ? current
          : [...current, path]
    );
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/70 p-4 pt-[10vh] backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose files"
        className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {multiple ? "Pin files" : "Choose a file"}
            </h3>
            <p className="text-[11px] text-[var(--text-subtle)]">
              {multiple ? "Up to five files are sent first as context." : "Pick a file to explain."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[var(--border)] px-4 py-2">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-subtle)]" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter repository files…"
              autoFocus
              className="w-full rounded-[var(--radius-pill)] border border-[var(--border)] bg-[var(--bg-input)] py-2 pl-8 pr-3 text-xs text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)]"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {loading ? (
            <div className="py-10 text-center text-xs text-[var(--text-subtle)]">Loading files…</div>
          ) : error ? (
            <div className="p-4 text-xs text-[var(--danger)]">{error}</div>
          ) : filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-subtle)]">No files match.</div>
          ) : (
            <ul className="space-y-0.5">
              {filtered.map((path) => {
                const isSelected = selected.includes(path);
                return (
                  <li key={path}>
                    <button
                      type="button"
                      onClick={() => pick(path)}
                      className={`flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left font-mono text-[11px] transition-colors ${
                        isSelected
                          ? "bg-[var(--primary-soft)] text-[var(--primary-hover)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{path}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {multiple && (
          <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-subtle)]">Selected {selected.length}/5</span>
            <button
              type="button"
              disabled={selected.length === 0}
              onClick={() => {
                onPick(selected);
                onClose();
              }}
              className="btn-cta px-4 py-1.5 text-xs disabled:opacity-40"
            >
              Pin files
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
