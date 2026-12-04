import type { MetadataRoute } from "next";
import { env } from "@/core/config/env";
import { CURATED_REPOS } from "@/core/config/curated";
import { repoCanonicalPath } from "@/lib/repo-metadata";

const STATIC_ROUTES: Array<{ path: string; priority: number }> = [
  { path: "/", priority: 1 },
  { path: "/app", priority: 0.9 },
  { path: "/pricing", priority: 0.8 },
  { path: "/about", priority: 0.7 },
  { path: "/privacy", priority: 0.4 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const now = new Date();

  const pages: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: `${base}${route.path}`,
    lastModified: now,
    changeFrequency: route.path === "/" ? "weekly" : "monthly",
    priority: route.priority,
  }));

  const curated: MetadataRoute.Sitemap = CURATED_REPOS.map((entry) => ({
    url: `${base}${repoCanonicalPath(entry.owner, entry.repo)}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  return [...pages, ...curated];
}
