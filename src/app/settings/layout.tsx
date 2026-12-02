import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Settings — Replore",
  description:
    "View daily quota usage, add your own Gemini or GitHub key, and clear local browser data.",
  robots: { index: false, follow: false },
};

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
