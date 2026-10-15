import Link from "next/link";
import { Logo } from "@/components/brand/Logo";

export function LandingFooter() {
  return (
    <footer
      className="py-16"
      style={{
        borderTop: "1px solid var(--color-border-default)",
        background: "var(--color-bg-surface)",
      }}
    >
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-12 mb-12">
          {/* Brand */}
          <div className="col-span-1 md:col-span-2">
            <Logo size="md" />
            <p
              className="mt-4 text-sm max-w-sm leading-relaxed"
              style={{ color: "var(--color-text-secondary)" }}
            >
              Code intelligence for builders. Understand any repository, analyze
              issues, explore architecture, and get guided towards impactful
              open source contributions.
            </p>
          </div>

          {/* Links */}
          <div>
            <h4
              className="text-sm font-semibold mb-4"
              style={{ color: "var(--color-text-primary)" }}
            >
              Product
            </h4>
            <div className="flex flex-col gap-3">
              {["Features", "Pricing", "How it works", "Use cases"].map(
                (item) => (
                  <Link
                    key={item}
                    href={`#${item.toLowerCase().replace(/\s+/g, "-")}`}
                    className="text-sm no-underline text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors"
                  >
                    {item}
                  </Link>
                )
              )}
            </div>
          </div>

          <div>
            <h4
              className="text-sm font-semibold mb-4"
              style={{ color: "var(--color-text-primary)" }}
            >
              Resources
            </h4>
            <div className="flex flex-col gap-3">
              {["Documentation", "GitHub", "Changelog", "Status"].map(
                (item) => (
                  <Link
                    key={item}
                    href="#"
                    className="text-sm no-underline text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] transition-colors"
                  >
                    {item}
                  </Link>
                )
              )}
            </div>
          </div>
        </div>

        <div
          className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4"
          style={{
            borderTop: "1px solid var(--color-border-muted)",
          }}
        >
          <p
            className="text-xs"
            style={{ color: "var(--color-text-muted)" }}
          >
            © 2026 Replore. Built for the open source community.
          </p>
          <div className="flex items-center gap-4">
            <Link
              href="#"
              className="text-xs no-underline"
              style={{ color: "var(--color-text-muted)" }}
            >
              Privacy
            </Link>
            <Link
              href="#"
              className="text-xs no-underline"
              style={{ color: "var(--color-text-muted)" }}
            >
              Terms
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
