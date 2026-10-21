"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Suspense, useState } from "react";
import { Logo } from "@/components/brand/Logo";
import { useAuth } from "@/lib/auth-context";
import {
  AlertTriangle,
  ArrowRight,
  Sparkles,
  CheckCircle2,
} from "lucide-react";

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

function SignInContent() {
  const searchParams = useSearchParams();
  const error = searchParams.get("error");
  const returnTo = searchParams.get("returnTo") || "/app";

  const { isConfigured, signIn } = useAuth();
  const [submitting, setSubmitting] = useState(false);

  const handleGitHubSignIn = (demo = false) => {
    setSubmitting(true);
    signIn({ demo, returnTo });
  };

  return (
    <div className="min-h-screen bg-[#060b13] flex flex-col justify-center py-12 sm:px-6 lg:px-8 relative overflow-hidden">
      {/* Background ambient glows */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[400px] bg-gradient-to-tr from-cyan-500/10 to-blue-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-80 h-80 bg-cyan-600/5 rounded-full blur-3xl pointer-events-none" />

      <div className="sm:mx-auto sm:w-full sm:max-w-md relative z-10 text-center">
        <Link href="/" className="inline-block hover:opacity-90 transition-opacity">
          <Logo size="lg" />
        </Link>
        <h2 className="mt-6 text-2xl sm:text-3xl font-bold tracking-tight text-white">
          Sign in to Replore
        </h2>
        <p className="mt-2 text-xs sm:text-sm text-slate-400 max-w-sm mx-auto leading-relaxed">
          Unlock high-rate-limit GitHub indexing, full AI architecture exploration, and persistent contribution workspaces.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md relative z-10 px-4 sm:px-0">
        <div className="bg-[#0b1325]/90 border border-white/[0.08] backdrop-blur-xl py-8 px-6 sm:px-8 shadow-2xl rounded-2xl space-y-6">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-800/40 text-red-300 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
              <div className="leading-relaxed">{error}</div>
            </div>
          )}

          {/* Primary GitHub Sign In Button */}
          <button
            onClick={() => handleGitHubSignIn(false)}
            disabled={submitting}
            className="w-full py-3 px-4 rounded-xl font-semibold text-sm text-white bg-[#24292f] hover:bg-[#2f363d] border border-white/10 shadow-lg hover:shadow-cyan-500/10 transition-all flex items-center justify-center gap-3 cursor-pointer group"
          >
            <GitHubIcon className="w-5 h-5 group-hover:scale-110 transition-transform text-white" />
            <span>{submitting ? "Connecting to GitHub..." : "Continue with GitHub"}</span>
          </button>

          {/* If OAuth app not yet configured in local environment */}
          {!isConfigured && (
            <div className="p-4 rounded-xl bg-cyan-950/30 border border-cyan-500/30 space-y-3">
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
                <div className="text-xs text-cyan-200/90 leading-relaxed">
                  <strong className="text-white block font-semibold mb-0.5">Local Development Preview</strong>
                  GitHub OAuth credentials are not yet set in <code className="text-cyan-300 font-mono">.env.local</code>. You can preview the full authenticated session right now:
                </div>
              </div>

              <button
                onClick={() => handleGitHubSignIn(true)}
                disabled={submitting}
                className="w-full py-2.5 px-3 rounded-lg text-xs font-semibold text-cyan-200 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Continue with Demo Developer Account</span>
                <ArrowRight className="w-3.5 h-3.5 text-cyan-400" />
              </button>
            </div>
          )}

          {/* Perks list */}
          <div className="pt-2 border-t border-white/[0.06] space-y-3">
            <div className="text-xs font-semibold text-slate-300">Included with GitHub login:</div>
            <div className="grid grid-cols-1 gap-2.5 text-xs text-slate-400">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <span>5,000 GitHub API requests/hr (OAuth rate limit)</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <span>10 Repositories & 60 AI Queries per day</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <span>Deep Architecture Explorer & Issue Playbooks</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                <span>Persistent chat sessions and history</span>
              </div>
            </div>
          </div>

          <div className="text-center pt-2">
            <Link
              href="/"
              className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
            >
              ← Back to home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#060b13] flex items-center justify-center text-xs text-slate-400">
          Loading sign in...
        </div>
      }
    >
      <SignInContent />
    </Suspense>
  );
}
