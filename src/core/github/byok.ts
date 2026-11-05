/** Dedicated visitor-key headers. Authorization is reserved for cron auth. */
export const GITHUB_BYOK_HEADER = "x-replore-github-token";
export const GEMINI_BYOK_HEADER = "x-replore-gemini-key";

export function getGitHubByokToken(headers: Pick<Headers, "get">): string | undefined {
  return getByokToken(headers, GITHUB_BYOK_HEADER);
}

export function getGeminiByokKey(headers: Pick<Headers, "get">): string | undefined {
  return getByokToken(headers, GEMINI_BYOK_HEADER);
}

function getByokToken(headers: Pick<Headers, "get">, header: string): string | undefined {
  const value = headers.get(header)?.trim();
  if (!value || value.length > 200 || /\s/.test(value)) return undefined;
  return value;
}

export function redactGitHubToken(value: string): string {
  return value.replace(/(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)/g, "[REDACTED_GITHUB_TOKEN]");
}
