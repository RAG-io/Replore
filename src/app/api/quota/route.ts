import { NextResponse } from "next/server";
import { QUOTA_LIMITS } from "@/core/config/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const limits = QUOTA_LIMITS.anon;

  return NextResponse.json({
    tier: "anon",
    repos: {
      used: 0,
      limit: limits.reposPerDay,
      remaining: limits.reposPerDay,
    },
    questions: {
      used: 0,
      limit: limits.questionsPerDay,
      remaining: limits.questionsPerDay,
    },
    guides: {
      used: 0,
      limit: limits.guidesPerDay,
      remaining: limits.guidesPerDay,
    },
    cacheBytes: {
      used: 0,
      limit: limits.fileCacheBytesPerDay,
      remaining: limits.fileCacheBytesPerDay,
    },
    resetAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
}
