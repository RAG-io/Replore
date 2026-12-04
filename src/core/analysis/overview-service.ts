import { getRepo, getRepoLanguages, type RepoMetadata } from "@/core/github/repo";
import {
  getLatestReadyIndexRef,
  getOrBuildRepoIndex,
  getReadyIndexVersion,
  INDEX_VERSION,
} from "@/core/indexer/index-repo";
import { buildOverviewData, type OverviewData } from "@/core/analysis/overview";
import { readOverviewAiCache } from "@/core/analysis/overview-ai";
import { GITHUB_OPERATION_ESTIMATES, reserveGitHubOperation } from "@/core/github/budget";

interface MetadataEntry {
  meta: RepoMetadata | null;
  languages: Record<string, number> | null;
  cachedAt: number;
}

const META_TTL_MS = 5 * 60 * 1000;
const metadataCache = new Map<string, MetadataEntry>();

/**
 * Repository metadata is fetched from GitHub at most once per process per five
 * minutes. The overview still renders from the persisted index when GitHub is
 * unavailable or the shared budget is exhausted.
 */
export async function loadOverviewMetadata(
  owner: string,
  repo: string,
  token?: string
): Promise<{ meta: RepoMetadata | null; languages: Record<string, number> | null }> {
  const key = `${owner}/${repo}`.toLowerCase();
  const cached = metadataCache.get(key);
  if (cached && Date.now() - cached.cachedAt < META_TTL_MS) {
    return { meta: cached.meta, languages: cached.languages };
  }

  let meta: RepoMetadata | null = null;
  let languages: Record<string, number> | null = null;
  try {
    const budget = await reserveGitHubOperation(GITHUB_OPERATION_ESTIMATES.analysis, token);
    [meta, languages] = await Promise.all([
      getRepo(owner, repo, token),
      getRepoLanguages(owner, repo, token).catch(() => null),
    ]);
    await budget.refundUnused(GITHUB_OPERATION_ESTIMATES.analysis);
  } catch {
    meta = null;
    languages = null;
  }

  metadataCache.set(key, { meta, languages, cachedAt: Date.now() });
  return { meta, languages };
}

export type OverviewLookupErrorCode = "INDEX_REQUIRED" | "REPO_TOO_LARGE" | "INDEX_FAILED";

export type OverviewLookupResult =
  | { ok: true; data: OverviewData }
  | { ok: false; code: OverviewLookupErrorCode; message: string };

/**
 * Shared read path for the overview API route and the server-rendered repo
 * page. It only reads an index that is already ready; it never builds one, so
 * crawler traffic cannot spend repository quota or trigger indexing.
 */
export async function loadOverview({
  owner,
  repo,
  commitSha,
  token,
}: {
  owner: string;
  repo: string;
  commitSha?: string | null;
  token?: string;
}): Promise<OverviewLookupResult> {
  let resolvedSha = commitSha ?? null;
  if (!resolvedSha) {
    const latest = await getLatestReadyIndexRef(owner, repo);
    resolvedSha = latest?.commitSha ?? null;
  }

  if (!resolvedSha) {
    return {
      ok: false,
      code: "INDEX_REQUIRED",
      message: "This repository has not been prepared yet. Open it once to build its index.",
    };
  }

  const version = await getReadyIndexVersion(owner, repo, resolvedSha);
  if (version === null || version !== INDEX_VERSION) {
    return {
      ok: false,
      code: "INDEX_REQUIRED",
      message: "This repository needs to be opened again before its overview is available.",
    };
  }

  try {
    const index = await getOrBuildRepoIndex(owner, repo, resolvedSha, token);
    if (index.commitSha !== resolvedSha) {
      return {
        ok: false,
        code: "INDEX_REQUIRED",
        message: "The requested index version is not available.",
      };
    }

    const [{ meta, languages }, ai] = await Promise.all([
      loadOverviewMetadata(owner, repo, token),
      readOverviewAiCache(owner, repo, resolvedSha),
    ]);

    return {
      ok: true,
      data: buildOverviewData({ index, meta, githubLanguages: languages, ai }),
    };
  } catch (err: unknown) {
    if (((err as Error).message ?? "").includes("REPO_TOO_LARGE")) {
      return {
        ok: false,
        code: "REPO_TOO_LARGE",
        message:
          "This repository is too large to analyze on the free tier. Try a smaller repository.",
      };
    }
    return {
      ok: false,
      code: "INDEX_FAILED",
      message: "We could not load this repository's overview. Please try again.",
    };
  }
}

/**
 * Best-effort overview for server rendering. Returns null instead of throwing
 * so a database or GitHub hiccup never breaks the page; the client shell then
 * loads the data as before.
 */
export async function loadOverviewForPage(
  owner: string,
  repo: string
): Promise<OverviewData | null> {
  try {
    const result = await loadOverview({ owner, repo });
    return result.ok ? result.data : null;
  } catch {
    return null;
  }
}
