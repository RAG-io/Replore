import { createHmac, createHash, randomBytes } from "node:crypto";
import { env } from "../config/env";
import { verifySessionToken } from "./jwt";

export interface Actor {
  kind: "user" | "anon";
  id: string;
  tier: "user" | "anon";
  githubToken?: string;
  ipHash: string;
  cookieToSet?: string;
}

const DEFAULT_SECRET = "replore-dev-secret-key-at-least-32-chars-long";

function base64UrlEncode(buffer: Buffer): string {
  return buffer.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function signAnonId(id: string, secret: string): string {
  const hmac = createHmac("sha256", secret);
  hmac.update(id);
  return base64UrlEncode(hmac.digest());
}

function verifyAnonCookie(cookieVal: string, secret: string): string | null {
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
 * Resolves the Actor from cookies and headers according to Section 8.0.
 */
export async function resolveActor(
  cookies: { get(name: string): { value: string } | undefined },
  headers: { get(name: string): string | null }
): Promise<Actor> {
  const secret = env.AUTH_SECRET || DEFAULT_SECRET;

  // Compute IP hash for fallback and anti-abuse
  const forwarded = headers.get("x-forwarded-for");
  const rawIp = forwarded ? forwarded.split(",")[0]?.trim() || "127.0.0.1" : "127.0.0.1";
  const ipHash = createHash("sha256").update(rawIp + secret).digest("hex");

  // 1. Check logged-in session
  const sessionCookie = cookies.get("replore_session")?.value;
  if (sessionCookie) {
    const verification = await verifySessionToken(sessionCookie, secret);
    if (verification.valid && verification.session) {
      return {
        kind: "user",
        id: verification.session.user.id,
        tier: "user",
        githubToken: verification.session.accessToken,
        ipHash,
      };
    }
  }

  // 2. Anonymous actor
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
    kind: "anon",
    id: anonId,
    tier: "anon",
    ipHash,
    cookieToSet,
  };
}
