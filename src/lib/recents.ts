export interface RecentRepo {
  owner: string;
  repo: string;
  ts: number;
}

const STORAGE_KEY = "replore:recents";
const MAX_RECENTS = 12;
export const RECENTS_UPDATED_EVENT = "replore:recents-updated";
export const QUOTA_UPDATED_EVENT = "replore:quota-updated";

/**
 * Safely retrieves recent repositories from localStorage.
 * Tolerates disabled or blocked browser storage.
 */
export function getRecents(): RecentRepo[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentRepo =>
        Boolean(item) &&
        typeof item.owner === "string" &&
        typeof item.repo === "string" &&
        typeof item.ts === "number"
    );
  } catch {
    return [];
  }
}

/**
 * Adds or bumps a repository in recents (up to 12 items).
 */
export function addRecent(owner: string, repo: string): void {
  if (typeof window === "undefined") return;
  try {
    const current = getRecents();
    // Filter out duplicate
    const filtered = current.filter(
      (r) => !(r.owner.toLowerCase() === owner.toLowerCase() && r.repo.toLowerCase() === repo.toLowerCase())
    );
    const updated: RecentRepo[] = [
      { owner, repo, ts: Date.now() },
      ...filtered,
    ].slice(0, MAX_RECENTS);

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(RECENTS_UPDATED_EVENT));
  } catch {
    // Ignore storage failure (e.g. quota exceeded or incognito block)
  }
}

/**
 * Clears all recent repositories.
 */
export function clearRecents(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(RECENTS_UPDATED_EVENT));
  } catch {
    // Ignore
  }
}
