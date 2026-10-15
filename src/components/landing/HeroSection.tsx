"use client";

import Link from "next/link";
import { HeroGraph } from "@/components/brand/HeroGraph";

export function HeroSection() {
  return (
    <section className="relative min-h-screen flex items-center overflow-hidden pt-16">
      {/* Background gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 80% 60% at 50% 0%, rgba(0, 180, 216, 0.08) 0%, transparent 60%), radial-gradient(ellipse 60% 40% at 80% 50%, rgba(0, 119, 182, 0.06) 0%, transparent 50%)",
        }}
      />

      <div className="relative max-w-7xl mx-auto px-6 py-20 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
        {/* Left: Text content */}
        <div className="flex flex-col gap-8">
          <div className="animate-fade-in-up stagger-1">
            <span className="section-eyebrow">Code intelligence for builders</span>
          </div>

          <h1
            className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-tight tracking-tight animate-fade-in-up stagger-2"
            style={{ color: "var(--color-text-primary)" }}
          >
            Understand any
            <br />
            repository.
            <br />
            <span className="text-gradient-hero">
              Find meaningful
              <br />
              contributions.
            </span>
          </h1>

          <p
            className="text-lg max-w-lg leading-relaxed animate-fade-in-up stagger-3"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Analyze codebases, uncover issues, understand architecture, and get
            guided towards impactful contributions.
          </p>

          <div className="flex flex-wrap gap-4 animate-fade-in-up stagger-4">
            <Link href="/auth/signin" className="btn-brand">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
              </svg>
              Get started with GitHub
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12h14M12 5l7 7-7 7" />
              </svg>
            </Link>
            <Link href="#demo" className="btn-outline">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <polygon points="10,8 16,12 10,16" fill="currentColor" />
              </svg>
              Watch demo
            </Link>
          </div>
        </div>

        {/* Right: Animated graph */}
        <div
          className="relative h-[400px] lg:h-[500px] animate-fade-in stagger-3"
          style={{
            filter: "drop-shadow(0 0 40px rgba(0, 180, 216, 0.1))",
          }}
        >
          <HeroGraph />
        </div>
      </div>
    </section>
  );
}
