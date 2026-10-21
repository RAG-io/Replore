import { NextRequest, NextResponse } from "next/server";
import { QUOTA_LIMITS } from "@/core/config/limits";
import { verifySessionToken } from "@/core/auth/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessionCookie = req.cookies.get("replore_session")?.value;
  let isLoggedIn = false;

  if (sessionCookie) {
    const verification = await verifySessionToken(sessionCookie);
    isLoggedIn = verification.valid;
  }

  const tier = isLoggedIn ? "loggedIn" : "anon";
  const limits = isLoggedIn ? QUOTA_LIMITS.loggedIn : QUOTA_LIMITS.anon;

  return NextResponse.json({
    tier,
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
