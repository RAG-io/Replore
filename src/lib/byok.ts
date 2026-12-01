/**
 * Browser-side BYOK helpers. Keys live only in localStorage and are attached
 * to the requests that can actually use them. The server never persists them.
 */

export const GITHUB_TOKEN_STORAGE_KEY = "replore_github_token";
export const GEMINI_KEY_STORAGE_KEY = "replore_gemini_api_key";

export const GITHUB_BYOK_HEADER = "x-replore-github-token";
export const GEMINI_BYOK_HEADER = "x-replore-gemini-key";

function readStoredKey(key: string): string | null {
  if (typeof window === "undefined") return null;
  const value = window.localStorage.getItem(key)?.trim();
  return value ? value : null;
}

/** Headers for routes that call GitHub (open, tree, file, digest, overview). */
export function githubByokHeaders(): Record<string, string> {
  const token = readStoredKey(GITHUB_TOKEN_STORAGE_KEY);
  return token ? { [GITHUB_BYOK_HEADER]: token } : {};
}

/** Headers for routes that call the LLM (chat, overview AI, system design). */
export function geminiByokHeaders(): Record<string, string> {
  const key = readStoredKey(GEMINI_KEY_STORAGE_KEY);
  return key ? { [GEMINI_BYOK_HEADER]: key } : {};
}
