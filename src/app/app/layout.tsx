import { AppTopBar } from "@/components/app-shell/AppTopBar";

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
