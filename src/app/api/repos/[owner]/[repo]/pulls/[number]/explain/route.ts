import { NextRequest, NextResponse } from "next/server";
import { explainPullRequest } from "@/core/prs/explain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ owner: string; repo: string; number: string }> }
) {
  const { owner, repo, number } = await params;
  const pullNumber = parseInt(number, 10);

  if (isNaN(pullNumber)) {
    return NextResponse.json({ error: { message: "Invalid pull request number" } }, { status: 400 });
  }

  const authHeader = req.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;

  let body: { apiKey?: string } = {};
  try {
    body = await req.json();
  } catch {
    // Body is optional
  }

  try {
    const explanation = await explainPullRequest(owner, repo, pullNumber, token, body.apiKey);
    return NextResponse.json(explanation);
  } catch (err: unknown) {
    const msg = (err as Error).message || "";
    return NextResponse.json({ error: { code: "EXPLAIN_FAILED", message: msg } }, { status: 500 });
  }
}
