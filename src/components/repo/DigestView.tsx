"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ChevronDown,
  Copy,
  Download,
  FileText,
  FolderTree,
  Loader2,
  RotateCw,
  Sparkles,
} from "lucide-react";

import { renderAsciiTree } from "@/core/digest/ascii-tree";
import { friendlyErrorMessage } from "@/lib/error-messages";
import { repoPath } from "@/lib/repo-params";

interface TreePayload {
  tree?: Array<{
    name: string;
    path: string;
    type: "file" | "dir";
    size?: number;
    children?: TreePayload["tree"];
  }>;
  fileCount?: number;
  commitSha?: string;
  error?: { code: string; message: string };
}

interface FlatFile {
  path: string;
  size: number;
}

interface QuotaSnapshot {
  digests: { used: number; limit: number; remaining: number };
  resetAt: string;
}

interface DigestResponse {
  meta: {
    commitSha: string;
    mode: "full" | "budget";
    budgetTokens?: number;
    totalFiles: number;
    candidateCount: number;
    includedCount: number;
    omittedCount: number;
    estimatedTokens: number;
    sizeBytes: number;
    treeDepth: number;
    treeNotice?: string;
    warnings: string[];
  };
  files: Array<{ path: string; tokens: number; why: string[] }>;
  omitted: Array<{ path: string; reason: string }>;
  text: string;
}

const PRESETS = [8000, 16000, 32000, 64000, 128000];

