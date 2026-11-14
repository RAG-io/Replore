/**
 * Replore — Secret and Key Redaction Utility (§8.10 / §12).
 *
 * Ensures BYOK keys, server keys, and token patterns never appear in:
 * - Error messages thrown to callers
 * - Server logs or console output
 * - Database telemetry (llm_calls)
 * - Cache keys or client responses
 */

export function redactSecrets(text: string, customKey?: string): string {
  if (!text) return "";
  let result = text;

  // 1. Redact specific custom key if provided (exact match, including test canary keys)
  if (customKey && customKey.trim().length > 0) {
    const trimmed = customKey.trim();
    result = result.split(trimmed).join("[REDACTED_API_KEY]");
  }

  // 2. Google Gemini API keys (AIza... and canary format)
  result = result.replace(/AIza[0-9A-Za-z-_]{10,}/g, "[REDACTED_GEMINI_KEY]");

  // 3. GitHub PAT tokens (classic ghp_... and fine-grained github_pat_...)
  result = result.replace(
    /(?:gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{15,})/g,
    "[REDACTED_GITHUB_TOKEN]"
  );

  // 4. OpenAI / Groq / OpenRouter sk-... keys
  result = result.replace(/sk-[A-Za-z0-9-_]{15,}/g, "[REDACTED_API_KEY]");

  // 5. Authorization Bearer headers in error strings or traces
  result = result.replace(/Bearer\s+[A-Za-z0-9-._~+/]+=*/gi, "Bearer [REDACTED_TOKEN]");

  return result;
}

export function sanitizeErrorMessage(err: unknown, customKey?: string): string {
  const rawMsg = err instanceof Error ? err.message : String(err);
  return redactSecrets(rawMsg, customKey);
}

