import { env } from "@/core/config/env";
import { repoCanonicalPath } from "@/lib/repo-metadata";
import type { RepoTab } from "@/lib/repo-params";

export const SITE_NAME = "Replore";
export const SITE_DESCRIPTION =
  "Understand any public GitHub repository: structure, languages, source-checked answers, dependency diagrams and a token-budget digest.";

function siteUrl(): string {
  return env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
}

/**
 * Site-wide structured data for the landing page. The `@graph` form keeps the
 * WebSite, Organization and SoftwareApplication entities linked by stable IDs.
 */
export function homeStructuredData(baseUrl: string = siteUrl()): Record<string, unknown> {
  const base = baseUrl.replace(/\/$/, "");
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${base}/#website`,
        url: `${base}/`,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: "en",
        publisher: { "@id": `${base}/#organization` },
      },
      {
        "@type": "Organization",
        "@id": `${base}/#organization`,
        name: SITE_NAME,
        url: `${base}/`,
        logo: {
          "@type": "ImageObject",
          url: `${base}/apple-icon.png`,
          width: 180,
          height: 180,
        },
        sameAs: ["https://github.com/RAG-io/Replore"],
      },
      {
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Web",
        url: `${base}/`,
        description: SITE_DESCRIPTION,
        isAccessibleForFree: true,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        publisher: { "@id": `${base}/#organization` },
      },
    ],
  };
}

/**
 * Structured data for a repository overview page: a WebPage that describes the
 * public repository plus a breadcrumb trail that mirrors the site hierarchy.
 */
export function repoStructuredData({
  owner,
  repo,
  tab = "overview",
  baseUrl = siteUrl(),
}: {
  owner: string;
  repo: string;
  tab?: RepoTab;
  baseUrl?: string;
}): Record<string, unknown> {
  const base = baseUrl.replace(/\/$/, "");
  const path = repoCanonicalPath(owner, repo, tab);
  const url = `${base}${path}`;
  const name = `${owner}/${repo}`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: `${name} — ${SITE_NAME}`,
        description: `Structure, languages, source-checked answers, dependency diagrams and a digest for the public GitHub repository ${name}.`,
        isPartOf: { "@id": `${base}/#website` },
        about: {
          "@type": "SoftwareSourceCode",
          name,
          codeRepository: `https://github.com/${owner}/${repo}`,
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: `${base}/`,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Repositories",
            item: `${base}/app`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name,
            item: url,
          },
        ],
      },
    ],
  };
}
