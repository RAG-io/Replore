export default function SettingsPage() {
  return (
    <div className="p-8 max-w-2xl mx-auto animate-fade-in-up">
      <h1
        className="text-2xl font-bold mb-6"
        style={{ color: "var(--color-text-primary)" }}
      >
        Settings
      </h1>

      <div className="space-y-6">
        {/* Theme */}
        <div
          className="card"
          style={{ background: "var(--color-bg-card)" }}
        >
          <h2
            className="text-base font-semibold mb-4"
            style={{ color: "var(--color-text-primary)" }}
          >
            Appearance
          </h2>
          <div className="flex items-center justify-between">
            <div>
              <p
                className="text-sm font-medium"
                style={{ color: "var(--color-text-primary)" }}
              >
                Theme
              </p>
              <p
                className="text-xs"
                style={{ color: "var(--color-text-tertiary)" }}
              >
                Switch between dark and light mode
              </p>
            </div>
            <div className="flex gap-2">
              {["Dark", "Light", "System"].map((theme, i) => (
                <button
                  key={theme}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                  style={{
                    background:
                      i === 0
                        ? "var(--color-bg-active)"
                        : "var(--color-bg-overlay)",
                    border:
                      i === 0
                        ? "1px solid var(--color-border-accent)"
                        : "1px solid var(--color-border-default)",
                    color:
                      i === 0
                        ? "var(--color-text-accent)"
                        : "var(--color-text-secondary)",
                  }}
                >
                  {theme}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Account */}
        <div
          className="card"
          style={{ background: "var(--color-bg-card)" }}
        >
          <h2
            className="text-base font-semibold mb-4"
            style={{ color: "var(--color-text-primary)" }}
          >
            Account
          </h2>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p
                  className="text-sm font-medium"
                  style={{ color: "var(--color-text-primary)" }}
                >
                  GitHub Account
                </p>
                <p
                  className="text-xs"
                  style={{ color: "var(--color-text-tertiary)" }}
                >
                  Sign in to unlock higher quotas
                </p>
              </div>
              <button className="btn-brand text-xs" style={{ padding: "6px 16px" }}>
                Sign in
              </button>
            </div>
            <div
              className="pt-4"
              style={{ borderTop: "1px solid var(--color-border-muted)" }}
            >
              <div className="flex items-center justify-between">
                <div>
                  <p
                    className="text-sm font-medium"
                    style={{ color: "var(--color-danger)" }}
                  >
                    Delete my data
                  </p>
                  <p
                    className="text-xs"
                    style={{ color: "var(--color-text-tertiary)" }}
                  >
                    Remove all conversations and cached data
                  </p>
                </div>
                <button
                  className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                  style={{
                    background: "transparent",
                    border: "1px solid var(--color-danger)",
                    color: "var(--color-danger)",
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Usage */}
        <div
          className="card"
          style={{ background: "var(--color-bg-card)" }}
        >
          <h2
            className="text-base font-semibold mb-4"
            style={{ color: "var(--color-text-primary)" }}
          >
            Usage (Today)
          </h2>
          <div className="space-y-3">
            {[
              { label: "Questions", used: 3, limit: 10 },
              { label: "Repos opened", used: 1, limit: 2 },
              { label: "Guides generated", used: 0, limit: 5 },
            ].map((usage) => (
              <div key={usage.label}>
                <div className="flex items-center justify-between mb-1">
                  <span
                    className="text-sm"
                    style={{ color: "var(--color-text-secondary)" }}
                  >
                    {usage.label}
                  </span>
                  <span
                    className="text-xs"
                    style={{
                      color: "var(--color-text-tertiary)",
                      fontFamily: "var(--font-jetbrains-mono), monospace",
                    }}
                  >
                    {usage.used}/{usage.limit}
                  </span>
                </div>
                <div
                  className="h-1.5 rounded-full overflow-hidden"
                  style={{ background: "var(--color-bg-overlay)" }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${(usage.used / usage.limit) * 100}%`,
                      background:
                        usage.used / usage.limit > 0.8
                          ? "var(--color-warning)"
                          : "var(--color-brand-primary)",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
