import { beforeEach, describe, expect, it, vi } from "vitest";

const redisMock = vi.hoisted(() => ({ eval: vi.fn(), decrby: vi.fn(), get: vi.fn(), set: vi.fn() }));
const searchMock = vi.hoisted(() => vi.fn());
vi.mock("../src/core/redis/client", () => ({ redis: redisMock }));
vi.mock("../src/core/trending/github-search", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/core/trending/github-search")>(),
  searchRepositories: searchMock,
}));

import { reserveGitHubOperation, GitHubBusyError } from "../src/core/github/budget";
import { buildRepositorySearchQuery, GitHubSearchError } from "../src/core/trending/github-search";
import { filterTrendingRepos } from "../src/core/trending/quality-filter";
import { GITHUB_BYOK_HEADER, getGitHubByokToken, redactGitHubToken } from "../src/core/github/byok";
import { GET as getTrending } from "../src/app/api/trending/route";
import { refreshTrending } from "../src/core/trending/refresh";
import { NextRequest } from "next/server";

beforeEach(() => {
  redisMock.eval.mockReset();
  redisMock.decrby.mockReset();
  redisMock.get.mockReset();
  searchMock.mockReset();
});

const item = {
  full_name: "acme/project", description: "Useful project", language: "TypeScript", stargazers_count: 50, forks_count: 2,
  created_at: "2026-11-01T00:00:00Z", pushed_at: "2026-11-02T00:00:00Z", html_url: "https://github.com/acme/project", fork: false, archived: false, mirror_url: null,
};

describe("daily repository-ranking snapshots", () => {
  it("builds exact week, month, popular and C++ queries", () => {
    const now = new Date("2026-11-05T00:00:00Z");
    expect(buildRepositorySearchQuery("week", "All", now)).toBe("created:>2026-10-29 archived:false mirror:false is:public");
    expect(buildRepositorySearchQuery("month", "C++", now)).toBe('created:>2026-10-06 archived:false mirror:false is:public language:"C++"');
    expect(buildRepositorySearchQuery("popular", "All", now)).toBe("pushed:>2026-10-06 stars:>5000 archived:false mirror:false is:public");
  });

  it("removes invalid, low-quality and forked search rows", () => {
    const result = filterTrendingRepos([
      item,
      { ...item, full_name: "acme/no-description", description: "" },
      { ...item, full_name: "acme/low", stargazers_count: 1 },
      { ...item, full_name: "acme/fork", fork: true },
      { ...item, full_name: "acme/archived", archived: true },
    ]);
    expect(result).toEqual([expect.objectContaining({ fullName: "acme/project" })]);
  });

  it("marks a rate-limited refresh as partial and skips remaining snapshots", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 65]);
    searchMock.mockRejectedValueOnce(Object.assign(new Error("GITHUB_RATE_LIMITED"), { status: 429 }));
    const result = await refreshTrending(new Date("2026-11-05T00:00:00Z"));
    expect(result.partial).toBe(true);
    expect(result.failed).toEqual(["trending:week:All"]);
    expect(result.skipped).not.toHaveLength(0);
    expect(result.remaining).toEqual([]);
  });

  it("aborts immediately when Search reports the unauthenticated 10 request limit", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 65]);
    searchMock.mockResolvedValueOnce({
      items: Array.from({ length: 5 }, (_, index) => ({ ...item, full_name: `acme/project-${index}` })),
      rateLimit: { limit: 10, remaining: 9, reset: null, retryAfter: null },
    });
    const result = await refreshTrending(new Date("2026-11-05T00:00:00Z"));
    expect(result).toMatchObject({ partial: true, authenticated: false, error: "Search requests are unauthenticated" });
    expect(result.refreshed).toEqual([]);
    expect(result.skipped).not.toHaveLength(0);
  });

  it("paces combinations and stops before starting new work after the time budget", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 65]);
    let elapsed = 0;
    const sleeps: number[] = [];
    const result = await refreshTrending(new Date("2026-11-05T00:00:00Z"), {
      nowMs: () => elapsed,
      sleep: async (ms) => { sleeps.push(ms); elapsed = 241_000; },
      search: async () => ({
        items: Array.from({ length: 5 }, (_, index) => ({ ...item, full_name: `acme/project-${index}` })),
        rateLimit: { limit: 30, remaining: 29, reset: null, retryAfter: null },
      }),
    });
    expect(sleeps).toEqual([2500]);
    expect(result).toMatchObject({ partial: true, refreshed: ["trending:week:All"] });
    expect(result.remaining[0]).toBe("trending:week:JavaScript");
  });

  it("waits once for a short Search retry-after before continuing", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 65]);
    let elapsed = 0; let calls = 0;
    const sleeps: number[] = [];
    const result = await refreshTrending(new Date("2026-11-05T00:00:00Z"), {
      nowMs: () => elapsed,
      sleep: async (ms) => { sleeps.push(ms); elapsed = 241_000; },
      search: async () => {
        calls++;
        if (calls === 1) throw new GitHubSearchError("GITHUB_RATE_LIMITED", 429, { limit: 30, remaining: 0, reset: null, retryAfter: 1 });
        return { items: Array.from({ length: 5 }, (_, index) => ({ ...item, full_name: `acme/retry-${index}` })), rateLimit: { limit: 30, remaining: 29, reset: null, retryAfter: null } };
      },
    });
    expect(calls).toBe(2);
    expect(sleeps).toEqual([1000, 2500]);
    expect(result.refreshed).toEqual(["trending:week:All"]);
  });
});

