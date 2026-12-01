import { NextRequest, NextResponse } from "next/server";
import { getRepoLanguages, type RepoMetadata, getRepo } from "@/core/github/repo";
import {
  getLatestReadyIndexRef,
  getOrBuildRepoIndex,
  getReadyIndexVersion,
  INDEX_VERSION,
} from "@/core/indexer/index-repo";
import type { OverviewData } from "@/core/analysis/overview";
import { buildOverviewData } from "@/core/analysis/overview";
import { readOverviewAiCache } from "@/core/analysis/overview-ai";
import { GITHUB_OPERATION_ESTIMATES, reserveGitHubOperation } from "@/core/github/budget";
import { getGitHubByokToken } from "@/core/github/byok";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface MetadataEntry {
  meta: RepoMetadata | null;
  languages: Record<string, number> | null;
  cachedAt: number;
}

const META_TTL_MS = 5 * 60 * 1000;
const metadataCache = new Map<string, MetadataEntry>();

async function loadMetadata(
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
    // Overview still renders from the persisted index when GitHub is unavailable.
    meta = null;
    languages = null;
  }

  metadataCache.set(key, { meta, languages, cachedAt: Date.now() });
  return { meta, languages };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const token = getGitHubByokToken(request.headers);
  const requestedSha = request.nextUrl.searchParams.get("sha");

  let commitSha = requestedSha;
  if (!commitSha) {
    const latest = await getLatestReadyIndexRef(owner, repo);
    commitSha = latest?.commitSha ?? null;
  }

  if (!commitSha) {
    return NextResponse.json(
      {
        error: {
          code: "INDEX_REQUIRED",
          message: "This repository has not been prepared yet. Open it once to build its index.",
        },
      },
      { status: 409 }
    );
  }

  const version = await getReadyIndexVersion(owner, repo, commitSha);
  if (version === null || version !== INDEX_VERSION) {
    return NextResponse.json(
      {
        error: {
          code: "INDEX_REQUIRED",
          message: "This repository needs to be opened again before its overview is available.",
        },
      },
      { status: 409 }
    );
  }

  try {
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);
    if (index.commitSha !== commitSha) {
      return NextResponse.json(
        { error: { code: "INDEX_REQUIRED", message: "The requested index version is not available." } },
        { status: 409 }
      );
    }

    const [{ meta, languages }, ai] = await Promise.all([
      loadMetadata(owner, repo, token),
      readOverviewAiCache(owner, repo, commitSha),
    ]);

    const data: OverviewData = buildOverviewData({
      index,
      meta,
      githubLanguages: languages,
      ai,
    });

    return NextResponse.json(data, {
      headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" },
    });
  } catch (err: unknown) {
    if (((err as Error).message ?? "").includes("REPO_TOO_LARGE")) {
      return NextResponse.json(
        {
          error: {
            code: "REPO_TOO_LARGE",
            message: "This repository is too large to analyze on the free tier. Try a smaller repository.",
          },
        },
        { status: 422 }
      );
    }
    return NextResponse.json(
      {
        error: {
          code: "INDEX_FAILED",
          message: "We could not load this repository's overview. Please try again.",
        },
      },
      { status: 500 }
    );
  }
}
