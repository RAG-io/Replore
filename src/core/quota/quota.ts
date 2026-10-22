import { redis } from "../redis/client";
import { RESERVE_COUNTER_LUA, RESERVE_SET_MEMBER_LUA } from "./lua";
import { QUOTA_LIMITS } from "../config/limits";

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
  const tomorrow = new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1,
    0, 0, 0, 0
  ));
  return Math.ceil((tomorrow.getTime() - date.getTime()) / 1000) + 60;
}

export interface QuotaReservationResult {
  allowed: boolean;
  used: number;
  limit: number;
  charged?: boolean;
}

/**
 * Reserve repository opening quota (set member, idempotent for already opened repos).
 */
export async function reserveRepoQuota(
  actorId: string,
  isAnon: boolean,
  repo: string
): Promise<QuotaReservationResult> {
  const day = getUtcDayString();
  const ttl = getSecondsUntilUtcMidnight();
  const key = `q:repos:${actorId}:${day}`;
  const limit = isAnon ? QUOTA_LIMITS.anon.reposPerDay : QUOTA_LIMITS.loggedIn.reposPerDay;

  try {
    const res = await redis.eval(
      RESERVE_SET_MEMBER_LUA,
      [key],
      [repo, limit, ttl]
    ) as [number, number, number];

    const allowed = res[0] === 1;
    const used = res[1];
    const charged = res[2] === 1;

    return { allowed, used, limit, charged };
  } catch (err: unknown) {
    throw new Error(`QUOTA_BACKEND_DOWN: ${(err as Error).message}`);
  }
}

/**
 * Reserve question quota (Lite = 1, Deep = 2 units).
 */
export async function reserveQuestionQuota(
  actorId: string,
  isAnon: boolean,
  isDeep: boolean = false
): Promise<QuotaReservationResult> {
  const day = getUtcDayString();
  const ttl = getSecondsUntilUtcMidnight();
  const key = `q:questions:${actorId}:${day}`;
  const units = isDeep ? 2 : 1;
  const limit = isAnon ? QUOTA_LIMITS.anon.questionsPerDay : QUOTA_LIMITS.loggedIn.questionsPerDay;

  try {
    const res = await redis.eval(
      RESERVE_COUNTER_LUA,
      [key],
      [units, limit, ttl]
    ) as [number, number];

    const allowed = res[0] === 1;
    const used = res[1];

    return { allowed, used, limit };
  } catch (err: unknown) {
    throw new Error(`QUOTA_BACKEND_DOWN: ${(err as Error).message}`);
  }
}

/**
 * Reserve guide quota (playbooks, issue explainers, etc.).
 */
export async function reserveGuideQuota(
  actorId: string,
  isAnon: boolean
): Promise<QuotaReservationResult> {
  const day = getUtcDayString();
  const ttl = getSecondsUntilUtcMidnight();
  const key = `q:guides:${actorId}:${day}`;
  const limit = isAnon ? QUOTA_LIMITS.anon.guidesPerDay : QUOTA_LIMITS.loggedIn.guidesPerDay;

  try {
    const res = await redis.eval(
      RESERVE_COUNTER_LUA,
      [key],
      [1, limit, ttl]
    ) as [number, number];

    const allowed = res[0] === 1;
    const used = res[1];

    return { allowed, used, limit };
  } catch (err: unknown) {
    throw new Error(`QUOTA_BACKEND_DOWN: ${(err as Error).message}`);
  }
}

/**
 * Refund quota counter on operation failure.
 */
export async function refundCounter(
  actorId: string,
  counterType: "questions" | "guides",
  units: number
): Promise<void> {
  const day = getUtcDayString();
  const key = `q:${counterType}:${actorId}:${day}`;
  try {
    await redis.decrby(key, units);
  } catch {
    // Non-fatal logging
  }
}

/**
 * Refund repo set member if opening failed after charge.
 */
export async function refundRepo(
  actorId: string,
  repo: string
): Promise<void> {
  const day = getUtcDayString();
  const key = `q:repos:${actorId}:${day}`;
  try {
    await redis.srem(key, repo);
  } catch {
    // Non-fatal logging
  }
}

/**
 * Reserve file cache bytes quota.
 */
export async function reserveCacheBytes(
  actorId: string,
  isAnon: boolean,
  newBytes: number
): Promise<QuotaReservationResult> {
  const day = getUtcDayString();
  const ttl = getSecondsUntilUtcMidnight();
  const key = `q:cachebytes:${actorId}:${day}`;
  const limit = isAnon ? QUOTA_LIMITS.anon.fileCacheBytesPerDay : QUOTA_LIMITS.loggedIn.fileCacheBytesPerDay;

  try {
    const res = await redis.eval(
      RESERVE_COUNTER_LUA,
      [key],
      [newBytes, limit, ttl]
    ) as [number, number];

    const allowed = res[0] === 1;
    const used = res[1];

    return { allowed, used, limit };
  } catch (err: unknown) {
    throw new Error(`QUOTA_BACKEND_DOWN: ${(err as Error).message}`);
  }
}

export interface QuotaSnapshot {
  tier: "user" | "anon";
  repos: { used: number; limit: number; remaining: number };
  questions: { used: number; limit: number; remaining: number };
  guides: { used: number; limit: number; remaining: number };
  cacheBytes: { used: number; limit: number; remaining: number };
  resetAt: string;
}

/**
 * Get current quota usage summary for an actor.
 */
export async function getActorQuotaUsage(
  actorId: string,
  isAnon: boolean
): Promise<QuotaSnapshot> {
  const day = getUtcDayString();
  const reposKey = `q:repos:${actorId}:${day}`;
  const questionsKey = `q:questions:${actorId}:${day}`;
  const guidesKey = `q:guides:${actorId}:${day}`;
  const cacheBytesKey = `q:cachebytes:${actorId}:${day}`;

  const limits = isAnon ? QUOTA_LIMITS.anon : QUOTA_LIMITS.loggedIn;
  const tomorrow = new Date(Date.now() + (getSecondsUntilUtcMidnight() - 60) * 1000);

  try {
    const [reposCount, questionsCount, guidesCount, cacheBytesCount] = await Promise.all([
      redis.scard(reposKey),
      redis.get<number>(questionsKey),
      redis.get<number>(guidesKey),
      redis.get<number>(cacheBytesKey),
    ]);

    const reposUsed = reposCount || 0;
    const questionsUsed = Number(questionsCount || 0);
    const guidesUsed = Number(guidesCount || 0);
    const cacheBytesUsed = Number(cacheBytesCount || 0);

    return {
      tier: isAnon ? "anon" : "user",
      repos: {
        used: reposUsed,
        limit: limits.reposPerDay,
        remaining: Math.max(0, limits.reposPerDay - reposUsed),
      },
      questions: {
        used: questionsUsed,
        limit: limits.questionsPerDay,
        remaining: Math.max(0, limits.questionsPerDay - questionsUsed),
      },
      guides: {
        used: guidesUsed,
        limit: limits.guidesPerDay,
        remaining: Math.max(0, limits.guidesPerDay - guidesUsed),
      },
      cacheBytes: {
        used: cacheBytesUsed,
        limit: limits.fileCacheBytesPerDay,
        remaining: Math.max(0, limits.fileCacheBytesPerDay - cacheBytesUsed),
      },
      resetAt: tomorrow.toISOString(),
    };
  } catch (err: unknown) {
    throw new Error(`QUOTA_BACKEND_DOWN: ${(err as Error).message}`);
  }
}

