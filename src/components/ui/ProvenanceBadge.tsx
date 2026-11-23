import type { Provenance } from "@/lib/provenance";
import { PROVENANCE_META } from "@/lib/provenance";

const TONE: Record<Provenance, string> = {
  deterministic:
    "border-[var(--border)] bg-[var(--bg-inset)] text-[var(--text-subtle)]",
  "ai-assisted":
    "border-[var(--primary)]/30 bg-[var(--primary-soft)] text-[var(--primary-hover)]",
  "ai-generated":
    "border-[var(--warning)]/30 bg-[var(--warning)]/10 text-[var(--warning)]",
};

const DOT: Record<Provenance, string> = {
  deterministic: "bg-[var(--text-subtle)]",
  "ai-assisted": "bg-[var(--primary)]",
  "ai-generated": "bg-[var(--warning)]",
};

export function ProvenanceBadge({
  kind,
  className = "",
  compact = false,
}: {
  kind: Provenance;
  className?: string;
  compact?: boolean;
}) {
  const meta = PROVENANCE_META[kind];
  return (
    <span
      title={meta.description}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-[4px] border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide ${TONE[kind]} ${className}`}
    >
      <span className={`h-1 w-1 shrink-0 rounded-full ${DOT[kind]}`} aria-hidden="true" />
      {meta.label}
      {!compact && <span className="sr-only"> — {meta.description}</span>}
    </span>
  );
}
