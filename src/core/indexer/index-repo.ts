import { getRepoTree, TreeFileEntry } from "../github/tree";
import { streamRepoTarball } from "../github/archive";
import { shouldIgnorePath } from "./filters";
import { parseSourceFile, ParsedFileResult } from "./parser";
import { getLanguageForPath, detectLanguagesFromTree } from "./languages";
import { db } from "../db/client";
import { repoIndex } from "../db/schema";
import { eq, and } from "drizzle-orm";

export interface RepoIndex {
  owner: string;
  repo: string;
  commitSha: string;
  tree: TreeFileEntry[];
  parsedFiles: ParsedFileResult[];
  metaFiles: Record<string, string>;
  languages: Record<string, number>;
  structure: { directory: string; moduleCount: number }[];
  fileMap: Map<string, ParsedFileResult>;
  workspacePackages?: Record<string, string>;
  createdAt: number;
}

// In-memory cache of indexes per commit SHA
const indexCache = new Map<string, RepoIndex>();

export async function getOrBuildRepoIndex(
  owner: string,
  repo: string,
  commitSha: string,
  token?: string,
  onProgress?: (stage: string, detail?: string) => void,
  defaultBranch = "main"
): Promise<RepoIndex> {
  const cacheKey = `${owner}/${repo}@${commitSha}`;
  if (indexCache.has(cacheKey)) {
    return indexCache.get(cacheKey)!;
  }

  // 1. Check Neon Postgres shared cache
  try {
    const [row] = await db
      .select()
      .from(repoIndex)
      .where(
        and(
          eq(repoIndex.owner, owner),
          eq(repoIndex.repo, repo),
          eq(repoIndex.commitSha, commitSha)
        )
      )
      .limit(1);

    if (row && row.status === "ready") {
      // Touch last_used_at in background
      db.update(repoIndex)
        .set({ lastUsedAt: new Date() })
        .where(
          and(
            eq(repoIndex.owner, owner),
            eq(repoIndex.repo, repo),
            eq(repoIndex.commitSha, commitSha)
          )
        )
        .catch(() => {});

      const parsedFiles = (row.map as ParsedFileResult[]) || [];
      const fileMap = new Map<string, ParsedFileResult>();
      for (const pf of parsedFiles) {
        fileMap.set(pf.path, pf);
      }

      const restored: RepoIndex = {
        owner,
        repo,
        commitSha,
        tree: row.tree as TreeFileEntry[],
        parsedFiles,
        metaFiles: (row.metaFiles as Record<string, string>) || {},
        languages: (row.languages as Record<string, number>) || {},
        structure: (row.structure as { directory: string; moduleCount: number }[]) || [],
        workspacePackages: (row.workspacePackages as Record<string, string>) || {},
        fileMap,
        createdAt: row.createdAt ? new Date(row.createdAt).getTime() : Date.now(),
      };

      indexCache.set(cacheKey, restored);
      return restored;
    }
  } catch (dbErr) {
    console.warn("repo_index DB cache read skipped:", (dbErr as Error).message);
  }

  onProgress?.("fetching_tree", "Fetching recursive repository tree...");

  // 2. Fetch tree
  let entries: TreeFileEntry[] = [];
  try {
    const treeResult = await getRepoTree(owner, repo, commitSha, token);
    if (treeResult.truncated) {
      throw new Error("REPO_TOO_LARGE: Repository tree exceeds maximum supported size");
    }
    entries = treeResult.entries;
  } catch (err) {
    const msg = (err as Error).message;
    if (msg.includes("REPO_TOO_LARGE")) throw err;
    if (msg.includes("rate limit") || msg.includes("403")) {
      throw new Error(
        "GITHUB_RATE_LIMITED: GitHub API rate limit reached. Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr."
      );
    }
    throw err;
  }

  onProgress?.("indexing", `Found ${entries.length} files. Streaming archive for content...`);

  const metaFiles: Record<string, string> = {};
  const parsedFiles: ParsedFileResult[] = [];
  const fileMap = new Map<string, ParsedFileResult>();
  const workspacePackages: Record<string, string> = {};

  let parsedCount = 0;
  const maxParsedTotal = 120;
  const dirParseCounts = new Map<string, number>();
  const maxPerDir = 20;

  try {
    await streamRepoTarball(owner, repo, commitSha, token, async (file) => {
      // Collect meta files
      if (file.isMeta) {
        metaFiles[file.path] = file.content;
      }

      // Check for workspace package names in package.json
      if (file.path.endsWith("package.json") && file.content.length <= 64 * 1024) {
        try {
          const pkg = JSON.parse(file.content);
          if (pkg.name && typeof pkg.name === "string") {
            const dir = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
            workspacePackages[pkg.name] = dir;
          }
        } catch {
          // Ignore invalid JSON in non-essential manifests
        }
      }

      // Parse source files with directory balancing
      if (parsedCount < maxParsedTotal && !shouldIgnorePath(file.path)) {
        const isCode = Boolean(getLanguageForPath(file.path));
        const topDir = file.path.includes("/") ? file.path.split("/")[0]! : "root";
        const dirCount = dirParseCounts.get(topDir) || 0;

        if (isCode && dirCount < maxPerDir) {
          try {
            const parsed = await parseSourceFile(file.path, file.content);
            parsedFiles.push(parsed);
            fileMap.set(file.path, parsed);
            dirParseCounts.set(topDir, dirCount + 1);
            parsedCount++;
          } catch {
            // Skip files that fail to parse
          }
        }
      }
    });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg.includes("GITHUB_RATE_LIMITED") || msg.includes("rate limit")) {
      throw new Error(
        "GITHUB_RATE_LIMITED: GitHub API rate limit reached. Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr."
      );
    }
    console.warn(`Archive streaming failed for ${owner}/${repo}: ${msg}. Continuing with tree-only index.`);
  }

  onProgress?.("building", `Parsed ${parsedFiles.length} source files, found ${Object.keys(metaFiles).length} meta files.`);

  // Compute directory structure
  const dirCounts: Record<string, number> = {};
  for (const entry of entries) {
    const parts = entry.path.split("/");
    if (parts.length > 1) {
      const topDir = parts[0]!;
      dirCounts[topDir] = (dirCounts[topDir] || 0) + 1;
    }
  }

  const structure = Object.entries(dirCounts).map(([directory, moduleCount]) => ({
    directory,
    moduleCount,
  }));

  const languages = detectLanguagesFromTree(entries);

  const index: RepoIndex = {
    owner,
    repo,
    commitSha,
    tree: entries,
    parsedFiles,
    metaFiles,
    languages,
    structure,
    fileMap,
    workspacePackages,
    createdAt: Date.now(),
  };

  indexCache.set(cacheKey, index);

  // 3. Persist to Neon Postgres shared cache
  try {
    const cpuMs = Math.round((process.cpuUsage().user + process.cpuUsage().system) / 1000);
    const sourceBytes = entries.reduce((acc, e) => acc + (e.size || 0), 0);

    await db
      .insert(repoIndex)
      .values({
        owner,
        repo,
        commitSha,
        branchHint: defaultBranch,
        status: "ready",
        mode: "full",
        fileCount: entries.length,
        sourceBytes,
        languages,
        tree: entries,
        map: parsedFiles,
        metaFiles,
        workspacePackages,
        structure,
        cpuMs,
        createdAt: new Date(),
        lastUsedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [repoIndex.owner, repoIndex.repo, repoIndex.commitSha],
        set: {
          status: "ready",
          lastUsedAt: new Date(),
          tree: entries,
          map: parsedFiles,
          metaFiles,
          workspacePackages,
          structure,
          languages,
          fileCount: entries.length,
        },
      });
  } catch (dbErr) {
    console.warn("repo_index DB insert skipped:", (dbErr as Error).message);
  }

  return index;
}
