import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { GithubIcon } from "@/components/brand/GithubIcon";

export default function AboutPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <LandingHeader />

      <main className="flex-1 pt-32 pb-20">
        <div className="max-w-[880px] mx-auto px-6 space-y-12">
          {/* Header */}
          <div className="text-center max-w-2xl mx-auto">
            <span className="eyebrow-pill text-xs mb-3">About Replore</span>
            <h1 className="font-display text-[clamp(32px,5vw,56px)] text-[var(--text)] tracking-tight leading-[1.05] mb-4">
              Code intelligence for builders.
            </h1>
            <p className="text-base text-[var(--text-muted)] leading-relaxed">
              Replore is an open-source web application designed to help developers quickly understand unfamiliar codebases without reading tens of thousands of lines manually.
            </p>
          </div>

          {/* Section 1: How Citations & Evidence Work */}
          <div className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
            <h2 className="text-xl font-bold text-[var(--text)]">Source-Line Citations</h2>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              Unlike typical AI code assistants that hallucinate file paths and function signatures, citations are checked against the source lines of the repository files read before being displayed.
            </p>
            <div className="p-4 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-[var(--success)] shrink-0" />
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                If a file or line range cannot be checked against the loaded source, Replore downgrades the reference to plain text so you never waste time navigating to nonexistent code.
              </p>
            </div>
          </div>

          {/* Section 2: Architecture & Dependency Graph */}
          <div className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
            <h2 className="text-xl font-bold text-[var(--text)]">Deterministic Native Dependency Graph</h2>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              Replore builds an in-memory graph of internal imports by parsing TypeScript, JavaScript, Python, and other languages using Tree-sitter WebAssembly grammars. The layout engine uses a deterministic pseudo-random number generator (PRNG) with fixed simulation ticks, ensuring identical graphs upon reload.
            </p>
          </div>

          {/* Section 3: Limitations & Fair Use */}
          <div className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
            <h2 className="text-xl font-bold text-[var(--text)]">Limitations & Approximations</h2>
            <ul className="space-y-2 text-sm text-[var(--text-muted)] list-disc list-inside">
              <li>Supports public GitHub repositories only. Private repositories cannot be opened.</li>
              <li>Repositories with 20,000–60,000 paths use light-mode indexing. Larger or truncated trees are not supported.</li>
              <li>Approximate line counts are derived from tarball byte estimates.</li>
              <li>Rate limiting is enforced anonymously per IP hash and signed visitor cookie.</li>
            </ul>
          </div>

          {/* Section 4: Credits & Open Source */}
          <div className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-4">
            <h2 className="text-xl font-bold text-[var(--text)]">Credits & Infrastructure</h2>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              Replore is built on Next.js 16, React 19, Tree-sitter WASM, Shiki syntax highlighter, Neon Serverless Postgres, Upstash Redis, and Google Gemini API.
            </p>
            <div className="pt-2">
              <a
                href="https://github.com/RAG-io/Replore"
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary-pill text-xs py-2 px-4 inline-flex items-center gap-2"
              >
                <GithubIcon className="w-4 h-4" />
                <span>View on GitHub</span>
                <ExternalLink className="w-3 h-3 text-[var(--text-subtle)]" />
              </a>
            </div>
          </div>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}
