import { NextRequest, NextResponse } from "next/server";
import { loadOverview } from "@/core/analysis/overview-service";
import { getGitHubByokToken } from "@/core/github/byok";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ERROR_STATUS: Record<string, number> = {
  INDEX_REQUIRED: 409,
  REPO_TOO_LARGE: 422,
  INDEX_FAILED: 500,
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const token = getGitHubByokToken(request.headers);
  const requestedSha = request.nextUrl.searchParams.get("sha");

  const result = await loadOverview({ owner, repo, commitSha: requestedSha, token });
  if (!result.ok) {
    return NextResponse.json(
      { error: { code: result.code, message: result.message } },
      { status: ERROR_STATUS[result.code] ?? 500 }
    );
  }

  return NextResponse.json(result.data, {
    headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" },
  });
}
