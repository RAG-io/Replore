import { createOctokit, wrapGitHubError } from "../github/client";

export interface PullRequestSummary {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: "open" | "merged" | "closed";
  isDraft: boolean;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  mergedAt: string | null;
  htmlUrl: string;
  user: {
    login: string;
    avatarUrl: string;
  };
  branch: string;
  baseBranch: string;
  headSha: string;
  labels: {
    name: string;
    color: string;
    description: string | null;
  }[];
  assignees: {
    login: string;
    avatarUrl: string;
  }[];
  requestedReviewers: {
    login: string;
    avatarUrl: string;
  }[];
  isAwaitingReview: boolean;
  isLearnFromMerged: boolean;
}

export interface PullRequestFile {
  sha: string;
  filename: string;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
}

export interface PullRequestDetail extends PullRequestSummary {
  additions: number;
  deletions: number;
  changedFilesCount: number;
  files: PullRequestFile[];
}

export interface ListPullRequestsParams {
  tab?: "open" | "merged" | "closed" | "learn_from_merged";
  page?: number;
  perPage?: number;
}

export async function listPullRequests(
  owner: string,
  repo: string,
  params: ListPullRequestsParams = {},
  token?: string
): Promise<{ pullRequests: PullRequestSummary[]; totalCount?: number; hasNextPage: boolean }> {
  const octokit = createOctokit(token);
  const tab = params.tab || "open";
  const perPage = params.perPage || 30;
  const page = params.page || 1;

  // GitHub API `state` is either "open", "closed", or "all"
  const apiState = tab === "open" ? "open" : "closed";

  try {
    const res = await octokit.rest.pulls.list({
      owner,
      repo,
      state: apiState,
      sort: "updated",
      direction: "desc",
      per_page: perPage,
      page,
    });

    const items = res.data;

    const mapped: PullRequestSummary[] = items.map((pr) => {
      const isMerged = pr.merged_at !== null;
      let calculatedState: "open" | "merged" | "closed" = "open";
      if (pr.state === "closed") {
        calculatedState = isMerged ? "merged" : "closed";
      }

      const hasReviewers = (pr.requested_reviewers && pr.requested_reviewers.length > 0) ||
        (pr.requested_teams && pr.requested_teams.length > 0);
      const isAwaitingReview = pr.state === "open" && !pr.draft && !!hasReviewers;

      // Detect linked issue reference in body (e.g., Fixes #123, Closes #456, Resolves #789)
      const hasLinkedIssue = pr.body ? /(?:fixes|closes|resolves|refs|see)\s+#\d+/i.test(pr.body) : false;
      const isLearnFromMerged = isMerged && hasLinkedIssue;

      return {
        id: pr.id,
        number: pr.number,
        title: pr.title,
        body: pr.body || null,
        state: calculatedState,
        isDraft: !!pr.draft,
        createdAt: pr.created_at,
        updatedAt: pr.updated_at,
        closedAt: pr.closed_at,
        mergedAt: pr.merged_at,
        htmlUrl: pr.html_url,
        user: {
          login: pr.user?.login || "ghost",
          avatarUrl: pr.user?.avatar_url || "https://github.com/ghost.png",
        },
        branch: pr.head?.ref || "unknown",
        baseBranch: pr.base?.ref || "main",
        headSha: pr.head?.sha || "",
        labels: (pr.labels || []).map((l) => ({
          name: l.name,
          color: l.color,
          description: l.description || null,
        })),
        assignees: (pr.assignees || []).map((a) => ({
          login: a.login,
          avatarUrl: a.avatar_url,
        })),
        requestedReviewers: (pr.requested_reviewers || []).map((r) => ({
          login: "login" in r ? r.login : "team",
          avatarUrl: "avatar_url" in r ? r.avatar_url : "https://github.com/ghost.png",
        })),
        isAwaitingReview,
        isLearnFromMerged,
      };
    });

    // Client tab filtering
    let filtered = mapped;
    if (tab === "merged") {
      filtered = mapped.filter((p) => p.state === "merged");
    } else if (tab === "closed") {
      filtered = mapped.filter((p) => p.state === "closed");
    } else if (tab === "learn_from_merged") {
      filtered = mapped.filter((p) => p.state === "merged");
    }

    const hasNextPage = items.length === perPage;

    return {
      pullRequests: filtered,
      hasNextPage,
    };
  } catch (err: unknown) {
    throw wrapGitHubError(err);
  }
}

