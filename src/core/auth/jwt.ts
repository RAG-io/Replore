import { env } from "../config/env";
import { SessionData, SessionVerificationResult } from "./types";

const DEFAULT_SECRET = "replore-dev-secret-key-at-least-32-chars-long";
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function base64UrlEncode(data: string | Uint8Array): string {
  let str: string;
  if (typeof data === "string") {
    str = Buffer.from(data, "utf8").toString("base64");
  } else {
    str = Buffer.from(data).toString("base64");
  }
  return str.replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) {
    base64 += "=";
  }
  return Buffer.from(base64, "base64").toString("utf8");
}

async function getHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

/**
 * Creates a signed JWT session token valid for 30 days.
 */
export async function createSessionToken(
  session: Omit<SessionData, "createdAt" | "expiresAt">,
  secret?: string
): Promise<string> {
  const authSecret = secret || env.AUTH_SECRET || DEFAULT_SECRET;
  const now = Date.now();
  const fullSession: SessionData = {
    ...session,
    createdAt: now,
    expiresAt: now + SESSION_DURATION_MS,
  };

  const header = { alg: "HS256", typ: "JWT" };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullSession));
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  const key = await getHmacKey(authSecret);
  const signatureBytes = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(dataToSign)
  );
  const encodedSignature = base64UrlEncode(new Uint8Array(signatureBytes));

  return `${dataToSign}.${encodedSignature}`;
}

/**
 * Verifies and decodes a signed JWT session token.
 */
export async function verifySessionToken(
  token: string,
  secret?: string
): Promise<SessionVerificationResult> {
  if (!token || typeof token !== "string") {
    return { valid: false, session: null, error: "Missing or invalid token" };
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return { valid: false, session: null, error: "Malformed token" };
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  if (!encodedHeader || !encodedPayload || !encodedSignature) {
    return { valid: false, session: null, error: "Incomplete token components" };
  }

  const authSecret = secret || env.AUTH_SECRET || DEFAULT_SECRET;
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  try {
    const key = await getHmacKey(authSecret);
    const expectedSigBytes = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(dataToSign)
    );
    const expectedSig = base64UrlEncode(new Uint8Array(expectedSigBytes));

    if (expectedSig !== encodedSignature) {
      return { valid: false, session: null, error: "Invalid signature" };
    }

    const payloadJson = base64UrlDecode(encodedPayload);
    const session = JSON.parse(payloadJson) as SessionData;

    if (!session.expiresAt || Date.now() > session.expiresAt) {
      return { valid: false, session: null, error: "Session expired" };
    }

    if (!session.user || !session.user.id || !session.user.login) {
      return { valid: false, session: null, error: "Invalid user data in payload" };
    }

    return { valid: true, session };
  } catch (err: unknown) {
    return { valid: false, session: null, error: (err as Error).message };
  }
}

/**
 * Convenience helper to extract the GitHub OAuth access token from a raw session cookie value.
 */
export async function getSessionAccessToken(cookieValue?: string | null): Promise<string | undefined> {
  if (!cookieValue) return undefined;
  const result = await verifySessionToken(cookieValue);
  if (result.valid && result.session?.accessToken) {
    // If it's the demo placeholder token, return undefined so it falls back to GITHUB_TOKEN
    if (result.session.accessToken === "demo_token_authenticated_replore_user") {
      return undefined;
    }
    return result.session.accessToken;
  }
  return undefined;
}

