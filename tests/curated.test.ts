import { beforeEach, describe, expect, it, vi } from "vitest";

const latestRefMock = vi.hoisted(() => vi.fn());
vi.mock("../src/core/indexer/index-repo", () => ({
  getLatestReadyIndexRef: latestRefMock,
}));

import { CURATED_REPOS, curatedSlug, findCuratedRepo, isCuratedRepo } from "../src/core/config/curated";
import { GET as getCurated } from "../src/app/api/curated/route";
import { INDEX_VERSION } from "../src/core/indexer/version";

beforeEach(() => {
  latestRefMock.mockReset();
});

describe("curated repository configuration", () => {
  it("contains eight unique, small, well-known repositories", () => {
    expect(CURATED_REPOS).toHaveLength(8);
    const slugs = CURATED_REPOS.map((entry) => curatedSlug(entry));
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const entry of CURATED_REPOS) {
      expect(entry.blurb.length).toBeGreaterThan(0);
      expect(entry.blurb.length).toBeLessThanOrEqual(90);
      expect(entry.language.length).toBeGreaterThan(0);
      expect(entry.approxSizeLabel.length).toBeGreaterThan(0);
    }
  });

  it("matches curated slugs case-insensitively", () => {
    expect(isCuratedRepo("colinhacks", "zod")).toBe(true);
    expect(isCuratedRepo("ColinHacks", "ZOD")).toBe(true);
    expect(isCuratedRepo("facebook", "react")).toBe(false);
    expect(findCuratedRepo("psf", "requests")?.language).toBe("Python");
  });
});

describe("GET /api/curated", () => {
  it("reports readiness from stored index versions without any GitHub call", async () => {
    latestRefMock.mockImplementation(async (owner: string, repo: string) =>
      owner === "colinhacks" && repo === "zod"
        ? { commitSha: "abc123", indexVersion: INDEX_VERSION }
        : owner === "psf" && repo === "requests"
          ? { commitSha: "def456", indexVersion: INDEX_VERSION - 1 }
          : null
    );

    const response = await getCurated();
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: Array<{ owner: string; repo: string; ready: boolean }>;
    };

    expect(body.items).toHaveLength(8);
    expect(body.items.find((item) => item.repo === "zod")?.ready).toBe(true);
    expect(body.items.find((item) => item.repo === "requests")?.ready).toBe(false);
    expect(body.items.find((item) => item.repo === "flask")?.ready).toBe(false);
    expect(latestRefMock).toHaveBeenCalledTimes(8);
  });
});
