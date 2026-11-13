import { TreeFileEntry } from "../github/tree";
import { shouldIgnorePath, isTestPath, isFixtureOrGenerated } from "./filters";
import { isMetaFile } from "./meta-files";
import { getLanguageForPath, detectLanguageName } from "./languages";
import {
  parseDeclaredWorkspacePatterns,
  planWorkspaceManifestPaths,
  directoryFor,
} from "./workspace-packages";
import { env } from "../config/env";

export interface ExtractionPlan {
  metaSet: Set<string>;
  workspaceManifestSet: Set<string>;
  packageRoots: Set<string>;
  locSet: Set<string>;
  parseSet: Set<string>;
  plannedPaths: Set<string>;
  stats: {
    eligibleFiles: number;
    parsedFiles: number;
    parseTruncated: boolean;
    filesWithParseErrors?: number;
    skipReasons?: Record<string, number>;
  };
}

export interface ExtractionPlanOptions {
  maxFilesIndexed?: number;
  maxWorkspaceManifests?: number;
  maxFileBytes?: number;
  maxSourceBytes?: number;
  rootPackageJson?: string | null;
  pnpmWorkspaceYaml?: string | null;
  lernaJson?: string | null;
}

/**
 * Assigns ranking priority score to source files.
 * Higher score = prioritized earlier in parse set.
 * Spec 8.1 step 8: files under workspace package roots or src/ / lib/ first,
 * then shallower, then smaller.
 */
function sourcePriority(path: string, packageRoots: Set<string>): number {
  if (packageRoots.size > 0) {
    for (const root of packageRoots) {
      if (root && (path.startsWith(root + "/") || path === root)) {
        return 2;
      }
    }
  }
  if (
    path.startsWith("src/") ||
    path.startsWith("lib/") ||
    path.includes("/src/") ||
    path.includes("/lib/")
  ) {
    return 1;
  }
  return 0;
}

/**
 * Computes exact plan-first extraction sets from repo tree before streaming tarball.
 * Spec 8.1 step 8:
 *   - meta set (allowlist, <= 64 KB)
 *   - workspace manifest set (declared workspaces or fallback depth <= 3)
 *   - LOC set (all eligible text files including tests)
 *   - parse set (eligible source files excluding tests, fixtures, generated; ranked)
 * No limit depends on archive order.
 */
export function buildExtractionPlan(
  entries: TreeFileEntry[],
  options: ExtractionPlanOptions = {}
): ExtractionPlan {
  const maxFilesIndexed = options.maxFilesIndexed ?? env.MAX_FILES_INDEXED;
  const maxWorkspaceManifests = options.maxWorkspaceManifests ?? env.MAX_WORKSPACE_MANIFESTS;
  const maxFileBytes = options.maxFileBytes ?? env.MAX_FILE_KB * 1024;
  const maxSourceBytes = options.maxSourceBytes ?? env.MAX_SOURCE_MB * 1024 * 1024;
  const META_FILE_MAX = 64 * 1024;

  const treePaths = entries.map((e) => e.path);

  // 1. Meta-files
  const metaSet = new Set<string>();
  for (const entry of entries) {
    if (isMetaFile(entry.path) && entry.size <= META_FILE_MAX) {
      metaSet.add(entry.path);
    }
  }

  // 2. Workspace manifests from declared workspaces (or fallback)
  const declaredPatterns = parseDeclaredWorkspacePatterns(
    options.rootPackageJson,
    options.pnpmWorkspaceYaml,
    options.lernaJson
  );

  const { manifestPaths } = planWorkspaceManifestPaths(
    treePaths,
    declaredPatterns,
    maxWorkspaceManifests
  );

  const workspaceManifestSet = new Set<string>();
  const packageRoots = new Set<string>();

  for (const p of manifestPaths) {
    const entry = entries.find((e) => e.path === p);
    if (entry && entry.size <= META_FILE_MAX) {
      workspaceManifestSet.add(p);
      const dir = directoryFor(p);
      if (dir) packageRoots.add(dir);
    }
  }

  // 3. LOC set: all eligible text files with a detected language, excluding ignored/oversized/binary
  const locSet = new Set<string>();
  for (const entry of entries) {
    if (shouldIgnorePath(entry.path) || entry.size > maxFileBytes) continue;
    const lang = detectLanguageName(entry.path);
    if (lang) {
      locSet.add(entry.path);
    }
  }

  // 4. Parse set: eligible source files excluding tests, fixtures, generated, vendored
  let ignoredDirCount = 0;
  let sizeCapCount = 0;
  let unsupportedExtCount = 0;
  let testCount = 0;
  let fixtureCount = 0;

  const eligibleEntries: TreeFileEntry[] = [];
  for (const entry of entries) {
    if (shouldIgnorePath(entry.path)) {
      ignoredDirCount++;
      continue;
    }
    if (entry.size > maxFileBytes) {
      sizeCapCount++;
      continue;
    }
    if (!getLanguageForPath(entry.path)) {
      unsupportedExtCount++;
      continue;
    }
    if (isTestPath(entry.path)) {
      testCount++;
      continue;
    }
    if (isFixtureOrGenerated(entry.path)) {
      fixtureCount++;
      continue;
    }
    eligibleEntries.push(entry);
  }

  const eligibleFiles = eligibleEntries.length;

  // Rank: workspace package roots first, then src/ / lib/, then shallower, then smaller
  const ranked = [...eligibleEntries].sort((a, b) => {
    const scoreA = sourcePriority(a.path, packageRoots);
    const scoreB = sourcePriority(b.path, packageRoots);
    if (scoreA !== scoreB) return scoreB - scoreA;

    const depthA = a.path.split("/").length;
    const depthB = b.path.split("/").length;
    if (depthA !== depthB) return depthA - depthB;

    if (a.size !== b.size) return a.size - b.size;

    return a.path.localeCompare(b.path);
  });

  const selectedToParse: TreeFileEntry[] = [];
  let plannedSourceBytes = 0;

  for (const entry of ranked) {
    if (selectedToParse.length >= maxFilesIndexed) break;
    if (plannedSourceBytes + entry.size > maxSourceBytes && selectedToParse.length > 0) {
      continue;
    }
    selectedToParse.push(entry);
    plannedSourceBytes += entry.size;
  }

  const planCutCount = Math.max(0, eligibleFiles - selectedToParse.length);
  const skipReasons: Record<string, number> = {
    test: testCount,
    fixture_or_generated: fixtureCount,
    ignored_directory: ignoredDirCount,
    size_cap: sizeCapCount,
    unsupported_extension: unsupportedExtCount,
    plan_cut: planCutCount,
  };

  const parseTruncated = selectedToParse.length < eligibleFiles;
  const parseSet = new Set<string>(selectedToParse.map((e) => e.path));

  // 5. Total planned paths union
  const plannedPaths = new Set<string>([
    ...metaSet,
    ...workspaceManifestSet,
    ...locSet,
    ...parseSet,
  ]);

  return {
    metaSet,
    workspaceManifestSet,
    packageRoots,
    locSet,
    parseSet,
    plannedPaths,
    stats: {
      eligibleFiles,
      parsedFiles: parseSet.size,
      parseTruncated,
      skipReasons,
    },
  };
}
