/**
 * Replore — Core repo indexer.
 *
 * Capabilities:
 *   - Index lock (SET NX PX 180000) on Redis; waiter polls Postgres every 1.5 s
 *   - CPU accounting: process.cpuUsage() delta → cpu_ms + INCRBY g:cpu:{month}
 *   - Light mode: CPU breaker ≥ 90%, archive too large, missing Content-Length, or 20k–60k tree paths
 *   - Archive caps from env (MAX_ARCHIVE_MB, MAX_SOURCE_MB, MAX_FILES_INDEXED, …)
 *   - LOC counting per language for all eligible text files
 *   - Workspace packages bounded (depth ≤ 3, ≤ 30 files, ≤ 64 KB each)
 *   - Meta-files allowlist
 *   - Persist graph, stack, entry_points, stats, loc at index time
 */

import { getRepoTree, TreeFileEntry } from "../github/tree";
import { resolveCanonicalRepo } from "../github/repo";
import { resolveReadmeSymlinks } from "./readme-symlinks";
import { decideTreeMode } from "./tree-mode";
import { streamRepoTarball } from "../github/archive";
import { parseSourceFile, ParsedFileResult } from "./parser";
import { getLanguageForPath, detectLanguageName, detectLanguagesFromTree } from "./languages";
import { countPhysicalLines } from "./loc";
import { collectWorkspacePackages, type WorkspacePackageInput } from "./workspace-packages";
import { cpuDeltaMs, cpuMonthKey, type CpuUsageSnapshot } from "./cpu-accounting";
import { db } from "../db/client";
import { repoIndex } from "../db/schema";
import { eq, and, desc, sql } from "drizzle-orm";
import { GLOBAL_BREAKERS, INDEXING_LIMITS } from "../config/limits";
import { redis } from "../redis/client";
import { detectStack } from "../analysis/stack-detect";
import { detectEntryPoints, buildStartReadingList } from "../analysis/entry-points";

const SHA_PATTERN = /^[a-f0-9]{7,40}$/i;
import { buildHowToRun } from "../analysis/how-to-run";
import {
  buildResolverContext,
  resolveAllImports,
  type ResolvedImports,
} from "../analysis/import-resolver";
import { buildGraph, buildInDegreeMap } from "../analysis/graph";
import { computeStats } from "../analysis/stats";
import { INDEX_VERSION } from "./version";
import { buildExtractionPlan, type ExtractionPlan } from "./plan";

export { INDEX_VERSION };

export interface RepoIndex {
  owner: string;
  repo: string;
  commitSha: string;
  mode: "full" | "light" | "facts_only";
  indexVersion: number;
  tree: TreeFileEntry[];
  parsedFiles: ParsedFileResult[];
  metaFiles: Record<string, string>;
  languages: Record<string, number>;
  loc: Record<string, number> | null;
  totalLines: number;
  dirCount: number;
  sourceBytes: number;
  structure: { directory: string; fileCount: number; moduleCount: number; dominantLanguage: string | null }[];
  fileMap: Map<string, ParsedFileResult>;
  workspacePackages: Record<string, string>;
  stack: unknown | null;
  entryPoints: unknown | null;
  graph: unknown | null;
  stats: unknown | null;
  cpuMs: number;
  createdAt: number;
}

// In-memory cache of indexes per commit SHA (process-level)
const indexCache = new Map<string, RepoIndex>();

const LOCK_TTL_MS = 180_000;
const WAITER_POLL_MS = 1_500;
const WAITER_TIMEOUT_MS = 120_000;
const META_TOTAL_MAX = 400 * 1024; // 400 KB for all meta files
const META_FILE_MAX = 64 * 1024;   // 64 KB per meta file
const LIGHT_MODE_META_FILE_LIMIT = 15;

