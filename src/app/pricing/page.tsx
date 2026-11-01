import Link from "next/link";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";

const LIMITS = [
  { name: "Public Repositories", limit: "3 per day", note: "Re-opening the same repo is free" },
  { name: "Chat Questions", limit: "15 per day", note: "Answers backed by verified code citations" },
  { name: "AI Extras", limit: "6 per day", note: "Repository overview and system design summaries" },
  { name: "Digests Generated", limit: "10 per day", note: "ASCII tree and token-budget code digests" },
  { name: "File Cache Writes", limit: "10 MB per day", note: "Fast on-demand file browsing" },
  { name: "Trending & Codebase Maps", limit: "Unlimited", note: "Free for all visitors with no quota cost" },
];

export default function PricingPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1 pt-24 pb-16">
        <div className="max-w-5xl mx-auto px-6">
          {/* Header */}
          <div className="text-center mb-16 animate-fade-in-up">
            <span className="section-eyebrow">Fair Use & Limits</span>
            <h1
              className="text-4xl sm:text-5xl font-bold mt-4 mb-4"
              style={{ color: "var(--color-text-primary)" }}
            >
              Free for everyone.{" "}
              <span className="text-gradient-hero">No sign-up.</span>
            </h1>
            <p
              className="text-lg max-w-xl mx-auto"
              style={{ color: "var(--color-text-secondary)" }}
            >
              Replore runs entirely on free-tier infrastructure. Every developer gets generous daily quotas that reset at UTC midnight.
            </p>
          </div>

          {/* Single Free Plan Card */}
          <div className="max-w-xl mx-auto rounded-2xl p-8 bg-[var(--color-bg-card)] border border-[var(--color-border-default)] shadow-xl space-y-6 animate-fade-in-up">
            <div className="flex items-center justify-between border-b border-[var(--color-border-muted)] pb-5">
              <div>
                <h2 className="text-xl font-bold text-white">Guest Access</h2>
                <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                  Instant exploration of any public GitHub repository
                </p>
              </div>
              <div className="text-right">
                <span className="text-3xl font-bold text-white">$0</span>
                <span className="text-xs text-[var(--color-text-tertiary)] block">forever</span>
              </div>
            </div>

            <div className="space-y-3.5">
              {LIMITS.map((item) => (
                <div key={item.name} className="flex items-start justify-between gap-4 text-xs">
                  <div>
                    <span className="font-semibold text-white block">{item.name}</span>
                    <span className="text-[11px] text-[var(--color-text-tertiary)]">{item.note}</span>
                  </div>
                  <span className="font-mono font-medium text-cyan-400 bg-cyan-950/40 border border-cyan-800/40 px-2 py-0.5 rounded flex-shrink-0">
                    {item.limit}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-2">
              <Link href="/app" className="btn-brand w-full justify-center">
                Start Exploring Now
              </Link>
            </div>
          </div>

          {/* Note */}
          <p
            className="text-center text-xs mt-12 max-w-lg mx-auto"
            style={{ color: "var(--color-text-muted)" }}
          >
            Quotas reset daily at UTC midnight. You can bring your own Google Gemini API key or GitHub token in Settings to bypass rate limits.
          </p>
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
