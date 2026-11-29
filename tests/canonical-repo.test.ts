import { beforeEach, describe, expect, it, vi } from "vitest";

const reposGet = vi.fn();

vi.mock("../src/core/github/client", () => ({
  createOctokit: () => ({ rest: { repos: { get: reposGet } } }),
  wrapGitHubError: (error: unknown) => error,
  isRateLimitError: () => false,
}));

describe("canonical repository resolution", () => {
  beforeEach(() => {
    reposGet.mockReset();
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
  });
});
