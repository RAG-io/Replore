"use client";

import React, { useEffect, useState } from "react";
import { AppTopBar } from "@/components/app-shell/AppTopBar";
import { clearRecents } from "@/lib/recents";
import { clearStarPrompt } from "@/lib/star-prompt";
import { clearAllSessions } from "@/lib/chat-store";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  Key,
  Check,
  AlertTriangle,
  ShieldCheck,
  Eye,
  EyeOff,
  Save,
  Trash2,
  PieChart,
  RotateCw,
  ExternalLink,
} from "lucide-react";

interface QuotaData {
  repos: { used: number; limit: number; remaining: number };
  questions: { used: number; limit: number; remaining: number };
  aiExtras: { used: number; limit: number; remaining: number };
  digests: { used: number; limit: number; remaining: number };
  cacheBytes: { used: number; limit: number; remaining: number };
  resetAt: string;
}

export default function SettingsPage() {
  const [geminiKey, setGeminiKey] = useState("");
  const [githubToken, setGithubToken] = useState("");
  const [showGemini, setShowGemini] = useState(false);
  const [showGithub, setShowGithub] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [clearedSuccess, setClearedSuccess] = useState(false);
  const [showClearDialog, setShowClearDialog] = useState(false);
  type KeyTest = { status: "idle" | "testing" | "ok" | "error"; message?: string };
  const [geminiTest, setGeminiTest] = useState<KeyTest>({ status: "idle" });
  const [githubTest, setGithubTest] = useState<KeyTest>({ status: "idle" });

  const [quota, setQuota] = useState<QuotaData | null>(null);
  const [loadingQuota, setLoadingQuota] = useState(false);

  const fetchQuota = React.useCallback(async () => {
    setLoadingQuota(true);
    try {
      const res = await fetch("/api/quota");
      if (res.ok) {
        const data = await res.json();
        setQuota(data);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingQuota(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    queueMicrotask(() => {
      if (ignore) return;
      try {
        const gKey = localStorage.getItem("replore_gemini_api_key") || "";
        const ghTok = localStorage.getItem("replore_github_token") || "";
        setGeminiKey(gKey);
        setGithubToken(ghTok);
      } catch {
        // Storage unavailable
      }
      void fetchQuota();
    });
    return () => {
      ignore = true;
    };
  }, [fetchQuota]);

  const testKey = async (provider: "gemini" | "github") => {
    const key = (provider === "gemini" ? geminiKey : githubToken).trim();
    const setResult = provider === "gemini" ? setGeminiTest : setGithubTest;
    if (!key) {
      setResult({ status: "error", message: "Enter a key first." });
      return;
    }
    setResult({ status: "testing" });
    try {
      const response = await fetch("/api/settings/test-key", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(provider === "gemini"
            ? { "x-replore-gemini-key": key }
            : { "x-replore-github-token": key }),
        },
        body: JSON.stringify({ provider }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };
      setResult(
        response.ok && data.ok
          ? { status: "ok", message: "Key works." }
          : { status: "error", message: data.error?.message ?? "That key was rejected." }
      );
    } catch {
      setResult({ status: "error", message: "Could not test the key right now." });
    }
  };

  const handleSaveKeys = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (geminiKey.trim()) {
        localStorage.setItem("replore_gemini_api_key", geminiKey.trim());
      } else {
        localStorage.removeItem("replore_gemini_api_key");
      }

      if (githubToken.trim()) {
        localStorage.setItem("replore_github_token", githubToken.trim());
      } else {
        localStorage.removeItem("replore_github_token");
      }

      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch {
      // Storage blocked
    }
  };

  const handleClearLocalData = () => {
    setShowClearDialog(true);
  };

  const handleConfirmClear = () => {
    try {
      clearRecents();
      clearAllSessions();
      clearStarPrompt();
      localStorage.removeItem("replore_gemini_api_key");
      localStorage.removeItem("replore_github_token");
      setGeminiKey("");
      setGithubToken("");
      setClearedSuccess(true);
      setTimeout(() => setClearedSuccess(false), 3000);
    } catch {
      // Storage blocked
    } finally {
      setShowClearDialog(false);
    }
  };

  const localResetTime = quota?.resetAt
    ? new Date(quota.resetAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <AppTopBar />
      <main className="mx-auto w-full max-w-[1080px] flex-1 px-5 pb-20 pt-8 sm:px-8">
      <header className="border-b border-[var(--border)] pb-6">
        <p className="label">Preferences</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-[var(--text)]">
          Settings
        </h1>
        <p className="mt-1.5 max-w-[62ch] text-xs leading-relaxed text-[var(--text-muted)]">
          Manage your personal API credentials, view daily quota usage, and manage local storage.
        </p>
      </header>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[190px_minmax(0,1fr)] lg:gap-12">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <p className="label">Sections</p>
          <ul className="mt-3 space-y-1">
            {[
              { href: "#quota-heading", label: "Daily quota usage" },
              { href: "#byok-heading", label: "Bring your own key" },
              { href: "#local-heading", label: "Local browser data" },
            ].map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="block rounded-[4px] px-1.5 py-1 text-[11px] text-[var(--text-subtle)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-6">
          {/* Usage meters */}
          <section className="panel overflow-hidden" aria-labelledby="quota-heading">
            <div className="panel-head">
              <div className="flex items-center gap-2">
                <PieChart className="h-3.5 w-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
                <div>
                  <h2 id="quota-heading" className="section-title">Daily quota usage</h2>
                  <p className="mt-0.5 text-[11px] text-[var(--text-subtle)]">
                    Limits reset daily at 00:00 UTC {localResetTime && `(${localResetTime} local time)`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={fetchQuota}
                disabled={loadingQuota}
                className="rounded-[5px] p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)] disabled:opacity-50"
                title="Refresh quota"
                aria-label="Refresh quota"
              >
                <RotateCw className={`h-3.5 w-3.5 ${loadingQuota ? "animate-spin" : ""}`} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-px bg-[var(--border-faint)] sm:grid-cols-3 lg:grid-cols-5">
              {[
                { label: "Repositories", used: quota?.repos.used ?? 0, limit: quota?.repos.limit ?? 3 },
                { label: "Questions", used: quota?.questions.used ?? 0, limit: quota?.questions.limit ?? 15 },
                { label: "AI extras", used: quota?.aiExtras.used ?? 0, limit: quota?.aiExtras.limit ?? 6 },
                { label: "Digests", used: quota?.digests.used ?? 0, limit: quota?.digests.limit ?? 10 },
                {
                  label: "Cache Writes",
                  used: Math.round(((quota?.cacheBytes.used ?? 0) / 1024 / 1024) * 10) / 10,
                  limit: 10,
                  unit: "MB",
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`bg-[var(--bg-card)] p-3.5 ${
                    item.label === "Cache Writes" ? "col-span-2 sm:col-span-1" : ""
                  }`}
                >
                  <div className="label">{item.label}</div>
                  <div className="stat-value mt-1.5 text-base">
                    {item.used} / {item.limit} {item.unit ?? ""}
                  </div>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-active)]">
                    <div
                      className="h-full rounded-full bg-[var(--primary)]"
                      style={{
                        width: `${Math.min(100, (item.used / (item.limit || 1)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <p className="border-t border-[var(--border-faint)] px-3.5 py-2.5 text-[10px] leading-relaxed text-[var(--text-subtle)]">
              AI extras cover Overview summaries and system-design generation when a cached result
              is missing. Dependency diagrams and digests rendered from the index are deterministic
              and use none.
            </p>
          </section>

          {/* Bring your own key */}
          <section className="panel overflow-hidden" aria-labelledby="byok-heading">
            <div className="panel-head">
              <div className="flex items-center gap-2">
                <Key className="h-3.5 w-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
                <div>
                  <h2 id="byok-heading" className="section-title">Bring your own key (BYOK)</h2>
                  <p className="mt-0.5 text-[11px] text-[var(--text-subtle)]">
                    Stored purely in your browser localStorage; never sent to our database.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {(geminiKey.trim() || githubToken.trim()) && (
                  <span className="flex items-center gap-1.5 rounded-[4px] border border-[var(--primary)]/25 bg-[var(--primary-soft)] px-2 py-1 font-mono text-[10px] text-[var(--primary-hover)]">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    <span>Using your key</span>
                  </span>
                )}
                {savedSuccess && (
                  <span className="flex items-center gap-1.5 rounded-[4px] border border-[var(--success)]/25 bg-[var(--success)]/10 px-2 py-1 font-mono text-[10px] text-[var(--success)]">
                    <Check className="h-3 w-3" aria-hidden="true" />
                    <span>Saved locally</span>
                  </span>
                )}
              </div>
            </div>

            <form onSubmit={handleSaveKeys} className="space-y-5 p-4">
              <p className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                Gemini key lifts daily question and AI limits; GitHub token avoids shared rate-limit waits. The daily repository limit still applies.
              </p>
              {/* Gemini API Key */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="gemini-key" className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text)]">
                    <span>Google Gemini API Key</span>
                    {geminiKey ? (
                      <span className="flex items-center gap-1 font-mono text-[10px] font-normal text-[var(--success)]">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Configured
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 font-mono text-[10px] font-normal text-[var(--warning)]">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" /> Optional (Replore free-tier shared quota active)
                      </span>
                    )}
                  </label>
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                  >
                    Get free key <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
                <div className="relative flex items-center">
                  <input
                    id="gemini-key"
                    type={showGemini ? "text" : "password"}
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                    placeholder="AIzaSy..."
                    className="field pr-10 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGemini(!showGemini)}
                    aria-label={showGemini ? "Hide Gemini API key" : "Show Gemini API key"}
                    className="absolute right-2 rounded-[4px] p-1 text-[var(--text-subtle)] transition-colors hover:text-[var(--text)]"
                  >
                    {showGemini ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void testKey("gemini")}
                    disabled={geminiTest.status === "testing"}
                    className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-input)] px-2 py-1 text-[10px] text-[var(--text-muted)] transition-colors hover:text-[var(--text)] disabled:opacity-60"
                  >
                    {geminiTest.status === "testing" ? "Testing…" : "Test key"}
                  </button>
                  {geminiTest.status === "ok" && (
                    <span className="flex items-center gap-1 font-mono text-[10px] text-[var(--success)]">
                      <Check className="h-3 w-3" aria-hidden="true" /> {geminiTest.message}
                    </span>
                  )}
                  {geminiTest.status === "error" && (
                    <span className="flex items-center gap-1 font-mono text-[10px] text-[var(--danger)]">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" /> {geminiTest.message}
                    </span>
                  )}
                </div>
              </div>

              {/* GitHub Personal Access Token */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="github-token" className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text)]">
                    <span>GitHub Personal Access Token (Optional)</span>
                    {githubToken ? (
                      <span className="flex items-center gap-1 font-mono text-[10px] font-normal text-[var(--success)]">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Configured · higher rate limit
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] font-normal text-[var(--text-subtle)]">
                        Shared pool · 60 req/hr
                      </span>
                    )}
                  </label>
                  <a
                    href="https://github.com/settings/tokens/new?description=Replore&scopes=public_repo"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                  >
                    Create token <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
                <div className="relative flex items-center">
                  <input
                    id="github-token"
                    type={showGithub ? "text" : "password"}
                    value={githubToken}
                    onChange={(e) => setGithubToken(e.target.value)}
                    placeholder="ghp_... or github_pat_..."
                    className="field pr-10 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGithub(!showGithub)}
                    aria-label={showGithub ? "Hide GitHub token" : "Show GitHub token"}
                    className="absolute right-2 rounded-[4px] p-1 text-[var(--text-subtle)] transition-colors hover:text-[var(--text)]"
                  >
                    {showGithub ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>
                </div>
                <p className="text-[10px] leading-relaxed text-[var(--text-subtle)]">
                  Raises GitHub rate limits. Public repositories only.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void testKey("github")}
                    disabled={githubTest.status === "testing"}
                    className="rounded-[4px] border border-[var(--border)] bg-[var(--bg-input)] px-2 py-1 text-[10px] text-[var(--text-muted)] transition-colors hover:text-[var(--text)] disabled:opacity-60"
                  >
                    {githubTest.status === "testing" ? "Testing…" : "Test token"}
                  </button>
                  {githubTest.status === "ok" && (
                    <span className="flex items-center gap-1 font-mono text-[10px] text-[var(--success)]">
                      <Check className="h-3 w-3" aria-hidden="true" /> {githubTest.message}
                    </span>
                  )}
                  {githubTest.status === "error" && (
                    <span className="flex items-center gap-1 font-mono text-[10px] text-[var(--danger)]">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" /> {githubTest.message}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end border-t border-[var(--border-faint)] pt-4">
                <button type="submit" className="btn-cta px-4 py-2 text-xs">
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save Credentials</span>
                </button>
              </div>
            </form>
          </section>

          {/* Clear local data */}
          <section className="panel" aria-labelledby="local-heading">
            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="local-heading" className="section-title">Clear local browser data</h2>
                <p className="mt-1 max-w-[56ch] text-[11px] leading-relaxed text-[var(--text-subtle)]">
                  Remove recently viewed repositories, stored chat history, and locally saved keys.
                </p>
              </div>
              <button
                type="button"
                onClick={handleClearLocalData}
                className="flex shrink-0 items-center gap-1.5 rounded-[6px] border border-[var(--danger)]/30 px-3 py-1.5 text-[11px] font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/10"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear local data</span>
              </button>
            </div>
            {clearedSuccess && (
              <p className="border-t border-[var(--border-faint)] px-4 py-2.5 font-mono text-[11px] text-[var(--success)]">
                ✓ Local storage cleared successfully.
              </p>
            )}
          </section>
        </div>
      </div>
      </main>

      <ConfirmDialog
        open={showClearDialog}
        onConfirm={handleConfirmClear}
        onCancel={() => setShowClearDialog(false)}
        title="Clear local browser data"
        message="Are you sure you want to clear recent repositories, chat history, and stored API keys? This action cannot be undone."
        confirmText="Clear data"
        cancelText="Cancel"
        destructive
      />
    </div>
  );
}
