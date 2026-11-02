import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";

export default function PrivacyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <LandingHeader />

      <main className="flex-1 pt-32 pb-20">
        <div className="max-w-[880px] mx-auto px-6 space-y-10">
          {/* Header */}
          <div className="text-center max-w-2xl mx-auto">
            <span className="eyebrow-pill text-xs mb-3">Privacy Policy</span>
            <h1 className="font-display text-[clamp(32px,5vw,56px)] text-[var(--text)] tracking-tight leading-[1.05] mb-4">
              Your privacy is built-in.
            </h1>
            <p className="text-base text-[var(--text-muted)] leading-relaxed">
              Replore does not require an account, does not collect personal identifiers, and does not sell user data.
            </p>
          </div>

          {/* Privacy Points */}
          <div className="p-8 rounded-[var(--radius-card)] bg-[var(--bg-card)] border border-[var(--border)] space-y-6 text-sm text-[var(--text-muted)] leading-relaxed">
            <div className="space-y-2">
              <h2 className="text-base font-bold text-[var(--text)]">1. Public Repositories Only</h2>
              <p>
                Replore exclusively accesses public GitHub repositories. We never request, read, or store access tokens to private repositories.
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="text-base font-bold text-[var(--text)]">2. No Accounts or Profiles</h2>
              <p>
                There are no user accounts, passwords, or emails. All visitors are authenticated using an anonymous, cryptographically signed cookie (`replore:guest`).
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="text-base font-bold text-[var(--text)]">3. Local Browser Storage</h2>
              <p>
                Your recently viewed repositories, conversation history, and optional personal API keys are stored strictly in your browser&apos;s local storage (`localStorage`). You can clear this data at any time from the Settings page.
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="text-base font-bold text-[var(--text)]">4. AI Processing & Third-Party APIs</h2>
              <p>
                When you ask a chat question or view code explanations, relevant public source code snippets and prompts are transmitted to Google Gemini (or configured inference endpoints like Groq/OpenRouter). We do not use your questions to train public AI models.
              </p>
            </div>

            <div className="space-y-2">
              <h2 className="text-base font-bold text-[var(--text)]">5. Abuse Prevention & Rate Limiting</h2>
              <p>
                To prevent automated abuse and maintain free service availability, request IP addresses are hashed using SHA-256 with a salt and stored in a short-lived Redis cache for at most 24 hours to enforce daily quota limits.
              </p>
            </div>

            <div className="space-y-2 pt-4 border-t border-[var(--border)] text-xs text-[var(--text-subtle)]">
              <p>
                Replore is an independent project and is not affiliated with GitHub, Inc. or Google LLC.
              </p>
            </div>
          </div>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}
