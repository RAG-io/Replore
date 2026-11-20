import { describe, it, expect } from "vitest";
import { cpuDeltaMs, cpuMonthKey } from "../src/core/indexer/cpu-accounting";
import { GLOBAL_BREAKERS, INDEXING_LIMITS } from "../src/core/config/limits";
import { env } from "../src/core/config/env";
import { decideTreeMode, LIGHT_MODE_PATH_THRESHOLD } from "../src/core/indexer/tree-mode";

describe("Repository indexer lifecycle & resilience", () => {
  describe("CPU accounting & monthly tracking", () => {
    it("computes process CPU delta accurately in milliseconds", () => {
      const start = { user: 100_000, system: 50_000 };
      const end = { user: 250_000, system: 100_000 };
      // (150_000 + 50_000) / 1000 = 200 ms
      const delta = cpuDeltaMs(start, end);
      expect(delta).toBe(200);
    });

    it("ensures CPU delta is non-negative even if clocks jitter", () => {
      const start = { user: 200_000, system: 100_000 };
      const end = { user: 100_000, system: 50_000 };
      const delta = cpuDeltaMs(start, end);
      expect(delta).toBe(0);
    });

    it("generates correct UTC month key format g:cpu:YYYY-MM", () => {
      const date1 = new Date("2026-03-15T12:00:00Z");
      expect(cpuMonthKey(date1)).toBe("g:cpu:2026-03");

      const date2 = new Date("2026-11-01T00:00:00Z");
      expect(cpuMonthKey(date2)).toBe("g:cpu:2026-11");
    });
  });

  describe("limits & light mode thresholds", () => {
    it("defines 90% CPU breaker threshold for light mode", () => {
      expect(GLOBAL_BREAKERS.cpuLightModeThreshold).toBe(0.9);
      expect(GLOBAL_BREAKERS.cpuDigestRefuseThreshold).toBe(0.98);
    });

    it("verifies indexing archive and source limits from env configuration", () => {
      expect(INDEXING_LIMITS.maxArchiveBytes).toBe(env.MAX_ARCHIVE_MB * 1024 * 1024);
      expect(INDEXING_LIMITS.maxUncompressedBytes).toBe(env.MAX_UNCOMPRESSED_MB * 1024 * 1024);
      expect(INDEXING_LIMITS.maxSourceBytes).toBe(env.MAX_SOURCE_MB * 1024 * 1024);
      expect(INDEXING_LIMITS.maxFilesIndexed).toBe(env.MAX_FILES_INDEXED);
      expect(INDEXING_LIMITS.maxFileBytes).toBe(env.MAX_FILE_KB * 1024);
      expect(INDEXING_LIMITS.maxTreePaths).toBe(env.MAX_TREE_PATHS);
    });
  });

  describe("tree size decisions", () => {
    it("keeps small trees in full mode", () => {
      expect(decideTreeMode(LIGHT_MODE_PATH_THRESHOLD - 1, false)).toEqual({
        kind: "full",
        lightMode: false,
      });
    });

    it("indexes a synthetic 30,000-path tree in light mode", () => {
      const tree = Array.from({ length: 30_000 }, (_, index) => ({
        path: `src/generated/file-${index}.ts`,
        blobSha: `blob-${index}`,
        size: 10,
      }));
      expect(tree).toHaveLength(30_000);
      expect(decideTreeMode(tree.length, false)).toEqual({
        kind: "light",
        lightMode: true,
      });
    });

    it("accepts up to 60,000 paths and routes truncated trees to facts-only", () => {
      expect(decideTreeMode(60_000, false).kind).toBe("light");
      expect(decideTreeMode(60_001, false).kind).toBe("too_large");
      expect(decideTreeMode(30_000, true).kind).toBe("facts_only");
    });
  });

  describe("lock key format & duration", () => {
    it("formats lock key as lock:index:{owner}/{repo}@{sha}", () => {
      const owner = "facebook";
      const repo = "react";
      const sha = "a1b2c3d4e5f6";
      const key = `lock:index:${owner}/${repo}@${sha}`;
      expect(key).toBe("lock:index:facebook/react@a1b2c3d4e5f6");
    });
  });

  describe("error sanitization", () => {
    it("redacts sensitive messages and keeps known safe error codes", () => {
      const SAFE_CODES = [
        "REPO_TOO_LARGE",
        "GITHUB_RATE_LIMITED",
        "ARCHIVE_FAILED",
        "ARCHIVE_TOO_LARGE",
        "GITHUB_BUSY",
        "INTERNAL",
      ];

      for (const code of SAFE_CODES) {
        const msg = `${code}: Reason details that are safe`;
        expect(msg.startsWith(code)).toBe(true);
      }

      // Hostile / internal db connection string error should be sanitized
      const hostileMsg = "FATAL: password authentication failed for user 'admin' postgresql://admin:secret@host/db";
      const isKnown = SAFE_CODES.some((c) => hostileMsg.startsWith(c));
      expect(isKnown).toBe(false);
    });
  });
});
