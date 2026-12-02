import type { Metadata } from "next";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { GithubIcon } from "@/components/brand/GithubIcon";
import { ProvenanceBadge } from "@/components/ui/ProvenanceBadge";
import { PROVENANCE_META, type Provenance } from "@/lib/provenance";

export const metadata: Metadata = {
  title: "How Replore works — source-checked citations and deterministic diagrams",
  description:
    "How Replore indexes a public repository, verifies citations against source lines, and builds dependency and system diagrams without hallucinated structure.",
  alternates: { canonical: "/about" },
};

const SECTIONS: Array<{ id: string; title: string; body: string; note?: string }> = [
  {
    id: "citations",
    title: "Source-line citations",
    body: "Unlike typical AI code assistants that hallucinate file paths and function signatures, citations are checked against the source lines of the repository files read before being displayed.",
    note: "If a file or line range cannot be checked against the loaded source, Replore downgrades the reference to plain text so you never waste time navigating to nonexistent code.",
  },
  {
    id: "graph",
    title: "Deterministic native dependency graph",
    body: "Replore builds an in-memory graph of internal imports by parsing TypeScript, JavaScript, Python, and other languages using Tree-sitter WebAssembly grammars. The layout engine uses a deterministic pseudo-random number generator (PRNG) with fixed simulation ticks, ensuring identical graphs upon reload.",
  },
];

export default function AboutPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <LandingHeader />

      <main className="flex-1 pb-20 pt-28 md:pt-32">
        <div className="mx-auto max-w-[1120px] px-5 sm:px-8">
          <header className="max-w-[720px]">
            <p className="eyebrow-pill">About Replore</p>
            <h1 className="mt-4 font-display text-[clamp(2.1rem,4.6vw,3.5rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-[var(--text)]">
              Code intelligence for builders.
            </h1>
            <p className="mt-4 max-w-[60ch] text-sm leading-relaxed text-[var(--text-muted)]">
              Replore is an open-source web application designed to help developers
              quickly understand unfamiliar codebases without reading tens of
              thousands of lines manually.
            </p>
          </header>

          <div className="mt-12 grid grid-cols-1 gap-10 border-t border-[var(--border)] pt-10 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-16">
            <nav aria-label="On this page" className="hidden lg:block">
              <p className="label">On this page</p>
              <ol className="mt-3 space-y-2">
                {[
                  "Source-line citations",
                  "Deterministic dependency graph",
                  "Limitations & approximations",
                  "Credits & infrastructure",
                  "How to read the labels",
                ].map((label, index) => (
                  <li key={label} className="flex gap-2.5 text-[11px] leading-relaxed text-[var(--text-subtle)]">
                    <span className="font-mono text-[10px] text-[var(--text-subtle)]">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span>{label}</span>
                  </li>
                ))}
              </ol>
            </nav>

            <div className="min-w-0">
              {SECTIONS.map((section, index) => (
                <section key={section.id} className="border-b border-[var(--border-faint)] pb-8 last:border-0">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-[10px] text-[var(--text-subtle)]">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--text)]">
                      {section.title}
                    </h2>
                  </div>
                  <p className="mt-3 max-w-[68ch] pl-7 text-sm leading-relaxed text-[var(--text-muted)]">
                    {section.body}
                  </p>
                  {section.note ? (
                    <div className="mt-4 ml-7 flex items-start gap-2.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] px-3 py-2.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--success)]" aria-hidden="true" />
                      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {section.note}
                      </p>
                    </div>
                  ) : null}
                </section>
              ))}

              <section className="border-b border-[var(--border-faint)] pb-8">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-[10px] text-[var(--text-subtle)]">03</span>
                  <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--text)]">
                    Limitations &amp; approximations
                  </h2>
                </div>
                <ul className="mt-3 max-w-[68ch] space-y-2 pl-7 text-sm leading-relaxed text-[var(--text-muted)]">
                  {[
                    "Supports public GitHub repositories only. Private repositories cannot be opened.",
                    "Repositories with 20,000–60,000 paths use light-mode indexing. Larger or truncated trees are not supported.",
                    "Approximate line counts are derived from tarball byte estimates.",
                    "Rate limiting is enforced anonymously per IP hash and signed visitor cookie.",
                  ].map((item) => (
                    <li key={item} className="flex gap-2.5">
                      <span aria-hidden="true" className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-[var(--text-subtle)]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="pt-8">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-[10px] text-[var(--text-subtle)]">04</span>
                  <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--text)]">
                    Credits &amp; infrastructure
                  </h2>
                </div>
                <p className="mt-3 max-w-[68ch] pl-7 text-sm leading-relaxed text-[var(--text-muted)]">
                  Replore is built on Next.js 16, React 19, Tree-sitter WASM, Shiki
                  syntax highlighter, Neon Serverless Postgres, Upstash Redis, and
                  Google Gemini API.
                </p>
                <div className="mt-5 pl-7">
                  <a
                    href="https://github.com/RAG-io/Replore"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary-pill inline-flex items-center gap-2 px-3.5 py-2 text-[11px] no-underline"
                  >
                    <GithubIcon className="h-3.5 w-3.5" />
                    <span>View on GitHub</span>
                    <ExternalLink className="h-3 w-3 text-[var(--text-subtle)]" aria-hidden="true" />
                  </a>
                </div>
              </section>

              <section className="border-t border-[var(--border-faint)] pt-8">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-[10px] text-[var(--text-subtle)]">05</span>
                  <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--text)]">
                    How to read the labels
                  </h2>
                </div>
                <p className="mt-3 max-w-[68ch] pl-7 text-sm leading-relaxed text-[var(--text-muted)]">
                  Every panel says where its content comes from. Hover a label to see
                  the full explanation.
                </p>
                <dl className="mt-4 max-w-[68ch] space-y-3 pl-7">
                  {(Object.keys(PROVENANCE_META) as Provenance[]).map((kind) => (
                    <div key={kind} className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-inset)] px-3 py-2.5">
                      <dt>
                        <ProvenanceBadge kind={kind} />
                      </dt>
                      <dd className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {PROVENANCE_META[kind].description}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
          </div>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}
