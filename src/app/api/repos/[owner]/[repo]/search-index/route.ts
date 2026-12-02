import { NextRequest, NextResponse } from "next/server";
import {
  getLatestReadyIndexRef,
  getOrBuildRepoIndex,
  getReadyIndexVersion,
} from "@/core/indexer/index-repo";
import { detectLanguageName } from "@/core/indexer/languages";
import { getGitHubByokToken } from "@/core/github/byok";
import { resolveActor } from "@/core/quota/actor";
import { checkBurstLimit } from "@/core/quota/burst";
import { ANTI_ABUSE } from "@/core/config/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SYMBOLS = 20_000;
const SHA_PATTERN = /^[a-f0-9]{7,40}$/i;

interface SearchFile {
  path: string;
  size: number;
  lang: string | null;
}

interface SearchSymbol {
  name: string;
  kind: string;
  fileIndex: number;
  start: number;
  end: number;
  exported: boolean;
}

/**
 * Compact file and symbol index used by the command palette. The client builds
 * its own fuzzy index from this payload.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const actor = await resolveActor(req.cookies, req.headers);

  const burst = await checkBurstLimit(
    actor.id,
    "search-index",
    ANTI_ABUSE.fileTreeBurstPerMinute
  );
  if (!burst.allowed) {
    const response = NextResponse.json(
      {
        error: {
          code: "BURST_LIMIT_EXCEEDED",
          message: "Too many search index requests. Wait a few seconds and try again.",
          retryAfterSec: burst.resetSec,
        },
      },
      { status: 429, headers: { "Retry-After": String(burst.resetSec) } }
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  const requestedSha = req.nextUrl.searchParams.get("sha")?.trim() ?? "";

  if (requestedSha && !SHA_PATTERN.test(requestedSha)) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "Invalid commit SHA." } },
      { status: 400 }
    );
  }

  try {
    const sha = requestedSha || (await getLatestReadyIndexRef(owner, repo))?.commitSha;
    if (!sha) {
      return NextResponse.json(
        {
          error: {
            code: "INDEX_REQUIRED",
            message: "This repository has not been prepared yet.",
          },
        },
        { status: 409 }
      );
    }

    const knownVersion = await getReadyIndexVersion(owner, repo, sha);
    if (knownVersion === null) {
      return NextResponse.json(
        {
          error: {
            code: "INDEX_REQUIRED",
            message: "No prepared index exists for that commit.",
          },
        },
        { status: 409 }
      );
    }

    const token = getGitHubByokToken(req.headers);
    const index = await getOrBuildRepoIndex(owner, repo, sha, token);

    const files: SearchFile[] = index.tree.map((entry) => {
      const parsed = index.fileMap.get(entry.path);
      return {
        path: entry.path,
        size: entry.size,
        lang: parsed?.language ?? detectLanguageName(entry.path) ?? null,
      };
    });
    const fileIndex = new Map(files.map((file, position) => [file.path, position]));

    const exportedSymbols: SearchSymbol[] = [];
    const otherSymbols: SearchSymbol[] = [];

    if (index.mode === "full") {
      for (const parsed of index.parsedFiles) {
        const position = fileIndex.get(parsed.path);
        if (position === undefined) continue;
        for (const symbol of parsed.symbols) {
          const item: SearchSymbol = {
            name: symbol.name,
            kind: symbol.kind,
            fileIndex: position,
            start: symbol.startLine,
            end: symbol.endLine,
            exported: Boolean(symbol.exported),
          };
          (item.exported ? exportedSymbols : otherSymbols).push(item);
        }
      }
    }

    const allSymbols = [...exportedSymbols, ...otherSymbols].slice(0, MAX_SYMBOLS);
    const truncated = exportedSymbols.length + otherSymbols.length > MAX_SYMBOLS;

    const res = NextResponse.json({
      owner,
      repo,
      sha,
      mode: index.mode,
      fileCount: files.length,
      symbolCount: allSymbols.length,
      truncated,
      files,
      symbols: allSymbols,
    });

    // The payload is immutable for a commit; unversioned lookups must revalidate.
    res.headers.set(
      "Cache-Control",
      requestedSha ? "public, max-age=3600, immutable" : "no-store"
    );
    res.headers.set("X-Replore-Commit", sha);
    return res;
  } catch (err: unknown) {
    const message = (err as Error).message || "The search index could not be loaded.";
    if (message.includes("REPO_TOO_LARGE")) {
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
      { error: { code: "INDEX_FAILED", message } },
      { status: 500 }
    );
  }
}
