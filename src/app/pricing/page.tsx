import Link from "next/link";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { Check } from "lucide-react";

const LIMITS = [
  { name: "Public Repositories", limit: "3 per UTC day", note: "Opening a repo indexes structure and symbols; re-opening cached repos is free" },
  { name: "Chat Questions", limit: "15 per UTC day", note: "Codebase Q&A with citations checked against source lines read" },
  { name: "AI Extras", limit: "6 per UTC day", note: "Deep architectural explanations and structured summaries" },
  { name: "Digests", limit: "10 per UTC day", note: "ASCII tree and token-budget source digests" },
  { name: "Cache Writes", limit: "10 MB per UTC day", note: "Fast on-demand file and syntax highlight cache" },
];

const FAQS = [
  {
    q: "When do daily limits reset?",
    a: "Every day at 00:00 UTC. The quota meter in the top-bar and settings page displays your local equivalent reset time.",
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
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <LandingHeader />

      <main className="flex-1 pt-32 pb-20">
        <div className="max-w-[1120px] mx-auto px-6">
          {/* Header */}
          <div className="text-center max-w-2xl mx-auto mb-16">
            <span className="eyebrow-pill text-xs mb-3">Fair Use Quota</span>
            <h1 className="font-display text-[clamp(32px,5vw,56px)] text-[var(--text)] tracking-tight leading-[1.05] mb-4">
              Free for everyone. No sign-up.
            </h1>
            <p className="text-base text-[var(--text-muted)] leading-relaxed">
              Replore is completely free and requires no account. Every visitor receives daily quotas powered by anonymous session tokens that reset at UTC midnight.
            </p>
          </div>

          {/* Free for everyone */}
          <div className="max-w-xl mx-auto p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] shadow-xl space-y-6 mb-16">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-6">
              <div>
                <h2 className="text-xl font-bold text-[var(--text)]">Free for everyone</h2>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Instant exploration of any public GitHub repository
                </p>
              </div>
              <div className="text-right">
                <span className="text-3xl font-bold font-mono text-[var(--text)]">$0</span>
                <span className="text-xs text-[var(--text-subtle)] block">forever</span>
              </div>
            </div>

            <div className="space-y-4">
              {LIMITS.map((item) => (
                <div key={item.name} className="flex items-start justify-between gap-4 text-xs">
                  <div className="flex items-start gap-2.5">
                    <div className="w-4 h-4 rounded-full bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-2.5 h-2.5" />
                    </div>
                    <div>
                      <span className="font-semibold text-[var(--text)] block">{item.name}</span>
                      <span className="text-[11px] text-[var(--text-subtle)] leading-normal">{item.note}</span>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-[var(--primary-hover)] bg-[var(--primary-soft)] border border-[var(--primary)]/20 px-2.5 py-0.5 rounded-[var(--radius-pill)] shrink-0">
                    {item.limit}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-[var(--border)]">
              <Link href="/app" className="btn-cta w-full text-center py-2.5">
                Open app
              </Link>
            </div>
          </div>

          {/* FAQ Grid */}
          <div className="max-w-3xl mx-auto pt-8 border-t border-[var(--border)]">
            <h3 className="text-xl font-bold text-[var(--text)] mb-6 text-center">Frequently asked questions</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {FAQS.map((faq) => (
                <div key={faq.q} className="p-5 rounded-[var(--radius-sm)] bg-[var(--bg-card)] border border-[var(--border)] space-y-2">
                  <h4 className="text-sm font-semibold text-[var(--text)]">{faq.q}</h4>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{faq.a}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}
