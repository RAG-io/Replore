import { notFound } from "next/navigation";

export const RESERVED_SEGMENTS = new Set([
  "app",
  "api",
  "r",
  "pricing",
  "privacy",
  "about",
  "settings",
  "_next",
  "static",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  "trending",
  "docs",
  "blog",
]);

const segmentRegex = /^[A-Za-z0-9_.-]{1,100}$/;

export function validateRepoParams(
  rawOwner: string,
  rawRepo: string,
  allowReservedOwner = false
): { valid: boolean; owner: string; repo: string; error?: string } {
  if (!rawOwner || !rawRepo || typeof rawOwner !== "string" || typeof rawRepo !== "string") {
    return { valid: false, owner: "", repo: "", error: "Owner and repo are required strings" };
  }

  const owner = rawOwner.trim();
  let repo = rawRepo.trim();

  if (repo.endsWith(".git")) {
    repo = repo.slice(0, -4);
  }

  if (owner === "." || owner === ".." || repo === "." || repo === "..") {
    return { valid: false, owner, repo, error: "Traversal dots rejected" };
  }

  if (!segmentRegex.test(owner) || !segmentRegex.test(repo)) {
    return { valid: false, owner, repo, error: "Invalid characters in owner or repo" };
  }

  if (!allowReservedOwner && RESERVED_SEGMENTS.has(owner.toLowerCase())) {
    return { valid: false, owner, repo, error: `Owner "${owner}" is a reserved top-level segment` };
  }

  return { valid: true, owner, repo };
}

/**
 * Validates owner/repo parameters for canonical route handlers.
 * Calls Next.js notFound() if invalid or reserved.
 */
export function parseRepoParams(
  rawOwner: string,
  rawRepo: string,
  allowReservedOwner = false
): { owner: string; repo: string } {
  const result = validateRepoParams(rawOwner, rawRepo, allowReservedOwner);
  if (!result.valid) {
    notFound();
  }
  return { owner: result.owner, repo: result.repo };
}

export type RepoTab = "overview" | "chat" | "files" | "diagram" | "digest";

/**
 * Constructs canonical repository URLs without hand-built string concatenation.
 */
export function repoPath(
  owner: string,
  repo: string,
  tab?: RepoTab,
  params?: Record<string, string | number | boolean | undefined | null>
): string {
  const base = `/${owner}/${repo}`;
  let path = base;
  if (tab && tab !== "overview") {
    path = `${base}/${tab}`;
  }

  if (params && Object.keys(params).length > 0) {
    const searchParams = new URLSearchParams();
    for (const [key, val] of Object.entries(params)) {
      if (val !== undefined && val !== null && val !== "") {
        searchParams.set(key, String(val));
      }
    }
    const qs = searchParams.toString();
    if (qs) {
      path += `?${qs}`;
    }
  }

  return path;
}
