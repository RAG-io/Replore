import { describe, it, expect, beforeEach, vi } from "vitest";
import { validateRepoParams, repoPath, RESERVED_SEGMENTS } from "../src/lib/repo-params";
import { getRecents, addRecent, clearRecents } from "../src/lib/recents";

describe("Route Parameters Validation & Paths (§8.0, §13.3)", () => {
  it("validates standard owner/repo", () => {
    const res = validateRepoParams("facebook", "react");
    expect(res.valid).toBe(true);
    expect(res.owner).toBe("facebook");
    expect(res.repo).toBe("react");
  });

  it("strips .git extension from repo name", () => {
    const res = validateRepoParams("tailwindlabs", "tailwindcss.git");
    expect(res.valid).toBe(true);
    expect(res.owner).toBe("tailwindlabs");
    expect(res.repo).toBe("tailwindcss");
  });

  it("rejects path traversal dots", () => {
    expect(validateRepoParams(".", "react").valid).toBe(false);
    expect(validateRepoParams("..", "react").valid).toBe(false);
    expect(validateRepoParams("facebook", ".").valid).toBe(false);
    expect(validateRepoParams("facebook", "..").valid).toBe(false);
  });

  it("rejects reserved top-level segments", () => {
    for (const reserved of Array.from(RESERVED_SEGMENTS)) {
      const res = validateRepoParams(reserved, "my-repo");
      expect(res.valid).toBe(false);
      expect(res.error).toContain("reserved");

      // When allowReservedOwner is true (used by /r/... alias), reserved owner is permitted
      const aliasRes = validateRepoParams(reserved, "my-repo", true);
      expect(aliasRes.valid).toBe(true);
      expect(aliasRes.owner).toBe(reserved);
    }
  });

  it("rejects hostile input with invalid characters", () => {
    expect(validateRepoParams("bad owner", "repo").valid).toBe(false);
    expect(validateRepoParams("owner", "repo;rm -rf").valid).toBe(false);
    expect(validateRepoParams("<script>", "alert").valid).toBe(false);
  });

  it("builds canonical repoPath URLs correctly", () => {
    expect(repoPath("facebook", "react")).toBe("/facebook/react");
    expect(repoPath("facebook", "react", "overview")).toBe("/facebook/react");
    expect(repoPath("facebook", "react", "chat")).toBe("/facebook/react/chat");
    expect(repoPath("facebook", "react", "files")).toBe("/facebook/react/files");
    expect(repoPath("facebook", "react", "files", { path: "src/index.ts", lines: "10-25" })).toBe(
      "/facebook/react/files?path=src%2Findex.ts&lines=10-25"
    );
    expect(repoPath("facebook", "react", "diagram")).toBe("/facebook/react/diagram");
  });
});

describe("Recents Storage (lib/recents.ts)", () => {
  let mockStorage: Record<string, string> = {};

  beforeEach(() => {
    mockStorage = {};
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => mockStorage[k] ?? null,
        setItem: (k: string, v: string) => {
          mockStorage[k] = v;
        },
        removeItem: (k: string) => {
          delete mockStorage[k];
        },
      },
      dispatchEvent: vi.fn(),
    });
  });

  it("adds and retrieves recents with de-duplication", () => {
    addRecent("facebook", "react");
    addRecent("colinhacks", "zod");
    addRecent("facebook", "react"); // duplicate should bump to top

    const recents = getRecents();
    expect(recents).toHaveLength(2);
    expect(recents[0]?.owner).toBe("facebook");
    expect(recents[0]?.repo).toBe("react");
    expect(recents[1]?.owner).toBe("colinhacks");
  });

  it("enforces maximum cap of 12 recent repos", () => {
    for (let i = 1; i <= 15; i++) {
      addRecent("org", `repo-${i}`);
    }
    const recents = getRecents();
    expect(recents).toHaveLength(12);
    expect(recents[0]?.repo).toBe("repo-15");
    expect(recents[11]?.repo).toBe("repo-4");
  });

  it("tolerates disabled or blocked storage gracefully", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("QuotaExceededError");
        },
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
        removeItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
    });

    expect(() => addRecent("org", "repo")).not.toThrow();
    expect(getRecents()).toEqual([]);
    expect(() => clearRecents()).not.toThrow();
  });
});
