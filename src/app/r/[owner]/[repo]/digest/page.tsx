import type { Metadata } from "next";
import { parseRepoParams } from "@/lib/repo-params";
import { repoMetadata } from "@/lib/repo-metadata";
import { DigestView } from "@/components/repo/DigestView";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}): Promise<Metadata> {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);
  return repoMetadata(owner, repo, "digest");
}

export default async function RepoAliasDigestPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);

  return <DigestView owner={owner} repo={repo} />;
}
