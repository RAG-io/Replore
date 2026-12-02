import { NextRequest, NextResponse } from "next/server";
import { sameOriginError } from "@/core/http/origin";
import { getRepo, resolveCanonicalRepo, resolveCommitSha, type RepoMetadata } from "@/core/github/repo";
import { getOrBuildRepoIndex, getReadyIndexVersion } from "@/core/indexer/index-repo";
import { INDEX_VERSION } from "@/core/indexer/version";
import { isCuratedRepo } from "@/core/config/curated";
import { resolveActor } from "@/core/quota/actor";
import { reserveRepoQuota, refundRepo, getActorQuotaUsage } from "@/core/quota/quota";
import { getGitHubByokToken } from "@/core/github/byok";
import {
  GitHubBusyError,
  GITHUB_OPERATION_ESTIMATES,
  reserveGitHubOperation,
  type GitHubBudgetReservation,
} from "@/core/github/budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type OpenStage = "resolving" | "fetching_tree" | "downloading" | "parsing" | "saving";

interface OpenPreflight {
  budget: GitHubBudgetReservation;
  meta: RepoMetadata;
  commitSha: string;
}

function openEvent(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(event) + "\n");
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const crossOrigin = sameOriginError(req);
  if (crossOrigin) return crossOrigin;

  let { owner, repo } = await params;
  const actor = await resolveActor(req.cookies, req.headers);
  const token = getGitHubByokToken(req.headers);
  try {
    const canonical = await resolveCanonicalRepo(owner, repo, token ?? undefined);
    owner = canonical.owner;
    repo = canonical.repo;
  } catch {
    // Keep the requested slug when GitHub cannot be reached.
  }
  const repoSlug = `${owner}/${repo}`.toLowerCase();

  // Curated repositories resolve their head commit first so a ready index can
  // be detected before any repository quota is reserved.
  const curated = isCuratedRepo(owner, repo);
  let preflight: OpenPreflight | null = null;
  let preflightError: unknown = null;

  if (curated) {
    try {
      const budget = await reserveGitHubOperation(GITHUB_OPERATION_ESTIMATES.open, token);
      const meta = await getRepo(owner, repo, token);
      const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, token);
      preflight = { budget, meta, commitSha };
    } catch (error: unknown) {
      preflightError = error;
    }
  }

  const freeOpen =
    preflight !== null &&
    (await getReadyIndexVersion(owner, repo, preflight.commitSha)) === INDEX_VERSION;

  // 1. Quota reservation (idempotent for already opened repos)
  let reservation: { allowed: boolean; charged: boolean };
  if (freeOpen) {
    reservation = { allowed: true, charged: false };
  } else {
    try {
      const result = await reserveRepoQuota(actor.id, actor.ipHash, repoSlug);
      reservation = { allowed: result.allowed, charged: result.charged === true };
    } catch {
      const response = NextResponse.json(
        {
          error: {
            code: "QUOTA_BACKEND_DOWN",
            message: "The usage service is waking up. Your quota was not charged; please try again.",
          },
        },
        { status: 503 }
      );
      if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
      return response;
    }
  }

  if (!reservation.allowed) {
    const usage = await getActorQuotaUsage(actor.id);
    const response = NextResponse.json(
      {
        error: {
          code: "QUOTA_REPOS_EXHAUSTED",
          message: "You have reached your daily repository limit.",
          resetAt: usage.resetAt,
          limit: usage.repos.limit,
        },
      },
      { status: 429 }
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(openEvent(event));
        } catch {
          closed = true;
        }
      };

      try {
        send({ type: "status", stage: "resolving", detail: "Resolving repository..." });
        if (preflightError) throw preflightError;

        let budget: GitHubBudgetReservation;
        let meta: RepoMetadata;
        let commitSha: string;
        if (preflight) {
          ({ budget, meta, commitSha } = preflight);
        } else {
          budget = await reserveGitHubOperation(GITHUB_OPERATION_ESTIMATES.open, token);
          meta = await getRepo(owner, repo, token);
          commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, token);
        }

        const index = await getOrBuildRepoIndex(owner, repo, commitSha, token, (progressStage, detail) => {
          if (progressStage === "ready") return;
          const stage: OpenStage =
            progressStage === "fetching_tree"
              ? "fetching_tree"
              : progressStage === "downloading"
                ? "downloading"
                : progressStage === "parsing" || progressStage === "building" || progressStage === "indexing"
                  ? "parsing"
                  : progressStage === "saving"
                    ? "saving"
                    : "resolving";
          send({ type: "status", stage, detail: detail ?? progressStage });
        });
        await budget.refundUnused(GITHUB_OPERATION_ESTIMATES.open);

        const usage = await getActorQuotaUsage(actor.id);
        send({
          type: "ready",
          status: "ready",
          owner,
          repo,
          commitSha,
          defaultBranch: meta.defaultBranch,
          mode: index.mode,
          fileCount: index.tree.length,
          languages: index.languages,
          structure: index.structure,
          quota: usage,
        });
      } catch (err: unknown) {
        if (reservation.charged) {
          await refundRepo(actor.id, actor.ipHash, repoSlug).catch(() => {});
        }

        if (err instanceof GitHubBusyError) {
          send({ type: "error", error: { code: err.code, message: err.message, resetAt: err.resetAt } });
        } else {
          const message = (err as Error).message || "Failed to open repository";
          const code = message.includes("REPO_NOT_FOUND")
            ? "REPO_NOT_FOUND"
            : message.includes("REPO_PRIVATE_UNSUPPORTED")
              ? "REPO_PRIVATE_UNSUPPORTED"
              : message.includes("REPO_TOO_LARGE")
                ? "REPO_TOO_LARGE"
                : message.includes("GITHUB_RATE_LIMITED") || message.includes("rate limit")
                  ? "GITHUB_RATE_LIMITED"
                  : "INDEX_FAILED";
          send({ type: "error", error: { code, message } });
        }
      } finally {
        if (!closed) {
          try {
            controller.close();
          } catch {
            // controller already closed by the consumer
          }
        }
      }
    },
  });

  const response = new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
  if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
  return response;
}
