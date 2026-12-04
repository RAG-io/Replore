import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, FolderGit2, Home } from "lucide-react";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";

export const metadata: Metadata = {
  title: "Page not found — Replore",
  description: "The requested page does not exist.",
  robots: { index: false, follow: false },
};

const DESTINATIONS = [
  {
    href: "/app",
    title: "Open a repository",
    body: "Paste any public GitHub URL to see its overview, files, chat, diagrams and digest.",
  },
  {
    href: "/pricing",
    title: "Check daily limits",
    body: "See the free allowance for repositories, questions, AI extras and digests.",
  },
  {
    href: "/about",
    title: "How Replore works",
    body: "Read about citations, deterministic diagrams and what the index can see.",
  },
];

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <LandingHeader />

      <main className="flex-1 pb-20 pt-28 md:pt-32">
        <div className="mx-auto max-w-[1120px] px-5 sm:px-8">
          <header className="max-w-[640px]">
            <p className="eyebrow-pill">404</p>
            <h1 className="mt-4 font-display text-[clamp(2.1rem,4.4vw,3.4rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-[var(--text)]">
              This page does not exist.
            </h1>
            <p className="mt-4 max-w-[58ch] text-sm leading-relaxed text-[var(--text-muted)]">
              The link may be broken, or the repository may be misspelled or private.
              Replore only indexes public GitHub repositories.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/app" className="btn-cta justify-center px-4 py-2.5">
                <FolderGit2 className="h-3.5 w-3.5" aria-hidden="true" />
                Open a repository
              </Link>
              <Link href="/" className="btn-secondary-pill px-4 py-2.5">
                <Home className="h-3.5 w-3.5" aria-hidden="true" />
                Back to home
              </Link>
            </div>
          </header>

          <section className="mt-12 border-t border-[var(--border)] pt-8">
            <p className="label">Where to go next</p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {DESTINATIONS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="panel group flex flex-col justify-between gap-4 p-4 no-underline transition-colors hover:border-[var(--border-strong)]"
                >
                  <div>
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {item.title}
                    </span>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                      {item.body}
                    </p>
                  </div>
                  <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-subtle)] group-hover:text-[var(--text)]">
                    Go
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}
