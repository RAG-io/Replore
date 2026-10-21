import { NextRequest, NextResponse } from "next/server";
import { getGitHubOAuthUrl, isGitHubOAuthConfigured, getDemoUser } from "@/core/auth/github";
import { createSessionToken } from "@/core/auth/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const returnTo = url.searchParams.get("returnTo") || "/app";
  const isDemo = url.searchParams.get("demo") === "true";

  // Handle Demo login directly if requested or if OAuth is not configured
  if (isDemo || (!isGitHubOAuthConfigured() && url.searchParams.get("force") !== "true")) {
    const demoUser = getDemoUser();
    const token = await createSessionToken({
      user: demoUser,
      accessToken: "demo_token_authenticated_replore_user",
    });

    const redirectTarget = new URL(returnTo, req.url);
    const res = NextResponse.redirect(redirectTarget);
    res.cookies.set("replore_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60, // 30 days
    });
    return res;
  }

  // Real GitHub OAuth flow
  const state = crypto.randomUUID();
  const callbackUrl = new URL("/api/auth/callback", req.url).toString();
  const githubAuthUrl = getGitHubOAuthUrl(state, callbackUrl);

  const res = NextResponse.redirect(githubAuthUrl);

  // Store state and returnTo in short-lived HTTP-only cookie (10 minutes)
  const statePayload = JSON.stringify({ state, returnTo });
  res.cookies.set("replore_oauth_state", statePayload, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 10 * 60,
  });

  return res;
}
