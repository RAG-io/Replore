/**
 * Provenance labels shared by every surface that mixes deterministic facts with
 * model output. The mapping lives here so UI and tests use one source of truth.
 */

export type Provenance = "deterministic" | "ai-assisted" | "ai-generated";

export interface ProvenanceMeta {
  label: string;
  description: string;
}

export const PROVENANCE_META: Record<Provenance, ProvenanceMeta> = {
  deterministic: {
    label: "Deterministic",
    description:
      "Computed directly from the repository tree, parsed source and resolved imports. The same commit always produces the same result.",
  },
  "ai-assisted": {
    label: "AI-assisted",
    description:
      "A deterministic skeleton supplies the components and import-backed connections; the model only names them, groups them and proposes labelled extras.",
  },
  "ai-generated": {
    label: "AI-generated",
    description:
      "Written by a language model from retrieved repository context. Treat it as a starting point and verify important details in the source.",
  },
};

export const OVERVIEW_SURFACES = {
  stats: "deterministic",
  languages: "deterministic",
  stack: "deterministic",
  structure: "deterministic",
  readingList: "deterministic",
  howToRun: "deterministic",
  summary: "ai-generated",
} as const satisfies Record<string, Provenance>;

export type OverviewSurface = keyof typeof OVERVIEW_SURFACES;

export const FILES_SURFACE: Provenance = "deterministic";
export const DIGEST_SURFACE: Provenance = "deterministic";
export const DIGEST_TREE_SURFACE: Provenance = "deterministic";

export const DIAGRAM_SURFACES = {
  dependencies: "deterministic",
  system: "ai-assisted",
} as const satisfies Record<string, Provenance>;

export type DiagramSurface = keyof typeof DIAGRAM_SURFACES;

export const CHAT_ANSWER_PROVENANCE: Provenance = "ai-generated";
export const CHAT_CHIP_PROVENANCE: Provenance = "deterministic";
