import { z } from "zod";
import { createOctokit, wrapGitHubError } from "./client";
import { GITHUB_OPERATION_ESTIMATES, reserveGitHubOperation } from "./budget";

const commitSchema = z.object({ sha: z.string(), message: z.string(), authoredAt: z.string().nullable() });
const contributorSchema = z.object({ login: z.string(), contributions: z.number().int().nonnegative() });
const releaseSchema = z.object({ tagName: z.string(), name: z.string().nullable(), publishedAt: z.string().nullable(), url: z.string().url() });
const fileHistorySchema = z.object({ sha: z.string(), message: z.string(), authoredAt: z.string().nullable() });

export type RecentCommit = z.infer<typeof commitSchema>;
export type Contributor = z.infer<typeof contributorSchema>;
export type Release = z.infer<typeof releaseSchema>;
export type FileHistoryEntry = z.infer<typeof fileHistorySchema>;

export async function getHistoryMeta(owner: string, repo: string, filePath?: string, token?: string): Promise<{
  commits: RecentCommit[];
  contributors: Contributor[];
  releases: Release[];
  fileHistory: FileHistoryEntry[];
}> {
  const budget = await reserveGitHubOperation(GITHUB_OPERATION_ESTIMATES.history, token);
  const octokit = createOctokit(token);
  try {
    const [commits, contributors, releases] = await Promise.all([
      octokit.rest.repos.listCommits({ owner, repo, path: filePath, per_page: 10 }),
      octokit.rest.repos.listContributors({ owner, repo, per_page: 20 }),
      octokit.rest.repos.listReleases({ owner, repo, per_page: 10 }),
    ]);
    const mappedCommits = commits.data.slice(0, 10).map((item) => commitSchema.parse({
      sha: item.sha,
      message: item.commit.message.split("\n")[0] ?? "",
      authoredAt: item.commit.author?.date ?? null,
    }));
    return {
      commits: mappedCommits,
      contributors: contributors.data.slice(0, 20).flatMap((item) => item.login ? [contributorSchema.parse({ login: item.login, contributions: item.contributions ?? 0 })] : []),
      releases: releases.data.slice(0, 10).map((item) => releaseSchema.parse({ tagName: item.tag_name, name: item.name, publishedAt: item.published_at, url: item.html_url })),
      fileHistory: filePath ? mappedCommits.map((item) => fileHistorySchema.parse(item)) : [],
    };
  } catch (error: unknown) {
    throw wrapGitHubError(error);
  } finally {
    await budget.refundUnused(GITHUB_OPERATION_ESTIMATES.history).catch(() => {});
  }
}
