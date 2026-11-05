export interface CpuUsageSnapshot {
  user: number;
  system: number;
}

/** Convert process.cpuUsage microsecond snapshots to a non-negative millisecond delta. */
export function cpuDeltaMs(start: CpuUsageSnapshot, end: CpuUsageSnapshot): number {
  const deltaMicros = Math.max(0, end.user - start.user) + Math.max(0, end.system - start.system);
  return Math.round(deltaMicros / 1000);
}

/** Shared CPU breaker key for the UTC calendar month of an indexing run. */
export function cpuMonthKey(date = new Date()): string {
  return `g:cpu:${date.toISOString().slice(0, 7)}`;
}
