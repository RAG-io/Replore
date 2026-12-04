import { AppTopBar } from "@/components/app-shell/AppTopBar";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata({
  title: "Open a repository — Replore",
  description:
    "Paste a public GitHub URL or pick a curated repository to explore its overview, files, chat, diagrams and digest.",
  path: "/app",
});

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <AppTopBar />
      <main className="flex-1 w-full relative">
        {children}
      </main>
    </div>
  );
}
