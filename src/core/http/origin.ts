import { NextResponse } from "next/server";

/**
 * Rejects state-changing browser requests that come from another origin.
 *
 * Anonymous identity lives in a signed cookie. Even though cookies are
 * SameSite=Lax, an explicit Origin check keeps a cross-site form or fetch from
 * spending a visitor's daily quota. Server-to-server calls (cron, health checks)
 * have no Origin header and no `sec-fetch-site`, so they continue to work.
 *
 * The comparison uses the forwarded host when a trusted proxy sets it, which is
 * how Vercel presents the public host behind its edge.
 */
export function sameOriginError(request: Request): NextResponse | null {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");

  if (fetchSite === "cross-site") {
    return forbidden();
  }

  if (!origin) {
    // No Origin: a server-to-server request, or a same-origin GET-like POST.
    return null;
  }

  if (origin === "null") {
    return forbidden();
  }

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return forbidden();
  }

  const host = (
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    ""
  )
    .split(",")[0]!
    .trim()
    .toLowerCase();

  if (!host || originHost !== host) {
    return forbidden();
  }

  return null;
}

function forbidden(): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: "FORBIDDEN",
        message: "This request came from another site. Reload Replore and try again.",
      },
    },
    { status: 403 }
  );
}
