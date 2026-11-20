import { parseRepoParams } from "@/lib/repo-params";
import { DigestView } from "@/components/repo/DigestView";

export default async function RepoAliasDigestPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);

  return <DigestView owner={owner} repo={repo} />;
}
