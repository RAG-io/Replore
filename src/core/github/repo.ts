import { createOctokit, wrapGitHubError } from "./client";
import { redis } from "../redis/client";
import { reserveGitHubOperation } from "./budget";

export interface RepoMetadata {
  owner: string;
  repo: string;
  defaultBranch: string;
  stars: number;
  forks: number;
  openIssuesCount: number;
  description: string | null;
  language: string | null;
  archived: boolean;
  isFork: boolean;
  sizeKb: number;
  license: string | null;
  topics: string[];
  homepage: string | null;
  createdAt: string;
  pushedAt: string | null;
}

export async function getRepo(owner: string, repo: string, token?: string): Promise<RepoMetadata> {
  const octokit = createOctokit(token);

  try {
    const { data } = await octokit.rest.repos.get({
      owner,
      repo,
    });

    if (data.private) {
      throw new Error("REPO_PRIVATE_UNSUPPORTED: Private repositories are not supported in Replore v1");
    }

    if (data.disabled) {
      throw new Error("REPO_NOT_FOUND: Repository is disabled");
    }

    return {
      owner: data.owner.login,
      repo: data.name,
      defaultBranch: data.default_branch,
      stars: data.stargazers_count,
      forks: data.forks_count,
      openIssuesCount: data.open_issues_count,
      description: data.description,
      language: data.language,
      archived: data.archived,
      isFork: data.fork,
      sizeKb: data.size,
      license: data.license?.spdx_id ?? data.license?.name ?? null,
      topics: data.topics ?? [],
      homepage: data.homepage,
      createdAt: data.created_at,
      pushedAt: data.pushed_at,
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith("REPO_")) {
      throw err;
    }
    const status = (err as { status?: number }).status;
    if (status === 404) {
      throw new Error(`REPO_NOT_FOUND: Repository ${owner}/${repo} not found on GitHub`);
    }
    throw wrapGitHubError(err);
  }
}

export async function resolveCommitSha(owner: string, repo: string, ref?: string, token?: string): Promise<string> {
  const octokit = createOctokit(token);

  let targetRef = ref;
  if (!targetRef) {
    const repoData = await getRepo(owner, repo, token);
    targetRef = repoData.defaultBranch;
  }

  try {
    const response = await octokit.request("GET /repos/{owner}/{repo}/commits/{ref}", {
      owner,
      repo,
      ref: targetRef,
      headers: { accept: "application/vnd.github.sha" },
    });
    const data: unknown = response.data;
    if (typeof data === "string") return data.trim();
    const fallback = await octokit.rest.repos.getBranch({ owner, repo, branch: targetRef });
    return fallback.data.commit.sha;
  } catch (err: unknown) {
    const status = (err as { status?: number }).status;
    if (status === 404) {
      throw new Error(`REPO_NOT_FOUND: Reference ${targetRef} not found in ${owner}/${repo}`);
    }
    throw wrapGitHubError(err);
  }
}

export async function getBranches(owner: string, repo: string, token?: string): Promise<string[]> {
  const octokit = createOctokit(token);
  const { data } = await octokit.rest.repos.listBranches({
    owner,
    repo,
    per_page: 100,
  });
  return data.map((b) => b.name);
}

export async function getRepoLanguages(
  owner: string,
  repo: string,
  token?: string
): Promise<Record<string, number>> {
  const octokit = createOctokit(token);
  try {
    const { data } = await octokit.rest.repos.listLanguages({
      owner,
      repo,
    });
    return data as Record<string, number>;
  } catch (err: unknown) {
    console.warn(`Could not fetch GitHub languages for ${owner}/${repo}:`, (err as Error).message);
    return {};
  }
}

const CANONICAL_TTL_SECONDS = 24 * 60 * 60;

/**
 * GitHub redirects aliases (react/react) to the canonical full_name.
 *
 * A slug resolves to the same canonical pair for every visitor, so the answer
 * is cached in Redis for a day. Only a cache miss spends one unit of the shared
 * GitHub hourly budget; a hit is free. The cache is best-effort: if Redis is
 * unavailable the lookup still works, it just costs a GitHub request.
 */
export async function resolveCanonicalRepo(
  owner: string,
  repo: string,
  token?: string
): Promise<{ owner: string; repo: string }> {
  const cacheKey = `gh:canonical:${owner}/${repo}`.toLowerCase();

  try {
    const cached = await redis.get<{ owner: string; repo: string }>(cacheKey);
    if (cached?.owner && cached?.repo) {
      return { owner: cached.owner, repo: cached.repo };
    }
  } catch {
    // Treat a cache outage as a miss rather than failing the open request.
  }

  // BYOK visitors bypass the shared budget; anonymous visitors pay one unit.
  const budget = await reserveGitHubOperation(1, token);
  try {
    const meta = await getRepo(owner, repo, token);
    const canonical = { owner: meta.owner, repo: meta.repo };
    await redis
      .set(cacheKey, canonical, { ex: CANONICAL_TTL_SECONDS })
      .catch(() => {});
    return canonical;
  } catch (error) {
    await budget.refundUnused(0).catch(() => {});
    throw error;
  }
}

export async function getDefaultBranchSha(
  owner: string,
  repo: string,
  token?: string
): Promise<{ sha: string; defaultBranch: string; owner: string; repo: string }> {
  const meta = await getRepo(owner, repo, token);
  const sha = await resolveCommitSha(owner, repo, meta.defaultBranch, token);
  return { sha, defaultBranch: meta.defaultBranch, owner: meta.owner, repo: meta.repo };
}
