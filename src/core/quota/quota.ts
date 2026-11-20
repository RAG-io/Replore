import { redis } from "../redis/client";
import { RESERVE_COUNTER_LUA, RESERVE_SET_MEMBER_LUA } from "./lua";
import { QUOTA_LIMITS, ANTI_ABUSE } from "../config/limits";

/**
 * Get current UTC date string YYYY-MM-DD.
 */
export function getUtcDayString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns seconds remaining until next UTC midnight + 60 seconds padding.
 */
export function getSecondsUntilUtcMidnight(date = new Date()): number {
  const tomorrow = new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + 1,
      0,
      0,
      0,
      0
    )
  );
  return Math.ceil((tomorrow.getTime() - date.getTime()) / 1000) + 60;
}

export interface QuotaReservationResult {
  allowed: boolean;
  used: number;
  limit: number;
  charged?: boolean;
  /** Which counter rejected the reservation, when one did. */
  scope?: "visitor" | "network";
}

type CounterType = "questions" | "aiextras" | "digests";

function counterKeys(actorId: string, ipHash: string, counter: CounterType) {
  const day = getUtcDayString();
  return {
    day,
    actorKey: `q:${counter}:${actorId}:${day}`,
    ipKey: `q:ip${counter}:${ipHash}:${day}`,
  };
}

/**
 * Reserves one counter for both the visitor cookie and the originating network.
 * Both reservations must succeed; when the network reservation fails the
 * visitor reservation is refunded immediately so a rejected request is free.
 */
async function reserveCounterPair(
  actorId: string,
  ipHash: string,
  counter: CounterType,
  units: number,
  visitorLimit: number,
  ipLimit: number
): Promise<QuotaReservationResult> {
  const ttl = getSecondsUntilUtcMidnight();
  const { actorKey, ipKey } = counterKeys(actorId, ipHash, counter);

  try {
    const visitorRes = (await redis.eval(
      RESERVE_COUNTER_LUA,
      [actorKey],
      [units, visitorLimit, ttl]
    )) as [number, number];

    if (visitorRes[0] !== 1) {
      return { allowed: false, used: visitorRes[1], limit: visitorLimit, charged: false, scope: "visitor" };
    }

    const networkRes = (await redis.eval(
      RESERVE_COUNTER_LUA,
      [ipKey],
      [units, ipLimit, ttl]
    )) as [number, number];

    if (networkRes[0] !== 1) {
      await redis.decrby(actorKey, units).catch(() => {});
      return { allowed: false, used: networkRes[1], limit: ipLimit, charged: false, scope: "network" };
    }

    return { allowed: true, used: visitorRes[1], limit: visitorLimit, charged: true };
  } catch (err: unknown) {
    throw new Error(`QUOTA_BACKEND_DOWN: ${(err as Error).message}`);
  }
}

/**
 * Reserve repository opening quota (distinct repo set member, idempotent with free re-opening).
 * Enforces both per-actor limit and per-IP anti-abuse limit.
 */
export async function reserveRepoQuota(
  actorId: string,
  ipHash: string,
  repo: string
): Promise<QuotaReservationResult> {
  const day = getUtcDayString();
  const ttl = getSecondsUntilUtcMidnight();
  const actorKey = `q:repos:${actorId}:${day}`;
  const ipKey = `q:iprepos:${ipHash}:${day}`;
  const repoLimit = QUOTA_LIMITS.reposPerDay;
  const ipLimit = ANTI_ABUSE.ipReposPerDay;

  try {
    // 1. Check if actor already opened this repo today (free re-open!)
    const isMember = await redis.sismember(actorKey, repo);
    if (isMember === 1) {
      const card = await redis.scard(actorKey);
      return { allowed: true, used: card, limit: repoLimit, charged: false };
    }

    // 2. Check and reserve on per-IP set first
    const ipRes = (await redis.eval(
      RESERVE_SET_MEMBER_LUA,
      [ipKey],
      [repo, ipLimit, ttl]
    )) as [number, number, number];

    const ipAllowed = ipRes[0] === 1;
    if (!ipAllowed) {
      const actorCard = await redis.scard(actorKey);
      return { allowed: false, used: actorCard, limit: repoLimit, charged: false };
    }

    // 3. Reserve on actor set
    const actorRes = (await redis.eval(
      RESERVE_SET_MEMBER_LUA,
      [actorKey],
      [repo, repoLimit, ttl]
    )) as [number, number, number];

    const allowed = actorRes[0] === 1;
    const used = actorRes[1];
    const charged = actorRes[2] === 1;

    // If actor limit exceeded, refund the IP set member if it was newly charged
    if (!allowed && ipRes[2] === 1) {
      await redis.srem(ipKey, repo).catch(() => {});
    }

    return { allowed, used, limit: repoLimit, charged };
  } catch (err: unknown) {
    throw new Error(`QUOTA_BACKEND_DOWN: ${(err as Error).message}`);
  }
}

/**
 * Reserve question quota for the visitor and the originating network.
 */
export async function reserveQuestionQuota(
  actorId: string,
  ipHash: string,
  units: number = 1
): Promise<QuotaReservationResult> {
  return reserveCounterPair(
    actorId,
    ipHash,
    "questions",
    units,
    QUOTA_LIMITS.questionsPerDay,
    ANTI_ABUSE.ipQuestionsPerDay
  );
}

/**
 * Reserve AI extras quota (Overview summary / System diagram generations on cache miss).
 */
