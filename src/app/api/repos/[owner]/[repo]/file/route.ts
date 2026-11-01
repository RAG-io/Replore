import { NextRequest, NextResponse } from "next/server";
import { getRepo, resolveCommitSha } from "@/core/github/repo";
import { getBlobContent } from "@/core/github/tree";
import { getOrBuildRepoIndex } from "@/core/indexer/index-repo";
import { resolveActor } from "@/core/quota/actor";
import { reserveCacheBytes } from "@/core/quota/quota";
import { db } from "@/core/db/client";
import { fileBlobCache } from "@/core/db/schema";
import { eq } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const filePath = req.nextUrl.searchParams.get("path");

  if (!filePath) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "Missing file path query parameter" } },
      { status: 400 }
    );
  }

  const actor = await resolveActor(req.cookies, req.headers);
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;

  try {
    const meta = await getRepo(owner, repo, token);
    const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, token);
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);

    // 1. Check if in metaFiles first (README.md, package.json, etc.)
    if (index.metaFiles[filePath]) {
      const content = index.metaFiles[filePath];
      const res = NextResponse.json({
        path: filePath,
        content,
        lines: content.split("\n").length,
        size: Buffer.byteLength(content, "utf-8"),
        symbols: index.fileMap.get(filePath)?.symbols || [],
      });
      if (actor.cookieToSet) res.headers.set("Set-Cookie", actor.cookieToSet);
      return res;
    }

    // 2. Look up blobSha from index.tree
    const treeEntry = index.tree.find((entry) => entry.path === filePath);
    if (!treeEntry) {
      return NextResponse.json(
        { error: { code: "FILE_NOT_FOUND", message: `File ${filePath} not found in repository tree` } },
        { status: 404 }
      );
    }

    let content: string | null = null;

    // 3. Check Neon Postgres file_blob_cache
    try {
      const [cached] = await db
        .select()
        .from(fileBlobCache)
        .where(eq(fileBlobCache.blobSha, treeEntry.blobSha))
        .limit(1);

      if (cached) {
        content = cached.content;
        db.update(fileBlobCache)
          .set({ lastUsedAt: new Date() })
          .where(eq(fileBlobCache.blobSha, treeEntry.blobSha))
          .catch(() => {});
      }
    } catch (cacheErr) {
      console.warn("file_blob_cache read failed:", (cacheErr as Error).message);
    }

    // 4. Fetch from GitHub if not in cache
    if (content === null) {
      content = await getBlobContent(owner, repo, treeEntry.blobSha, token);

      // Check cache budget (soft limit: serve anyway, only persist if under daily budget)
      try {
        const reservation = await reserveCacheBytes(actor.id, actor.kind === "anon", treeEntry.size);
        if (reservation.allowed) {
          await db
            .insert(fileBlobCache)
            .values({
              blobSha: treeEntry.blobSha,
              size: treeEntry.size,
              content,
              createdAt: new Date(),
              lastUsedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [fileBlobCache.blobSha],
              set: { lastUsedAt: new Date() },
            });
        }
      } catch (cacheWriteErr) {
        console.warn("file_blob_cache write skipped:", (cacheWriteErr as Error).message);
      }
    }

    const parsed = index.fileMap.get(filePath);

    const res = NextResponse.json({
      path: filePath,
      content,
      lines: content.split("\n").length,
      size: treeEntry.size,
      symbols: parsed?.symbols || [],
      language: parsed?.language,
    });

    if (actor.cookieToSet) {
      res.headers.set("Set-Cookie", actor.cookieToSet);
    }
    return res;
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    const status = (err as { status?: number }).status;
    const isRateLimit =
      status === 403 ||
      status === 429 ||
      msg.includes("rate limit") ||
      msg.includes("GITHUB_RATE_LIMITED");

    if (isRateLimit) {
      return NextResponse.json(
        {
          error: {
            code: "GITHUB_RATE_LIMITED",
            message: "GitHub API rate limit reached. Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr.",
          },
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      { error: { code: "FILE_LOAD_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
