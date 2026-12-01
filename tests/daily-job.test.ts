import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  set: vi.fn(),
}));

vi.mock("../src/core/db/client", () => ({ db: { execute: mocks.execute } }));
vi.mock("../src/core/redis/client", () => ({ redis: { set: mocks.set } }));

import { purgeCaches, runDailyJob } from "../src/core/jobs/daily";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.set.mockResolvedValue("OK");
});

describe("daily cache purge", () => {
  it("counts every eviction bucket and issues one statement per rule", async () => {
    mocks.execute
      .mockResolvedValueOnce([{ blob_sha: "a" }, { blob_sha: "b" }])
      .mockResolvedValueOnce([{ blob_sha: "c" }])
      .mockResolvedValueOnce([{ owner: "o" }, { owner: "o" }])
      .mockResolvedValueOnce([{ owner: "o" }])
      .mockResolvedValueOnce([{ owner: "o" }, { owner: "o" }, { owner: "o" }])
      .mockResolvedValueOnce([{ owner: "o" }])
      .mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);

    await expect(purgeCaches()).resolves.toEqual({
      deletedBlobs: 3,
      deletedIndexes: 6,
      deletedInsights: 1,
      deletedLlmCalls: 2,
    });
    expect(mocks.execute).toHaveBeenCalledTimes(7);
  });

  it("accepts the Neon driver result shape and a no-op purge", async () => {
    mocks.execute.mockResolvedValue({ rows: [] });
    await expect(purgeCaches()).resolves.toEqual({
      deletedBlobs: 0,
      deletedIndexes: 0,
      deletedInsights: 0,
      deletedLlmCalls: 0,
    });
  });

  it("records a failed task instead of throwing", async () => {
    mocks.execute.mockRejectedValueOnce(new Error("db down"));

    const result = await runDailyJob();

    expect(result.ok).toBe(false);
    expect(result.tasks[0]).toMatchObject({ name: "purgeCaches", ok: false, detail: "db down" });
    expect(mocks.set).toHaveBeenCalledWith("job:daily:last", result, { ex: 72 * 60 * 60 });
  });

  it("persists a successful run", async () => {
    mocks.execute.mockResolvedValue([]);

    const result = await runDailyJob();

    expect(result.ok).toBe(true);
    expect(result.tasks[0]?.ok).toBe(true);
    expect(mocks.set).toHaveBeenCalledWith("job:daily:last", result, { ex: 72 * 60 * 60 });
  });
});