function flattenTree(nodes: TreePayload["tree"], acc: FlatFile[] = []): FlatFile[] {
  for (const node of nodes ?? []) {
    if (node.type === "file") acc.push({ path: node.path, size: node.size ?? 0 });
    if (node.children && node.children.length > 0) flattenTree(node.children, acc);
  }
  return acc;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function safeFilename(owner: string, repo: string, suffix: string): string {
  const clean = (value: string) => value.replace(/[^A-Za-z0-9._-]+/g, "-");
  return `${clean(owner)}-${clean(repo)}-${suffix}.txt`;
}

function downloadText(text: string, filename: string): void {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function splitPatterns(value: string): string[] {
  return value
    .split(",")
    .map((pattern) => pattern.trim())
    .filter(Boolean);
}

export function DigestView({ owner, repo }: { owner: string; repo: string }) {
  const searchParams = useSearchParams();
  const initialPrefix = searchParams.get("pathPrefix") ?? "";
  const initialInclude = searchParams.get("include") ?? "";

  const [treeFiles, setTreeFiles] = useState<FlatFile[]>([]);
  const [treeLoading, setTreeLoading] = useState(true);
  const [treeError, setTreeError] = useState<string | null>(null);

  const [outputTab, setOutputTab] = useState<"tree" | "digest">("tree");
  const [copied, setCopied] = useState(false);

  // Tree controls
  const [depth, setDepth] = useState(4);
  const [dirsOnly, setDirsOnly] = useState(false);
  const [showSizes, setShowSizes] = useState(false);
  const [applyDefaultIgnores, setApplyDefaultIgnores] = useState(true);
  const [ignorePatterns, setIgnorePatterns] = useState("");

  // Digest controls
  const [mode, setMode] = useState<"full" | "budget">("budget");
  const [budgetTokens, setBudgetTokens] = useState(32000);
  const [customBudget, setCustomBudget] = useState("");
  const [includePatterns, setIncludePatterns] = useState(initialInclude);
  const [excludePatterns, setExcludePatterns] = useState("");
  const [pathPrefix, setPathPrefix] = useState(initialPrefix);
  const [excludeTests, setExcludeTests] = useState(true);
  const [excludeGenerated, setExcludeGenerated] = useState(true);
  const [includeTree, setIncludeTree] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [result, setResult] = useState<DigestResponse | null>(null);
  const [digestError, setDigestError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    let ignore = false;
    async function load() {
      setTreeLoading(true);
      setTreeError(null);
      try {
        const response = await fetch(
          `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tree`
        );
        const data = (await response.json()) as TreePayload;
        if (ignore) return;
        if (!response.ok) {
          const code = data.error?.code ?? "TREE_FAILED";
          setTreeError(friendlyErrorMessage(code, {}));
          return;
        }
        setTreeFiles(flattenTree(data.tree));
      } catch {
        if (!ignore) setTreeError("The repository tree could not be loaded. Try again in a moment.");
      } finally {
        if (!ignore) setTreeLoading(false);
      }
    }
    void load();
    return () => {
      ignore = true;
    };
  }, [owner, repo]);

  useEffect(() => {
    let ignore = false;
    fetch("/api/quota")
      .then(async (response) => (response.ok ? ((await response.json()) as QuotaSnapshot) : null))
      .then((snapshot) => {
        if (!ignore && snapshot) setQuota(snapshot);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);

  const treeText = useMemo(() => {
    return renderAsciiTree(treeFiles, {
      depth,
      dirsOnly,
      showSizes,
      applyDefaultIgnores,
      ignore: splitPatterns(ignorePatterns),
      maxLines: 2000,
      collapseThreshold: 50,
      importanceSort: true,
    });
  }, [treeFiles, depth, dirsOnly, showSizes, applyDefaultIgnores, ignorePatterns]);

  const treeLineCount = useMemo(
    () => (treeText ? treeText.split("\n").length : 0),
    [treeText]
  );

  const copyText = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }, []);

  const generateDigest = useCallback(async () => {
    if (generating) return;
    setGenerating(true);
    setDigestError(null);
    try {
      const response = await fetch(
        `/api/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/digest`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mode,
            ...(mode === "budget" ? { budgetTokens } : {}),
            include: splitPatterns(includePatterns),
            exclude: splitPatterns(excludePatterns),
            pathPrefix: pathPrefix.trim() || undefined,
            excludeTests,
            excludeGenerated,
            includeTree,
          }),
        }
      );
      const data = (await response.json()) as DigestResponse & {
        error?: { code: string; message: string; resetAt?: string; limit?: number };
      };
      if (!response.ok) {
        const code = data.error?.code ?? "INDEX_FAILED";
        setDigestError(
          friendlyErrorMessage(code, { resetAt: data.error?.resetAt, limit: data.error?.limit })
        );
        return;
      }
      setResult(data);
      setOutputTab("digest");
      fetch("/api/quota")
        .then(async (quotaResponse) => (quotaResponse.ok ? ((await quotaResponse.json()) as QuotaSnapshot) : null))
        .then((snapshot) => {
          if (snapshot) setQuota(snapshot);
        })
        .catch(() => {});
    } catch {
      setDigestError("The digest could not be generated. Please try again.");
    } finally {
      setGenerating(false);
    }
  }, [
    generating,
    owner,
    repo,
    mode,
    budgetTokens,
    includePatterns,
    excludePatterns,
    pathPrefix,
    excludeTests,
    excludeGenerated,
    includeTree,
  ]);

  const digestLimit = quota?.digests.limit ?? 10;
  const digestPreview = useMemo(() => {
    if (!result) return "";
    return result.text.split("\n").slice(0, 200).join("\n");
  }, [result]);

  const copyTooLarge = (result?.meta.sizeBytes ?? 0) > 1.5 * 1024 * 1024;
  const tokenPercent = result?.meta.budgetTokens
    ? Math.min(100, Math.round((result.meta.estimatedTokens / result.meta.budgetTokens) * 100))
    : 100;

  return (
    <div className="mx-auto flex min-h-[calc(100vh-64px)] w-full max-w-[1440px] flex-col px-4 py-5 sm:px-6">
      <div className="mb-4 flex flex-col gap-3 border-b border-[var(--border)] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-[var(--text)]">Digest</h1>
            <span className="rounded-[var(--radius-pill)] border border-[var(--primary)]/20 bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--primary-hover)]">
              deterministic
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-subtle)]">
            Inspect the tree or build a plain-text digest that fits a token budget.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-[11px] text-[var(--text-subtle)]">
          <Sparkles className="h-3.5 w-3.5 text-[var(--primary)]" />
          <span>
            {quota ? `${quota.digests.remaining} of ${quota.digests.limit} digests left today` : "Daily digest quota"}
          </span>
        </div>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Controls */}
        <aside className="space-y-4">
          <section className="rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-card)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text)]">Tree</h2>
              <button
                type="button"
                onClick={() => setOutputTab("tree")}
                className="font-mono text-[10px] text-[var(--primary-hover)] hover:text-white"
              >
                Show tree
              </button>
            </div>
            <div className="space-y-3 text-xs text-[var(--text-muted)]">
              <label className="flex items-center justify-between gap-3">
                <span>Depth</span>
                <input
                  type="range"
                  min={1}
                  max={8}
                  value={depth}
                  onChange={(event) => setDepth(Number(event.target.value))}
                  className="w-32 accent-[var(--primary)]"
                />
                <span className="w-5 text-right font-mono text-[var(--text)]">{depth}</span>
              </label>
              <label className="flex items-center justify-between gap-3">
                <span>Folders only</span>
                <input
                  type="checkbox"
                  checked={dirsOnly}
                  onChange={(event) => setDirsOnly(event.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span>Show sizes</span>
                <input
                  type="checkbox"
                  checked={showSizes}
                  onChange={(event) => setShowSizes(event.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span>Show everything</span>
                <input
                  type="checkbox"
                  checked={!applyDefaultIgnores}
                  onChange={(event) => setApplyDefaultIgnores(!event.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
              </label>
              <label className="block space-y-1.5">
                <span>Ignore patterns</span>
                <input
                  type="text"
                  value={ignorePatterns}
                  onChange={(event) => setIgnorePatterns(event.target.value)}
                  placeholder="*.md, docs/**"
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 font-mono text-[11px] text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)]"
                />
              </label>
            </div>
          </section>

          <section className="space-y-4 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-card)] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text)]">Digest</h2>
              <span className="font-mono text-[10px] text-[var(--text-subtle)]">no AI</span>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-[var(--radius-pill)] border border-[var(--border)] bg-[var(--bg-input)] p-1">
              <button
                type="button"
                onClick={() => setMode("full")}
                className={`rounded-[var(--radius-pill)] px-3 py-1.5 text-xs transition-colors ${
                  mode === "full" ? "bg-[var(--primary)] text-white" : "text-[var(--text-muted)]"
                }`}
              >
                Full
              </button>
              <button
                type="button"
                onClick={() => setMode("budget")}
                className={`rounded-[var(--radius-pill)] px-3 py-1.5 text-xs transition-colors ${
                  mode === "budget" ? "bg-[var(--primary)] text-white" : "text-[var(--text-muted)]"
                }`}
              >
                Token budget
              </button>
            </div>

            {mode === "budget" && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setBudgetTokens(preset);
                        setCustomBudget("");
                      }}
                      className={`rounded-[var(--radius-pill)] border px-2.5 py-1 font-mono text-[10px] transition-colors ${
                        budgetTokens === preset && !customBudget
                          ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-hover)]"
                          : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {preset / 1000}k
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={2000}
                  max={200000}
                  value={customBudget}
                  onChange={(event) => {
                    setCustomBudget(event.target.value);
                    const next = Number(event.target.value);
                    if (Number.isFinite(next) && next >= 2000) setBudgetTokens(next);
                  }}
                  placeholder="Custom tokens (2,000-200,000)"
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 font-mono text-[11px] text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)]"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => setAdvancedOpen((current) => !current)}
              className="flex w-full items-center justify-between rounded-[var(--radius-sm)] border border-[var(--border)] px-3 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <span>Filters and options</span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${advancedOpen ? "rotate-180" : ""}`} />
            </button>

            {advancedOpen && (
              <div className="space-y-3 text-xs text-[var(--text-muted)]">
                <label className="block space-y-1.5">
                  <span>Path prefix</span>
                  <input
                    type="text"
                    value={pathPrefix}
                    onChange={(event) => setPathPrefix(event.target.value)}
                    placeholder="src/core"
                    className="w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 font-mono text-[11px] text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)]"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span>Include globs</span>
                  <input
                    type="text"
                    value={includePatterns}
                    onChange={(event) => setIncludePatterns(event.target.value)}
                    placeholder="src/**, package.json"
                    className="w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 font-mono text-[11px] text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)]"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span>Exclude globs</span>
                  <input
                    type="text"
                    value={excludePatterns}
                    onChange={(event) => setExcludePatterns(event.target.value)}
                    placeholder="**/*.snap, docs/**"
                    className="w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-input)] px-3 py-2 font-mono text-[11px] text-[var(--text)] outline-none placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span>Exclude tests</span>
                  <input
                    type="checkbox"
                    checked={excludeTests}
                    onChange={(event) => setExcludeTests(event.target.checked)}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span>Exclude generated files</span>
                  <input
                    type="checkbox"
                    checked={excludeGenerated}
                    onChange={(event) => setExcludeGenerated(event.target.checked)}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span>Include tree</span>
                  <input
                    type="checkbox"
                    checked={includeTree}
                    onChange={(event) => setIncludeTree(event.target.checked)}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                </label>
              </div>
            )}

            <button
              type="button"
              onClick={() => void generateDigest()}
              disabled={generating || treeLoading || Boolean(treeError)}
              className="btn-cta flex w-full items-center justify-center gap-2 py-2.5 text-xs disabled:opacity-50"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
              <span>{generating ? "Generating digest…" : `Generate digest · uses 1 of ${digestLimit} digests today`}</span>
            </button>

            {digestError && (
              <div className="flex items-start gap-2 rounded-[var(--radius-sm)] border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2 text-[11px] text-[var(--danger)]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{digestError}</span>
              </div>
            )}
          </section>
        </aside>

        {/* Output */}
        <section className="flex min-h-[540px] flex-col overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-card)]">
          <div className="flex flex-col gap-2 border-b border-[var(--border)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-1 rounded-[var(--radius-pill)] border border-[var(--border)] bg-[var(--bg-input)] p-1">
              <button
                type="button"
                onClick={() => setOutputTab("tree")}
                className={`flex items-center gap-1.5 rounded-[var(--radius-pill)] px-3 py-1.5 text-xs ${
                  outputTab === "tree" ? "bg-[var(--primary)] text-white" : "text-[var(--text-muted)]"
                }`}
              >
                <FolderTree className="h-3.5 w-3.5" />
                ASCII tree
              </button>
              <button
                type="button"
                onClick={() => setOutputTab("digest")}
                className={`flex items-center gap-1.5 rounded-[var(--radius-pill)] px-3 py-1.5 text-xs ${
                  outputTab === "digest" ? "bg-[var(--primary)] text-white" : "text-[var(--text-muted)]"
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Digest
              </button>
            </div>

            <div className="flex items-center gap-2">
              {outputTab === "tree" ? (
                <>
                  <button
                    type="button"
                    onClick={() => void copyText(treeText)}
                    disabled={!treeText}
                    className="btn-secondary-pill flex items-center gap-1.5 px-3 py-1.5 text-[11px] disabled:opacity-50"
                  >
                    {copied ? <Copy className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadText(treeText, safeFilename(owner, repo, "tree"))}
                    disabled={!treeText}
                    className="btn-secondary-pill flex items-center gap-1.5 px-3 py-1.5 text-[11px] disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .txt
                  </button>
                </>
              ) : result ? (
                <>
                  <button
                    type="button"
                    onClick={() => void copyText(result.text)}
                    disabled={copyTooLarge}
                    title={copyTooLarge ? "Copy is limited to 1.5 MB" : undefined}
                    className="btn-secondary-pill flex items-center gap-1.5 px-3 py-1.5 text-[11px] disabled:opacity-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copyTooLarge ? "Copy over 1.5 MB" : copied ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadText(result.text, safeFilename(owner, repo, "digest"))}
                    className="btn-secondary-pill flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .txt
                  </button>
                </>
              ) : null}
            </div>
          </div>

          {treeLoading ? (
            <div className="flex flex-1 items-center justify-center gap-2 font-mono text-xs text-[var(--text-subtle)]">
              <RotateCw className="h-4 w-4 animate-spin text-[var(--primary)]" />
              Loading repository tree…
            </div>
          ) : treeError ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-xs text-[var(--text-muted)]">
              <AlertTriangle className="h-5 w-5 text-[var(--warning)]" />
              <p>{treeError}</p>
            </div>
          ) : outputTab === "tree" ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2 font-mono text-[10px] text-[var(--text-subtle)]">
                <span>{treeFiles.length.toLocaleString()} files</span>
                <span>{treeLineCount.toLocaleString()} lines</span>
              </div>
              <pre className="min-h-0 flex-1 overflow-auto whitespace-pre p-4 font-mono text-[11px] leading-relaxed text-[var(--text-muted)]">
                {treeText}
              </pre>
            </div>
          ) : !result ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
              <FileText className="h-8 w-8 text-[var(--primary)]/60" />
              <p className="max-w-sm text-xs text-[var(--text-muted)]">
                Choose a mode and generate a digest. Each digest uses one unit from your daily allowance.
              </p>
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="Files included" value={`${result.meta.includedCount} of ${result.meta.candidateCount}`} />
                <Stat label="≈ Tokens" value={result.meta.estimatedTokens.toLocaleString()} />
                <Stat label="Size" value={formatBytes(result.meta.sizeBytes)} />
                <Stat label="Omitted" value={result.meta.omittedCount.toLocaleString()} />
              </div>

              {result.meta.budgetTokens && (
                <div className="mt-4">
                  <div className="mb-1 flex justify-between font-mono text-[10px] text-[var(--text-subtle)]">
                    <span>Token meter</span>
                    <span>
                      ≈ {result.meta.estimatedTokens.toLocaleString()} / {result.meta.budgetTokens.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-input)]">
                    <div
                      className="h-full rounded-full bg-[var(--primary)]"
                      style={{ width: `${tokenPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {(result.meta.treeNotice || result.meta.warnings.length > 0) && (
                <div className="mt-3 space-y-1 rounded-[var(--radius-sm)] border border-[var(--warning)]/25 bg-[var(--warning)]/5 px-3 py-2 text-[11px] text-[var(--warning)]">
                  {result.meta.treeNotice && <p>{result.meta.treeNotice}</p>}
                  {result.meta.warnings
                    .filter((warning) => warning !== result.meta.treeNotice)
                    .map((warning) => (
                      <p key={warning}>{warning}</p>
                    ))}
                </div>
              )}

              <div className="mt-5">
                <h3 className="mb-2 text-xs font-semibold text-[var(--text)]">Included files</h3>
                <div className="overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border)]">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[var(--bg-elevated)] font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">
                      <tr>
                        <th className="px-3 py-2">Path</th>
                        <th className="px-3 py-2 text-right">≈ Tokens</th>
                        <th className="px-3 py-2">Why</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.files.map((file) => (
                        <tr key={file.path} className="border-t border-[var(--border)]">
                          <td className="max-w-[360px] truncate px-3 py-1.5 font-mono text-[var(--text-muted)]" title={file.path}>
                            {file.path}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-[var(--text-subtle)]">
                            {file.tokens.toLocaleString()}
                          </td>
                          <td className="px-3 py-1.5">
                            <span className="flex flex-wrap gap-1">
                              {file.why.map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-[var(--radius-pill)] border border-[var(--border)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-subtle)]"
                                >
                                  {tag}
                                </span>
                              ))}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {result.omitted.length > 0 && (
                <div className="mt-5">
                  <h3 className="mb-2 text-xs font-semibold text-[var(--text)]">
                    Omitted files ({result.meta.omittedCount.toLocaleString()})
                  </h3>
                  <div className="max-h-40 overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-input)] p-2 font-mono text-[10px] text-[var(--text-subtle)]">
                    {result.omitted.map((file) => (
                      <div key={`${file.path}:${file.reason}`} className="truncate">
                        {file.path} <span className="text-[var(--text-subtle)]/70">({file.reason})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[var(--text)]">Preview (first 200 lines)</h3>
                  <span className="font-mono text-[10px] text-[var(--text-subtle)]">text only</span>
                </div>
                <pre className="max-h-[520px] overflow-auto whitespace-pre rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-input)] p-3 font-mono text-[10px] leading-relaxed text-[var(--text-muted)]">
                  {digestPreview}
                </pre>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[var(--border)] pt-3 text-[11px] text-[var(--text-subtle)]">
                <span>Commit {result.meta.commitSha.slice(0, 7)}</span>
                <Link href={repoPath(owner, repo, "files")} className="text-[var(--primary-hover)] hover:text-white">
                  Browse files
                </Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2">
      <div className="font-mono text-[9px] uppercase tracking-wider text-[var(--text-subtle)]">{label}</div>
      <div className="mt-0.5 text-sm font-semibold text-[var(--text)]">{value}</div>
    </div>
  );
}
