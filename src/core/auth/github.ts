import { env } from "../config/env";
import { AuthUser } from "./types";

/**
 * Replore — GitHub OAuth 2.0 Integration.
 * Framework-independent (no next/* imports).
 */

export function isGitHubOAuthConfigured(): boolean {
  const id = env.AUTH_GITHUB_ID || process.env["AUTH_GITHUB_ID"];
  const secret = env.AUTH_GITHUB_SECRET || process.env["AUTH_GITHUB_SECRET"];
  return Boolean(id && secret);
}

export function getGitHubOAuthUrl(state: string, redirectUri: string): string {
  const clientId = env.AUTH_GITHUB_ID || process.env["AUTH_GITHUB_ID"] || "";
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "read:user user:email",
    state,
  });

  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

export async function exchangeGitHubCode(code: string, redirectUri: string): Promise<string> {
  const clientId = env.AUTH_GITHUB_ID || process.env["AUTH_GITHUB_ID"];
  const clientSecret = env.AUTH_GITHUB_SECRET || process.env["AUTH_GITHUB_SECRET"];

  if (!clientId || !clientSecret) {
    throw new Error(
      "AUTH_CONFIG_ERROR: GitHub OAuth credentials (AUTH_GITHUB_ID and AUTH_GITHUB_SECRET) are not configured."
    );
  }

  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "Replore/1.0",
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!res.ok) {
    throw new Error(`Failed to exchange code with GitHub: HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (data.error || !data.access_token) {
    throw new Error(data.error_description || data.error || "GitHub token exchange failed");
  }

  return data.access_token;
}

export async function fetchGitHubUserProfile(accessToken: string): Promise<AuthUser> {
  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "Replore/1.0",
    },
  });

  if (!userRes.ok) {
    throw new Error(`Failed to fetch GitHub profile: HTTP ${userRes.status}`);
  }

  const rawUser = (await userRes.json()) as {
    id: number;
    login: string;
    name: string | null;
    email: string | null;
    avatar_url: string;
    html_url: string;
  };

  let primaryEmail = rawUser.email;

  // If email is private on GitHub profile, query /user/emails
  if (!primaryEmail) {
    try {
      const emailsRes = await fetch("https://api.github.com/user/emails", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github.v3+json",
          "User-Agent": "Replore/1.0",
        },
      });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json()) as Array<{
          email: string;
          primary: boolean;
          verified: boolean;
        }>;
        const primary = emails.find((e) => e.primary && e.verified) || emails[0];
        if (primary) primaryEmail = primary.email;
      }
    } catch {
      // Non-fatal if emails fetch fails
    }
  }

  return {
    id: String(rawUser.id),
    login: rawUser.login,
    name: rawUser.name || rawUser.login,
    email: primaryEmail || null,
    avatarUrl: rawUser.avatar_url,
    htmlUrl: rawUser.html_url,
  };
}

/**
 * Provides a demo developer user session for local preview when GitHub OAuth app is not configured.
 */
export function getDemoUser(): AuthUser {
  return {
    id: "999999",
    login: "replore-developer",
    name: "Open Source Contributor",
    email: "developer@replore.dev",
    avatarUrl: "https://avatars.githubusercontent.com/u/9919?v=4",
    htmlUrl: "https://github.com/replore-developer",
  };
}
