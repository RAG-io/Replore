import { parseRepoParams } from "@/lib/repo-params";
import { DiagramView } from "@/components/repo/DiagramView";

export default async function RepoDiagramPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo);

  return <DiagramView owner={owner} repo={repo} />;
}
