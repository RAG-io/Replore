"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useActiveRepo } from "@/lib/repo-context";
import { Playbook, CommandItem } from "@/core/contribute/playbook";
import {
  FileText,
  Terminal,
  Copy,
  Check,
  AlertTriangle,
  ShieldCheck,
  BookOpen,
  ArrowRight,
  RefreshCw,
} from "lucide-react";

export default function PlaybookPage() {
  const { owner, repo } = useActiveRepo();
  const [playbook, setPlaybook] = useState<Playbook | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const res = await fetch(`/api/repos/${owner}/${repo}/playbook`);
        const data = await res.json();
        if (!ignore) {
          if (!res.ok) throw new Error(data.error?.message || "Failed to load playbook");
          setPlaybook(data);
          setLoading(false);
        }
      } catch (err: unknown) {
        if (!ignore) {
          setError((err as Error).message);
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [owner, repo]);

  const fetchPlaybook = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/repos/${owner}/${repo}/playbook`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to load playbook");
      }
      setPlaybook(data);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (cmd: string) => {
    navigator.clipboard.writeText(cmd);
    setCopiedCmd(cmd);
    setTimeout(() => setCopiedCmd(null), 2000);
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono text-[var(--primary)] uppercase tracking-wider">
            <FileText className="w-4 h-4" />
            <span>Feature F3a — Contribution Playbook</span>
          </div>
          <h1 className="text-2xl font-bold text-white">
            Contribution Playbook: {owner}/{repo}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Setup, test, and build commands extracted directly from repository manifests and verified verbatim.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchPlaybook}
            disabled={loading}
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] text-xs text-[var(--text-muted)] hover:text-white transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <Link
            href="/learn/contributing"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--primary)]/10 border border-[var(--primary)]/20 text-xs font-medium text-[var(--primary)] hover:bg-[var(--primary)]/20 transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Beginner Guide</span>
          </Link>
        </div>
      </div>

      {loading && (
        <div className="p-12 text-center space-y-3 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)]">
          <RefreshCw className="w-8 h-8 mx-auto text-[var(--primary)] animate-spin" />
          <div className="text-sm font-semibold text-white">Extracting instructions from {owner}/{repo}...</div>
          <div className="text-xs text-[var(--text-muted)]">
            Inspecting package.json, workflows, CONTRIBUTING.md, and license manifests...
          </div>
        </div>
      )}

      {error && (
        <div className="p-6 rounded-2xl bg-red-950/30 border border-red-800/40 text-red-300 text-sm space-y-2">
          <div className="font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400" />
            <span>Unable to load playbook</span>
          </div>
          <p className="text-xs opacity-90">{error}</p>
        </div>
      )}

      {playbook && !loading && (
        <div className="space-y-6">
          {/* Verification Policy Notice */}
          <div className="p-4 rounded-xl bg-cyan-950/20 border border-cyan-800/30 flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
            <div className="text-xs text-cyan-200/90 leading-relaxed">
              <span className="font-semibold text-white">Verification Standard: </span>
              Commands marked <strong className="text-emerald-400">Verified verbatim</strong> appear word-for-word in the repository&apos;s documentation. Commands marked <strong className="text-amber-400">Inferred from manifest</strong> are derived from package manifests (package.json scripts, requirements.txt) so you know their exact origin without hallucinations.
            </div>
          </div>

          {/* AI Policy Notice if present */}
          {playbook.ai_policy && (
            <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-800/40 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-xs font-semibold text-amber-300 uppercase tracking-wide">
                  Repository AI-Use Policy Warning
                </div>
                <div className="text-xs text-amber-200/90 leading-relaxed font-mono">
                  &ldquo;{playbook.ai_policy}&rdquo;
                </div>
              </div>
            </div>
          )}

          {/* Setup, Test, Build Commands */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Setup */}
            <div className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] space-y-4">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[var(--primary)]" />
                <h2 className="text-sm font-bold text-white uppercase tracking-wider">Setup & Install</h2>
              </div>
              {playbook.setup.length > 0 ? (
                <div className="space-y-2.5">
                  {playbook.setup.map((item, idx) => (
                    <CommandCard
                      key={idx}
                      item={item}
                      copiedCmd={copiedCmd}
                      onCopy={() => copyToClipboard(item.command)}
                    />
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[var(--text-muted)]">No explicit setup commands found.</div>
              )}
            </div>

            {/* Test */}
            <div className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white uppercase tracking-wider">Running Tests</h2>
              </div>
              {playbook.test.length > 0 ? (
                <div className="space-y-2.5">
                  {playbook.test.map((item, idx) => (
                    <CommandCard
                      key={idx}
                      item={item}
                      copiedCmd={copiedCmd}
                      onCopy={() => copyToClipboard(item.command)}
                    />
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[var(--text-muted)]">No test scripts found in root manifests.</div>
              )}
            </div>
          </div>

          {/* Conventions and Checklists */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] space-y-3">
              <h3 className="text-xs font-mono font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                Commit & Branch Conventions
              </h3>
              <div className="text-xs text-[var(--text)] leading-relaxed space-y-2">
                <div>
                  <span className="text-[var(--text-muted)] font-medium">Commits: </span>
                  <span className="font-mono text-cyan-300">{playbook.commit_conventions || "Standard Conventional Commits"}</span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] font-medium">Branch naming: </span>
                  <span className="font-mono text-cyan-300">{playbook.branch_naming || "feature/<name> or fix/<id>"}</span>
                </div>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] space-y-3">
              <h3 className="text-xs font-mono font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                PR Checklist
              </h3>
              <ul className="space-y-1.5 text-xs text-[var(--text-muted)]">
                {playbook.pr_checklist.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-[var(--primary)] font-bold">✓</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Bottom Action */}
          <div className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-white">Ready to tackle an issue?</div>
              <div className="text-xs text-[var(--text-muted)]">
                Browse good first issues for {owner}/{repo} and generate a step-by-step contribution plan.
              </div>
            </div>
            <Link
              href="/app/issues?preset=good_first"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-xs font-semibold transition-all"
            >
              <span>Explore Good First Issues</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function CommandCard({
  item,
  copiedCmd,
  onCopy,
}: {
  item: CommandItem;
  copiedCmd: string | null;
  onCopy: () => void;
}) {
  const isCopied = copiedCmd === item.command;

  return (
    <div className="p-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] space-y-2">
      <div className="flex items-center justify-between gap-2">
        <code className="text-xs font-mono text-cyan-300 font-semibold break-all">
          {item.command}
        </code>
        <button
          onClick={onCopy}
          className="p-1 rounded text-[var(--text-muted)] hover:text-white transition-colors flex-shrink-0"
          title="Copy command"
        >
          {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-subtle)] font-mono">
        <span>source: {item.source.path}</span>
        {item.unverified ? (
          <span
            title="Inferred by Replore from project manifests (not documented verbatim in CONTRIBUTING.md)"
            className="text-amber-400 bg-amber-950/40 border border-amber-700/40 px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1"
          >
            <AlertTriangle className="w-3 h-3" /> Inferred from manifest
          </span>
        ) : (
          <span
            title="Verified verbatim against repository source documentation"
            className="text-emerald-400 bg-emerald-950/40 border border-emerald-700/40 px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1"
          >
            <Check className="w-3 h-3" /> Verified verbatim
          </span>
        )}
      </div>
    </div>
  );
}
