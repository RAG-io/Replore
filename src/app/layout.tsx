import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { Toaster } from "sonner";
import { env } from "@/core/config/env";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

const isProductionDeployment =
  !process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production";

export const metadata: Metadata = {
  metadataBase: new URL(env.NEXT_PUBLIC_APP_URL),
  title: "Replore — Code Intelligence for Builders",
  description:
    "Understand any repository. Explore its structure, languages and architecture. Paste any public GitHub repo and get an overview, answers with verified citations, a file explorer and a dependency graph — free, no sign-up.",
  keywords: [
    "code intelligence",
    "github repository",
    "codebase exploration",
    "dependency graph",
    "code understanding",
    "developer tools",
  ],
  applicationName: "Replore",
  authors: [{ name: "RAG-io", url: "https://github.com/RAG-io" }],
  creator: "RAG-io",
  publisher: "RAG-io",
  // Google Search Console ownership verification.
  verification: {
    google: "RMWLrnmurQCJu9lxWQCCw2xgS02PqpVzbdHwFzo0hi8",
  },
  // Preview deployments must never compete with production in search results.
  robots: isProductionDeployment
    ? {
        index: true,
        follow: true,
        googleBot: {
          index: true,
          follow: true,
          "max-video-preview": -1,
          "max-image-preview": "large",
          "max-snippet": -1,
        },
      }
    : { index: false, follow: false },
  openGraph: {
    type: "website",
    siteName: "Replore",
    locale: "en_US",
    title: "Replore — Code Intelligence for Builders",
    description:
      "Understand any repository: overview, cited answers, files, dependency diagrams and a token-budget digest.",
    images: [
      {
        url: "/brand/og.png",
        width: 1200,
        height: 630,
        alt: "Replore — understand any repository",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Replore — Code Intelligence for Builders",
    description:
      "Understand any repository: overview, cited answers, files, dependency diagrams and a token-budget digest.",
    images: ["/brand/og.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0b0a",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable}`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body className="min-h-screen antialiased">
        {children}
        <Analytics />
        <Toaster
          theme="dark"
          position="bottom-right"
          toastOptions={{
            style: {
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-strong)",
              color: "var(--text)",
            },
          }}
        />
      </body>
    </html>
  );
}
