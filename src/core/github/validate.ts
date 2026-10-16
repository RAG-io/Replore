export interface ParsedRepo {
  owner: string;
  repo: string;
}

const segmentRegex = /^[A-Za-z0-9_.-]{1,100}$/;

export function parseRepoInput(rawInput: string): ParsedRepo {
  if (!rawInput || typeof rawInput !== "string") {
    throw new Error("INVALID_INPUT: Repo input must be a non-empty string");
  }

  let cleaned = rawInput.trim();

  // Strip protocol
  if (cleaned.startsWith("http://") || cleaned.startsWith("https://")) {
    try {
      const url = new URL(cleaned);
      if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
        throw new Error("INVALID_INPUT: Only public GitHub repositories (github.com) are supported");
      }
      cleaned = url.pathname;
    } catch {
      throw new Error("INVALID_INPUT: Malformed GitHub URL");
    }
  } else if (cleaned.startsWith("github.com/")) {
    cleaned = cleaned.slice("github.com/".length);
  }

  // Remove leading/trailing slashes
  cleaned = cleaned.replace(/^\/+|\/+$/g, "");

  // Split path segments
  const segments = cleaned.split("/").filter(Boolean);
  if (segments.length < 2) {
    throw new Error("INVALID_INPUT: Expected format owner/repo or https://github.com/owner/repo");
  }

  const owner = segments[0]!;
  let repo = segments[1]!;

  if (repo.endsWith(".git")) {
    repo = repo.slice(0, -4);
  }

  if (owner === "." || owner === ".." || repo === "." || repo === "..") {
    throw new Error("INVALID_INPUT: Invalid directory traversal segments");
  }

  if (!segmentRegex.test(owner) || !segmentRegex.test(repo)) {
    throw new Error("INVALID_INPUT: Owner and repo names contain invalid characters");
  }

  return { owner, repo };
}

export function createPermalink(owner: string, repo: string, commitSha: string, path: string, start?: number, end?: number): string {
  const lineSuffix = start && end ? (start === end ? `#L${start}` : `#L${start}-L${end}`) : "";
  return `https://github.com/${owner}/${repo}/blob/${commitSha}/${path}${lineSuffix}`;
}
