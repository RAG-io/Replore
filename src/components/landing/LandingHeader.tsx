"use client";

import Link from "next/link";
import { Logo } from "@/components/brand/Logo";

const NAV_LINKS = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#use-cases", label: "Use cases" },
  { href: "/pricing", label: "Pricing" },
] as const;

export function LandingHeader() {
  return (
    <header
      className="fixed top-0 left-0 right-0 z-50 glass"
      style={{
        borderBottom: "1px solid var(--color-border-default)",
      }}
    >
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center no-underline">
          <Logo size="md" />
        </Link>

        <nav className="hidden md:flex items-center gap-8">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm font-medium no-underline transition-colors"
              style={{
                color: "var(--color-text-secondary)",
              }}
              onMouseEnter={(e) =>
                (e.currentTarget.style.color = "var(--color-text-primary)")
              }
              onMouseLeave={(e) =>
                (e.currentTarget.style.color = "var(--color-text-secondary)")
              }
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <Link
            href="/auth/signin"
            className="btn-outline text-sm"
            style={{ padding: "8px 20px" }}
          >
            Sign in
          </Link>
          <Link
            href="/auth/signin"
            className="btn-brand text-sm"
            style={{ padding: "8px 20px" }}
          >
            Get started
          </Link>
        </div>
      </div>
    </header>
  );
}
