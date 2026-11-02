import { parseRepoParams } from "@/lib/repo-params";
import { FilesView } from "@/components/repo/FilesView";

export default async function RepoFilesPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo);

  return <FilesView owner={owner} repo={repo} />;
}
