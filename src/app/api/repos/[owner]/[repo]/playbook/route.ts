import { NextRequest, NextResponse } from "next/server";
import { generatePlaybook } from "@/core/contribute/playbook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;

  try {
    const playbook = await generatePlaybook(owner, repo);
    return NextResponse.json(playbook);
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    const status = (err as { status?: number }).status;
    if (
      status === 403 || status === 429 ||
      msg.includes("rate limit") || msg.includes("GITHUB_RATE_LIMITED")
    ) {
      return NextResponse.json(
        { error: { code: "GITHUB_RATE_LIMITED", message: "GitHub API rate limit reached. Add a GITHUB_TOKEN in your .env.local for 5,000 req/hr." } },
        { status: 429 }
      );
    }
    return NextResponse.json(
      { error: { code: "PLAYBOOK_FAILED", message: msg } },
      { status: 500 }
    );
  }
}
