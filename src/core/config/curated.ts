/**
 * Curated repositories shown on the directory page and used as examples.
 *
 * Every entry was verified to index in full mode well under the 15 second
 * ceiling. Opening one of these consumes no repository quota when a ready
 * index already exists for its current head commit.
 */

export interface CuratedRepo {
  owner: string;
  repo: string;
  /** Short description, at most 90 characters. */
  blurb: string;
  language: string;
  /** Approximate repository size label shown on the card. */
  approxSizeLabel: string;
}

export const CURATED_REPOS: readonly CuratedRepo[] = [
  {
    owner: "colinhacks",
    repo: "zod",
    blurb: "TypeScript-first schema validation with static type inference.",
    language: "TypeScript",
    approxSizeLabel: "746 files · 14.9 MB",
  },
  {
    owner: "psf",
    repo: "requests",
    blurb: "Simple, human-friendly HTTP library for Python.",
    language: "Python",
    approxSizeLabel: "130 files · 4.3 MB",
  },
  {
    owner: "tailwindlabs",
    repo: "tailwindcss",
    blurb: "Utility-first CSS framework for rapid interface building.",
    language: "TypeScript",
    approxSizeLabel: "569 files · 5.9 MB",
  },
  {
    owner: "sindresorhus",
    repo: "ky",
    blurb: "Tiny, elegant fetch wrapper for modern browsers.",
    language: "TypeScript",
    approxSizeLabel: "115 files · 1.3 MB",
  },
  {
    owner: "expressjs",
    repo: "express",
    blurb: "Fast, unopinionated web framework for Node.js.",
    language: "JavaScript",
    approxSizeLabel: "216 files · 710 KB",
  },
  {
    owner: "pallets",
    repo: "flask",
    blurb: "Lightweight Python web framework built for small apps.",
    language: "Python",
    approxSizeLabel: "236 files · 1.7 MB",
  },
  {
    owner: "pmndrs",
    repo: "zustand",
    blurb: "Small, fast state management for React.",
    language: "TypeScript",
    approxSizeLabel: "144 files · 1.8 MB",
  },
  {
    owner: "honojs",
    repo: "hono",
    blurb: "Ultrafast web framework for the edge.",
    language: "TypeScript",
    approxSizeLabel: "589 files · 5.0 MB",
  },
];

export function curatedSlug(entry: Pick<CuratedRepo, "owner" | "repo">): string {
  return `${entry.owner}/${entry.repo}`;
}

export function findCuratedRepo(owner: string, repo: string): CuratedRepo | undefined {
  const target = `${owner}/${repo}`.toLowerCase();
  return CURATED_REPOS.find((entry) => curatedSlug(entry).toLowerCase() === target);
}

export function isCuratedRepo(owner: string, repo: string): boolean {
  return findCuratedRepo(owner, repo) !== undefined;
}
