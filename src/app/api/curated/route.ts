import { NextResponse } from "next/server";
import { CURATED_REPOS } from "@/core/config/curated";
import { getLatestReadyIndexRef } from "@/core/indexer/index-repo";
import { INDEX_VERSION } from "@/core/indexer/version";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Readiness for the curated grid. This route only reads Postgres: it never
 * calls GitHub, so rendering the directory cannot consume the shared budget.
 * A repository is ready when its latest stored index was built with the
 * current indexer version.
 */
export async function GET() {
  const items = await Promise.all(
    CURATED_REPOS.map(async (entry) => {
      const latest = await getLatestReadyIndexRef(entry.owner, entry.repo);
      return {
        owner: entry.owner,
        repo: entry.repo,
        blurb: entry.blurb,
        language: entry.language,
        approxSizeLabel: entry.approxSizeLabel,
        ready: latest !== null && latest.indexVersion === INDEX_VERSION,
      };
    })
  );

  return NextResponse.json(
    { items },
    { headers: { "Cache-Control": "no-store" } }
  );
}
