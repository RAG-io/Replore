"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import { Logo } from "@/components/brand/Logo";
import { GithubIcon } from "@/components/brand/GithubIcon";

export function LandingFooter() {
  const pathname = usePathname();
  const router = useRouter();

  const handleHashClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
      const hash = href.startsWith("/#") ? href.slice(1) : null;
      if (!hash) return;
      e.preventDefault();
      if (pathname === "/") {
        document.querySelector(hash)?.scrollIntoView({ behavior: "smooth" });
      } else {
        router.push(href);
        setTimeout(() => {
          if (typeof window !== "undefined") {
            const el = document.querySelector(hash);
            if (el) el.scrollIntoView({ behavior: "smooth" });
          }
        }, 200);
      }
    },
    [pathname, router]
  );

  return (
    <footer className="border-t border-[var(--border)] py-12 md:py-16 bg-[var(--bg)] text-xs text-[var(--text-muted)]">
      <div className="max-w-[1120px] mx-auto px-6 space-y-8">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex flex-col gap-2">
            <Logo size="sm" />
            <p className="text-xs text-[var(--text-subtle)] max-w-sm">
              Code intelligence for builders. Understand any public repository, explore structure, and chat with source-line checked citations.
            </p>
          </div>

          {/* Navigation Links */}
          <nav className="flex flex-wrap items-center gap-6 text-xs">
            <Link href="/#features" onClick={(e) => handleHashClick(e, "/#features")} className="hover:text-[var(--text)] transition-colors no-underline">
              Features
            </Link>
            <Link href="/#how-it-works" onClick={(e) => handleHashClick(e, "/#how-it-works")} className="hover:text-[var(--text)] transition-colors no-underline">
              How it works
            </Link>
            <Link href="/pricing" className="hover:text-[var(--text)] transition-colors no-underline">
              Pricing
            </Link>
            <Link href="/about" className="hover:text-[var(--text)] transition-colors no-underline">
              About
            </Link>
            <Link href="/privacy" className="hover:text-[var(--text)] transition-colors no-underline">
              Privacy
            </Link>
            <a
              href="https://github.com/RAG-io/Replore"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 hover:text-[var(--text)] transition-colors no-underline text-[var(--text)]"
            >
              <GithubIcon className="w-3.5 h-3.5" />
              <span>GitHub</span>
            </a>
          </nav>
        </div>

        {/* Disclaimer & Copyright */}
        <div className="pt-6 border-t border-[var(--border)] flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-[var(--text-subtle)]">
          <div>
            © {new Date().getFullYear()} Replore. Built for software engineers and code explorers.
          </div>
          <div>
            Not affiliated with GitHub.
          </div>
        </div>
      </div>
    </footer>
  );
}
