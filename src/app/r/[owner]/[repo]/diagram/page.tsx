import type { Metadata } from "next";
import { parseRepoParams } from "@/lib/repo-params";
import { repoMetadata } from "@/lib/repo-metadata";
import { DiagramView } from "@/components/repo/DiagramView";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}): Promise<Metadata> {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);
  return repoMetadata(owner, repo, "diagram");
}

export default async function RepoAliasDiagramPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);

  return <DiagramView owner={owner} repo={repo} />;
}
