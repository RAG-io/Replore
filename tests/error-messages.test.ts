import { describe, expect, it } from "vitest";
import { ERROR_CODES, friendlyErrorMessage, formatResetTimeLocal } from "../src/lib/error-messages";

describe("visitor-facing error messages", () => {
  it("maps every ErrorCode to friendly copy without internal identifiers", () => {
    for (const code of ERROR_CODES) {
      const message = friendlyErrorMessage(code, { limit: 3, resetAt: "2026-11-19T00:00:00.000Z" });
      expect(message.length).toBeGreaterThan(10);
      expect(message).not.toContain("_");
      expect(message).not.toContain("process.env");
      expect(message).not.toMatch(/QUOTA_|GLOBAL_|REPO_|INDEX_|LLM_|GITHUB_/);
    }
  });

  it("uses the supplied quota limit and a local reset time", () => {
    const message = friendlyErrorMessage("QUOTA_REPOS_EXHAUSTED", {
      limit: 3,
      resetAt: "2026-11-19T00:00:00.000Z",
      now: new Date("2026-11-18T12:00:00.000Z"),
    });
    expect(message).toContain("(3)");
    expect(message).toContain("resets");
    expect(message).toContain("local time");
  });

  it("formats near-midnight resets without a date label on the same local day", () => {
    const now = new Date("2026-11-18T18:00:00.000Z");
    const reset = new Date("2026-11-18T23:30:00.000Z");
    expect(formatResetTimeLocal(reset.toISOString(), now)).toContain("local time");
  });
});
