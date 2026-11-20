import { beforeEach, describe, expect, it, vi } from "vitest";

const redisMock = vi.hoisted(() => ({
  eval: vi.fn(),
  decrby: vi.fn(),
}));

vi.mock("../src/core/redis/client", () => ({ redis: redisMock }));

import {
  getUtcDayString,
  refundCounter,
  reserveAiExtraQuota,
  reserveDigestQuota,
  reserveQuestionQuota,
} from "../src/core/quota/quota";
import { ANTI_ABUSE, QUOTA_LIMITS } from "../src/core/config/limits";
import { envSchema } from "../src/core/config/env";

const day = getUtcDayString();

beforeEach(() => {
  vi.clearAllMocks();
  redisMock.decrby.mockResolvedValue(0);
});

describe("paired visitor + network counters", () => {
  it("reserves both counters and reports visitor usage", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 1]).mockResolvedValueOnce([1, 1]);

    const result = await reserveQuestionQuota("actor-a", "ip-hash", 1);

    expect(result).toEqual({
      allowed: true,
      used: 1,
      limit: QUOTA_LIMITS.questionsPerDay,
      charged: true,
    });
    expect(redisMock.eval).toHaveBeenCalledTimes(2);
    const keys = redisMock.eval.mock.calls.map((call) => call[1][0]);
    expect(keys).toEqual([
      `q:questions:actor-a:${day}`,
      `q:ipquestions:ip-hash:${day}`,
    ]);
  });

  it("refunds the visitor counter when the network counter rejects", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 60]).mockResolvedValueOnce([0, 60]);

    const result = await reserveQuestionQuota("actor-a", "ip-hash", 1);

    expect(result.allowed).toBe(false);
    expect(result.scope).toBe("network");
    expect(result.limit).toBe(ANTI_ABUSE.ipQuestionsPerDay);
    expect(redisMock.decrby).toHaveBeenCalledTimes(1);
    expect(redisMock.decrby).toHaveBeenCalledWith(`q:questions:actor-a:${day}`, 1);
  });

  it("does not touch the network counter when the visitor counter rejects", async () => {
    redisMock.eval.mockResolvedValueOnce([0, QUOTA_LIMITS.questionsPerDay]);

    const result = await reserveQuestionQuota("actor-a", "ip-hash", 1);

    expect(result.allowed).toBe(false);
    expect(result.scope).toBe("visitor");
    expect(redisMock.eval).toHaveBeenCalledTimes(1);
    expect(redisMock.decrby).not.toHaveBeenCalled();
  });

  it("shares one network counter across cookies", async () => {
    redisMock.eval.mockResolvedValue([1, 1]);

    await reserveQuestionQuota("actor-a", "shared-ip", 1);
    await reserveQuestionQuota("actor-b", "shared-ip", 1);

    const keys = redisMock.eval.mock.calls.map((call) => call[1][0]);
    const networkKeys = keys.filter((key: string) => key.startsWith("q:ipquestions:"));
    expect(networkKeys).toEqual([
      `q:ipquestions:shared-ip:${day}`,
      `q:ipquestions:shared-ip:${day}`,
    ]);
    expect(keys[0]).toBe(`q:questions:actor-a:${day}`);
    expect(keys[2]).toBe(`q:questions:actor-b:${day}`);
  });

  it("uses separate network keys per counter", async () => {
    redisMock.eval.mockResolvedValue([1, 1]);

    await reserveAiExtraQuota("actor-a", "ip-hash", 1);
    await reserveDigestQuota("actor-a", "ip-hash", 1);

    const keys = redisMock.eval.mock.calls.map((call) => call[1][0]);
    expect(keys).toContain(`q:ipaiextras:ip-hash:${day}`);
    expect(keys).toContain(`q:ipdigests:ip-hash:${day}`);
    expect(keys).toContain(`q:aiextras:actor-a:${day}`);
    expect(keys).toContain(`q:digests:actor-a:${day}`);
  });
});

describe("refunds", () => {
  it("refunds both visitor and network counters when an IP hash is supplied", async () => {
    await refundCounter("actor-a", "questions", 1, "ip-hash");

    expect(redisMock.decrby).toHaveBeenCalledTimes(2);
    expect(redisMock.decrby).toHaveBeenCalledWith(`q:questions:actor-a:${day}`, 1);
    expect(redisMock.decrby).toHaveBeenCalledWith(`q:ipquestions:ip-hash:${day}`, 1);
  });

  it("refunds only the visitor counter without an IP hash", async () => {
    await refundCounter("actor-a", "digests", 1);

    expect(redisMock.decrby).toHaveBeenCalledTimes(1);
    expect(redisMock.decrby).toHaveBeenCalledWith(`q:digests:actor-a:${day}`, 1);
  });

  it("never throws when the backend is down", async () => {
    redisMock.decrby.mockRejectedValue(new Error("down"));
    await expect(refundCounter("actor-a", "aiextras", 1, "ip-hash")).resolves.toBeUndefined();
  });
});

describe("quota backend failures", () => {
  it("throws a typed backend error instead of silently allowing", async () => {
    redisMock.eval.mockRejectedValue(new Error("connection reset"));
    await expect(reserveQuestionQuota("actor-a", "ip-hash", 1)).rejects.toThrow(
      "QUOTA_BACKEND_DOWN"
    );
  });
});

describe("network limits are configurable", () => {
  it("exposes the environment defaults", () => {
    const parsed = envSchema.parse({});
    expect(parsed.IP_QUESTIONS_PER_DAY).toBe(60);
    expect(parsed.IP_AI_EXTRAS_PER_DAY).toBe(20);
    expect(parsed.IP_DIGESTS_PER_DAY).toBe(30);
  });

  it("reads the IP limits through the anti-abuse config", () => {
    expect(ANTI_ABUSE.ipQuestionsPerDay).toBe(60);
    expect(ANTI_ABUSE.ipAiExtrasPerDay).toBe(20);
    expect(ANTI_ABUSE.ipDigestsPerDay).toBe(30);
  });
});
