import { NextRequest, NextResponse } from "next/server";
import { parseRepoInput } from "@/core/github/validate";
import { getRepo } from "@/core/github/repo";
import { getGitHubByokToken } from "@/core/github/byok";
import { GitHubBusyError, reserveGitHubOperation } from "@/core/github/budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const input = searchParams.get("input");

  if (!input) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "Query parameter 'input' is required" } },
      { status: 400 }
    );
  }

  try {
    const { owner, repo } = parseRepoInput(input);
    const token = getGitHubByokToken(req.headers);
    const budget = await reserveGitHubOperation(1, token);
    const metadata = await getRepo(owner, repo, token);
    await budget.refundUnused(1);
    return NextResponse.json({ owner, repo, metadata });
  } catch (err: unknown) {
    const msg = (err as Error).message;
    if (msg.startsWith("INVALID_INPUT")) {
      return NextResponse.json({ error: { code: "INVALID_INPUT", message: msg } }, { status: 400 });
    }
    if (msg.startsWith("REPO_PRIVATE_UNSUPPORTED")) {
      return NextResponse.json({ error: { code: "REPO_PRIVATE_UNSUPPORTED", message: msg } }, { status: 422 });
    }
    if (msg.startsWith("REPO_NOT_FOUND")) {
      return NextResponse.json({ error: { code: "REPO_NOT_FOUND", message: msg } }, { status: 404 });
    }
    if (err instanceof GitHubBusyError) {
      return NextResponse.json({ error: { code: err.code, message: err.message, resetAt: err.resetAt } }, { status: 503 });
    }
    if (msg.startsWith("GITHUB_RATE_LIMITED")) {
      return NextResponse.json({ error: { code: "GITHUB_RATE_LIMITED", message: msg } }, { status: 429 });
    }
    return NextResponse.json({ error: { code: "INTERNAL", message: msg } }, { status: 500 });
  }
}