export async function getPullRequestDetail(
  owner: string,
  repo: string,
  pullNumber: number,
  token?: string
): Promise<PullRequestDetail> {
  const octokit = createOctokit(token);

  try {
    const [prRes, filesRes] = await Promise.all([
      octokit.rest.pulls.get({
        owner,
        repo,
        pull_number: pullNumber,
      }),
      octokit.rest.pulls.listFiles({
        owner,
        repo,
        pull_number: pullNumber,
        per_page: 100,
      }),
    ]);

    const pr = prRes.data;
    const isMerged = pr.merged_at !== null;
    let calculatedState: "open" | "merged" | "closed" = "open";
    if (pr.state === "closed") {
      calculatedState = isMerged ? "merged" : "closed";
    }

    const hasReviewers = (pr.requested_reviewers && pr.requested_reviewers.length > 0) ||
      (pr.requested_teams && pr.requested_teams.length > 0);
    const isAwaitingReview = pr.state === "open" && !pr.draft && !!hasReviewers;
    const hasLinkedIssue = pr.body ? /(?:fixes|closes|resolves|refs|see)\s+#\d+/i.test(pr.body) : false;
    const isLearnFromMerged = isMerged && (pr.changed_files <= 5 || hasLinkedIssue);

    // Limit cumulative patch text to 30,000 characters (Section 8.6 requirement)
    let patchCharBudget = 30000;
    const files: PullRequestFile[] = filesRes.data.map((f) => {
      let patch = f.patch;
      if (patch) {
        if (patch.length > patchCharBudget) {
          patch = patch.slice(0, patchCharBudget) + "\n...[diff truncated]";
          patchCharBudget = 0;
        } else {
          patchCharBudget -= patch.length;
        }
      }

      return {
        sha: f.sha || "",
        filename: f.filename,
        status: f.status as PullRequestFile["status"],
        additions: f.additions,
        deletions: f.deletions,
        changes: f.changes,
        patch,
      };
    });

    return {
      id: pr.id,
      number: pr.number,
      title: pr.title,
      body: pr.body || null,
      state: calculatedState,
      isDraft: !!pr.draft,
      createdAt: pr.created_at,
      updatedAt: pr.updated_at,
      closedAt: pr.closed_at,
      mergedAt: pr.merged_at,
      htmlUrl: pr.html_url,
      user: {
        login: pr.user?.login || "ghost",
        avatarUrl: pr.user?.avatar_url || "https://github.com/ghost.png",
      },
      branch: pr.head?.ref || "unknown",
      baseBranch: pr.base?.ref || "main",
      headSha: pr.head?.sha || "",
      labels: (pr.labels || []).map((l) => ({
        name: l.name,
        color: l.color,
        description: l.description || null,
      })),
      assignees: (pr.assignees || []).map((a) => ({
        login: a.login,
        avatarUrl: a.avatar_url,
      })),
      requestedReviewers: (pr.requested_reviewers || []).map((r) => ({
        login: "login" in r ? r.login : "team",
        avatarUrl: "avatar_url" in r ? r.avatar_url : "https://github.com/ghost.png",
      })),
      isAwaitingReview,
      isLearnFromMerged,
      additions: pr.additions,
      deletions: pr.deletions,
      changedFilesCount: pr.changed_files,
      files,
    };
  } catch (err: unknown) {
    throw wrapGitHubError(err);
  }
}
