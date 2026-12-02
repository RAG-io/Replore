export default function Loading() {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--bg)] text-[var(--text)]"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--primary)]" />
        <span className="font-display text-sm font-semibold tracking-[-0.03em]">Replore</span>
      </div>
      <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--text-subtle)]">
        Loading
      </p>
    </div>
  );
}
