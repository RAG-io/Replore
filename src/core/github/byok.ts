export const GITHUB_BYOK_HEADER = "authorization";

export function getGitHubByokToken(headers: Pick<Headers, "get">): string | undefined {
  const value = headers.get(GITHUB_BYOK_HEADER)?.trim();
  const match = value?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || undefined;
}

export function redactGitHubToken(value: string): string {
  return value.replace(/(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)/g, "[REDACTED_GITHUB_TOKEN]");
}