/** Acquire Redis lock. Returns true if acquired, false if already held. */
async function acquireLock(key: string): Promise<boolean> {
  try {
    const result = await redis.set(key, "1", { nx: true, px: LOCK_TTL_MS });
    return result === "OK";
  } catch {
    return false;
  }
}

/** Release Redis lock. */
async function releaseLock(key: string): Promise<void> {
  try {
    await redis.del(key);
  } catch {
    // best effort
  }
}

/** Poll Postgres for status change (waiter path). */
async function waitForIndex(
  owner: string,
  repo: string,
  commitSha: string,
  onProgress?: (stage: string, detail?: string) => void
): Promise<"ready" | "failed" | "timeout"> {
  const start = Date.now();
  while (Date.now() - start < WAITER_TIMEOUT_MS) {
    await new Promise((r) => setTimeout(r, WAITER_POLL_MS));
    onProgress?.("status", "waiting");
    try {
      const [row] = await db
        .select({ status: repoIndex.status })
        .from(repoIndex)
        .where(and(eq(repoIndex.owner, owner), eq(repoIndex.repo, repo), eq(repoIndex.commitSha, commitSha)))
        .limit(1);
      if (row?.status === "ready") return "ready";
      if (row?.status === "failed") return "failed";
    } catch {
      // db unavailable, keep polling
    }
  }
  return "timeout";
}

/** Check if CPU budget is at or above a threshold. Returns the fraction used. */
async function cpuBudgetFraction(): Promise<number> {
  try {
    const monthKey = cpuMonthKey();
    const used = await redis.get<number>(monthKey);
    const usedMs = typeof used === "number" ? used : Number(used ?? 0);
    const budgetMs = GLOBAL_BREAKERS.cpuMonthlyBudgetSeconds * 1000;
    return budgetMs > 0 ? usedMs / budgetMs : 0;
  } catch {
    return 0;
  }
}

/** Increment the monthly CPU counter. */
async function incrementCpuCounter(deltaMs: number): Promise<void> {
  if (deltaMs <= 0) return;
  try {
    const monthKey = cpuMonthKey();
    await redis.incrby(monthKey, deltaMs);
  } catch {
    // best effort
  }
}

/** Persist a 'failed' row with a safe error message and release lock. */
async function persistFailed(
  owner: string,
  repo: string,
  commitSha: string,
  error: string
): Promise<void> {
  try {
    await db
      .insert(repoIndex)
      .values({
        owner,
        repo,
        commitSha,
        status: "failed",
        mode: "full",
        error,
        fileCount: 0,
        dirCount: 0,
        sourceBytes: 0,
        languages: {},
        tree: [],
        metaFiles: {},
        structure: [],
        cpuMs: 0,
        createdAt: new Date(),
        lastUsedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [repoIndex.owner, repoIndex.repo, repoIndex.commitSha],
        set: { status: "failed", error, lastUsedAt: new Date() },
      });
  } catch {
    // best effort
  }
}

/** Latest ready index for a repository, or null when it has never been opened. */
export async function getLatestReadyIndexRef(
  owner: string,
  repo: string
): Promise<{ commitSha: string; indexVersion: number } | null> {
  try {
    const [row] = await db
      .select({ commitSha: repoIndex.commitSha, indexVersion: repoIndex.indexVersion })
      .from(repoIndex)
      .where(
        and(
          eq(repoIndex.owner, owner),
          eq(repoIndex.repo, repo),
          eq(repoIndex.status, "ready"),
          sql`${repoIndex.commitSha} ~ '^[a-f0-9]{7,40}$'`
        )
      )
      .orderBy(desc(repoIndex.createdAt))
      .limit(1);
    return row ?? null;
  } catch {
    return null;
  }
}

