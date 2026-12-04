import type { Metadata } from "next";
import { parseRepoParams } from "@/lib/repo-params";
import { repoMetadata } from "@/lib/repo-metadata";
import { repoStructuredData } from "@/lib/structured-data";
import { JsonLd } from "@/components/seo/JsonLd";
import { OverviewView } from "@/components/repo/OverviewView";
import { loadOverviewForPage } from "@/core/analysis/overview-service";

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
  const initialOverview = await loadOverviewForPage(owner, repo);

  return (
    <>
      <JsonLd data={repoStructuredData({ owner, repo })} />
      <OverviewView key={`${owner}/${repo}`} owner={owner} repo={repo} initialOverview={initialOverview} />
    </>
  );
}
