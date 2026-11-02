import { parseRepoParams } from "@/lib/repo-params";
import { ChatView } from "@/components/repo/ChatView";

export default async function RepoChatPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo);

  return <ChatView owner={owner} repo={repo} />;
}
