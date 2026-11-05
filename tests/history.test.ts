import { describe, expect, it, vi } from "vitest";

const reserveMock = vi.hoisted(() => vi.fn());
const refundMock = vi.hoisted(() => vi.fn());
const listCommits = vi.hoisted(() => vi.fn());
const listContributors = vi.hoisted(() => vi.fn());
const listReleases = vi.hoisted(() => vi.fn());
vi.mock("../src/core/github/budget", () => ({
  GITHUB_OPERATION_ESTIMATES: { history: 3 },
  reserveGitHubOperation: reserveMock,
}));
vi.mock("../src/core/github/client", () => ({
  createOctokit: () => ({ rest: { repos: { listCommits, listContributors, listReleases } } }),
  wrapGitHubError: (error: unknown) => error,
}));

import { getHistoryMeta } from "../src/core/github/history";

describe("history helper", () => {
  it("uses one three-unit reservation and caps typed outputs", async () => {
    refundMock.mockResolvedValue(undefined);
    reserveMock.mockResolvedValue({ refundUnused: refundMock });
    listCommits.mockResolvedValue({ data: Array.from({ length: 12 }, (_, index) => ({ sha: `sha-${index}`, commit: { message: `commit ${index}\nbody`, author: { date: "2026-11-05T00:00:00Z" } } })) });
    listContributors.mockResolvedValue({ data: Array.from({ length: 22 }, (_, index) => ({ login: `user-${index}`, contributions: index })) });
    listReleases.mockResolvedValue({ data: Array.from({ length: 12 }, (_, index) => ({ tag_name: `v${index}`, name: null, published_at: null, html_url: `https://github.com/acme/project/releases/${index}` })) });

    const result = await getHistoryMeta("acme", "project", "src/index.ts");
    expect(reserveMock).toHaveBeenCalledTimes(1);
    expect([listCommits, listContributors, listReleases].every((fn) => fn.mock.calls.length === 1)).toBe(true);
    expect(result.commits).toHaveLength(10);
    expect(result.contributors).toHaveLength(20);
    expect(result.releases).toHaveLength(10);
    expect(result.fileHistory).toHaveLength(10);
    expect(refundMock).toHaveBeenCalledWith(3);
  });
});
