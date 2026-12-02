import { beforeEach, describe, expect, it, vi } from "vitest";

const reposGet = vi.fn();
const redisGet = vi.fn();
const redisSet = vi.fn();
const reserveGitHubOperation = vi.fn();

vi.mock("../src/core/github/client", () => ({
  createOctokit: () => ({ rest: { repos: { get: reposGet } } }),
  wrapGitHubError: (error: unknown) => error,
  isRateLimitError: () => false,
}));
vi.mock("../src/core/redis/client", () => ({
  redis: { get: redisGet, set: redisSet },
}));
vi.mock("../src/core/github/budget", () => ({ reserveGitHubOperation }));

describe("canonical repository resolution", () => {
  beforeEach(() => {
    reposGet.mockReset();
    redisGet.mockReset();
    redisSet.mockReset();
    reserveGitHubOperation.mockReset();
    redisGet.mockResolvedValue(null);
    redisSet.mockResolvedValue("OK");
    reserveGitHubOperation.mockResolvedValue({
      reserved: 1,
      bypassed: false,
      refundUnused: vi.fn(),
    });
  });

  it("follows a GitHub redirect to the canonical full_name", async () => {
    reposGet.mockResolvedValue({
      data: {
        private: false,
        disabled: false,
        owner: { login: "facebook" },
        name: "react",
        full_name: "facebook/react",
        default_branch: "main",
        stargazers_count: 1,
        forks_count: 1,
        open_issues_count: 0,
        description: null,
        language: "JavaScript",
        archived: false,
        fork: false,
        size: 100,
        license: null,
        topics: [],
        homepage: null,
        created_at: "2020-01-01T00:00:00Z",
        pushed_at: null,
      },
    });

    const { resolveCanonicalRepo } = await import("../src/core/github/repo");
    const canonical = await resolveCanonicalRepo("react", "react");
    expect(canonical).toEqual({ owner: "facebook", repo: "react" });
    expect(reposGet).toHaveBeenCalledWith({ owner: "react", repo: "react" });
    expect(redisSet).toHaveBeenCalledWith(
      "gh:canonical:react/react",
      { owner: "facebook", repo: "react" },
      { ex: 86_400 }
    );
  });

  it("serves a cached slug for a day without another GitHub call", async () => {
    redisGet.mockResolvedValue({ owner: "facebook", repo: "react" });
    const { resolveCanonicalRepo } = await import("../src/core/github/repo");
    const canonical = await resolveCanonicalRepo("React", "React");
    expect(canonical).toEqual({ owner: "facebook", repo: "react" });
    expect(redisGet).toHaveBeenCalledWith("gh:canonical:react/react");
    expect(reposGet).not.toHaveBeenCalled();
    expect(reserveGitHubOperation).not.toHaveBeenCalled();
  });

  it("counts the uncached GitHub call against the shared hourly budget", async () => {
    reposGet.mockResolvedValue({
      data: {
        private: false,
        disabled: false,
        owner: { login: "facebook" },
        name: "react",
        default_branch: "main",
        stargazers_count: 1,
        forks_count: 1,
        open_issues_count: 0,
        description: null,
        language: "JavaScript",
        archived: false,
        fork: false,
        size: 100,
        license: null,
        topics: [],
        homepage: null,
        created_at: "2020-01-01T00:00:00Z",
        pushed_at: null,
      },
    });
    const { resolveCanonicalRepo } = await import("../src/core/github/repo");
    await resolveCanonicalRepo("react", "react");
    expect(reserveGitHubOperation).toHaveBeenCalledWith(1, undefined);
  });
});