/** Returns the stored index version for one commit, or null when unavailable. */
export async function getReadyIndexVersion(
  owner: string,
  repo: string,
  commitSha: string
): Promise<number | null> {
  try {
    const [row] = await db
      .select({ indexVersion: repoIndex.indexVersion })
      .from(repoIndex)
      .where(
        and(
          eq(repoIndex.owner, owner),
          eq(repoIndex.repo, repo),
          eq(repoIndex.commitSha, commitSha),
          eq(repoIndex.status, "ready")
        )
      )
      .limit(1);
    return row?.indexVersion ?? null;
  } catch {
    return null;
  }
}

export async function getOrBuildRepoIndex(
  owner: string,
  repo: string,
  commitSha: string,
  token?: string,
  onProgress?: (stage: string, detail?: string) => void
): Promise<RepoIndex> {
  if (!SHA_PATTERN.test(commitSha)) {
    throw new Error(`A resolved commit SHA is required, got ${JSON.stringify(commitSha)}`);
  }
  try {
    const canonical = await resolveCanonicalRepo(owner, repo, token);
    owner = canonical.owner;
    repo = canonical.repo;
  } catch {
    // Keep the supplied slug if GitHub is unavailable; the SHA still keys the index.
  }
  const cacheKey = `${owner}/${repo}@${commitSha}`;
  if (indexCache.has(cacheKey)) return indexCache.get(cacheKey)!;

  // ── 1. Check Neon Postgres shared cache ───────────────────────────────────
  try {
    const [row] = await db
      .select()
      .from(repoIndex)
      .where(and(eq(repoIndex.owner, owner), eq(repoIndex.repo, repo), eq(repoIndex.commitSha, commitSha)))
      .limit(1);

    if (row && row.status === "ready") {
      // Cache hit requires ready status AND index_version === INDEX_VERSION.
      // A ready row with an older version is rebuilt in the same repo slot.
      if (row.indexVersion === INDEX_VERSION) {
        db.update(repoIndex)
          .set({ lastUsedAt: new Date() })
          .where(and(eq(repoIndex.owner, owner), eq(repoIndex.repo, repo), eq(repoIndex.commitSha, commitSha)))
          .catch(() => {});

        const parsedFiles = (row.map as ParsedFileResult[]) || [];
        const fileMap = new Map<string, ParsedFileResult>();
        for (const pf of parsedFiles) fileMap.set(pf.path, pf);

        const restored: RepoIndex = {
          owner, repo, commitSha,
          mode: (row.mode as "full" | "light" | "facts_only") || "full",
          indexVersion: row.indexVersion,
          tree: row.tree as TreeFileEntry[],
          parsedFiles,
          metaFiles: (row.metaFiles as Record<string, string>) || {},
          languages: (row.languages as Record<string, number>) || {},
          loc: (row.loc as Record<string, number> | null) ?? null,
          totalLines: row.totalLines ?? 0,
          dirCount: row.dirCount,
          sourceBytes: row.sourceBytes,
          structure: (row.structure as RepoIndex["structure"]) || [],
          fileMap,
          workspacePackages: (row.workspacePackages as Record<string, string>) || {},
          stack: row.stack ?? null,
          entryPoints: row.entryPoints ?? null,
          graph: row.graph ?? null,
          stats: row.stats ?? null,
          cpuMs: row.cpuMs ?? 0,
          createdAt: row.createdAt ? new Date(row.createdAt).getTime() : Date.now(),
        };

        indexCache.set(cacheKey, restored);
        return restored;
      } else {
        console.info(`[indexer] ${owner}/${repo}@${commitSha}: cached index_version ${row.indexVersion} != ${INDEX_VERSION} — rebuilding`);
      }
    }

    // Waiter: if status is 'building', wait for it
    if (row && row.status === "building") {
      const result = await waitForIndex(owner, repo, commitSha, onProgress);
      if (result === "ready") {
        // Recurse to load the ready row
        return getOrBuildRepoIndex(owner, repo, commitSha, token, onProgress);
      }
      throw new Error("INDEX_FAILED: Concurrent indexing failed or timed out.");
    }
  } catch (dbErr) {
    const msg = (dbErr as Error).message;
    if (msg.startsWith("INDEX_FAILED")) throw dbErr;
    console.warn("repo_index DB cache read skipped:", msg);
  }

  // ── 2. Acquire index lock ─────────────────────────────────────────────────
  const lockKey = `lock:index:${owner}/${repo}@${commitSha}`;
  const lockAcquired = await acquireLock(lockKey);

  if (!lockAcquired) {
    // Another process holds the lock — wait for it
    const result = await waitForIndex(owner, repo, commitSha, onProgress);
    if (result === "ready") {
      return getOrBuildRepoIndex(owner, repo, commitSha, token, onProgress);
    }
    throw new Error("INDEX_FAILED: Concurrent indexing failed or timed out.");
  }

  const cpuStart: CpuUsageSnapshot = process.cpuUsage();

  try {
    // ── 3. Write 'building' row ───────────────────────────────────────────
    try {
      await db
        .insert(repoIndex)
        .values({
          owner, repo, commitSha,
          status: "building",
          mode: "full",
          fileCount: 0,
          dirCount: 0,
          sourceBytes: 0,
          languages: {},
          tree: [],
          metaFiles: {},
          structure: [],
          cpuMs: 0,
          createdAt: new Date(),
          lastUsedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [repoIndex.owner, repoIndex.repo, repoIndex.commitSha],
          set: { status: "building", lastUsedAt: new Date() },
        });
    } catch (dbErr) {
      console.warn("repo_index building row insert skipped:", (dbErr as Error).message);
    }

    // ── 4. Check CPU breaker → light mode ────────────────────────────────
    const cpuFraction = await cpuBudgetFraction();
    let useLightMode = cpuFraction >= GLOBAL_BREAKERS.cpuLightModeThreshold;
    if (useLightMode) {
      onProgress?.("status", `CPU budget at ${Math.round(cpuFraction * 100)}% — using light mode`);
    }

    onProgress?.("fetching_tree", "Fetching recursive repository tree...");

    // ── 5. Fetch tree ─────────────────────────────────────────────────────
    let entries: TreeFileEntry[] = [];
    let useFactsOnly = false;
    try {
      const treeResult = await getRepoTree(owner, repo, commitSha, token);
      const decision = decideTreeMode(
        treeResult.entries.length,
        treeResult.truncated,
        INDEXING_LIMITS.maxTreePaths
      );
      if (decision.kind === "too_large") {
        throw new Error("REPO_TOO_LARGE: Repository tree exceeds maximum supported size");
      }
      entries = treeResult.entries;
      if (decision.kind === "facts_only") {
        useFactsOnly = true;
        useLightMode = true;
        onProgress?.(
          "status",
          "Tree truncated by GitHub — using facts-only mode"
        );
      } else if (decision.lightMode) {
        useLightMode = true;
        onProgress?.(
          "status",
          `Large tree (${entries.length.toLocaleString()} paths) — using light mode`
        );
      }
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.includes("REPO_TOO_LARGE")) throw err;
      if (msg.includes("rate limit") || msg.includes("403")) {
        throw new Error("GITHUB_RATE_LIMITED: GitHub API rate limit reached.");
      }
      throw err;
    }

    const languages = detectLanguagesFromTree(entries);
    const metaFiles: Record<string, string> = {};
    const parsedFiles: ParsedFileResult[] = [];
    const fileMap = new Map<string, ParsedFileResult>();
    const workspaceManifestInputs: WorkspacePackageInput[] = [];
    const loc: Record<string, number> = {};
    let totalLines = 0;
    let parsedCount = 0;

    let extractionPlan: ExtractionPlan | null = null;

    if (!useLightMode) {
      // ── 6. Full mode: compute extraction plan from tree first ──
      onProgress?.("planning", "Computing extraction plan from repository tree...");

      // Fetch root workspace declaration files if present in tree
      let rootPackageJson: string | null = null;
      let pnpmWorkspaceYaml: string | null = null;
      let lernaJson: string | null = null;

      const rootPkgEntry = entries.find((e) => e.path === "package.json");
      const pnpmEntry = entries.find((e) => e.path === "pnpm-workspace.yaml" || e.path === "pnpm-workspace.yml");
      const lernaEntry = entries.find((e) => e.path === "lerna.json");

      if (rootPkgEntry?.blobSha) {
        try {
          const { getFileBlobContent } = await import("../github/tree");
          rootPackageJson = await getFileBlobContent(owner, repo, rootPkgEntry.blobSha, token);
          if (rootPackageJson) metaFiles["package.json"] = rootPackageJson;
        } catch {
          // ignore blob fetch failure; fallback discovery will be used
        }
      }
      if (pnpmEntry?.blobSha) {
        try {
          const { getFileBlobContent } = await import("../github/tree");
          pnpmWorkspaceYaml = await getFileBlobContent(owner, repo, pnpmEntry.blobSha, token);
          if (pnpmWorkspaceYaml) metaFiles[pnpmEntry.path] = pnpmWorkspaceYaml;
        } catch {
          // ignore
        }
      }
      if (lernaEntry?.blobSha) {
        try {
          const { getFileBlobContent } = await import("../github/tree");
          lernaJson = await getFileBlobContent(owner, repo, lernaEntry.blobSha, token);
          if (lernaJson) metaFiles["lerna.json"] = lernaJson;
        } catch {
          // ignore
        }
      }

      extractionPlan = buildExtractionPlan(entries, {
        maxFilesIndexed: INDEXING_LIMITS.maxFilesIndexed,
        maxWorkspaceManifests: INDEXING_LIMITS.maxWorkspaceManifests,
        maxFileBytes: INDEXING_LIMITS.maxFileBytes,
        maxSourceBytes: INDEXING_LIMITS.maxSourceBytes,
        rootPackageJson,
        pnpmWorkspaceYaml,
        lernaJson,
      });

      onProgress?.(
        "downloading",
        `Plan ready: ${extractionPlan.parseSet.size} source files (${extractionPlan.stats.eligibleFiles} eligible), ${extractionPlan.workspaceManifestSet.size} manifests. Streaming archive...`
      );

      try {
        let metaTotalSize = Object.values(metaFiles).reduce((sum, c) => sum + c.length, 0);

        await streamRepoTarball(
          owner,
          repo,
          commitSha,
          token,
          async (file) => {
            // ── Meta files ────────────────────────────────────────────────────
            if (extractionPlan!.metaSet.has(file.path) && metaTotalSize < META_TOTAL_MAX && file.size <= META_FILE_MAX) {
              metaFiles[file.path] = file.content;
              metaTotalSize += file.size;
            }

            // ── Workspace package manifests ───────────────────────────────────
            if (extractionPlan!.workspaceManifestSet.has(file.path) && file.content.length <= META_FILE_MAX) {
              workspaceManifestInputs.push({ path: file.path, content: file.content });
            }

            // ── LOC counting for planned loc files ────────────────────────────
            if (extractionPlan!.locSet.has(file.path)) {
              const languageName = detectLanguageName(file.path);
              if (languageName) {
                const lines = countPhysicalLines(file.content);
                loc[languageName] = (loc[languageName] ?? 0) + lines;
                totalLines += lines;
              }
            }

            // ── Parse source files ────────────────────────────────────────────
            if (extractionPlan!.parseSet.has(file.path)) {
              try {
                const parsed = await parseSourceFile(file.path, file.content);
                parsedFiles.push(parsed);
                fileMap.set(file.path, parsed);
                parsedCount++;
                if (parsedCount % 50 === 0) {
                  onProgress?.("parsing", `Parsed ${parsedCount} source files...`);
                }
              } catch {
                // A file is only marked unparsed if it was skipped by the plan or exceeded a limit.
                const detected = detectLanguageName(file.path) || "unknown";
                const fallback: ParsedFileResult = {
                  path: file.path,
                  language: detected,
                  symbols: [],
                  imports: [],
                  lineCount: file.content.split("\n").length,
                  hasParseErrors: true,
                };
                parsedFiles.push(fallback);
                fileMap.set(file.path, fallback);
                parsedCount++;
              }
            }
          },
          extractionPlan.plannedPaths
        );
      } catch (err) {
        const msg = (err as Error).message;
        if (
          msg.includes("ARCHIVE_TOO_LARGE") ||
          msg.includes("content-length missing, cap hit")
        ) {
          // Restart in light mode
          useLightMode = true;
          console.warn(`Archive cap hit for ${owner}/${repo} — restarting in light mode`);
          onProgress?.("status", "Archive too large — switching to light mode");
        } else if (msg.includes("GITHUB_RATE_LIMITED") || msg.includes("rate limit")) {
          throw new Error("GITHUB_RATE_LIMITED: GitHub API rate limit reached.");
        } else {
          console.warn(`Archive streaming failed for ${owner}/${repo}: ${msg}`);
        }
      }

      if (!useLightMode) {
        onProgress?.("building", `Parsed ${parsedFiles.length} source files, found ${Object.keys(metaFiles).length} meta files.`);
      }
    }

    // ── 7. Light mode: fetch meta files via blob API ──────────────────────
    if (useLightMode) {
      onProgress?.("indexing", "Light mode: fetching meta files via tree...");
      // Fetch up to LIGHT_MODE_META_FILE_LIMIT meta files from tree
      let lightMetaCount = 0;
      let lightMetaTotalSize = 0;
      const { isMetaFile } = await import("./meta-files");

      for (const entry of entries) {
        if (lightMetaCount >= LIGHT_MODE_META_FILE_LIMIT) break;
        if (!isMetaFile(entry.path)) continue;
        if (entry.size > META_FILE_MAX) continue;

        try {
          const { getFileBlobContent } = await import("../github/tree");
          if (entry.blobSha) {
            const content = await getFileBlobContent(owner, repo, entry.blobSha, token);
            if (content && lightMetaTotalSize + content.length <= META_TOTAL_MAX) {
              metaFiles[entry.path] = content;
              lightMetaTotalSize += content.length;
              lightMetaCount++;
            }
          }
        } catch {
          // skip unloadable meta files
        }
      }
    }

    // ── 8. Resolve README symlinks to their in-repo targets ───────────────
    const readmeResolution = await resolveReadmeSymlinks({
      owner,
      repo,
      token,
      entries,
      metaFiles,
    });
    if (readmeResolution.resolved.length > 0) {
      onProgress?.(
        "indexing",
        `Resolved README symlink${readmeResolution.resolved.length === 1 ? "" : "s"}: ${readmeResolution.resolved.join(", ")}`
      );
    }

    // ── 9. Post-archive computations ──────────────────────────────────────
    const collectedWorkspace = collectWorkspacePackages(workspaceManifestInputs);
    const workspacePackages = collectedWorkspace.packages;
    const allDepNames = Object.values(collectedWorkspace.manifests).flatMap((m) => m.dependencyNames);

    // Directory structure
    const dirSet = new Set<string>();
    const dirFileCounts: Record<string, number> = {};
    const topLevelLanguages = new Map<string, Record<string, number>>();

    for (const entry of entries) {
      const parts = entry.path.split("/");
      for (let i = 1; i < parts.length; i++) {
        dirSet.add(parts.slice(0, i).join("/"));
      }
      if (parts.length > 1) {
        const topDir = parts[0]!;
        dirFileCounts[topDir] = (dirFileCounts[topDir] || 0) + 1;
        const languageName = detectLanguageName(entry.path);
        if (languageName) {
          const bytes = entry.size || 0;
          const byLang = topLevelLanguages.get(topDir) ?? {};
          byLang[languageName] = (byLang[languageName] ?? 0) + bytes;
          topLevelLanguages.set(topDir, byLang);
        }
      }
    }

    const rootFiles = entries.filter((entry) => !entry.path.includes("/"));
    if (rootFiles.length > 0) {
      dirFileCounts["(root)"] = rootFiles.length;
      const rootLanguages: Record<string, number> = {};
      for (const entry of rootFiles) {
        const languageName = detectLanguageName(entry.path);
        if (languageName) rootLanguages[languageName] = (rootLanguages[languageName] ?? 0) + entry.size;
      }
      topLevelLanguages.set("(root)", rootLanguages);
    }

    const structure = Object.entries(dirFileCounts).map(([directory, fileCount]) => {
      if (directory === "(root)") {
        const languageBytes = topLevelLanguages.get(directory) ?? {};
        const dominantLanguage = Object.entries(languageBytes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
        return { directory, fileCount, moduleCount: 0, dominantLanguage };
      }
      const immediateSubdirs = new Set<string>();
      for (const entry of entries) {
        const parts = entry.path.split("/");
        if (parts[0] === directory && parts.length > 2) immediateSubdirs.add(parts[1]!);
      }
      // Module = immediate subdirectory containing ≥ 1 source file
      const moduleCount = [...immediateSubdirs].filter((sub) =>
        entries.some((e) => {
          const ep = e.path.split("/");
          return ep[0] === directory && ep[1] === sub && getLanguageForPath(e.path);
        })
      ).length;
      const languageBytes = topLevelLanguages.get(directory) ?? {};
      const dominantLanguage = Object.entries(languageBytes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      return { directory, fileCount, moduleCount, dominantLanguage };
    }).sort((a, b) => b.fileCount - a.fileCount || a.directory.localeCompare(b.directory));

    // ── 10. Deterministic analysis ───────────────────────────────
    let stack: unknown = null;
    let entryPoints: unknown = null;
    let graph: unknown = null;
    let stats: unknown = null;

    if (!useLightMode) {
      // Stack detection
      const stackChips = detectStack(metaFiles, allDepNames);
      stack = stackChips;

      // Import resolution
      const pathSet = new Set(entries.map((e) => e.path));
      const resolverCtx = buildResolverContext(pathSet, workspacePackages, metaFiles);
      const resolved: ResolvedImports = resolveAllImports(parsedFiles, resolverCtx);

      // In-degree map
      const inDegreeMap = buildInDegreeMap(resolved.edges);

      // Entry points
      const epList = detectEntryPoints(metaFiles, entries);
      const startReading = buildStartReadingList(metaFiles, entries, epList, inDegreeMap);
      entryPoints = { entries: epList, startReading };

      // How-to-run (attached to entryPoints payload for convenience)
      const howToRun = buildHowToRun(metaFiles, entries);
      entryPoints = { ...entryPoints as object, howToRun };

      // Graph
      const builtGraph = buildGraph(
        entries,
        parsedFiles,
        resolved.edges,
        resolved.unresolvedCount,
        workspacePackages,
        (msg) => console.info(`[graph] ${owner}/${repo}: ${msg}`),
        {
          unresolvedPrefixes: resolved.unresolvedPrefixes,
          pythonRelativeStats: resolved.pythonRelativeStats,
          totalResolvedEdges: resolved.edges.length,
        }
      );
      graph = builtGraph;

      // Stats
      const filesWithParseErrors = parsedFiles.filter((f) => f.hasParseErrors).length;
      const indexStats = computeStats(entries, parsedFiles, resolved, {
        parsedFiles: parsedFiles.length,
        eligibleFiles: extractionPlan?.stats.eligibleFiles ?? parsedFiles.length,
        parseTruncated: extractionPlan?.stats.parseTruncated ?? false,
        filesWithParseErrors,
        skipReasons: extractionPlan?.stats.skipReasons,
      });
      stats = indexStats;
    } else {
      // Light mode: stack from meta files only, no map/graph/loc
      const stackChips = detectStack(metaFiles, allDepNames);
      stack = stackChips;

      const epList = detectEntryPoints(metaFiles, entries);
      const howToRun = buildHowToRun(metaFiles, entries);
      entryPoints = { entries: epList, startReading: [], howToRun };
    }

    // ── 11. CPU delta ─────────────────────────────────────────────────────
    const cpuEnd: CpuUsageSnapshot = process.cpuUsage();
    const cpuMs = cpuDeltaMs(cpuStart, cpuEnd);
    await incrementCpuCounter(cpuMs);

    const sourceBytes = entries.reduce((acc, e) => acc + (e.size || 0), 0);

    const index: RepoIndex = {
      owner, repo, commitSha,
      mode: useFactsOnly ? "facts_only" : useLightMode ? "light" : "full",
      indexVersion: INDEX_VERSION,
      tree: entries,
      parsedFiles,
      metaFiles,
      languages,
      loc: useLightMode ? null : loc,
      totalLines,
      dirCount: dirSet.size,
      sourceBytes,
      structure,
      fileMap,
      workspacePackages,
      stack,
      entryPoints,
      graph,
      stats,
      cpuMs,
      createdAt: Date.now(),
    };

    indexCache.set(cacheKey, index);

    // ── 12. Persist to Postgres ───────────────────────────────────────────
    onProgress?.("saving", "Saving index...");
    try {
      await db
        .insert(repoIndex)
        .values({
          owner, repo, commitSha,
          status: "ready",
          mode: index.mode,
          error: null,
          fileCount: entries.length,
          dirCount: index.dirCount,
          sourceBytes,
          totalLines,
          languages,
          tree: entries,
          map: useLightMode ? null : parsedFiles,
          metaFiles,
          workspacePackages,
          structure,
          stack,
          entryPoints,
          graph,
          stats,
          loc: useLightMode ? null : loc,
          cpuMs,
          indexVersion: INDEX_VERSION,
          createdAt: new Date(),
          lastUsedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [repoIndex.owner, repoIndex.repo, repoIndex.commitSha],
          set: {
            status: "ready",
            mode: index.mode,
            error: null,
            lastUsedAt: new Date(),
            tree: entries,
            map: useLightMode ? null : parsedFiles,
            metaFiles,
            workspacePackages,
            structure,
            stack,
            entryPoints,
            graph,
            stats,
            languages,
            fileCount: entries.length,
            dirCount: index.dirCount,
            sourceBytes,
            totalLines,
            loc: useLightMode ? null : loc,
            cpuMs,
            indexVersion: INDEX_VERSION,
          },
        });
    } catch (dbErr) {
      console.warn("repo_index DB insert skipped:", (dbErr as Error).message);
    }

    onProgress?.("ready", "Index ready.");
    return index;
  } catch (err) {
    // On failure: persist 'failed' row with safe error, release lock
    const safeMsg = sanitizeError((err as Error).message);
    await persistFailed(owner, repo, commitSha, safeMsg);

    // Re-throw so callers can refund quota slots etc.
    throw err;
  } finally {
    await releaseLock(lockKey);
  }
}

/** Strip potentially sensitive detail from error messages. */
function sanitizeError(msg: string): string {
  // Allow known error codes; truncate unknown ones
  const SAFE_CODES = [
    "REPO_TOO_LARGE", "GITHUB_RATE_LIMITED", "ARCHIVE_FAILED",
    "ARCHIVE_TOO_LARGE", "GITHUB_BUSY", "INTERNAL",
  ];
  for (const code of SAFE_CODES) {
    if (msg.startsWith(code)) return msg.slice(0, 200);
  }
  return "INTERNAL: Indexing failed. Please try again.";
}
