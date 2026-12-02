import type { Metadata } from "next";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";

export const metadata: Metadata = {
  title: "Privacy — Replore",
  description:
    "What Replore stores: no accounts, no private repositories, local-only keys and chat history, and hashed IP addresses for daily quota limits.",
  alternates: { canonical: "/privacy" },
};

const POINTS = [
  {
    title: "Public repositories only",
    body: "Replore exclusively accesses public GitHub repositories. We never request, read, or store access tokens to private repositories.",
  },
  {
    title: "No accounts or profiles",
    body: "There are no user accounts, passwords, or emails. All visitors are authenticated using an anonymous, cryptographically signed cookie (replore:guest).",
  },
  {
    title: "Local browser storage",
    body: "Your recently viewed repositories, conversation history, and optional personal API keys are stored strictly in your browser's local storage (localStorage). You can clear this data at any time from the Settings page.",
  },
  {
    title: "AI processing & third-party APIs",
    body: "When you ask a chat question or view code explanations, relevant public source code snippets and prompts are transmitted to Google Gemini (or configured inference endpoints like Groq/OpenRouter). We do not use your questions to train public AI models.",
  },
  {
    title: "Abuse prevention & rate limiting",
    body: "To prevent automated abuse and maintain free service availability, request IP addresses are hashed using SHA-256 with a salt and stored in a short-lived Redis cache for at most 24 hours to enforce daily quota limits.",
  },
] as const;

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <LandingHeader />

      <main className="flex-1 pb-20 pt-28 md:pt-32">
        <div className="mx-auto max-w-[820px] px-5 sm:px-8">
          <header>
            <p className="eyebrow-pill">Privacy policy</p>
            <h1 className="mt-4 font-display text-[clamp(2.1rem,4.6vw,3.5rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-[var(--text)]">
              Your privacy is built-in.
            </h1>
            <p className="mt-4 max-w-[62ch] text-sm leading-relaxed text-[var(--text-muted)]">
              Replore does not require an account, does not collect personal
              identifiers, and does not sell user data.
            </p>
          </header>

          <ol className="mt-12 border-t border-[var(--border)]">
            {POINTS.map((point, index) => (
              <li
                key={point.title}
                className="grid grid-cols-[36px_minmax(0,1fr)] gap-4 border-b border-[var(--border-faint)] py-6"
              >
                <span className="font-mono text-[10px] leading-6 text-[var(--text-subtle)]">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h2 className="text-sm font-semibold tracking-[-0.01em] text-[var(--text)]">
                    {point.title}
                  </h2>
                  <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
                    {point.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          <p className="mt-8 text-[11px] leading-relaxed text-[var(--text-subtle)]">
            Replore is an independent project and is not affiliated with GitHub,
            Inc. or Google LLC.
          </p>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}
