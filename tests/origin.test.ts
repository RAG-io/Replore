import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { sameOriginError } from "../src/core/http/origin";

function request(url: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(url, { method: "POST", headers });
}

describe("same-origin guard for state-changing requests", () => {
  it("allows same-origin browser requests", () => {
    const result = sameOriginError(
      request("https://replore.app/api/feedback", {
        origin: "https://replore.app",
        host: "replore.app",
      })
    );
    expect(result).toBeNull();
  });

  it("rejects a different origin", () => {
    const result = sameOriginError(
      request("https://replore.app/api/feedback", {
        origin: "https://evil.example",
        host: "replore.app",
      })
    );
    expect(result?.status).toBe(403);
  });

  it("rejects a cross-site request even when Origin is absent", () => {
    const result = sameOriginError(
      request("https://replore.app/api/feedback", {
        "sec-fetch-site": "cross-site",
        host: "replore.app",
      })
    );
    expect(result?.status).toBe(403);
  });

  it("allows server-to-server callers that send no browser headers", () => {
    expect(sameOriginError(request("https://replore.app/api/feedback"))).toBeNull();
  });

  it("uses the forwarded host behind the platform proxy", () => {
    const result = sameOriginError(
      request("https://internal.vercel.app/api/feedback", {
        origin: "https://replore.app",
        host: "internal.vercel.app",
        "x-forwarded-host": "replore.app",
      })
    );
    expect(result).toBeNull();
  });

  it("rejects the literal null origin", () => {
    const result = sameOriginError(
      request("https://replore.app/api/feedback", {
        origin: "null",
        host: "replore.app",
      })
    );
    expect(result?.status).toBe(403);
  });
});
