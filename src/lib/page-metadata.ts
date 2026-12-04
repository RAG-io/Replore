import type { Metadata } from "next";

export const OG_IMAGE = {
  url: "/brand/og.png",
  width: 1200,
  height: 630,
  alt: "Replore — code intelligence for public GitHub repositories",
};

/**
 * Shared metadata for static marketing pages.
 *
 * Next.js replaces a parent's nested `openGraph` object when a child defines
 * its own, so every page that needs a distinct social title must repeat the
 * image and site fields. Keeping them here prevents drift.
 */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      title,
      description,
      url: path,
      siteName: "Replore",
      locale: "en_US",
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/brand/og.png"],
    },
  };
}
