"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function AppHomePage() {
  const router = useRouter();
  const [repoInput, setRepoInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = () => {
    if (!repoInput.trim()) return;
    setIsSubmitting(true);
    setTimeout(() => {
      router.push("/app/chat");
    }, 400);
  };

  return (
    <div className="flex flex-col items-center justify-center h-full p-8 bg-[var(--color-bg-base)]">
      <div className="max-w-2xl w-full text-center space-y-8">
        {/* Welcome heading */}
        <div className="space-y-3 animate-fade-in-up">
          <h1
            className="text-3xl font-bold"
            style={{ color: "var(--color-text-primary)" }}
          >
            Welcome to Replore
          </h1>
          <p
            className="text-base sm:text-lg"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Start by entering a public GitHub repository URL to analyze
          </p>
        </div>

        {/* Repo input */}
        <div
          className="flex items-center gap-3 p-2 rounded-2xl animate-fade-in-up stagger-2 border border-[var(--color-border-default)] shadow-lg"
          style={{
            background: "var(--color-bg-input)",
          }}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="ml-3 flex-shrink-0"
            style={{ color: "var(--color-text-tertiary)" }}
          >
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
          </svg>
          <input
            type="text"
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSubmit();
            }}
            placeholder="github.com/owner/repo or owner/repo"
            className="flex-1 bg-transparent border-none outline-none text-sm py-3"
            style={{
              color: "var(--color-text-primary)",
              fontFamily: "var(--font-jetbrains-mono), monospace",
            }}
          />
          <button
            onClick={handleSubmit}
            disabled={!repoInput.trim() || isSubmitting}
            className="btn-brand text-sm cursor-pointer disabled:opacity-50"
            style={{ padding: "10px 24px" }}
          >
            {isSubmitting ? "Opening..." : "Analyze"}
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
          </button>
        </div>

        {/* Quick suggestions */}
        <div className="space-y-3 animate-fade-in-up stagger-3">
          <p
            className="text-xs font-medium"
            style={{ color: "var(--color-text-tertiary)" }}
          >
            Try these popular repositories
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {[
              "facebook/react",
              "vercel/next.js",
              "microsoft/vscode",
              "denoland/deno",
              "tailwindlabs/tailwindcss",
            ].map((repo) => (
              <Link
                key={repo}
                href="/app/chat"
                className="chip cursor-pointer hover:border-[var(--color-brand-primary)] hover:text-[var(--color-text-primary)] transition-colors"
                style={{ fontFamily: "var(--font-jetbrains-mono), monospace" }}
              >
                {repo}
              </Link>
            ))}
          </div>
        </div>

        {/* Feature cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-8 animate-fade-in-up stagger-4">
          {[
            {
              icon: (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              ),
              title: "Chat with code",
              desc: "Ask questions about any repo",
            },
            {
              icon: (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              ),
              title: "Explore issues",
              desc: "Find good first issues",
            },
            {
              icon: (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
                </svg>
              ),
              title: "Get guided",
              desc: "Step-by-step contribution plans",
            },
          ].map((feature) => (
            <div key={feature.title} className="card text-left">
              <div
                className="mb-3"
                style={{ color: "var(--color-brand-primary)" }}
              >
                {feature.icon}
              </div>
              <h3
                className="text-sm font-semibold mb-1"
                style={{ color: "var(--color-text-primary)" }}
              >
                {feature.title}
              </h3>
              <p
                className="text-xs"
                style={{ color: "var(--color-text-tertiary)" }}
              >
                {feature.desc}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
