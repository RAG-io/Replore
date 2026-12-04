import type { Metadata } from "next";
import { RESERVED_SEGMENTS, type RepoTab } from "@/lib/repo-params";

const TAB_COPY: Record<RepoTab, { label: string; description: string }> = {
  overview: {
    label: "Overview",
    description:
      "Languages, structure, entry points and a source-checked overview of this public repository.",
  },
  chat: {
    label: "Chat",
    description:
      "Ask questions about this repository and get answers with citations checked against the source.",
  },
  files: {
    label: "Files",
    description: "Browse the prepared file index with syntax highlighting and symbol search.",
  },
  diagram: {
    label: "Dependencies",
    description:
      "Deterministic dependency and system diagrams built from the repository's internal imports.",
  },
  digest: {
    label: "Digest",
    description:
      "A token-budget digest of the repository's key files, ready to paste into an AI assistant.",
  },
};

/**
 * Canonical path for a repository tab. Owners that collide with a top-level
 * route live under /r/; every other repository uses the shorter path.
 */
export function repoCanonicalPath(
  owner: string,
  repo: string,
  tab: RepoTab = "overview"
): string {
  const canonicalBase = RESERVED_SEGMENTS.has(owner.toLowerCase())
    ? `/r/${owner}/${repo}`
    : `/${owner}/${repo}`;
  return tab === "overview" ? canonicalBase : `${canonicalBase}/${tab}`;
}

/**
 * Per-route metadata for a repository tab. Uses only the URL segments, so
 * rendering metadata never spends a GitHub request.
 */
export function repoMetadata(owner: string, repo: string, tab: RepoTab): Metadata {
  const copy = TAB_COPY[tab];
  const title = `${owner}/${repo} · ${copy.label} — Replore`;
  const canonical = repoCanonicalPath(owner, repo, tab);

  return {
    title,
    description: copy.description,
    alternates: { canonical },
    // Only the overview has enough server-rendered content to deserve an
    // index. The app tabs are interactive shells; keeping them out of the
    // index avoids thin/duplicate pages while still letting crawlers follow
    // their links.
    robots: tab === "overview" ? undefined : { index: false, follow: true },
    openGraph: {
      type: "website",
      title,
      description: copy.description,
      url: canonical,
      siteName: "Replore",
      locale: "en_US",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: copy.description,
    },
  };
}
