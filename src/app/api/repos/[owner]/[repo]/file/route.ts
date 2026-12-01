import { NextRequest, NextResponse } from "next/server";
import { getRepo, resolveCommitSha } from "@/core/github/repo";
import { getBlobContent } from "@/core/github/tree";
import { getOrBuildRepoIndex } from "@/core/indexer/index-repo";
import { resolveActor } from "@/core/quota/actor";
import { checkBurstLimit } from "@/core/quota/burst";
import { reserveCacheBytes } from "@/core/quota/quota";
import { ANTI_ABUSE } from "@/core/config/limits";
import { db } from "@/core/db/client";
import { fileBlobCache } from "@/core/db/schema";
import { eq } from "drizzle-orm";
import { getGitHubByokToken } from "@/core/github/byok";
import { GitHubBusyError, GITHUB_OPERATION_ESTIMATES, reserveGitHubOperation } from "@/core/github/budget";
import { detectLanguageName } from "@/core/indexer/languages";
import { env } from "@/core/config/env";
import { isBinaryFilePath, looksBinaryContent } from "@/lib/display-safety";
import { highlightToLines } from "@/lib/highlight";
import { githubPermalink } from "@/lib/citation-tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maxFileBytes = env.MAX_FILE_KB * 1024;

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
  const token = getGitHubByokToken(req.headers);

  const burst = await checkBurstLimit(actor.id, "file", ANTI_ABUSE.fileTreeBurstPerMinute);
  if (!burst.allowed) {
    const response = NextResponse.json(
      {
        error: {
          code: "BURST_LIMIT_EXCEEDED",
          message: "Too many file requests. Wait a few seconds and try again.",
          retryAfterSec: burst.resetSec,
        },
      },
      { status: 429, headers: { "Retry-After": String(burst.resetSec) } }
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  try {
    const budget = await reserveGitHubOperation(GITHUB_OPERATION_ESTIMATES.fileView, token);
    const meta = await getRepo(owner, repo, token);
    const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, token);
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);

    const treeEntry = index.tree.find((entry) => entry.path === filePath);
    const parsed = index.fileMap.get(filePath);
    const language = parsed?.language ?? detectLanguageName(filePath) ?? null;
    const permalink = githubPermalink(owner, repo, commitSha, filePath);
    const shared = {
      path: filePath,
      commitSha,
      defaultBranch: meta.defaultBranch,
      permalink,
      symbols: parsed?.symbols || [],
      language,
      binary: false,
      tooLarge: false,
    };

    if (isBinaryFilePath(filePath)) {
      return NextResponse.json({
        ...shared,
        content: null,
        lines: 0,
        size: treeEntry?.size ?? 0,
        binary: true,
        highlightedLines: null,
      });
    }

    if (treeEntry && treeEntry.size > maxFileBytes) {
      return NextResponse.json({
        ...shared,
        content: null,
        lines: 0,
        size: treeEntry.size,
        tooLarge: true,
        highlightedLines: null,
      });
    }

    // Meta files are already in memory and do not need a blob fetch.
    if (index.metaFiles[filePath] !== undefined) {
      const content = index.metaFiles[filePath]!;
      const highlightedLines = await highlightToLines(content, language);
      const res = NextResponse.json({
        ...shared,
        content,
        lines: content.split("\n").length,
        size: Buffer.byteLength(content, "utf-8"),
        highlightedLines,
      });
      if (actor.cookieToSet) res.headers.set("Set-Cookie", actor.cookieToSet);
      return res;
    }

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
        const reservation = await reserveCacheBytes(actor.id, treeEntry.size);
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

    if (looksBinaryContent(content)) {
      return NextResponse.json({
        ...shared,
        content: null,
        lines: 0,
        size: treeEntry.size,
        binary: true,
        highlightedLines: null,
      });
    }

    const highlightedLines = await highlightToLines(content, language);

    const res = NextResponse.json({
      ...shared,
      content,
      lines: content.split("\n").length,
      size: treeEntry.size,
      highlightedLines,
    });

    if (actor.cookieToSet) {
      res.headers.set("Set-Cookie", actor.cookieToSet);
    }
    await budget.refundUnused(GITHUB_OPERATION_ESTIMATES.fileView);
    return res;
  } catch (err: unknown) {
    if (err instanceof GitHubBusyError) {
      return NextResponse.json({ error: { code: err.code, message: err.message, resetAt: err.resetAt } }, { status: 503 });
    }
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
            message:
              "GitHub is busy right now — try again later or add your own token in Settings.",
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
