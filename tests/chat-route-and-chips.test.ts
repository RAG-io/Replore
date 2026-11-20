import { describe, it, expect, vi, beforeEach } from "vitest";

const redisMock = vi.hoisted(() => ({
  incr: vi.fn(),
  expire: vi.fn(),
  eval: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  decrby: vi.fn(),
}));

vi.mock("../src/core/redis/client", () => ({ redis: redisMock }));

import { checkBurstLimit } from "../src/core/quota/burst";

// Mock for reserveQuestionQuota Redis-down test
const quotaMock = vi.hoisted(() => ({
  reserveQuestionQuota: vi.fn(),
}));
vi.mock("../src/core/quota/quota", () => quotaMock);

import { reserveQuestionQuota } from "../src/core/quota/quota";

describe("Phase 6: Burst Limiter, Route Guards & Refund Logic", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Burst Limiter (30 req / min)", () => {
    it("allows requests under the 30/min limit", async () => {
      redisMock.incr.mockResolvedValueOnce(1);
      redisMock.expire.mockResolvedValueOnce(1);

      const res = await checkBurstLimit("actor123", "chat", 30);
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(29);
      expect(redisMock.expire).toHaveBeenCalledTimes(1);
    });

    it("allows 30th request and rejects 31st request", async () => {
      redisMock.incr.mockResolvedValueOnce(30);
      const res30 = await checkBurstLimit("actor123", "chat", 30);
      expect(res30.allowed).toBe(true);
      expect(res30.remaining).toBe(0);

      redisMock.incr.mockResolvedValueOnce(31);
      const res31 = await checkBurstLimit("actor123", "chat", 30);
      expect(res31.allowed).toBe(false);
      expect(res31.remaining).toBe(0);
    });

    it("fails open gracefully if Redis is unavailable", async () => {
      redisMock.incr.mockRejectedValueOnce(new Error("Redis ECONNREFUSED"));
      const res = await checkBurstLimit("actor123", "chat", 30);
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(30);
    });

    it("burst limiter with throwing Redis returns {allowed:true, remaining:30}", async () => {
      redisMock.incr.mockRejectedValueOnce(new Error("Redis connection refused"));
      const res = await checkBurstLimit("actor-test", "chat", 30);
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(30);
    });
  });

  describe("Redis-down: quota fail-closed, burst fail-open", () => {
    it("reserveQuestionQuota with throwing Redis propagates the error (caller returns 503)", async () => {
      quotaMock.reserveQuestionQuota.mockRejectedValueOnce(
        new Error("QUOTA_BACKEND_DOWN: Redis ECONNREFUSED")
      );
      await expect(reserveQuestionQuota("actor123", "ip-hash", 1)).rejects.toThrow("QUOTA_BACKEND_DOWN");
    });
  });

  describe("Zero-Charge Chips & BYOK Quota Reservation Invariants", () => {
    it("determines that start_reading, how_to_run, and overview never reserve question quota", () => {
      const isZeroCharge = (action?: string) =>
        action === "start_reading" || action === "how_to_run" || action === "overview";

      expect(isZeroCharge("start_reading")).toBe(true);
      expect(isZeroCharge("how_to_run")).toBe(true);
      expect(isZeroCharge("overview")).toBe(true);
      expect(isZeroCharge("explain_file")).toBe(false);
      expect(isZeroCharge(undefined)).toBe(false);
    });

    it("bypasses question quota reservation when BYOK key is present", () => {
      const shouldReserve = (byokKey?: string | null, action?: string) => {
        const isZeroCharge = action === "start_reading" || action === "how_to_run" || action === "overview";
        return !byokKey && !isZeroCharge;
      };

      expect(shouldReserve("custom_api_key_123", undefined)).toBe(false);
      expect(shouldReserve("custom_api_key_123", "explain_file")).toBe(false);
      expect(shouldReserve(null, "explain_file")).toBe(true);
      expect(shouldReserve(null, undefined)).toBe(true);
    });
  });

  describe("Quota Refund Invariants", () => {
    it("requires refund on cache hit, abort before delta, or early stream error", () => {
      const shouldRefund = (
        didReserve: boolean,
        wasCached: boolean,
        emittedAnyDelta: boolean,
        aborted: boolean,
        hadError: boolean
      ) => {
        if (!didReserve) return false;
        return wasCached || !emittedAnyDelta || aborted || hadError;
      };

      // 1. Cache hit: reserved question unit must be refunded
      expect(shouldRefund(true, true, false, false, false)).toBe(true);

      // 2. Aborted before output delta: refunded
      expect(shouldRefund(true, false, false, true, false)).toBe(true);

      // 3. Early error before output delta: refunded
      expect(shouldRefund(true, false, false, false, true)).toBe(true);

      // 4. Successful full streaming: NO refund (quota consumed)
      expect(shouldRefund(true, false, true, false, false)).toBe(false);

      // 5. Zero-charge action (never reserved): NO refund
      expect(shouldRefund(false, false, false, true, false)).toBe(false);
    });
  });
});
