import { parseRepoParams } from "@/lib/repo-params";
import { RepoSessionProvider } from "@/components/repo/RepoSessionProvider";
import { AppTopBar } from "@/components/app-shell/AppTopBar";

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

  return (
    <RepoSessionProvider owner={owner} repo={repo}>
      <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
        <AppTopBar owner={owner} repo={repo} />
        <main className="flex-1 w-full relative">{children}</main>
      </div>
    </RepoSessionProvider>
  );
}
