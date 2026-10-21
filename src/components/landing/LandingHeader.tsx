"use client";

import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { useAuth } from "@/lib/auth-context";

const NAV_LINKS = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#use-cases", label: "Use cases" },
  { href: "/pricing", label: "Pricing" },
] as const;

export function LandingHeader() {
  const { user, signOut } = useAuth();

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
          {user ? (
            <>
              <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                {user.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.avatarUrl}
                    alt={user.login}
                    className="w-5 h-5 rounded-md object-cover border border-cyan-500/40"
                  />
                ) : (
                  <div className="w-5 h-5 rounded-md bg-cyan-500/20 text-cyan-300 text-[10px] font-bold flex items-center justify-center">
                    {user.login[0]?.toUpperCase() || "U"}
                  </div>
                )}
                <span className="text-xs text-white font-medium max-w-[120px] truncate">
                  {user.name || user.login}
                </span>
              </div>
              <Link
                href="/app"
                className="btn-brand text-sm"
                style={{ padding: "8px 20px" }}
              >
                Launch App
              </Link>
              <button
                type="button"
                onClick={() => signOut()}
                className="text-xs text-slate-400 hover:text-white px-2 py-1 transition-colors cursor-pointer"
                title="Sign out"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/auth/signin"
                className="btn-outline text-sm"
                style={{ padding: "8px 20px" }}
              >
                Sign in
              </Link>
              <Link
                href="/app"
                className="btn-brand text-sm"
                style={{ padding: "8px 20px" }}
              >
                Get started
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
