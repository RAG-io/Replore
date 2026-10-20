import { getRepoTree, TreeFileEntry } from "../github/tree";
import { streamRepoTarball } from "../github/archive";
import { shouldIgnorePath } from "./filters";
import { parseSourceFile, ParsedFileResult } from "./parser";
import { getLanguageForPath, detectLanguagesFromTree } from "./languages";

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
  createdAt: number;
}

// In-memory cache of indexes per commit SHA
const indexCache = new Map<string, RepoIndex>();

export async function getOrBuildRepoIndex(
  owner: string,
  repo: string,
  commitSha: string,
  token?: string,
  onProgress?: (stage: string, detail?: string) => void
): Promise<RepoIndex> {
  const cacheKey = `${owner}/${repo}@${commitSha}`;
  if (indexCache.has(cacheKey)) {
    return indexCache.get(cacheKey)!;
  }

  onProgress?.("fetching_tree", "Fetching recursive repository tree...");

  // 1. Fetch the tree (lightweight — just 1 API call for the file listing)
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
    // If rate-limited on tree fetch, rethrow with a clear message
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

  // 2. Stream the tarball to get file contents (1 HTTP request for everything)
  // Balance parsing across directories so no single module starves other packages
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
    // If archive streaming fails for another reason, warn but continue with what we have
    console.warn(`Archive streaming failed for ${owner}/${repo}: ${msg}. Continuing with tree-only index.`);
  }

  onProgress?.("building", `Parsed ${parsedFiles.length} source files, found ${Object.keys(metaFiles).length} meta files.`);

  // 3. Compute top-level directories module count from the tree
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

  // Compute language distribution across the ENTIRE repository tree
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
    createdAt: Date.now(),
  };

  indexCache.set(cacheKey, index);
  return index;
}
