import { AppSidebar } from "@/components/app-shell/AppSidebar";
import { AppTopBar } from "@/components/app-shell/AppTopBar";
import { ActiveRepoProvider } from "@/lib/repo-context";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ActiveRepoProvider>
      <div className="flex h-screen overflow-hidden">
        <AppSidebar />
        <div className="flex flex-col flex-1 min-w-0">
          <AppTopBar />
          <main
            className="flex-1 overflow-y-auto"
            style={{ background: "var(--color-bg-base)" }}
          >
            {children}
          </main>
        </div>
      </div>
    </ActiveRepoProvider>
  );
}
