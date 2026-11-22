import { repoPath, type RepoTab } from "@/lib/repo-params";

export interface RepoTabDefinition {
  id: RepoTab;
  label: string;
  shortLabel: string;
  segment: string;
}

export const REPO_TABS: readonly RepoTabDefinition[] = [
  { id: "overview", label: "Overview", shortLabel: "Overview", segment: "" },
  { id: "chat", label: "Chat", shortLabel: "Chat", segment: "chat" },
  { id: "files", label: "Files", shortLabel: "Files", segment: "files" },
  { id: "digest", label: "Digest", shortLabel: "Digest", segment: "digest" },
  { id: "diagram", label: "Diagram", shortLabel: "Diagram", segment: "diagram" },
] as const;

export const MOBILE_PRIMARY_TABS: readonly RepoTab[] = [
  "overview",
  "chat",
  "files",
  "digest",
  "diagram",
] as const;

export function tabDefinition(tab: RepoTab): RepoTabDefinition {
  return REPO_TABS.find((item) => item.id === tab) ?? REPO_TABS[0]!;
}

export function tabHref(owner: string, repo: string, tab: RepoTab): string {
  return repoPath(owner, repo, tab);
}

/**
 * Resolves the active repository tab from a pathname. Unknown or alias
 * paths fall back to Overview, which is also the canonical repo root.
 */
export function activeRepoTab(pathname: string): RepoTab {
  const clean = (pathname.split("?")[0] ?? pathname).replace(/\/+$/, "");
  if (clean.endsWith("/chat")) return "chat";
  if (clean.endsWith("/files")) return "files";
  if (clean.endsWith("/digest")) return "digest";
  if (clean.endsWith("/diagram")) return "diagram";
  return "overview";
}

/**
 * Facts-only repositories keep every destination visible, but only the
 * deterministic Overview remains usable. The reason is shown as a tooltip.
 */
export function tabDisabledReason(
  tab: RepoTab,
  mode: "full" | "light" | "facts_only"
): string | null {
  if (tab === "overview" || mode !== "facts_only") return null;
  return `${tabDefinition(tab).label} is unavailable in facts-only mode: GitHub truncated this repository's tree.`;
}

export function isTabAvailable(
  tab: RepoTab,
  mode: "full" | "light" | "facts_only"
): boolean {
  return tabDisabledReason(tab, mode) === null;
}

export function shellBreadcrumb(owner: string, repo: string, tab: RepoTab): string[] {
  return [owner, repo, tabDefinition(tab).label];
}
