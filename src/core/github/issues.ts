import { createOctokit } from "./client";

export interface GitHubIssueSummary {
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  user: {
    login: string;
    avatarUrl: string;
  };
  assignees: {
    login: string;
    avatarUrl: string;
  }[];
  labels: {
    name: string;
    color: string;
    description: string | null;
  }[];
  commentsCount: number;
}

export interface ListIssuesParams {
  state?: "open" | "closed" | "all";
  labels?: string;
  sort?: "created" | "updated" | "comments";
  direction?: "asc" | "desc";
  assignee?: string;
  q?: string;
  page?: number;
  perPage?: number;
}

export async function listIssues(
  owner: string,
  repo: string,
  params: ListIssuesParams = {},
  token?: string
): Promise<{ issues: GitHubIssueSummary[]; totalCount?: number; hasNextPage: boolean }> {
  const octokit = createOctokit(token);
  const targetState = params.state || "open";
  const perPage = params.perPage || 30;

  // Search API path if search query is provided
  if (params.q && params.q.trim().length > 0) {
    let query = `repo:${owner}/${repo} is:issue`;
    if (targetState !== "all") {
      query += ` is:${targetState}`;
    }
    if (params.labels) {
      params.labels.split(",").forEach((l) => {
        const trimmed = l.trim();
        if (trimmed) query += ` label:"${trimmed}"`;
      });
    }
    if (params.assignee) {
      if (params.assignee === "none") {
        query += " no:assignee";
      } else {
        query += ` assignee:${params.assignee}`;
      }
    }
    query += ` ${params.q.trim()}`;

    const { data } = await octokit.rest.search.issuesAndPullRequests({
      q: query,
      sort: params.sort === "comments" ? "comments" : params.sort === "created" ? "created" : "updated",
      order: params.direction || "desc",
      page: params.page || 1,
      per_page: perPage,
    });

    const issues: GitHubIssueSummary[] = [];
    for (const item of data.items) {
      // Exclude pull requests (Search API returns both if not strictly filtered, double-check pull_request field)
      if (item.pull_request) continue;

      issues.push({
        number: item.number,
        title: item.title,
        body: item.body || null,
        state: item.state as "open" | "closed",
        htmlUrl: item.html_url,
        createdAt: item.created_at,
        updatedAt: item.updated_at,
        closedAt: item.closed_at || null,
        user: {
          login: item.user?.login || "ghost",
          avatarUrl: item.user?.avatar_url || "https://github.com/identicons/ghost.png",
        },
        assignees: (item.assignees || []).map((a) => ({
          login: a?.login || "",
          avatarUrl: a?.avatar_url || "",
        })),
        labels: (item.labels || []).map((l) => {
          if (typeof l === "string") return { name: l, color: "ededed", description: null };
          return {
            name: l.name || "",
            color: l.color || "ededed",
            description: l.description || null,
          };
        }),
        commentsCount: item.comments,
      });
    }

    return {
      issues,
      totalCount: data.total_count,
      hasNextPage: (params.page || 1) * perPage < data.total_count,
    };
  }

  // Standard issues list endpoint
  let currentPage = params.page || 1;
  const issues: GitHubIssueSummary[] = [];
  let pageFetchCount = 0;
  const maxPagesToInspect = 5;
  let hasMore = true;

  while (issues.length < perPage && pageFetchCount < maxPagesToInspect && hasMore) {
    pageFetchCount++;
    const { data } = await octokit.rest.issues.listForRepo({
      owner,
      repo,
      state: targetState,
      labels: params.labels || undefined,
      sort: params.sort || "updated",
      direction: params.direction || "desc",
      assignee: params.assignee || undefined,
      page: currentPage,
      per_page: perPage,
    });

    if (data.length === 0) {
      hasMore = false;
      break;
    }

    for (const item of data) {
      // CRITICAL ACCURACY RULE: Drop pull requests completely!
      if (item.pull_request) {
        continue;
      }

      issues.push({
        number: item.number,
        title: item.title,
        body: item.body || null,
        state: item.state as "open" | "closed",
        htmlUrl: item.html_url,
        createdAt: item.created_at,
        updatedAt: item.updated_at,
        closedAt: item.closed_at || null,
        user: {
          login: item.user?.login || "ghost",
          avatarUrl: item.user?.avatar_url || "https://github.com/identicons/ghost.png",
        },
        assignees: (item.assignees || []).map((a) => ({
          login: a?.login || "",
          avatarUrl: a?.avatar_url || "",
        })),
        labels: (item.labels || []).map((l) => {
          if (typeof l === "string") return { name: l, color: "ededed", description: null };
          return {
            name: l.name || "",
            color: l.color || "ededed",
            description: l.description || null,
          };
        }),
        commentsCount: item.comments,
      });

      if (issues.length >= perPage) break;
    }

    if (data.length < perPage) {
      hasMore = false;
    } else {
      currentPage++;
    }
  }

  return {
    issues,
    hasNextPage: hasMore,
  };
}

