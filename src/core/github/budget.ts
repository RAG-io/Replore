import { GLOBAL_BREAKERS } from "../config/limits";
import { redis } from "../redis/client";
import { RESERVE_COUNTER_LUA } from "../quota/lua";

export const GITHUB_OPERATION_ESTIMATES = {
  open: 6,
  fileView: 1,
  history: 3,
  analysis: 6,
  dailyRefresh: 65,
} as const;

export class GitHubBusyError extends Error {
  readonly code = "GITHUB_BUSY";
  readonly resetAt: string;

  constructor(resetAt: string) {
    super("GITHUB_BUSY: The shared GitHub request budget is temporarily exhausted.");
    this.resetAt = resetAt;
  }
}

function hourKey(date = new Date()): string {
  return date.toISOString().slice(0, 13).replace("T", "-");
}

function secondsUntilNextHour(date = new Date()): number {
  const next = new Date(date);
  next.setUTCMinutes(60, 0, 0);
  return Math.max(1, Math.ceil((next.getTime() - date.getTime()) / 1000) + 60);
}

export function githubBudgetResetAt(date = new Date()): string {
  const next = new Date(date);
  next.setUTCMinutes(60, 0, 0);
  return next.toISOString();
}

export interface GitHubBudgetReservation {
  reserved: number;
  bypassed: boolean;
  refundUnused(actualUnits: number): Promise<void>;
}

/** Reserve a single estimate for a logical operation, never per HTTP request. */
export async function reserveGitHubOperation(
  estimatedUnits: number,
  byokToken?: string,
  now = new Date()
): Promise<GitHubBudgetReservation> {
  if (byokToken) {
    return { reserved: 0, bypassed: true, refundUnused: async () => {} };
  }

  const key = `g:gh:${hourKey(now)}`;
  const result = (await redis.eval(RESERVE_COUNTER_LUA, [key], [
    estimatedUnits,
    GLOBAL_BREAKERS.githubHourlyCap,
    secondsUntilNextHour(now),
  ])) as [number, number];

  if (result[0] !== 1) {
    throw new GitHubBusyError(githubBudgetResetAt(now));
  }

  return {
    reserved: estimatedUnits,
    bypassed: false,
    async refundUnused(actualUnits: number): Promise<void> {
      const unused = Math.max(0, estimatedUnits - actualUnits);
      if (unused > 0) await redis.decrby(key, unused);
    },
  };
}
