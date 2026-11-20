"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "@/components/brand/Logo";

const NAV_LINKS = [
  { href: "/#features", label: "Features" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
] as const;

type NavLink = (typeof NAV_LINKS)[number];

export function LandingHeader() {
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 16);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (pathname === "/" && typeof window !== "undefined" && window.location.hash) {
      const hash = window.location.hash;
      const target = document.querySelector(hash);
      if (target) {
        const timer = setTimeout(() => {
          target.scrollIntoView({ behavior: "smooth" });
        }, 80);
        return () => clearTimeout(timer);
      }
    }
  }, [pathname]);

  /**
   * Hash-aware navigation handler.
   * - On the landing page (`/`): prevent default and scroll the element into view.
   * - On any other page: push the full `/#hash` URL so the browser navigates to
   *   the root and then scrolls to the anchor once the page has mounted.
   */
  const handleNavClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, link: NavLink) => {
      const hash = link.href.startsWith("/#") ? link.href.slice(1) : null;
      if (!hash) return; // plain path — let Link handle it

      if (pathname === "/") {
        e.preventDefault();
        document.querySelector(hash)?.scrollIntoView({ behavior: "smooth" });
      } else {
        e.preventDefault();
        router.push(link.href);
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
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-200 h-16 ${
        scrolled
          ? "bg-[var(--bg)]/80 backdrop-blur-md border-b border-[var(--border)]"
          : "bg-transparent border-b border-transparent"
      }`}
    >
      <div className="max-w-[1120px] mx-auto px-6 h-full flex items-center justify-between">
        {/* Left: Logo */}
        <Link href="/" className="flex items-center no-underline focus-visible:ring-2 focus-visible:ring-[var(--primary)] rounded-lg">
          <Logo size="md" />
        </Link>

        {/* Center: Nav links */}
        <nav className="hidden md:flex items-center gap-8">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={(e) => handleNavClick(e, link)}
              className="text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors no-underline"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        {/* Right: Open app CTA */}
        <div className="flex items-center gap-3">
          <Link
            href="/app"
            className="btn-cta text-xs py-2 px-4 shadow-none"
          >
            Open app
          </Link>
        </div>
      </div>
    </header>
  );
}
