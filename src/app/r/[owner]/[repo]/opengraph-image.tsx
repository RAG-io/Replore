import {
  REPO_OG_ALT,
  REPO_OG_CONTENT_TYPE,
  REPO_OG_SIZE,
  repoOgImage,
} from "@/lib/repo-og-image";

export const alt = REPO_OG_ALT;
export const size = REPO_OG_SIZE;
export const contentType = REPO_OG_CONTENT_TYPE;

export default async function Image({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = await params;
  return repoOgImage(owner, repo);
}
