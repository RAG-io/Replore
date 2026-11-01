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
            codebase.
            <br />
            <span className="text-gradient-hero">
              Find your next
              <br />
              contribution.
            </span>
          </h1>

          <p
            className="text-lg max-w-lg leading-relaxed animate-fade-in-up stagger-3"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Analyze codebases, uncover issues, understand architecture, and get
            guided towards impactful contributions.
          </p>

          <div className="flex flex-wrap items-center gap-4 animate-fade-in-up stagger-4">
            <Link href="/app" className="btn-brand">
              Start Exploring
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