export async function getIssue(
  owner: string,
  repo: string,
  issueNumber: number,
  token?: string
): Promise<GitHubIssueSummary> {
  const octokit = createOctokit(token);

  const { data } = await octokit.rest.issues.get({
    owner,
    repo,
    issue_number: issueNumber,
  });

  // Check if it's a pull request
  if (data.pull_request) {
    throw new Error(`NOT_AN_ISSUE: #${issueNumber} is a pull request, not an issue`);
  }

  return {
    number: data.number,
    title: data.title,
    body: data.body || null,
    state: data.state as "open" | "closed",
    htmlUrl: data.html_url,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
    closedAt: data.closed_at || null,
    user: {
      login: data.user?.login || "ghost",
      avatarUrl: data.user?.avatar_url || "https://github.com/identicons/ghost.png",
    },
    assignees: (data.assignees || []).map((a) => ({
      login: a?.login || "",
      avatarUrl: a?.avatar_url || "",
    })),
    labels: (data.labels || []).map((l) => {
      if (typeof l === "string") return { name: l, color: "ededed", description: null };
      return {
        name: l.name || "",
        color: l.color || "ededed",
        description: l.description || null,
      };
    }),
    commentsCount: data.comments,
  };
}

export interface IssueComment {
  id: number;
  user: {
    login: string;
    avatarUrl: string;
  };
  body: string;
  createdAt: string;
  updatedAt: string;
}

export async function getIssueComments(
  owner: string,
  repo: string,
  issueNumber: number,
  token?: string
): Promise<IssueComment[]> {
  const octokit = createOctokit(token);

  const { data } = await octokit.rest.issues.listComments({
    owner,
    repo,
    issue_number: issueNumber,
    per_page: 30,
  });

  return data.map((c) => ({
    id: c.id,
    user: {
      login: c.user?.login || "ghost",
      avatarUrl: c.user?.avatar_url || "https://github.com/identicons/ghost.png",
    },
    body: c.body || "",
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  }));
}

export async function getIssueTimeline(
  owner: string,
  repo: string,
  issueNumber: number,
  token?: string
): Promise<unknown[]> {
  const octokit = createOctokit(token);

  try {
    const { data } = await octokit.rest.issues.listEventsForTimeline({
      owner,
      repo,
      issue_number: issueNumber,
      per_page: 100,
    });
    return data;
  } catch {
    return [];
  }
}

export async function getRepoLabels(
  owner: string,
  repo: string,
  token?: string
): Promise<{ name: string; color: string; description: string | null }[]> {
  const octokit = createOctokit(token);
  try {
    const { data } = await octokit.rest.issues.listLabelsForRepo({
      owner,
      repo,
      per_page: 100,
    });
    return data.map((l) => ({
      name: l.name,
      color: l.color,
      description: l.description || null,
    }));
  } catch {
    return [];
  }
}