export async function reserveAiExtraQuota(
  actorId: string,
  ipHash: string,
  units: number = 1
): Promise<QuotaReservationResult> {
  return reserveCounterPair(
    actorId,
    ipHash,
    "aiextras",
    units,
    QUOTA_LIMITS.aiExtrasPerDay,
    ANTI_ABUSE.ipAiExtrasPerDay
  );
}

/**
 * Reserve digest generation quota for the visitor and the originating network.
 */
export async function reserveDigestQuota(
  actorId: string,
  ipHash: string,
  units: number = 1
): Promise<QuotaReservationResult> {
  return reserveCounterPair(
    actorId,
    ipHash,
    "digests",
    units,
    QUOTA_LIMITS.digestsPerDay,
    ANTI_ABUSE.ipDigestsPerDay
  );
}

/**
 * Refund quota counter on operation failure or early abort. Both the visitor
 * and (when supplied) the network counters are refunded.
 */
export async function refundCounter(
  actorId: string,
  counterType: CounterType,
  units: number = 1,
  ipHash?: string
): Promise<void> {
  const day = getUtcDayString();
  const actorKey = `q:${counterType}:${actorId}:${day}`;
  try {
    await redis.decrby(actorKey, units);
    if (ipHash) {
      await redis.decrby(`q:ip${counterType}:${ipHash}:${day}`, units);
    }
  } catch {
    // Non-fatal logging
  }
}

/**
 * Refund repo set member if opening failed after charging quota.
 */
export async function refundRepo(
  actorId: string,
  ipHash: string,
  repo: string
): Promise<void> {
  const day = getUtcDayString();
  const actorKey = `q:repos:${actorId}:${day}`;
  const ipKey = `q:iprepos:${ipHash}:${day}`;
  try {
    await Promise.all([
      redis.srem(actorKey, repo),
      redis.srem(ipKey, repo),
    ]);
  } catch {
    // Non-fatal logging
  }
}

/**
 * Reserve file cache bytes quota.
 */
export async function reserveCacheBytes(
  actorId: string,
  newBytes: number
): Promise<QuotaReservationResult> {
  const day = getUtcDayString();
  const ttl = getSecondsUntilUtcMidnight();
  const key = `q:cachebytes:${actorId}:${day}`;
  const limit = QUOTA_LIMITS.fileCacheBytesPerDay;

  try {
    const res = (await redis.eval(
      RESERVE_COUNTER_LUA,
      [key],
      [newBytes, limit, ttl]
    )) as [number, number];

    const allowed = res[0] === 1;
    const used = res[1];

    return { allowed, used, limit };
  } catch (err: unknown) {
    throw new Error(`QUOTA_BACKEND_DOWN: ${(err as Error).message}`);
  }
}

export interface QuotaSnapshot {
  repos: { used: number; limit: number; remaining: number };
  questions: { used: number; limit: number; remaining: number };
  aiExtras: { used: number; limit: number; remaining: number };
  digests: { used: number; limit: number; remaining: number };
  cacheBytes: { used: number; limit: number; remaining: number };
  resetAt: string;
}

/**
 * Get current quota usage summary for an actor.
 */
export async function getActorQuotaUsage(actorId: string): Promise<QuotaSnapshot> {
  const day = getUtcDayString();
  const reposKey = `q:repos:${actorId}:${day}`;
  const questionsKey = `q:questions:${actorId}:${day}`;
  const aiExtrasKey = `q:aiextras:${actorId}:${day}`;
  const digestsKey = `q:digests:${actorId}:${day}`;
  const cacheBytesKey = `q:cachebytes:${actorId}:${day}`;

  const tomorrow = new Date(Date.now() + (getSecondsUntilUtcMidnight() - 60) * 1000);

  try {
    const [reposCount, questionsCount, aiExtrasCount, digestsCount, cacheBytesCount] =
      await Promise.all([
        redis.scard(reposKey),
        redis.get<number>(questionsKey),
        redis.get<number>(aiExtrasKey),
        redis.get<number>(digestsKey),
        redis.get<number>(cacheBytesKey),
      ]);

    const reposUsed = reposCount || 0;
    const questionsUsed = Number(questionsCount || 0);
    const aiExtrasUsed = Number(aiExtrasCount || 0);
    const digestsUsed = Number(digestsCount || 0);
    const cacheBytesUsed = Number(cacheBytesCount || 0);

    return {
      repos: {
        used: reposUsed,
        limit: QUOTA_LIMITS.reposPerDay,
        remaining: Math.max(0, QUOTA_LIMITS.reposPerDay - reposUsed),
      },
      questions: {
        used: questionsUsed,
        limit: QUOTA_LIMITS.questionsPerDay,
        remaining: Math.max(0, QUOTA_LIMITS.questionsPerDay - questionsUsed),
      },
      aiExtras: {
        used: aiExtrasUsed,
        limit: QUOTA_LIMITS.aiExtrasPerDay,
        remaining: Math.max(0, QUOTA_LIMITS.aiExtrasPerDay - aiExtrasUsed),
      },
      digests: {
        used: digestsUsed,
        limit: QUOTA_LIMITS.digestsPerDay,
        remaining: Math.max(0, QUOTA_LIMITS.digestsPerDay - digestsUsed),
      },
      cacheBytes: {
        used: cacheBytesUsed,
        limit: QUOTA_LIMITS.fileCacheBytesPerDay,
        remaining: Math.max(0, QUOTA_LIMITS.fileCacheBytesPerDay - cacheBytesUsed),
      },
      resetAt: tomorrow.toISOString(),
    };
  } catch (err: unknown) {
    throw new Error(`QUOTA_BACKEND_DOWN: ${(err as Error).message}`);
  }
}
