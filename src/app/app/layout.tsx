import { AppSidebar } from "@/components/app-shell/AppSidebar";
import { AppTopBar } from "@/components/app-shell/AppTopBar";
import { ActiveRepoProvider } from "@/lib/repo-context";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ActiveRepoProvider>
      <div className="flex h-screen overflow-hidden bg-[var(--bg-base)]">
        <AppSidebar />
        <div className="flex flex-col flex-1 min-w-0">
          <AppTopBar />
          <main
            className="flex-1 overflow-y-auto relative"
            style={{
              background:
                "radial-gradient(ellipse 80% 60% at 50% 0%, rgba(0, 180, 216, 0.08) 0%, transparent 60%), radial-gradient(ellipse 60% 40% at 85% 50%, rgba(0, 119, 182, 0.05) 0%, transparent 50%), var(--bg-base)",
            }}
          >
            {children}
          </main>
        </div>
      </div>
    </ActiveRepoProvider>
  );
}
