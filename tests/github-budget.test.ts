import { beforeEach, describe, expect, it, vi } from "vitest";

const redisMock = vi.hoisted(() => ({ eval: vi.fn(), decrby: vi.fn(), get: vi.fn(), set: vi.fn() }));
vi.mock("../src/core/redis/client", () => ({ redis: redisMock }));

import { reserveGitHubOperation, GitHubBusyError } from "../src/core/github/budget";
import { GITHUB_BYOK_HEADER, getGitHubByokToken, redactGitHubToken } from "../src/core/github/byok";

beforeEach(() => {
  redisMock.eval.mockReset();
  redisMock.decrby.mockReset();
  redisMock.get.mockReset();
});

describe("shared GitHub operation budget", () => {
  it("reserves and refunds unused shared units", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 6]);
    const reservation = await reserveGitHubOperation(6, undefined, new Date("2026-11-05T10:00:00Z"));
    await reservation.refundUnused(2);
    expect(redisMock.eval).toHaveBeenCalledOnce();
    expect(redisMock.decrby).toHaveBeenCalledWith("g:gh:2026-11-05-10", 4);
  });

  it("returns GITHUB_BUSY at the shared cap", async () => {
    redisMock.eval.mockResolvedValueOnce([0, 3500]);
    await expect(reserveGitHubOperation(1, undefined, new Date("2026-11-05T10:00:00Z"))).rejects.toBeInstanceOf(GitHubBusyError);
  });

  it("bypasses the shared counter for a visitor token", async () => {
    const reservation = await reserveGitHubOperation(3, "github_pat_example", new Date("2026-11-05T10:00:00Z"));
    expect(reservation.bypassed).toBe(true);
    expect(redisMock.eval).not.toHaveBeenCalled();
  });

  it("uses a new key at the UTC hour rollover", async () => {
    redisMock.eval.mockResolvedValueOnce([1, 1]);
    await reserveGitHubOperation(1, undefined, new Date("2026-11-05T11:00:00Z"));
    expect(redisMock.eval).toHaveBeenCalledWith(expect.any(String), ["g:gh:2026-11-05-11"], expect.any(Array));
  });
});

describe("GitHub visitor-token safety", () => {
  it("reads only the dedicated BYOK header and redacts tokens", () => {
    expect(getGitHubByokToken({ get: (name) => name === GITHUB_BYOK_HEADER ? "ghp_CANARY123" : null })).toBe("ghp_CANARY123");
    expect(getGitHubByokToken({ get: (name) => name === "authorization" ? "Bearer ghp_CANARY123" : null })).toBeUndefined();
    expect(redactGitHubToken("token github_pat_abcdef123 failed")).toBe("token [REDACTED_GITHUB_TOKEN] failed");
  });

  it("rejects malformed header values instead of forwarding them", () => {
    expect(getGitHubByokToken({ get: () => "ghp_has space" })).toBeUndefined();
    expect(getGitHubByokToken({ get: () => "x".repeat(201) })).toBeUndefined();
    expect(getGitHubByokToken({ get: () => "   " })).toBeUndefined();
  });
});
