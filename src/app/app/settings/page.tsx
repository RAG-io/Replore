"use client";

import { useEffect, useState } from "react";
import {
  Key,
  Check,
  AlertTriangle,
  ShieldCheck,
  Eye,
  EyeOff,
  Save,
  Trash2,
  User,
  ExternalLink,
  LogOut,
  LogIn,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";

export default function SettingsPage() {
  const { user, tier, signOut, signIn } = useAuth();
  const [geminiKey, setGeminiKey] = useState("");
  const [githubToken, setGithubToken] = useState("");
  const [showGemini, setShowGemini] = useState(false);
  const [showGithub, setShowGithub] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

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
        // ignore
      }
    });
    return () => {
      ignore = true;
    };
  }, []);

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
      // ignore
    }
  };

  const handleClearKeys = () => {
    setGeminiKey("");
    setGithubToken("");
    try {
      localStorage.removeItem("replore_gemini_api_key");
      localStorage.removeItem("replore_github_token");
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="p-8 max-w-3xl mx-auto space-y-8 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-white mb-1">Settings</h1>
        <p className="text-xs text-[var(--color-text-secondary)]">
          Manage your GitHub account, API credentials, appearance, and quota limits.
        </p>
      </div>

      <div className="space-y-6">
        {/* Account & Session Card */}
        <div className="p-6 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-5">
          <div className="flex items-center justify-between border-b border-[var(--color-border-muted)] pb-4">
            <div className="flex items-center gap-2.5">
              <User className="w-5 h-5 text-cyan-400" />
              <div>
                <h2 className="text-base font-bold text-white">GitHub Account & Session</h2>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Persistent authentication and rate limit authorization
                </p>
              </div>
            </div>
            {user ? (
              <span className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium bg-emerald-950/40 border border-emerald-700/40 px-2.5 py-1 rounded-lg">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Signed In (Tier: {tier})</span>
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-xs text-amber-400 font-medium bg-amber-950/40 border border-amber-700/40 px-2.5 py-1 rounded-lg">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Anonymous (Free Tier)</span>
              </span>
            )}
          </div>

          {user ? (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-xl bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)]">
              <div className="flex items-center gap-3.5">
                {user.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.avatarUrl}
                    alt={user.login}
                    className="w-12 h-12 rounded-xl object-cover border border-cyan-500/40 shadow-md"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-cyan-500/20 text-cyan-300 font-bold text-lg flex items-center justify-center">
                    {user.login[0]?.toUpperCase() || "U"}
                  </div>
                )}
                <div>
                  <div className="text-sm font-semibold text-white flex items-center gap-2">
                    <span>{user.name || user.login}</span>
                    <a
                      href={user.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-slate-400 hover:text-cyan-400 transition-colors"
                      title="View GitHub profile"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  <div className="text-xs text-cyan-400 font-mono">@{user.login}</div>
                  {user.email && (
                    <div className="text-[11px] text-slate-400 mt-0.5">{user.email}</div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => signOut()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-red-400 hover:text-red-300 bg-red-950/30 hover:bg-red-950/50 border border-red-800/40 transition-all cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-xl bg-cyan-950/20 border border-cyan-500/20">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-cyan-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Connect your GitHub account</span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed max-w-md">
                  Unlock 5,000 requests/hour on GitHub API, 10 repositories and 60 questions per day, plus persistent chat sessions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => signIn()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#24292f] hover:bg-[#2f363d] border border-white/10 transition-all cursor-pointer flex-shrink-0"
              >
                <LogIn className="w-3.5 h-3.5 text-cyan-400" />
                <span>Sign in with GitHub</span>
              </button>
            </div>
          )}
        </div>

        {/* API Credentials Card */}
        <div className="p-6 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)] space-y-6">
          <div className="flex items-center justify-between border-b border-[var(--color-border-muted)] pb-4">
            <div className="flex items-center gap-2.5">
              <Key className="w-5 h-5 text-cyan-400" />
              <div>
                <h2 className="text-base font-bold text-white">API Keys & Integrations</h2>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Save credentials locally in your browser, or configure them in <code className="text-cyan-300 font-mono">.env.local</code>
                </p>
              </div>
            </div>
            {savedSuccess && (
              <span className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium bg-emerald-950/40 border border-emerald-700/40 px-2.5 py-1 rounded-lg">
                <Check className="w-3.5 h-3.5" />
                <span>Saved successfully!</span>
              </span>
            )}
          </div>

          <form onSubmit={handleSaveKeys} className="space-y-4">
            {/* Gemini API Key */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <span>Google Gemini API Key</span>
                  {geminiKey ? (
                    <span className="text-[10px] text-emerald-400 font-normal flex items-center gap-0.5">
                      <ShieldCheck className="w-3 h-3" /> Configured
                    </span>
                  ) : (
                    <span className="text-[10px] text-amber-400 font-normal flex items-center gap-0.5">
                      <AlertTriangle className="w-3 h-3" /> Missing (Using AST fallback)
                    </span>
                  )}
                </label>
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-cyan-400 hover:underline"
                >
                  Get free Gemini API key →
                </a>
              </div>
              <div className="relative flex items-center">
                <input
                  type={showGemini ? "text" : "password"}
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--color-bg-input)] border border-[var(--color-border-default)] focus:border-cyan-400 focus:outline-none text-xs font-mono text-white pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowGemini(!showGemini)}
                  className="absolute right-3 text-[var(--color-text-secondary)] hover:text-white"
                >
                  {showGemini ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-[var(--color-text-tertiary)]">
                Required for natural-language streaming chat and deep reasoning mode.
              </p>
            </div>

            {/* GitHub Personal Access Token */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <span>GitHub Personal Access Token (Optional)</span>
                  {githubToken ? (
                    <span className="text-[10px] text-emerald-400 font-normal flex items-center gap-0.5">
                      <ShieldCheck className="w-3 h-3" /> Configured
                    </span>
                  ) : (
                    <span className="text-[10px] text-[var(--color-text-tertiary)] font-normal">
                      Anonymous rate limit (60 req/hr)
                    </span>
                  )}
                </label>
                <a
                  href="https://github.com/settings/tokens/new?description=Replore&scopes=public_repo"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-cyan-400 hover:underline"
                >
                  Create token (5,000 req/hr) →
                </a>
              </div>
              <div className="relative flex items-center">
                <input
                  type={showGithub ? "text" : "password"}
                  value={githubToken}
                  onChange={(e) => setGithubToken(e.target.value)}
                  placeholder="ghp_... or github_pat_..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--color-bg-input)] border border-[var(--color-border-default)] focus:border-cyan-400 focus:outline-none text-xs font-mono text-white pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowGithub(!showGithub)}
                  className="absolute right-3 text-[var(--color-text-secondary)] hover:text-white"
                >
                  {showGithub ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-[var(--color-text-tertiary)]">
                Prevents &ldquo;API rate limit exceeded&rdquo; errors when indexing large public repositories.
              </p>
            </div>

            {/* Action buttons */}
            <div className="flex items-center justify-between pt-2">
              <button
                type="submit"
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--color-brand-primary)] hover:bg-[var(--color-brand-primary-light)] text-white text-xs font-semibold transition-all cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save API Credentials</span>
              </button>

              {(geminiKey || githubToken) && (
                <button
                  type="button"
                  onClick={handleClearKeys}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-red-400 hover:text-red-300 hover:bg-red-950/20 transition-all cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Keys</span>
                </button>
              )}
            </div>
          </form>

          {/* Quick .env.local guide */}
          <div className="p-3.5 rounded-xl bg-[var(--color-bg-surface)] border border-[var(--color-border-muted)] space-y-2">
            <span className="text-xs font-semibold text-white block">
              Prefer server-side environment variables?
            </span>
            <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">
              Create a <code className="text-cyan-300 font-mono">.env.local</code> file in your project root:
            </p>
            <pre className="p-2.5 rounded-lg bg-[var(--color-bg-base)] text-[11px] font-mono text-cyan-300 overflow-x-auto">
{`GEMINI_API_KEY=your_gemini_api_key_here
GITHUB_TOKEN=your_github_token_here`}
            </pre>
          </div>
        </div>

        {/* Theme */}
        <div className="p-6 rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-bg-card)]">
          <h2 className="text-base font-semibold mb-4 text-white">Appearance</h2>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-white">Theme</p>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Cyber-terminal dark mode is active by default
              </p>
            </div>
            <div className="flex gap-2">
              {["Dark", "System"].map((theme, i) => (
                <button
                  key={theme}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
                  style={{
                    background: i === 0 ? "var(--color-bg-active)" : "var(--color-bg-overlay)",
                    border: i === 0 ? "1px solid var(--color-border-accent)" : "1px solid var(--color-border-default)",
                    color: i === 0 ? "var(--color-text-accent)" : "var(--color-text-secondary)",
                  }}
                >
                  {theme}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
