import fs from "node:fs";
import path from "node:path";

function loadLocalEnv(): void {
  for (const name of [".env.local", ".env"]) {
    const envPath = path.join(process.cwd(), name);
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!match || process.env[match[1]!] !== undefined) continue;
      const raw = match[2]!.trim();
      process.env[match[1]!] = raw.replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, "$1$2");
    }
  }
}

async function main(): Promise<void> {
  loadLocalEnv();

  const input = process.argv[2];
  if (!input) throw new Error("Usage: pnpm tsx scripts/cli-repo.ts owner/repo");

  if (!process.env.GITHUB_SERVER_PAT) {
    console.warn("Notice: GITHUB_SERVER_PAT is not set; running with unauthenticated GitHub limit (60 req/hr).");
  }

  const { parseRepoInput } = await import("../src/core/github/validate");
  const { getRepo, resolveCommitSha } = await import("../src/core/github/repo");
  const { getRepoTree } = await import("../src/core/github/tree");
  const { streamRepoTarball } = await import("../src/core/github/archive");

  const { owner, repo } = parseRepoInput(input);
  const metadata = await getRepo(owner, repo);
  const commitSha = await resolveCommitSha(owner, repo, metadata.defaultBranch);
  const tree = await getRepoTree(owner, repo, commitSha);
  const archive = await streamRepoTarball(owner, repo, commitSha);
  console.log(
    JSON.stringify(
      {
        metadata,
        commitSha,
        treeFiles: tree.entries.length,
        treeBytes: tree.entries.reduce((sum, item) => sum + item.size, 0),
        archiveEntries: archive.totalFiles,
        archiveBytes: archive.totalBytes,
      },
      null,
      2
    )
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
