const STORAGE_KEY = "replore:star-prompt";

export interface StarPromptState {
  dismissedAt?: number;
  starredAt?: number;
}

/**
 * Reads the remembered state of the star prompt.
 *
 * Returns null when browser storage is unavailable, which callers treat as
 * "do not prompt" so a blocked-storage visitor is never nagged on every visit.
 */
export function readStarPromptState(): StarPromptState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const value = parsed as StarPromptState;
    return {
      dismissedAt: typeof value.dismissedAt === "number" ? value.dismissedAt : undefined,
      starredAt: typeof value.starredAt === "number" ? value.starredAt : undefined,
    };
  } catch {
    return null;
  }
}

export function isStarPromptSuppressed(state: StarPromptState | null): boolean {
  return !state || Boolean(state.dismissedAt || state.starredAt);
}

function writeStarPromptState(state: StarPromptState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore blocked or full storage.
  }
}

/** Remembers that the visitor dismissed the prompt. */
export function dismissStarPrompt(): void {
  writeStarPromptState({ ...(readStarPromptState() ?? {}), dismissedAt: Date.now() });
}

/** Remembers that the visitor opened the GitHub repository from the prompt. */
export function markStarPromptStarred(): void {
  writeStarPromptState({ ...(readStarPromptState() ?? {}), starredAt: Date.now() });
}

/** Clears the prompt state, for example from "clear local browser data". */
export function clearStarPrompt(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore blocked storage.
  }
}
