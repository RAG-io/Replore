import { createOctokit, wrapGitHubError } from "./client";

export interface TreeFileEntry {
  path: string;
  blobSha: string;
  size: number;
  /** Git file mode (e.g. 100644 for files, 120000 for symlinks). */
  mode?: string;
}

export async function getRepoTree(
  owner: string,
  repo: string,
  commitSha: string,
  token?: string
): Promise<{ entries: TreeFileEntry[]; truncated: boolean }> {
  const octokit = createOctokit(token);

  try {
    const { data } = await octokit.rest.git.getTree({
      owner,
      repo,
      tree_sha: commitSha,
      recursive: "1",
    });

    const files: TreeFileEntry[] = [];
    for (const item of data.tree) {
      if (item.type === "blob" && item.path && item.sha) {
        files.push({
          path: item.path,
          blobSha: item.sha,
          size: item.size || 0,
          mode: item.mode,
        });
      }
    }

    if (data.truncated) {
      return { entries: files, truncated: true };
    }

    return { entries: files, truncated: false };
  } catch (err: unknown) {
    const status = (err as { status?: number }).status;
    if (status === 404) {
      throw new Error(`REPO_NOT_FOUND: Tree not found for ${owner}/${repo}@${commitSha}`);
    }
    throw wrapGitHubError(err);
  }
}

export async function getBlobContent(
  owner: string,
  repo: string,
  blobSha: string,
  token?: string
): Promise<string> {
  const octokit = createOctokit(token);
  try {
    const { data } = await octokit.rest.git.getBlob({
      owner,
      repo,
      file_sha: blobSha,
    });

    if (data.encoding === "base64") {
      return Buffer.from(data.content, "base64").toString("utf-8");
    }
    return data.content;
  } catch (err: unknown) {
    throw wrapGitHubError(err);
  }
}

/** Alias for getBlobContent — used by light-mode meta-file fetch. */
export const getFileBlobContent = getBlobContent;
