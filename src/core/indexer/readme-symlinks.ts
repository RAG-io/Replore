import { getBlobContent, type TreeFileEntry } from "../github/tree";

/** True when the basename is a README variant. */
export function isReadmePath(path: string): boolean {
  return /^README(\.[^.]+)?$/i.test(path.split("/").pop() ?? "");
}

function depthOf(path: string): number {
  return path.split("/").length;
}

/**
 * Resolves a symlink target against the symlink's containing directory.
 * Returns null for absolute paths, URLs, or paths that escape the repository.
 */
export function resolveSymlinkTarget(fromPath: string, target: string): string | null {
  const raw = target.trim().replace(/\\/g, "/");
  if (!raw || raw.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;

  const stack = fromPath.split("/").slice(0, -1);
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (stack.length === 0) return null;
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack.join("/") || null;
}

function readmeSymlinkEntries(entries: TreeFileEntry[]): TreeFileEntry[] {
  return entries
    .filter((entry) => entry.mode === "120000" && isReadmePath(entry.path))
    .sort((a, b) => depthOf(a.path) - depthOf(b.path) || a.path.localeCompare(b.path));
}

export interface ResolveReadmeSymlinksOptions {
  owner: string;
  repo: string;
  token?: string;
  entries: TreeFileEntry[];
  metaFiles: Record<string, string>;
}

/**
 * Replaces symlinked README entries with the contents of their in-repo target.
 * Only README files are followed; any other symlink is left untouched.
 */
export async function resolveReadmeSymlinks(
  options: ResolveReadmeSymlinksOptions
): Promise<{ resolved: string[]; unresolved: string[] }> {
  const { owner, repo, token, entries, metaFiles } = options;
  const resolved: string[] = [];
  const unresolved: string[] = [];
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));

  for (const readme of readmeSymlinkEntries(entries)) {
    const visited = new Set<string>([readme.path]);
    let current = readme;
    let target: string | null = null;

    try {
      target = (await getBlobContent(owner, repo, current.blobSha, token)).trim();
      for (let hop = 0; hop < 4; hop++) {
        const targetPath = target ? resolveSymlinkTarget(current.path, target) : null;
        if (!targetPath) break;

        const targetEntry = byPath.get(targetPath);
        if (!targetEntry || visited.has(targetPath)) break;
        visited.add(targetPath);

        const content = await getBlobContent(owner, repo, targetEntry.blobSha, token);
        if (targetEntry.mode === "120000") {
          current = targetEntry;
          target = content.trim();
          continue;
        }

        metaFiles[readme.path] = content;
        resolved.push(readme.path);
        break;
      }
    } catch {
      // Network and blob failures leave the original entry untouched.
    }

    if (!resolved.includes(readme.path)) unresolved.push(readme.path);
  }

  return { resolved, unresolved };
}
