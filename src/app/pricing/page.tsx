import type { Metadata } from "next";
import Link from "next/link";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { QUOTA_LIMITS } from "@/core/config/limits";
import { Check } from "lucide-react";

export const metadata: Metadata = {
  title: "Pricing — free daily limits, no sign-up — Replore",
  description:
    "Replore is free with no account. See the daily limits for repositories, chat questions, AI extras, digests and cache writes, and how bring-your-own-key raises them.",
  alternates: { canonical: "/pricing" },
};

function perDay(value: number): string {
  return `${value.toLocaleString("en-US")} per UTC day`;
}

const LIMITS = [
  {
    name: "Public Repositories",
    limit: perDay(QUOTA_LIMITS.reposPerDay),
    note: "Opening a curated repo with a ready index, or re-opening a cached repo, is free",
  },
  {
    name: "Chat Questions",
    limit: perDay(QUOTA_LIMITS.questionsPerDay),
    note: "Codebase Q&A with citations checked against source lines read",
  },
  {
    name: "AI Extras",
    limit: perDay(QUOTA_LIMITS.aiExtrasPerDay),
    note: "Overview summaries and system-design generation on a cache miss",
  },
  {
    name: "Digests",
    limit: perDay(QUOTA_LIMITS.digestsPerDay),
    note: "One text file of the repository's key files, ready to paste into an AI assistant; built without AI",
  },
  {
    name: "Cache Writes",
    limit: `${Math.round(QUOTA_LIMITS.fileCacheBytesPerDay / (1024 * 1024))} MB per UTC day`,
    note: "Fast on-demand file and syntax highlight cache",
  },
];

const FAQS = [
  {
    q: "When do daily limits reset?",
    a: "Every day at 00:00 UTC. The quota meter in the sidebar and settings page displays your local equivalent reset time.",
  },
  {
    q: "Can I explore private repositories?",
    a: "No. Replore exclusively indexes public GitHub repositories. There are no accounts, logins, or OAuth permissions.",
  },
  {
    q: "Can I increase my limits?",
    a: "Yes. In Settings, you can configure your own Google Gemini API key or GitHub Personal Access Token (BYOK) for higher rate limits.",
  },
  {
    q: "Why do daily limits exist?",
    a: "Replore runs purely on free-tier serverless infrastructure (Google Cloud, Neon, Upstash). Generous daily quotas keep the service reliable and free for everyone.",
  },
];

export default function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <LandingHeader />

      <main className="flex-1 pb-20 pt-28 md:pt-32">
        <div className="mx-auto max-w-[1120px] px-5 sm:px-8">
          <header className="max-w-[640px]">
            <p className="eyebrow-pill">Fair use quota</p>
            <h1 className="mt-4 font-display text-[clamp(2.1rem,4.4vw,3.4rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-[var(--text)]">
              Free for everyone. No sign-up.
            </h1>
            <p className="mt-4 max-w-[58ch] text-sm leading-relaxed text-[var(--text-muted)]">
              Replore is completely free and requires no account. Every visitor receives
              daily quotas powered by anonymous session tokens that reset at UTC midnight.
            </p>
          </header>

          <div className="mt-10 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            <section className="panel flex flex-col justify-between p-6">
              <div>
                <p className="label">Plan</p>
                <h2 className="mt-2 text-lg font-semibold tracking-[-0.025em] text-[var(--text)]">
                  Free for everyone
                </h2>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Instant exploration of any public GitHub repository
                </p>

                <div className="mt-8 flex items-baseline gap-2">
                  <span className="font-display text-[3.4rem] font-semibold leading-none tracking-[-0.05em] text-[var(--text)]">
                    $0
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                    forever
                  </span>
                </div>

                <ul className="mt-6 space-y-2 border-t border-[var(--border-faint)] pt-4 text-xs text-[var(--text-muted)]">
                  {[
                    "Repository overview and file explorer",
                    "Chat with source-checked citations",
                    "Dependency and system diagrams",
                    "No account, no OAuth, no card",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3 w-3 shrink-0 text-[var(--success)]" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Link href="/app" className="btn-cta mt-8 w-full justify-center py-2.5">
                Open a repository
              </Link>
            </section>

            <section className="panel overflow-hidden">
              <div className="panel-head">
                <h2 className="section-title">Daily limits</h2>
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                  Resets 00:00 UTC
                </span>
              </div>
              <dl className="divide-y divide-[var(--border-faint)]">
                {LIMITS.map((item) => (
                  <div key={item.name} className="flex items-start justify-between gap-4 px-4 py-3">
                    <div className="min-w-0">
                      <dt className="text-xs font-medium text-[var(--text)]">{item.name}</dt>
                      <dd className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-subtle)]">
                        {item.note}
                      </dd>
                    </div>
                    <span className="shrink-0 rounded-[4px] border border-[var(--border)] bg-[var(--bg-inset)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                      {item.limit}
                    </span>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          <section className="mt-14 border-t border-[var(--border)] pt-10">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
              <div>
                <p className="eyebrow-pill">Questions</p>
                <h2 className="mt-3 font-display text-[clamp(1.6rem,2.8vw,2.1rem)] font-semibold leading-[1.08] tracking-[-0.04em] text-[var(--text)]">
                  Frequently asked questions
                </h2>
              </div>
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {FAQS.map((faq) => (
                  <div key={faq.q} className="rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--bg-card)] p-4">
                    <dt className="text-xs font-semibold text-[var(--text)]">{faq.q}</dt>
                    <dd className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                      {faq.a}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}
