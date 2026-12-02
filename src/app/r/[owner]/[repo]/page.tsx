import type { Metadata } from "next";
import { parseRepoParams } from "@/lib/repo-params";
import { repoMetadata } from "@/lib/repo-metadata";
import { OverviewView } from "@/components/repo/OverviewView";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}): Promise<Metadata> {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);
  return repoMetadata(owner, repo, "overview");
}

export default async function RepoAliasOverviewPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);

  return <OverviewView owner={owner} repo={repo} />;
}
