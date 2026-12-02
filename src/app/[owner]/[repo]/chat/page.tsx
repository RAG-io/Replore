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
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo);
  return repoMetadata(owner, repo, "chat");
}

export default async function RepoChatPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo);

  return <ChatView owner={owner} repo={repo} />;
}
