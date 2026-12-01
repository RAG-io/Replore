import { NextRequest, NextResponse } from "next/server";
import { getRepo, resolveCommitSha } from "@/core/github/repo";
import { getOrBuildRepoIndex } from "@/core/indexer/index-repo";
import { getGitHubByokToken } from "@/core/github/byok";
import { resolveActor } from "@/core/quota/actor";
import { checkBurstLimit } from "@/core/quota/burst";
import { ANTI_ABUSE } from "@/core/config/limits";
import { GitHubBusyError, GITHUB_OPERATION_ESTIMATES, reserveGitHubOperation } from "@/core/github/budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface FileNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: FileNode[];
  size?: number;
}

function buildTreeFromEntries(entries: { path: string; size: number }[]): FileNode[] {
  const root: FileNode[] = [];

  for (const entry of entries) {
    const parts = entry.path.split("/");
    let currentLevel = root;
    let currentPath = "";

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const isFile = i === parts.length - 1;

      let existingNode = currentLevel.find((node) => node.name === part);

      if (!existingNode) {
        const newNode: FileNode = {
          name: part,
          path: currentPath,
          type: isFile ? "file" : "dir",
          ...(isFile ? { size: entry.size } : { children: [] }),
        };
        currentLevel.push(newNode);
        existingNode = newNode;
      }

      if (!isFile) {
        if (!existingNode.children) {
          existingNode.children = [];
        }
        currentLevel = existingNode.children;
      }
    }
  }

  // Sort dirs first, then files alphabetically
  function sortNodes(nodes: FileNode[]) {
    nodes.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === "dir" ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.children) {
        sortNodes(node.children);
      }
    }
  }

  sortNodes(root);
  return root;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const token = getGitHubByokToken(req.headers);
  const actor = await resolveActor(req.cookies, req.headers);

  const burst = await checkBurstLimit(actor.id, "tree", ANTI_ABUSE.fileTreeBurstPerMinute);
  if (!burst.allowed) {
    const response = NextResponse.json(
      {
        error: {
          code: "BURST_LIMIT_EXCEEDED",
          message: "Too many file tree requests. Wait a few seconds and try again.",
          retryAfterSec: burst.resetSec,
        },
      },
      { status: 429, headers: { "Retry-After": String(burst.resetSec) } }
    );
    if (actor.cookieToSet) response.headers.set("Set-Cookie", actor.cookieToSet);
    return response;
  }

  try {
    const budget = await reserveGitHubOperation(GITHUB_OPERATION_ESTIMATES.open, token);
    const meta = await getRepo(owner, repo, token);
    const commitSha = await resolveCommitSha(owner, repo, meta.defaultBranch, token);
    const index = await getOrBuildRepoIndex(owner, repo, commitSha, token);

    const tree = buildTreeFromEntries(index.tree);

    const response = NextResponse.json({
      owner,
      repo,
      defaultBranch: meta.defaultBranch,
      commitSha,
      fileCount: index.tree.length,
      tree,
    });
    await budget.refundUnused(GITHUB_OPERATION_ESTIMATES.open);
    return response;
  } catch (err: unknown) {
    if (err instanceof GitHubBusyError) {
      return NextResponse.json({ error: { code: err.code, message: err.message, resetAt: err.resetAt } }, { status: 503 });
    }
    const msg = (err as Error).message || "";
    if (msg.includes("REPO_TOO_LARGE")) {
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
      { error: { code: "TREE_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
