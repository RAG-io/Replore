import { createHmac, createHash, randomBytes } from "node:crypto";
import { env } from "../config/env";

export interface Actor {
  id: string;
  ipHash: string;
  cookieToSet?: string;
}

const DEFAULT_SECRET = "replore-dev-secret-key-at-least-32-chars-long";

function base64UrlEncode(buffer: Buffer): string {
  return buffer.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function signAnonId(id: string, secret: string): string {
  const hmac = createHmac("sha256", secret);
  hmac.update(id);
  return base64UrlEncode(hmac.digest());
}

export function verifyAnonCookie(cookieVal: string, secret: string): string | null {
  const parts = cookieVal.split(".");
  if (parts.length !== 2) return null;
  const [id, sig] = parts;
  if (!id || !sig) return null;
  const expectedSig = signAnonId(id, secret);
  if (expectedSig === sig) {
    return id;
  }
  return null;
}

/**
 * Resolves the anonymous Actor from cookies and headers according to Section 8.0.
 * Guest-only identity: HMAC-signed rp_anon cookie with IP-hash fallback.
 */
export async function resolveActor(
  cookies: { get(name: string): { value: string } | undefined },
  headers: { get(name: string): string | null }
): Promise<Actor> {
  const secret = env.COOKIE_SECRET || DEFAULT_SECRET;

  // Compute IP hash for fallback and anti-abuse. Platform-controlled headers
  // win only when the edge marks the request: Vercel sets x-vercel-id and
  // x-vercel-forwarded-for. Otherwise a client could send its own x-real-ip or
  // x-forwarded-for and pick a fresh network bucket. The first forwarded hop is
  // the fallback, and 127.0.0.1 is the last resort for local or direct calls.
  const platformManaged =
    headers.get("x-vercel-id") !== null || headers.get("x-vercel-forwarded-for") !== null;
  const vercelForwarded = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  const realIp = platformManaged ? headers.get("x-real-ip")?.trim() : undefined;
  const forwarded = headers.get("x-forwarded-for");
  const firstForwarded = forwarded?.split(",")[0]?.trim();
  const rawIp = vercelForwarded || realIp || firstForwarded || "127.0.0.1";
  const ipHash = createHash("sha256").update(rawIp + secret).digest("hex");

  // Anonymous actor resolution via rp_anon cookie
  const anonCookie = cookies.get("rp_anon")?.value;
  let anonId: string | null = null;
  let needsNewCookie = false;

  if (anonCookie) {
    anonId = verifyAnonCookie(anonCookie, secret);
  }

  if (!anonId) {
    anonId = randomBytes(16).toString("hex");
    needsNewCookie = true;
  }

  let cookieToSet: string | undefined;
  if (needsNewCookie) {
    const sig = signAnonId(anonId, secret);
    const isProd = process.env.NODE_ENV === "production";
    cookieToSet = `rp_anon=${anonId}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${isProd ? "; Secure" : ""}`;
  }

  return {
    id: anonId,
    ipHash,
    cookieToSet,
  };
}
