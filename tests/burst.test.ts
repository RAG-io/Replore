import { beforeEach, describe, expect, it, vi } from "vitest";

const redisMock = vi.hoisted(() => ({
  incr: vi.fn(),
  expire: vi.fn(),
}));

vi.mock("../src/core/redis/client", () => ({ redis: redisMock }));

import { checkBurstLimit } from "../src/core/quota/burst";

beforeEach(() => {
  vi.clearAllMocks();
  redisMock.expire.mockResolvedValue(1);
});

describe("burst limiter", () => {
  it("allows exactly the limit under 20 concurrent requests, never overshooting", async () => {
    let counter = 0;
    redisMock.incr.mockImplementation(async () => ++counter);

    const results = await Promise.all(
      Array.from({ length: 20 }, () => checkBurstLimit("actor-1", "search-index", 6))
    );

    expect(results.filter((result) => result.allowed)).toHaveLength(6);
    expect(results.filter((result) => !result.allowed)).toHaveLength(14);
    expect(redisMock.incr).toHaveBeenCalledTimes(20);
    // TTL is set only on the first increment in the bucket.
    expect(redisMock.expire).toHaveBeenCalledTimes(1);
  });

  it("keeps separate buckets for different actions", async () => {
    let counter = 0;
    redisMock.incr.mockImplementation(async () => ++counter);

    await checkBurstLimit("actor-1", "feedback", 6);
    await checkBurstLimit("actor-1", "search-index", 6);
    await checkBurstLimit("actor-2", "feedback", 6);

    const keys = redisMock.incr.mock.calls.map((call) => call[0] as string);
    expect(keys[0]).toMatch(/:feedback$/);
    expect(keys[1]).toMatch(/:search-index$/);
    expect(keys[2]).toMatch(/:feedback$/);
    expect(new Set(keys).size).toBe(3);
  });

  it("reports remaining and a reset inside the current minute", async () => {
    redisMock.incr.mockResolvedValue(2);

    const result = await checkBurstLimit("actor-1", "feedback", 30);

    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(28);
    expect(result.resetSec).toBeGreaterThan(0);
    expect(result.resetSec).toBeLessThanOrEqual(60);
  });

  it("fails open when Redis is unavailable so a cache outage cannot block the app", async () => {
    redisMock.incr.mockRejectedValue(new Error("connection reset"));

    const result = await checkBurstLimit("actor-1", "feedback", 30);

    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(30);
  });
});
