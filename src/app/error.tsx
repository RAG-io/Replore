"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, RotateCw } from "lucide-react";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { LandingFooter } from "@/components/landing/LandingFooter";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // The digest is the only server-side identifier safe to surface.
    console.error("Unhandled page error", error.digest ?? error.message);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <LandingHeader />

      <main className="flex-1 pb-20 pt-28 md:pt-32">
        <div className="mx-auto max-w-[1120px] px-5 sm:px-8">
          <header className="max-w-[640px]">
            <p className="eyebrow-pill">Something went wrong</p>
            <h1 className="mt-4 font-display text-[clamp(2.1rem,4.4vw,3.4rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-[var(--text)]">
              This page could not be loaded.
            </h1>
            <p className="mt-4 max-w-[58ch] text-sm leading-relaxed text-[var(--text-muted)]">
              A temporary problem interrupted the request. Nothing was charged to your quota.
              Try again, or return to the repository picker.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button type="button" onClick={reset} className="btn-cta justify-center px-4 py-2.5">
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                Try again
              </button>
              <Link href="/app" className="btn-secondary-pill px-4 py-2.5">
                Open a repository
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {error.digest ? (
              <p className="mt-6 flex items-center gap-1.5 font-mono text-[10px] text-[var(--text-subtle)]">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                Reference: {error.digest}
              </p>
            ) : null}
          </header>
        </div>
      </main>

      <LandingFooter />
    </div>
  );
}
