import type { Metadata } from "next";
import { parseRepoParams } from "@/lib/repo-params";
import { repoMetadata } from "@/lib/repo-metadata";
import { ChatView } from "@/components/repo/ChatView";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}): Promise<Metadata> {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);
  return repoMetadata(owner, repo, "chat");
}

export default async function RepoAliasChatPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);

  return <ChatView owner={owner} repo={repo} />;
}
