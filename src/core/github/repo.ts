import { createOctokit } from "./client";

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
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith("REPO_")) {
      throw err;
    }
    const status = (err as { status?: number }).status;
    if (status === 404) {
      throw new Error(`REPO_NOT_FOUND: Repository ${owner}/${repo} not found on GitHub`);
    }
    if (status === 403) {
      throw new Error("GITHUB_RATE_LIMITED: GitHub API rate limit reached. Please provide a GitHub token or wait.");
    }
    throw err;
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
    const { data } = await octokit.rest.repos.getCommit({
      owner,
      repo,
      ref: targetRef,
    });
    return data.sha;
  } catch (err: unknown) {
    const status = (err as { status?: number }).status;
    if (status === 404) {
      throw new Error(`REPO_NOT_FOUND: Reference ${targetRef} not found in ${owner}/${repo}`);
    }
    throw err;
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
