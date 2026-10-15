import Link from "next/link";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";

const PLANS = [
  {
    name: "Free",
    price: "$0",
    period: "forever",
    description: "For exploring and getting started with open source.",
    features: [
      "2 repos per day",
      "10 questions per day",
      "5 guides per day (explanations, playbooks, plans)",
      "5 MB file cache per day",
      "Community support",
    ],
    cta: "Get started",
    ctaHref: "/auth/signin",
    highlight: false,
  },
  {
    name: "Signed In",
    price: "$0",
    period: "with GitHub login",
    description:
      "Unlock more capacity by signing in with your GitHub account.",
    features: [
      "10 repos per day",
      "60 questions per day",
      "20 guides per day",
      "15 MB file cache per day",
      "Deep mode (larger model, 50 files)",
      "Conversation history",
      "Feedback & thumbs up/down",
      "Delete your data anytime",
    ],
    cta: "Sign in with GitHub",
    ctaHref: "/auth/signin",
    highlight: true,
  },
] as const;

export default function PricingPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <LandingHeader />
      <main className="flex-1 pt-24 pb-16">
        <div className="max-w-5xl mx-auto px-6">
          {/* Header */}
          <div className="text-center mb-16 animate-fade-in-up">
            <span className="section-eyebrow">Pricing</span>
            <h1
              className="text-4xl sm:text-5xl font-bold mt-4 mb-4"
              style={{ color: "var(--color-text-primary)" }}
            >
              Completely{" "}
              <span className="text-gradient-hero">free</span>
            </h1>
            <p
              className="text-lg max-w-xl mx-auto"
              style={{ color: "var(--color-text-secondary)" }}
            >
              Replore runs entirely on free-tier infrastructure. Sign in with
              GitHub to unlock higher limits — no credit card needed, ever.
            </p>
          </div>

          {/* Plans grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-3xl mx-auto">
            {PLANS.map((plan, i) => (
              <div
                key={plan.name}
                className={`rounded-2xl p-8 animate-fade-in-up stagger-${i + 2}`}
                style={{
                  background: plan.highlight
                    ? "var(--color-bg-card)"
                    : "var(--color-bg-surface)",
                  border: plan.highlight
                    ? "2px solid var(--color-brand-primary)"
                    : "1px solid var(--color-border-default)",
                  boxShadow: plan.highlight
                    ? "var(--shadow-glow)"
                    : "none",
                }}
              >
                {plan.highlight && (
                  <span
                    className="inline-block px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider mb-4"
                    style={{
                      background: "var(--color-bg-active)",
                      color: "var(--color-brand-primary)",
                      border: "1px solid var(--color-border-accent)",
                    }}
                  >
                    Recommended
                  </span>
                )}
                <h2
                  className="text-xl font-bold mb-1"
                  style={{ color: "var(--color-text-primary)" }}
                >
                  {plan.name}
                </h2>
                <div className="flex items-baseline gap-1 mb-2">
                  <span
                    className="text-4xl font-bold"
                    style={{ color: "var(--color-text-primary)" }}
                  >
                    {plan.price}
                  </span>
                  <span
                    className="text-sm"
                    style={{ color: "var(--color-text-tertiary)" }}
                  >
                    {plan.period}
                  </span>
                </div>
                <p
                  className="text-sm mb-6"
                  style={{ color: "var(--color-text-secondary)" }}
                >
                  {plan.description}
                </p>

                <ul className="space-y-3 mb-8">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="flex-shrink-0 mt-0.5"
                        style={{ color: "var(--color-success)" }}
                      >
                        <polyline points="20,6 9,17 4,12" />
                      </svg>
                      <span
                        className="text-sm"
                        style={{ color: "var(--color-text-secondary)" }}
                      >
                        {feature}
                      </span>
                    </li>
                  ))}
                </ul>

                <Link
                  href={plan.ctaHref}
                  className={plan.highlight ? "btn-brand w-full justify-center" : "btn-outline w-full justify-center"}
                >
                  {plan.cta}
                </Link>
              </div>
            ))}
          </div>

          {/* Note */}
          <p
            className="text-center text-xs mt-12 max-w-lg mx-auto"
            style={{ color: "var(--color-text-muted)" }}
          >
            Limits are per UTC day and subject to change based on free-tier
            capacity. All data is processed server-side; free-tier prompts may
            be used by providers to improve their products (public repos only).
          </p>
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
