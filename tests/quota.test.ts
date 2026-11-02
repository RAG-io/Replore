import { describe, it, expect } from "vitest";
import { resolveActor, signAnonId, verifyAnonCookie } from "../src/core/quota/actor";
import { getUtcDayString, getSecondsUntilUtcMidnight } from "../src/core/quota/quota";
import { QUOTA_LIMITS, ANTI_ABUSE } from "../src/core/config/limits";

describe("Actor & Identity (§8.0)", () => {
  const secret = "test-secret-key-at-least-32-chars-long";

  it("signs and verifies anonymous actor ID with HMAC-SHA256", () => {
    const actorId = "a1b2c3d4e5f60718";
    const sig = signAnonId(actorId, secret);
    expect(sig).toBeTypeOf("string");
    expect(sig.length).toBeGreaterThan(10);

    const cookieVal = `${actorId}.${sig}`;
    const verified = verifyAnonCookie(cookieVal, secret);
    expect(verified).toBe(actorId);
  });

  it("rejects tampered anonymous actor cookie", () => {
    const actorId = "a1b2c3d4e5f60718";
    const sig = signAnonId(actorId, secret);
    const tamperedCookie = `tampered_id.${sig}`;
    const verified = verifyAnonCookie(tamperedCookie, secret);
    expect(verified).toBeNull();
  });

  it("rejects invalid cookie formats", () => {
    expect(verifyAnonCookie("onlyonepart", secret)).toBeNull();
    expect(verifyAnonCookie("part1.part2.part3", secret)).toBeNull();
    expect(verifyAnonCookie("", secret)).toBeNull();
  });

  it("resolves actor without existing cookie and creates Set-Cookie header", async () => {
    const cookies = { get: () => undefined };
    const headers = { get: (name: string) => (name === "x-forwarded-for" ? "203.0.113.195, 10.0.0.1" : null) };

    const actor = await resolveActor(cookies, headers);
    expect(actor.id).toBeDefined();
    expect(actor.id.length).toBe(32); // 16 bytes hex
    expect(actor.ipHash).toBeDefined();
    expect(actor.ipHash.length).toBe(64); // SHA-256 hex
    expect(actor.cookieToSet).toContain("rp_anon=");
    expect(actor.cookieToSet).toContain("Path=/");
    expect(actor.cookieToSet).toContain("HttpOnly");
  });

  it("resolves existing valid actor cookie without issuing new cookie", async () => {
    const actorId = "1234567890abcdef1234567890abcdef";
    const secretKey = process.env.COOKIE_SECRET || "replore-dev-secret-key-at-least-32-chars-long";
    const sig = signAnonId(actorId, secretKey);
    const cookies = {
      get: (name: string) => (name === "rp_anon" ? { value: `${actorId}.${sig}` } : undefined),
    };
    const headers = { get: () => null };

    const actor = await resolveActor(cookies, headers);
    expect(actor.id).toBe(actorId);
    expect(actor.cookieToSet).toBeUndefined();
  });
});

describe("Quota Configuration & Time Utilities (§3.2, §6.2)", () => {
  it("formats UTC date string as YYYY-MM-DD", () => {
    const date = new Date(Date.UTC(2026, 10, 1, 15, 30, 0));
    expect(getUtcDayString(date)).toBe("2026-11-01");
  });

  it("calculates seconds until UTC midnight correctly", () => {
    const date = new Date(Date.UTC(2026, 10, 1, 23, 59, 0));
    const seconds = getSecondsUntilUtcMidnight(date);
    // 60 seconds until midnight + 60 seconds padding
    expect(seconds).toBe(120);
  });

  it("reflects Section 3.2 visitor quota defaults", () => {
    expect(QUOTA_LIMITS.reposPerDay).toBe(3);
    expect(QUOTA_LIMITS.questionsPerDay).toBe(15);
    expect(QUOTA_LIMITS.aiExtrasPerDay).toBe(6);
    expect(QUOTA_LIMITS.digestsPerDay).toBe(10);
    expect(QUOTA_LIMITS.fileCacheBytesPerDay).toBe(10 * 1024 * 1024);
  });

  it("reflects Section 3.2 and Section 7 anti-abuse limits", () => {
    expect(ANTI_ABUSE.ipReposPerDay).toBe(20);
    expect(ANTI_ABUSE.postBurstPerMinute).toBe(30);
    expect(ANTI_ABUSE.fileTreeBurstPerMinute).toBe(60);
  });
});
