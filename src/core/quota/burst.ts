import { redis } from "../redis/client";

/**
 * Burst limiter for abuse prevention.
 * Uses rolling minute buckets: rl:{actorOrIp}:{minute}:{bucket}
 * 30/min on expensive POSTs, 60/min on file/tree GETs.
 */
export async function checkBurstLimit(
  actorId: string,
  bucket: string,
  limit = 30
): Promise<{ allowed: boolean; remaining: number; resetSec: number }> {
  const minute = Math.floor(Date.now() / 60000);
  const key = `rl:${actorId}:${minute}:${bucket}`;

  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, 60);
    }

    const allowed = count <= limit;
    const resetSec = 60 - (Math.floor(Date.now() / 1000) % 60);

    return {
      allowed,
      remaining: Math.max(0, limit - count),
      resetSec,
    };
  } catch {
    // Fail open if Redis has transient network issue for burst limiter
    return { allowed: true, remaining: limit, resetSec: 60 };
  }
}

