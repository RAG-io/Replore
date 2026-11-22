import { cookies } from "next/headers";
import { parseRepoParams } from "@/lib/repo-params";
import { RepoSessionProvider } from "@/components/repo/RepoSessionProvider";
import { RepoShell } from "@/components/app-shell/RepoShell";

export default async function RepoAliasLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner: rawOwner, repo: rawRepo } = await params;
  // allowReservedOwner = true for the /r/ alias
  const { owner, repo } = parseRepoParams(rawOwner, rawRepo, true);
  const cookieStore = await cookies();
  const defaultCollapsed = cookieStore.get("replore.sidebar")?.value === "collapsed";

  return (
    <RepoSessionProvider owner={owner} repo={repo}>
      <RepoShell owner={owner} repo={repo} defaultCollapsed={defaultCollapsed}>
        {children}
      </RepoShell>
    </RepoSessionProvider>
  );
}
