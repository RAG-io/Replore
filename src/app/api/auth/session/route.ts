import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken } from "@/core/auth/jwt";
import { isGitHubOAuthConfigured } from "@/core/auth/github";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessionCookie = req.cookies.get("replore_session")?.value;

  if (!sessionCookie) {
    return NextResponse.json({
      loggedIn: false,
      user: null,
      tier: "anon",
      isConfigured: isGitHubOAuthConfigured(),
    });
  }

  const result = await verifySessionToken(sessionCookie);

  if (!result.valid || !result.session) {
    const res = NextResponse.json({
      loggedIn: false,
      user: null,
      tier: "anon",
      isConfigured: isGitHubOAuthConfigured(),
    });
    // Clear expired or invalid session cookie
    res.cookies.set("replore_session", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return res;
  }

  return NextResponse.json({
    loggedIn: true,
    user: result.session.user,
    tier: "loggedIn",
    isConfigured: isGitHubOAuthConfigured(),
    expiresAt: result.session.expiresAt,
  });
}
