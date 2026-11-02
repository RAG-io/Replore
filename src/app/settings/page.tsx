"use client";

import React, { useEffect, useState } from "react";
import { AppTopBar } from "@/components/app-shell/AppTopBar";
import { clearRecents } from "@/lib/recents";
import { clearAllSessions } from "@/lib/chat-store";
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
    if (!window.confirm("Are you sure you want to clear recent repositories, chat history, and stored API keys?")) {
      return;
    }
    try {
      clearRecents();
      clearAllSessions();
      localStorage.removeItem("replore_gemini_api_key");
      localStorage.removeItem("replore_github_token");
      setGeminiKey("");
      setGithubToken("");
      setClearedSuccess(true);
      setTimeout(() => setClearedSuccess(false), 3000);
    } catch {
      // Storage blocked
    }
  };

  const localResetTime = quota?.resetAt
    ? new Date(quota.resetAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <AppTopBar />

      <main className="flex-1 max-w-[880px] w-full mx-auto px-6 py-10 space-y-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-[var(--text)] mb-2">Settings</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Manage your personal API credentials, view daily quota usage, and manage local storage.
          </p>
        </div>

        {/* Section 1: Usage Meters */}
        <div className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[var(--primary-soft)] border border-[var(--primary)]/20 flex items-center justify-center text-[var(--primary-hover)]">
                <PieChart className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--text)]">Daily Quota Usage</h2>
                <p className="text-xs text-[var(--text-subtle)]">
                  Limits reset daily at 00:00 UTC {localResetTime && `(${localResetTime} local time)`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={fetchQuota}
              disabled={loadingQuota}
              className="p-1.5 rounded-[var(--radius-pill)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors"
              title="Refresh quota"
            >
              <RotateCw className={`w-4 h-4 ${loadingQuota ? "animate-spin" : ""}`} />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              { label: "Repositories", used: quota?.repos.used ?? 0, limit: quota?.repos.limit ?? 3 },
              { label: "Questions", used: quota?.questions.used ?? 0, limit: quota?.questions.limit ?? 15 },
              { label: "AI Extras", used: quota?.aiExtras.used ?? 0, limit: quota?.aiExtras.limit ?? 6 },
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
                className="p-3.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] space-y-1"
              >
                <div className="text-xs text-[var(--text-subtle)]">{item.label}</div>
                <div className="text-base font-bold font-mono text-[var(--text)]">
                  {item.used} / {item.limit} {item.unit ?? ""}
                </div>
                <div className="w-full bg-[var(--bg)] h-1 rounded-full overflow-hidden mt-2">
                  <div
                    className="bg-[var(--primary)] h-full"
                    style={{
                      width: `${Math.min(100, (item.used / (item.limit || 1)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Section 2: BYOK (Bring Your Own Key) */}
        <div className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-6">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[var(--primary-soft)] border border-[var(--primary)]/20 flex items-center justify-center text-[var(--primary-hover)]">
                <Key className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--text)]">Bring Your Own Key (BYOK)</h2>
                <p className="text-xs text-[var(--text-subtle)]">
                  Stored purely in your browser localStorage; never sent to our database.
                </p>
              </div>
            </div>
            {savedSuccess && (
              <span className="flex items-center gap-1.5 text-xs text-[var(--success)] font-medium bg-[var(--success)]/10 border border-[var(--success)]/20 px-3 py-1 rounded-[var(--radius-pill)]">
                <Check className="w-3.5 h-3.5" />
                <span>Saved locally</span>
              </span>
            )}
          </div>

          <form onSubmit={handleSaveKeys} className="space-y-5">
            {/* Gemini API Key */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
                  <span>Google Gemini API Key</span>
                  {geminiKey ? (
                    <span className="text-[10px] text-[var(--success)] flex items-center gap-1 font-normal">
                      <ShieldCheck className="w-3 h-3" /> Configured
                    </span>
                  ) : (
                    <span className="text-[10px] text-[var(--warning)] flex items-center gap-1 font-normal">
                      <AlertTriangle className="w-3 h-3" /> Optional (Replore free-tier shared quota active)
                    </span>
                  )}
                </label>
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-[var(--primary)] hover:underline flex items-center gap-1"
                >
                  Get free key <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="relative flex items-center">
                <input
                  type={showGemini ? "text" : "password"}
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full px-4 py-2.5 rounded-[var(--radius-pill)] bg-[var(--bg-input)] border border-[var(--border)] focus:border-[var(--primary)] text-xs font-mono text-[var(--text)] outline-none pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowGemini(!showGemini)}
                  className="absolute right-3.5 text-[var(--text-subtle)] hover:text-[var(--text)]"
                >
                  {showGemini ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* GitHub Personal Access Token */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
                  <span>GitHub Personal Access Token (Optional)</span>
                  {githubToken ? (
                    <span className="text-[10px] text-[var(--success)] flex items-center gap-1 font-normal">
                      <ShieldCheck className="w-3 h-3" /> Configured (5,000 req/hr)
                    </span>
                  ) : (
                    <span className="text-[10px] text-[var(--text-subtle)] font-normal">
                      Shared pool rate limit (60 req/hr)
                    </span>
                  )}
                </label>
                <a
                  href="https://github.com/settings/tokens/new?description=Replore&scopes=public_repo"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-[var(--primary)] hover:underline flex items-center gap-1"
                >
                  Create token <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="relative flex items-center">
                <input
                  type={showGithub ? "text" : "password"}
                  value={githubToken}
                  onChange={(e) => setGithubToken(e.target.value)}
                  placeholder="ghp_... or github_pat_..."
                  className="w-full px-4 py-2.5 rounded-[var(--radius-pill)] bg-[var(--bg-input)] border border-[var(--border)] focus:border-[var(--primary)] text-xs font-mono text-[var(--text)] outline-none pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowGithub(!showGithub)}
                  className="absolute right-3.5 text-[var(--text-subtle)] hover:text-[var(--text)]"
                >
                  {showGithub ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end pt-2">
              <button
                type="submit"
                className="btn-cta text-xs py-2 px-5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 mr-1.5 inline" />
                <span>Save Credentials</span>
              </button>
            </div>
          </form>
        </div>

        {/* Section 3: Clear Local Data */}
        <div className="p-6 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[var(--text)]">Clear Local Browser Data</h2>
              <p className="text-xs text-[var(--text-subtle)] mt-0.5">
                Remove recently viewed repositories, stored chat history, and locally saved keys.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearLocalData}
              className="px-4 py-2 rounded-[var(--radius-pill)] border border-[var(--danger)]/30 text-[var(--danger)] hover:bg-[var(--danger)]/10 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear local data</span>
            </button>
          </div>
          {clearedSuccess && (
            <p className="text-xs text-[var(--success)] font-mono">
              ✓ Local storage cleared successfully.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
