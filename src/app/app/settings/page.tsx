"use client";

import { useEffect, useState } from "react";
import { Key, Check, AlertTriangle, ShieldCheck, Eye, EyeOff, Save, Trash2 } from "lucide-react";

export default function SettingsPage() {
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
          Configure API credentials, environment keys, theme preferences, and quotas.
        </p>
      </div>

      <div className="space-y-6">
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
