import { describe, expect, it } from "vitest";
import {
  REPO_TABS,
  activeRepoTab,
  isTabAvailable,
  shellBreadcrumb,
  tabDisabledReason,
  tabHref,
} from "../src/lib/shell-nav";

describe("repository shell navigation", () => {
  it("lists every destination in sidebar order", () => {
    expect(REPO_TABS.map((tab) => tab.label)).toEqual([
      "Overview",
      "Chat",
      "Files",
      "Digest",
      "Diagram",
    ]);
  });

  it("resolves active tabs from canonical and alias paths", () => {
    expect(activeRepoTab("/colinhacks/zod")).toBe("overview");
    expect(activeRepoTab("/colinhacks/zod/")).toBe("overview");
    expect(activeRepoTab("/colinhacks/zod/chat")).toBe("chat");
    expect(activeRepoTab("/r/colinhacks/zod/files/")).toBe("files");
    expect(activeRepoTab("/facebook/react/digest")).toBe("digest");
    expect(activeRepoTab("/facebook/react/diagram")).toBe("diagram");
    expect(activeRepoTab("/facebook/react/unknown")).toBe("overview");
  });

  it("builds canonical links for each destination", () => {
    expect(tabHref("colinhacks", "zod", "overview")).toBe("/colinhacks/zod");
    expect(tabHref("colinhacks", "zod", "chat")).toBe("/colinhacks/zod/chat");
    expect(tabHref("colinhacks", "zod", "files")).toBe("/colinhacks/zod/files");
    expect(tabHref("colinhacks", "zod", "digest")).toBe("/colinhacks/zod/digest");
    expect(tabHref("colinhacks", "zod", "diagram")).toBe("/colinhacks/zod/diagram");
  });

  it("keeps every tab available outside facts-only mode", () => {
    for (const tab of REPO_TABS) {
      expect(isTabAvailable(tab.id, "full")).toBe(true);
      expect(isTabAvailable(tab.id, "light")).toBe(true);
      expect(tabDisabledReason(tab.id, "full")).toBeNull();
    }
  });

  it("disables tool tabs with a one-line reason in facts-only mode", () => {
    expect(isTabAvailable("overview", "facts_only")).toBe(true);
    for (const tab of ["chat", "files", "digest", "diagram"] as const) {
      const reason = tabDisabledReason(tab, "facts_only");
      expect(reason).toContain("facts-only mode");
      expect(reason).toContain("GitHub truncated");
      expect(reason?.includes("\n")).toBe(false);
    }
  });

  it("exposes a breadcrumb without duplicating labels", () => {
    expect(shellBreadcrumb("colinhacks", "zod", "chat")).toEqual([
      "colinhacks",
      "zod",
      "Chat",
    ]);
  });
});
