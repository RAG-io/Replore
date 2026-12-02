import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
}));

vi.mock("../src/core/config/env", () => ({
  env: { GEMINI_MODEL: "test-model" },
}));
vi.mock("../src/core/github/client", () => ({
  createOctokit: () => ({ request: mocks.request }),
}));

import { POST } from "../src/app/api/settings/test-key/route";

const CANARY = "AIza_CANARY_SECRET_VALUE";

function request(provider: string, headers: Record<string, string>): NextRequest {
  return new NextRequest("http://localhost:3000/api/settings/test-key", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ provider }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("POST /api/settings/test-key", () => {
  it("verifies a Gemini key without echoing it", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request("gemini", { "x-replore-gemini-key": CANARY }));
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ ok: true, provider: "gemini" });
    expect(text).not.toContain(CANARY);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/models/test-model"),
      expect.objectContaining({ headers: { "x-goog-api-key": CANARY } })
    );
  });

  it("does not echo a rejected Gemini key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 400 })));

    const response = await POST(request("gemini", { "x-replore-gemini-key": CANARY }));
    const text = await response.text();

    expect(response.status).toBe(400);
    expect(text).not.toContain(CANARY);
    expect(JSON.parse(text).error.code).toBe("LLM_UNAVAILABLE");
  });

  it("verifies a GitHub token without echoing it", async () => {
    mocks.request.mockResolvedValue({ data: {} });

    const response = await POST(
      request("github", { "x-replore-github-token": "ghp_CANARY_TOKEN" })
    );
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(mocks.request).toHaveBeenCalledWith("GET /rate_limit");
    expect(text).not.toContain("ghp_CANARY_TOKEN");
  });

  it("rejects a missing key before calling a provider", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request("gemini", {}));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
