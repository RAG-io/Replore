import { getRepo, resolveCommitSha } from "../src/core/github/repo";
import { getRepoTree } from "../src/core/github/tree";
import { streamRepoTarball } from "../src/core/github/archive";
import { parseRepoInput } from "../src/core/github/validate";

async function main(): Promise<void> {
  const input = process.argv[2];
  if (!input) throw new Error("Usage: pnpm tsx scripts/cli-repo.ts owner/repo");
  const { owner, repo } = parseRepoInput(input);
  const metadata = await getRepo(owner, repo);
  const commitSha = await resolveCommitSha(owner, repo, metadata.defaultBranch);
  const tree = await getRepoTree(owner, repo, commitSha);
  const archive = await streamRepoTarball(owner, repo, commitSha);
  console.log(JSON.stringify({ metadata, commitSha, treeFiles: tree.entries.length, treeBytes: tree.entries.reduce((sum, item) => sum + item.size, 0), archiveEntries: archive.totalFiles, archiveBytes: archive.totalBytes }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
