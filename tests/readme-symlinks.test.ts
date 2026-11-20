import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getBlobContent: vi.fn(),
}));

vi.mock("../src/core/github/tree", () => ({
  getBlobContent: mocks.getBlobContent,
}));

import {
  resolveReadmeSymlinks,
  resolveSymlinkTarget,
} from "../src/core/indexer/readme-symlinks";

describe("README symlink resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves relative paths and rejects escapes", () => {
    expect(resolveSymlinkTarget("README.md", "docs/README.md")).toBe("docs/README.md");
    expect(resolveSymlinkTarget("packages/pkg/README.md", "../README.md")).toBe(
      "packages/README.md"
    );
    expect(resolveSymlinkTarget("README.md", "/etc/passwd")).toBeNull();
    expect(resolveSymlinkTarget("README.md", "../../outside.md")).toBeNull();
    expect(resolveSymlinkTarget("README.md", "https://example.com/README.md")).toBeNull();
  });

  it("replaces a symlinked README with the in-repo target contents", async () => {
    mocks.getBlobContent.mockImplementation(async (_owner, _repo, blobSha) => {
      if (blobSha === "readme-link") return "docs/README.md\n";
      if (blobSha === "readme-target") return "# Real readme\n";
      throw new Error("unexpected blob");
    });

    const metaFiles: Record<string, string> = { "README.md": "docs/README.md" };
    const result = await resolveReadmeSymlinks({
      owner: "acme",
      repo: "project",
      entries: [
        { path: "README.md", blobSha: "readme-link", size: 15, mode: "120000" },
        { path: "docs/README.md", blobSha: "readme-target", size: 15, mode: "100644" },
      ],
      metaFiles,
    });

    expect(result.resolved).toEqual(["README.md"]);
    expect(metaFiles["README.md"]).toBe("# Real readme\n");
  });

  it("leaves the original entry when the target is outside the tree", async () => {
    mocks.getBlobContent.mockResolvedValue("docs/missing.md\n");
    const metaFiles: Record<string, string> = {};
    const result = await resolveReadmeSymlinks({
      owner: "acme",
      repo: "project",
      entries: [{ path: "README.md", blobSha: "readme-link", size: 16, mode: "120000" }],
      metaFiles,
    });

    expect(result.unresolved).toEqual(["README.md"]);
    expect(metaFiles["README.md"]).toBeUndefined();
  });
});
