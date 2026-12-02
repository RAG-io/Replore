import { NextRequest, NextResponse } from "next/server";
import { sameOriginError } from "@/core/http/origin";
import { createOctokit } from "@/core/github/client";
import { getGeminiByokKey, getGitHubByokToken } from "@/core/github/byok";
import { env } from "@/core/config/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Validates a visitor-supplied provider key without storing or logging it.
 *
 * The key arrives in the same BYOK header the working routes use, is never
 * echoed in the response, and only a generic success/failure is returned.
 */
export async function POST(req: NextRequest) {
  const crossOrigin = sameOriginError(req);
  if (crossOrigin) return crossOrigin;

  let provider: string | undefined;
  try {
    const body = (await req.json()) as { provider?: unknown };
    provider = typeof body.provider === "string" ? body.provider : undefined;
  } catch {
    provider = undefined;
  }

  if (provider === "gemini") {
    const key = getGeminiByokKey(req.headers);
    if (!key) {
      return NextResponse.json(
        { ok: false, error: { code: "INVALID_INPUT", message: "Enter a Gemini API key first." } },
        { status: 400 }
      );
    }
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}`,
        {
          headers: { "x-goog-api-key": key },
          cache: "no-store",
          signal: AbortSignal.timeout(10_000),
        }
      );
      if (!response.ok) {
        return NextResponse.json(
          {
            ok: false,
            error: {
              code: "LLM_UNAVAILABLE",
              message: "Gemini rejected that key or the test model is unavailable.",
            },
          },
          { status: 400 }
        );
      }
      return NextResponse.json({ ok: true, provider: "gemini" });
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "LLM_UNAVAILABLE",
            message: "Could not reach Gemini to verify the key. Try again.",
          },
        },
        { status: 502 }
      );
    }
  }

  if (provider === "github") {
    const token = getGitHubByokToken(req.headers);
    if (!token) {
      return NextResponse.json(
        { ok: false, error: { code: "INVALID_INPUT", message: "Enter a GitHub token first." } },
        { status: 400 }
      );
    }
    try {
      const octokit = createOctokit(token);
      await octokit.request("GET /rate_limit");
      return NextResponse.json({ ok: true, provider: "github" });
    } catch (error: unknown) {
      const status = (error as { status?: number }).status;
      const code = status === 401 || status === 403 ? "GITHUB_RATE_LIMITED" : "GITHUB_BUSY";
      return NextResponse.json(
        {
          ok: false,
          error: {
            code,
            message:
              status === 401
                ? "GitHub rejected that token. Check that it can read public repositories."
                : "GitHub could not verify the token right now. Try again shortly.",
          },
        },
        { status: 400 }
      );
    }
  }

  return NextResponse.json(
    { ok: false, error: { code: "INVALID_INPUT", message: "Unknown key type." } },
    { status: 400 }
  );
}