describe("shared GitHub operation budget", () => {
  it("reserves and refunds unused shared units", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 6]);
    const reservation = await reserveGitHubOperation(6, undefined, new Date("2026-11-05T10:00:00Z"));
    await reservation.refundUnused(2);
    expect(redisMock.eval).toHaveBeenCalledOnce();
    expect(redisMock.decrby).toHaveBeenCalledWith("g:gh:2026-11-05-10", 4);
  });

  it("returns GITHUB_BUSY at the shared cap", async () => {
    redisMock.eval.mockResolvedValueOnce([0, 3500]);
    await expect(reserveGitHubOperation(1, undefined, new Date("2026-11-05T10:00:00Z"))).rejects.toBeInstanceOf(GitHubBusyError);
  });

  it("bypasses the shared counter for a visitor token", async () => {
    const reservation = await reserveGitHubOperation(3, "github_pat_example", new Date("2026-11-05T10:00:00Z"));
    expect(reservation.bypassed).toBe(true);
    expect(redisMock.eval).not.toHaveBeenCalled();
  });

  it("uses a new key at the UTC hour rollover", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 1]);
    await reserveGitHubOperation(1, undefined, new Date("2026-11-05T11:00:00Z"));
    expect(redisMock.eval).toHaveBeenCalledWith(expect.any(String), ["g:gh:2026-11-05-11"], expect.any(Array));
  });
});

describe("GitHub visitor-token safety", () => {
  it("reads only the dedicated BYOK header and redacts tokens", () => {
    expect(getGitHubByokToken({ get: (name) => name === GITHUB_BYOK_HEADER ? "ghp_CANARY123" : null })).toBe("ghp_CANARY123");
    expect(getGitHubByokToken({ get: (name) => name === "authorization" ? "Bearer ghp_CANARY123" : null })).toBeUndefined();
    expect(redactGitHubToken("token github_pat_abcdef123 failed")).toBe("token [REDACTED_GITHUB_TOKEN] failed");
  });
});

describe("read-only ranking snapshot API", () => {
  it("returns a snapshot with one Redis read", async () => {
    redisMock.get.mockResolvedValueOnce({ items: [{ fullName: "acme/project", description: "Useful", language: "TypeScript", stars: 50, forks: 2, createdAt: "2026-11-01T00:00:00Z", pushedAt: null, url: "https://github.com/acme/project" }], fetchedAt: new Date().toISOString(), snapshotDate: "2026-11-05" });
    const response = await getTrending(new NextRequest("http://localhost/api/trending?period=week&language=TypeScript"));
    expect(response.status).toBe(200);
    expect(redisMock.get).toHaveBeenCalledTimes(1);
    expect(redisMock.get).toHaveBeenCalledWith("trending:week:TypeScript");
  });

  it("marks an old snapshot stale without touching GitHub", async () => {
    redisMock.get.mockResolvedValueOnce({ items: [], fetchedAt: new Date(Date.now() - 37 * 60 * 60 * 1000).toISOString(), snapshotDate: "2026-11-03" });
    const response = await getTrending(new NextRequest("http://localhost/api/trending?period=week&language=All"));
    expect(response.status).toBe(200);
    expect((await response.json()).stale).toBe(true);
    expect(searchMock).not.toHaveBeenCalled();
  });

  it("returns TRENDING_UNAVAILABLE for a missing snapshot", async () => {
    redisMock.get.mockResolvedValueOnce(null);
    const response = await getTrending(new NextRequest("http://localhost/api/trending?period=week&language=All"));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "TRENDING_UNAVAILABLE" } });
  });

  it("rejects invalid period and language before Redis", async () => {
    const response = await getTrending(new NextRequest("http://localhost/api/trending?period=today&language=Unknown"));
    expect(response.status).toBe(400);
    expect(redisMock.get).not.toHaveBeenCalled();
  });
});
