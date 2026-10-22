import { NextRequest, NextResponse } from "next/server";
import { exchangeGitHubCode, fetchGitHubUserProfile } from "@/core/auth/github";
import { createSessionToken } from "@/core/auth/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const errorParam = url.searchParams.get("error");
  const errorDesc = url.searchParams.get("error_description");

  if (errorParam) {
    const errorUrl = new URL(`/auth/signin?error=${encodeURIComponent(errorDesc || errorParam)}`, req.url);
    return NextResponse.redirect(errorUrl);
  }

  if (!code || !state) {
    const errorUrl = new URL("/auth/signin?error=Missing+code+or+state+parameter", req.url);
    return NextResponse.redirect(errorUrl);
  }

  // Validate state from cookie
  const stateCookie = req.cookies.get("replore_oauth_state")?.value;
  let returnTo = "/app";

  if (stateCookie) {
    try {
      const parsed = JSON.parse(stateCookie) as { state: string; returnTo?: string };
      if (parsed.state !== state) {
        const errorUrl = new URL("/auth/signin?error=Invalid+OAuth+state+token", req.url);
        return NextResponse.redirect(errorUrl);
      }
      if (parsed.returnTo) returnTo = parsed.returnTo;
    } catch {
      // ignore JSON parse error
    }
  }

  try {
    const callbackUrl = new URL("/api/auth/callback", req.url).toString();
    const accessToken = await exchangeGitHubCode(code, callbackUrl);
    const user = await fetchGitHubUserProfile(accessToken);

    try {
      const { db } = await import("@/core/db/client");
      const { users } = await import("@/core/db/schema");
      await db
        .insert(users)
        .values({
          githubId: Number(user.id),
          login: user.login,
          name: user.name,
          email: user.email,
          avatarUrl: user.avatarUrl,
        })
        .onConflictDoUpdate({
          target: users.githubId,
          set: {
            login: user.login,
            name: user.name,
            email: user.email,
            avatarUrl: user.avatarUrl,
            lastSeenAt: new Date(),
          },
        });
    } catch (dbErr) {
      console.error("Failed to upsert GitHub user to database:", dbErr);
    }

    const sessionToken = await createSessionToken({
      user,
      accessToken,
    });

    const destination = new URL(returnTo, req.url);
    const res = NextResponse.redirect(destination);

    // Set 30-day session cookie
    res.cookies.set("replore_session", sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });

    // Clear state cookie
    res.cookies.set("replore_oauth_state", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    return res;
  } catch (err: unknown) {
    const msg = (err as Error).message || "OAuth authentication failed";
    const errorUrl = new URL(`/auth/signin?error=${encodeURIComponent(msg)}`, req.url);
    return NextResponse.redirect(errorUrl);
  }
}
