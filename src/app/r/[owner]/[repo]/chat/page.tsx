import { parseRepoParams } from "@/lib/repo-params";
import { ChatView } from "@/components/repo/ChatView";

export default async function RepoAliasChatPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);

  return <ChatView owner={owner} repo={repo} />;
}
