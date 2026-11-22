"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { GithubIcon } from "@/components/brand/GithubIcon";

const APP_NAV = [
  { href: "/app", label: "Directory" },
  { href: "/pricing", label: "Pricing" },
  { href: "/about", label: "About" },
] as const;

export function AppTopBar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/88 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-6 px-5 sm:px-8">
        <Link href="/" aria-label="Replore home" className="shrink-0">
          <Logo size="sm" />
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
          {APP_NAV.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-[6px] px-2.5 py-1.5 text-[12px] transition-colors ${
                  active
                    ? "bg-[var(--bg-hover)] font-medium text-[var(--text)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <a
            href="https://github.com/RAG-io/Replore"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Replore on GitHub"
            className="rounded-[6px] p-2 text-[var(--text-subtle)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
          >
            <GithubIcon className="h-4 w-4" />
          </a>
          <Link
            href="/settings"
            aria-label="Settings"
            aria-current={pathname.startsWith("/settings") ? "page" : undefined}
            className="rounded-[6px] p-2 text-[var(--text-subtle)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
          >
            <Settings className="h-4 w-4" />
          </Link>
          <Link
            href="/app"
            className="ml-1.5 inline-flex h-8 items-center rounded-[7px] bg-[var(--primary)] px-3 text-[11px] font-semibold text-[var(--primary-ink)] transition-colors hover:bg-[var(--primary-hover)]"
          >
            Open repository
          </Link>
        </div>
      </div>
    </header>
  );
}
