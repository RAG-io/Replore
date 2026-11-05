import { afterEach, describe, expect, it, vi } from "vitest";
import { searchRepositories } from "../src/core/trending/github-search";

const item = {
  full_name: "acme/project", description: "Useful project", language: "TypeScript",
  stargazers_count: 50, forks_count: 2, created_at: "2026-11-01T00:00:00Z",
  pushed_at: "2026-11-02T00:00:00Z", html_url: "https://github.com/acme/project",
  fork: false, archived: false, mirror_url: null,
};

afterEach(() => vi.unstubAllGlobals());

describe("GitHub Search authentication and observability", () => {
  it("sends Authorization for the supplied shared-token canary and captures rate headers", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [item] }), {
      status: 200,
      headers: { "content-type": "application/json", "x-ratelimit-limit": "30", "x-ratelimit-remaining": "29", "x-ratelimit-reset": "1790000000" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await searchRepositories("week", "All", "ghp_CANARY123", new Date("2026-11-05T00:00:00Z"));
    const requestInit = fetchMock.mock.calls[0]![1] as RequestInit;
    const headers = new Headers(requestInit.headers);
    expect(headers.get("authorization")).toContain("ghp_CANARY123");
    expect(result.rateLimit).toMatchObject({ limit: 30, remaining: 29, retryAfter: null });
    expect(result.items).toHaveLength(1);
  });
});
