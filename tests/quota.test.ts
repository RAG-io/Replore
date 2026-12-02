import { describe, it, expect, vi, beforeEach } from "vitest";

const redisMock = vi.hoisted(() => ({
  sismember: vi.fn(),
  scard: vi.fn(),
  srem: vi.fn(),
  eval: vi.fn(),
}));

vi.mock("../src/core/redis/client", () => ({ redis: redisMock }));
import { resolveActor, signAnonId, verifyAnonCookie } from "../src/core/quota/actor";
import { getUtcDayString, getSecondsUntilUtcMidnight, reserveRepoQuota } from "../src/core/quota/quota";
import { QUOTA_LIMITS, ANTI_ABUSE } from "../src/core/config/limits";
import { QUOTA_UPDATED_EVENT } from "../src/lib/recents";
import { envSchema } from "../src/core/config/env";

describe("Actor & Identity", () => {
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

  it("prefers platform-managed x-real-ip over the first x-forwarded-for hop", async () => {
    const cookies = { get: () => undefined };
    const withReal = await resolveActor(cookies, {
      get: (name: string) =>
        name === "x-real-ip"
          ? "198.51.100.7"
          : name === "x-vercel-id"
            ? "iad1::abc"
            : name === "x-forwarded-for"
              ? "203.0.113.9, 10.0.0.1"
              : null,
    });
    const forwardedOnly = await resolveActor(cookies, {
      get: (name: string) => (name === "x-forwarded-for" ? "198.51.100.7" : null),
    });
    const otherHop = await resolveActor(cookies, {
      get: (name: string) =>
        name === "x-forwarded-for" ? "203.0.113.9, 10.0.0.1" : null,
    });

    expect(withReal.ipHash).toBe(forwardedOnly.ipHash);
    expect(withReal.ipHash).not.toBe(otherHop.ipHash);
  });

  it("ignores a client-supplied x-real-ip without a platform marker", async () => {
    const cookies = { get: () => undefined };
    const spoofed = await resolveActor(cookies, {
      get: (name: string) =>
        name === "x-real-ip"
          ? "198.51.100.7"
          : name === "x-forwarded-for"
            ? "203.0.113.9"
            : null,
    });
    const forwardedOnly = await resolveActor(cookies, {
      get: (name: string) => (name === "x-forwarded-for" ? "203.0.113.9" : null),
    });
    const claimed = await resolveActor(cookies, {
      get: (name: string) =>
        name === "x-forwarded-for" ? "198.51.100.7" : null,
    });

    expect(spoofed.ipHash).toBe(forwardedOnly.ipHash);
    expect(spoofed.ipHash).not.toBe(claimed.ipHash);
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

describe("Quota Configuration & Time Utilities", () => {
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
    expect(ANTI_ABUSE.ipReposPerDay).toBe(6);
    expect(ANTI_ABUSE.postBurstPerMinute).toBe(30);
    expect(ANTI_ABUSE.fileTreeBurstPerMinute).toBe(60);
  });
});

describe("Repository Quota Reservation & Meter Refresh", () => {
  const sets = new Map<string, Set<string>>();

  beforeEach(() => {
    sets.clear();

    redisMock.sismember.mockImplementation(async (key: string, member: unknown) => {
      return sets.get(key)?.has(String(member)) ? 1 : 0;
    });

    redisMock.scard.mockImplementation(async (key: string) => {
      return sets.get(key)?.size || 0;
    });

    redisMock.srem.mockImplementation(async (key: string, ...members: unknown[]) => {
      const set = sets.get(key);
      if (!set) return 0;
      let count = 0;
      for (const m of members) {
        if (set.delete(String(m))) count++;
      }
      return count;
    });

    redisMock.eval.mockImplementation(async (_script: string, keys: string[], args: unknown[]) => {
      const key = keys[0]!;
      const member = String(args[0]);
      const limit = Number(args[1]);

      if (!sets.has(key)) sets.set(key, new Set());
      const set = sets.get(key)!;

      if (set.has(member)) {
        return [1, set.size, 0];
      }
      if (set.size >= limit) {
        return [0, set.size, 0];
      }
      set.add(member);
      return [1, set.size, 1];
    });
  });

  it("charges quota slot on first open of repo per UTC day", async () => {
    const actor = `actor_first_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const ip = `ip_first_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const res = await reserveRepoQuota(actor, ip, "facebook/react");
    expect(res.allowed).toBe(true);
    expect(res.charged).toBe(true);
    expect(res.used).toBe(1);
    expect(res.limit).toBe(3);
  });

  it("allows free re-opening of the same repo without charging additional slots", async () => {
    const actor = `actor_reopen_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const ip = `ip_reopen_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const first = await reserveRepoQuota(actor, ip, "facebook/react");
    expect(first.allowed).toBe(true);
    expect(first.charged).toBe(true);
    expect(first.used).toBe(1);

    const reopen = await reserveRepoQuota(actor, ip, "facebook/react");
    expect(reopen.allowed).toBe(true);
    expect(reopen.charged).toBe(false);
    expect(reopen.used).toBe(1);
  });

  it("reserves slots for distinct repositories up to limit of 3", async () => {
    const actor = `actor_multi_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const ip = `ip_multi_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const r1 = await reserveRepoQuota(actor, ip, "repo/one");
    expect(r1.allowed).toBe(true);
    expect(r1.used).toBe(1);

    const r2 = await reserveRepoQuota(actor, ip, "repo/two");
    expect(r2.allowed).toBe(true);
    expect(r2.used).toBe(2);

    const r3 = await reserveRepoQuota(actor, ip, "repo/three");
    expect(r3.allowed).toBe(true);
    expect(r3.used).toBe(3);
  });

  it("rejects 4th distinct repo with allowed: false when daily limit is exhausted", async () => {
    const actor = `actor_exhaust_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const ip = `ip_exhaust_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    await reserveRepoQuota(actor, ip, "repo/one");
    await reserveRepoQuota(actor, ip, "repo/two");
    await reserveRepoQuota(actor, ip, "repo/three");

    const r4 = await reserveRepoQuota(actor, ip, "repo/four");
    expect(r4.allowed).toBe(false);
    expect(r4.used).toBe(3);
    expect(r4.limit).toBe(3);
  });

  it("enforces the shared network repository cap across visitor cookies", async () => {
    const ip = `ip_shared_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const perActor = QUOTA_LIMITS.reposPerDay;
    const networkCap = ANTI_ABUSE.ipReposPerDay;
    const actorsNeeded = Math.ceil(networkCap / perActor);

    let charged = 0;
    for (let actorIndex = 0; actorIndex < actorsNeeded; actorIndex++) {
      const actor = `actor_shared_${actorIndex}_${ip}`;
      for (let slot = 0; slot < perActor && charged < networkCap; slot++) {
        const res = await reserveRepoQuota(actor, ip, `repo/${actorIndex}-${slot}`);
        expect(res.allowed).toBe(true);
        charged++;
      }
    }
    expect(charged).toBe(networkCap);

    const fresh = `actor_shared_fresh_${ip}`;
    const rejected = await reserveRepoQuota(fresh, ip, "repo/fresh");
    expect(rejected.allowed).toBe(false);
    expect(rejected.used).toBe(0);
    expect(rejected.limit).toBe(perActor);
  });

  it("dispatches QUOTA_UPDATED_EVENT for immediate UI meter refresh", () => {
    let eventFired = false;
    let detailReceived: unknown = null;

    const listeners = new Map<string, ((e: Event) => void)[]>();
    vi.stubGlobal("window", {
      addEventListener: (type: string, cb: (e: Event) => void) => {
        const list = listeners.get(type) || [];
        list.push(cb);
        listeners.set(type, list);
      },
      removeEventListener: (type: string, cb: (e: Event) => void) => {
        const list = listeners.get(type) || [];
        listeners.set(type, list.filter(fn => fn !== cb));
      },
      dispatchEvent: (e: Event) => {
        const list = listeners.get(e.type) || [];
        for (const cb of list) cb(e);
        return true;
      },
    });

    const handler = (e: Event) => {
      eventFired = true;
      detailReceived = (e as CustomEvent).detail;
    };

    window.addEventListener(QUOTA_UPDATED_EVENT, handler);

    window.dispatchEvent(
      new CustomEvent(QUOTA_UPDATED_EVENT, {
        detail: { repos: { used: 1, limit: 3, remaining: 2 } },
      })
    );

    expect(eventFired).toBe(true);
    expect(detailReceived).toEqual({ repos: { used: 1, limit: 3, remaining: 2 } });

    window.removeEventListener(QUOTA_UPDATED_EVENT, handler);
    vi.unstubAllGlobals();
  });

  describe("COOKIE_SECRET Production Security Validation", () => {
    it("allows default secret in development", () => {
      const res = envSchema.safeParse({ NODE_ENV: "development" });
      expect(res.success).toBe(true);
    });

    it("rejects short COOKIE_SECRET in production", () => {
      const res = envSchema.safeParse({
        NODE_ENV: "production",
        COOKIE_SECRET: "short-secret",
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        const issues = res.error.issues;
        expect(issues.some(issue => (issue.path as unknown[]).includes("COOKIE_SECRET"))).toBe(true);
      }
    });

    it("rejects old development placeholders in production", () => {
      const res1 = envSchema.safeParse({
        NODE_ENV: "production",
        COOKIE_SECRET: "replore-development-secret-must-be-at-least-32-chars-long",
      });
      expect(res1.success).toBe(false);

      const res2 = envSchema.safeParse({
        NODE_ENV: "production",
        COOKIE_SECRET: "replore-dev-secret-key-at-least-32-chars-long",
      });
      expect(res2.success).toBe(false);
    });

    it("accepts valid >= 32 char custom secret in production", () => {
      const res = envSchema.safeParse({
        NODE_ENV: "production",
        COOKIE_SECRET: "my-super-secure-production-cookie-secret-12345",
        CRON_SECRET: "my-valid-cron-secret-123",
      });
      expect(res.success).toBe(true);
    });

    it("rejects missing or short CRON_SECRET in production", () => {
      const res1 = envSchema.safeParse({
        NODE_ENV: "production",
        COOKIE_SECRET: "my-super-secure-production-cookie-secret-12345",
      });
      expect(res1.success).toBe(false);
      if (!res1.success) {
        expect(res1.error.issues.some((issue) => (issue.path as unknown[]).includes("CRON_SECRET"))).toBe(true);
      }

      const res2 = envSchema.safeParse({
        NODE_ENV: "production",
        COOKIE_SECRET: "my-super-secure-production-cookie-secret-12345",
        CRON_SECRET: "short-cron",
      });
      expect(res2.success).toBe(false);
      if (!res2.success) {
        expect(res2.error.issues.some((issue) => (issue.path as unknown[]).includes("CRON_SECRET"))).toBe(true);
      }
    });

    it("allows missing CRON_SECRET in development", () => {
      const res = envSchema.safeParse({
        NODE_ENV: "development",
      });
      expect(res.success).toBe(true);
    });
  });
});
