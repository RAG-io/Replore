import { parseRepoParams } from "@/lib/repo-params";
import { OverviewView } from "@/components/repo/OverviewView";

export default async function RepoAliasOverviewPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);

  return <OverviewView owner={owner} repo={repo} />;
}
