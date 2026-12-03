import { describe, expect, it } from "vitest";
import { checkEnv, formatEnvCheck, type EnvRecord } from "../src/core/config/env-check";

const VALID: EnvRecord = {
  COOKIE_SECRET: "a".repeat(40),
  DATABASE_URL: "postgresql://user:pass@ep-example-pooler.us-east-2.aws.neon.tech/db?sslmode=require",
  DATABASE_URL_UNPOOLED: "postgresql://user:pass@ep-example.us-east-2.aws.neon.tech/db?sslmode=require",
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "upstash-token-value",
  GITHUB_SERVER_PAT: "github-token-value",
  GEMINI_API_KEY: "gemini-key-value",
  GEMINI_MODEL: "gemini-flash-lite-latest",
  FALLBACK_MODEL: "openai/gpt-oss-120b",
  CRON_SECRET: "c".repeat(20),
  NEXT_PUBLIC_APP_URL: "https://replore.example",
};

function statusFor(env: EnvRecord, name: string): string | undefined {
  return checkEnv(env).rows.find((row) => row.name === name)?.status;
}

describe("checkEnv", () => {
  it("passes a complete production environment", () => {
    const result = checkEnv(VALID);

    expect(result.ok).toBe(true);
    expect(result.problems).toBe(0);
    expect(result.rows.every((row) => row.status === "OK")).toBe(true);
  });

  it("reports missing required variables without printing their names' values", () => {
    const env = { ...VALID, COOKIE_SECRET: "", DATABASE_URL: undefined };
    const result = checkEnv(env);

    expect(result.ok).toBe(false);
    expect(statusFor(env, "COOKIE_SECRET")).toBe("MISSING");
    expect(statusFor(env, "DATABASE_URL")).toBe("MISSING");
  });

  it("accepts GITHUB_TOKEN as an alias for GITHUB_SERVER_PAT", () => {
    const env = { ...VALID, GITHUB_SERVER_PAT: "", GITHUB_TOKEN: "alias-token" };
    const result = checkEnv(env);

    expect(result.ok).toBe(true);
    const row = result.rows.find((item) => item.name === "GITHUB_SERVER_PAT");
    expect(row?.status).toBe("OK");
    expect(row?.detail).toContain("GITHUB_TOKEN");
  });

  it("rejects a short cookie secret and a short cron secret", () => {
    const env = { ...VALID, COOKIE_SECRET: "short", CRON_SECRET: "tiny" };
    const result = checkEnv(env);

    expect(result.ok).toBe(false);
    expect(statusFor(env, "COOKIE_SECRET")).toBe("INVALID");
    expect(statusFor(env, "CRON_SECRET")).toBe("INVALID");
  });

  it("rejects the development cookie placeholder", () => {
    const env = {
      ...VALID,
      COOKIE_SECRET: "replore-dev-secret-key-at-least-32-chars-long",
    };

    expect(statusFor(env, "COOKIE_SECRET")).toBe("INVALID");
  });

  it("requires an https canonical URL", () => {
    const env = { ...VALID, NEXT_PUBLIC_APP_URL: "http://replore.example" };

    expect(statusFor(env, "NEXT_PUBLIC_APP_URL")).toBe("INVALID");
  });

  it("rejects a localhost canonical URL in production", () => {
    const env = { ...VALID, NEXT_PUBLIC_APP_URL: "https://localhost:3000" };

    expect(statusFor(env, "NEXT_PUBLIC_APP_URL")).toBe("INVALID");
  });

  it("requires DATABASE_URL to be pooled and DATABASE_URL_UNPOOLED to be direct", () => {
    const env = {
      ...VALID,
      DATABASE_URL: "postgresql://user:pass@ep-example.us-east-2.aws.neon.tech/db",
      DATABASE_URL_UNPOOLED: "postgresql://user:pass@ep-example-pooler.us-east-2.aws.neon.tech/db",
    };

    expect(statusFor(env, "DATABASE_URL")).toBe("INVALID");
    expect(statusFor(env, "DATABASE_URL_UNPOOLED")).toBe("INVALID");
  });

  it("rejects identical pooled and direct connection strings", () => {
    const env = { ...VALID, DATABASE_URL_UNPOOLED: VALID.DATABASE_URL };

    expect(statusFor(env, "DATABASE_URL_UNPOOLED")).toBe("INVALID");
  });

  it("requires explicit model names", () => {
    const env = { ...VALID, GEMINI_MODEL: "", FALLBACK_MODEL: "" };

    expect(statusFor(env, "GEMINI_MODEL")).toBe("MISSING");
    expect(statusFor(env, "FALLBACK_MODEL")).toBe("MISSING");
  });

  it("marks a present optional variable invalid when its value is malformed", () => {
    const env = { ...VALID, MAX_SOURCE_MB: "not-a-number" };

    expect(statusFor(env, "MAX_SOURCE_MB")).toBe("INVALID");
  });

  it("never includes a secret value in the result or the rendered table", () => {
    const secret = "unique-secret-value-that-must-not-leak-123456";
    const env = { ...VALID, COOKIE_SECRET: secret, CRON_SECRET: secret };
    const result = checkEnv(env);
    const output = formatEnvCheck(result);

    expect(JSON.stringify(result)).not.toContain(secret);
    expect(output).not.toContain(secret);
  });
});
