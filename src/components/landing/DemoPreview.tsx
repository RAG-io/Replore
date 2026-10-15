"use client";

import Image from "next/image";

export function DemoPreview() {
  return (
    <section id="demo" className="py-24 relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-6">
        <div className="mb-12">
          <h2
            className="text-3xl sm:text-4xl font-bold mb-3 animate-fade-in-up"
            style={{ color: "var(--color-text-primary)" }}
          >
            See Replore in action
          </h2>
          <p
            className="text-base sm:text-lg max-w-xl leading-relaxed"
            style={{ color: "var(--color-text-secondary)" }}
          >
            Go from a repository to clear insights, understandable context, and
            meaningful next steps.
          </p>
        </div>

        {/* Mock app preview card */}
        <div
          className="rounded-2xl overflow-hidden border border-[var(--color-border-default)] shadow-2xl relative"
          style={{
            background: "#080d1a",
            boxShadow: "0 20px 60px -15px rgba(0, 180, 216, 0.15), 0 0 1px 1px rgba(255, 255, 255, 0.08)",
          }}
        >
          {/* Main Content Layout */}
          <div className="flex min-h-[480px]">
            {/* Sidebar */}
            <div
              className="w-56 p-4 hidden md:flex flex-col gap-2 flex-shrink-0"
              style={{
                borderRight: "1px solid var(--color-border-default)",
                background: "rgba(10, 16, 25, 0.95)",
              }}
            >
              <div className="flex items-center gap-2 mb-4 px-2">
                <Image
                  src="/favicon.png"
                  alt="Replore"
                  width={44}
                  height={44}
                  style={{ width: "22px", height: "22px" }}
                  className="rounded-md object-contain"
                  unoptimized
                />
                <span className="text-sm font-semibold tracking-tight" style={{ color: "var(--color-text-primary)" }}>
                  Replore
                </span>
              </div>

              <div className="space-y-1">
                {[
                  { name: "Overview", active: true, icon: "📊" },
                  { name: "Files", active: false, icon: "📁" },
                  { name: "Issues", active: false, icon: "⚠️" },
                  { name: "Architecture", active: false, icon: "🏛️" },
                  { name: "Pull Requests", active: false, icon: "🔀" },
                ].map((item) => (
                  <div
                    key={item.name}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      item.active
                        ? "bg-[rgba(0,180,216,0.12)] text-[var(--color-brand-primary)] border border-[rgba(0,180,216,0.25)]"
                        : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]"
                    }`}
                  >
                    <span className="text-xs opacity-80">{item.icon}</span>
                    <span>{item.name}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Main Area */}
            <div className="flex-1 flex flex-col p-6 min-w-0">
              {/* Repository Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-4 border-b border-[var(--color-border-default)]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--color-bg-overlay)] border border-[var(--color-border-default)] flex items-center justify-center text-lg">
                    ⚛️
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold m-0" style={{ color: "var(--color-text-primary)" }}>
                        facebook/react
                      </h3>
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-[var(--color-bg-chip)] text-[var(--color-brand-primary)] border border-[var(--color-border-accent)]">
                        Public
                      </span>
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs" style={{ color: "var(--color-text-tertiary)" }}>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[var(--color-brand-primary)] inline-block" />
                        TypeScript
                      </span>
                      <span>⭐ 229k</span>
                      <span>🍴 45.7k</span>
                    </div>
                  </div>
                </div>

                {/* Tabs */}
                <div className="flex items-center gap-1 bg-[var(--color-bg-overlay)] p-1 rounded-lg border border-[var(--color-border-default)]">
                  {["Overview", "Issues", "Architecture", "Contribute"].map((tab, idx) => (
                    <button
                      key={tab}
                      className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        idx === 0
                          ? "bg-[var(--color-bg-card)] text-[var(--color-text-primary)] shadow-sm"
                          : "text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]"
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              {/* Grid with Stats + Network Graph */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 items-start">
                {/* Left 2 Cols: Stat Cards + Code Structure */}
                <div className="lg:col-span-2 space-y-5">
                  {/* 3 Stat Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {[
                      {
                        label: "Potential Issues",
                        value: "12",
                        sub: "↑ 3 new",
                        icon: "🔥",
                        badgeBg: "rgba(248, 81, 73, 0.12)",
                        badgeBorder: "rgba(248, 81, 73, 0.3)",
                        subColor: "var(--color-danger)",
                      },
                      {
                        label: "Good First Issues",
                        value: "5",
                        sub: "↑ 2 new",
                        icon: "💡",
                        badgeBg: "rgba(63, 185, 80, 0.12)",
                        badgeBorder: "rgba(63, 185, 80, 0.3)",
                        subColor: "var(--color-success)",
                      },
                      {
                        label: "Open PRs",
                        value: "3",
                        sub: "1 awaiting review",
                        icon: "🔀",
                        badgeBg: "rgba(88, 166, 255, 0.12)",
                        badgeBorder: "rgba(88, 166, 255, 0.3)",
                        subColor: "var(--color-info)",
                      },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="p-4 rounded-xl border border-[var(--color-border-default)] bg-[rgba(16,24,39,0.7)] flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs" style={{ color: "var(--color-text-tertiary)" }}>
                            {stat.label}
                          </span>
                          <span className="text-sm">{stat.icon}</span>
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className="text-2xl font-bold" style={{ color: "var(--color-text-primary)" }}>
                            {stat.value}
                          </span>
                          <span className="text-[11px] font-medium" style={{ color: stat.subColor }}>
                            {stat.sub}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Code Structure Table */}
                  <div className="rounded-xl border border-[var(--color-border-default)] p-4 bg-[rgba(16,24,39,0.7)] space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-text-tertiary)" }}>
                      Code Structure
                    </h4>
                    <div className="space-y-1.5">
                      {[
                        { name: "packages", count: "12 modules", icon: "📁" },
                        { name: "apps", count: "5 modules", icon: "📁" },
                        { name: "scripts", count: "8 modules", icon: "📁" },
                      ].map((dir) => (
                        <div
                          key={dir.name}
                          className="flex items-center justify-between p-2.5 rounded-lg bg-[rgba(255,255,255,0.02)] border border-[var(--color-border-muted)] hover:bg-[rgba(255,255,255,0.04)] transition-colors"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-[var(--color-text-muted)]">›</span>
                            <span className="text-xs">{dir.icon}</span>
                            <span
                              className="text-xs font-medium"
                              style={{
                                color: "var(--color-brand-primary-light)",
                                fontFamily: "var(--font-jetbrains-mono), monospace",
                              }}
                            >
                              {dir.name}
                            </span>
                          </div>
                          <span className="text-[11px]" style={{ color: "var(--color-text-tertiary)" }}>
                            {dir.count}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right Col: Glowing Git Branch Network (matching ui.png) */}
                <div className="hidden lg:flex flex-col items-center justify-center p-4 rounded-xl border border-[var(--color-border-default)] bg-[rgba(16,24,39,0.4)] h-full min-h-[260px] relative overflow-hidden">
                  <svg className="w-full h-full min-h-[220px]" viewBox="0 0 240 220" fill="none">
                    {/* Glowing branches */}
                    <path
                      d="M 50 170 Q 90 140 120 110 T 190 60"
                      stroke="rgba(0, 180, 216, 0.4)"
                      strokeWidth="2"
                      fill="none"
                    />
                    <path
                      d="M 120 110 Q 150 150 190 170"
                      stroke="rgba(0, 180, 216, 0.3)"
                      strokeWidth="2"
                      fill="none"
                    />
                    <path
                      d="M 50 170 Q 70 80 120 50"
                      stroke="rgba(72, 202, 228, 0.35)"
                      strokeWidth="2"
                      fill="none"
                    />

                    {/* Nodes with glow */}
                    <circle cx="50" cy="170" r="10" fill="#00b4d8" fillOpacity="0.2" />
                    <circle cx="50" cy="170" r="5" fill="#00e5ff" />

                    <circle cx="120" cy="110" r="14" fill="#00b4d8" fillOpacity="0.3" />
                    <circle cx="120" cy="110" r="6" fill="#ffffff" />
                    <text x="135" y="114" fill="#00e5ff" fontSize="10" fontFamily="monospace">main</text>

                    <circle cx="120" cy="50" r="8" fill="#00b4d8" fillOpacity="0.2" />
                    <circle cx="120" cy="50" r="4" fill="#48cae4" />
                    <text x="130" y="54" fill="#94a3b8" fontSize="9" fontFamily="monospace">feature/auth</text>

                    <circle cx="190" cy="60" r="8" fill="#00b4d8" fillOpacity="0.2" />
                    <circle cx="190" cy="60" r="4" fill="#48cae4" />

                    <circle cx="190" cy="170" r="8" fill="#00b4d8" fillOpacity="0.2" />
                    <circle cx="190" cy="170" r="4" fill="#48cae4" />
                    <text x="140" y="190" fill="#94a3b8" fontSize="9" fontFamily="monospace">refactor/api</text>
                  </svg>
                  <span className="text-[10px] text-center" style={{ color: "var(--color-text-muted)" }}>
                    Interactive dependency & branch graph
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
