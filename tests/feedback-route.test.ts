import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  resolveActor: vi.fn(),
  checkBurstLimit: vi.fn(),
  insert: vi.fn(),
  values: vi.fn(),
  returning: vi.fn(),
}));

vi.mock("../src/core/quota/actor", () => ({ resolveActor: mocks.resolveActor }));
vi.mock("../src/core/quota/burst", () => ({ checkBurstLimit: mocks.checkBurstLimit }));
vi.mock("../src/core/db/client", () => ({
  db: { insert: mocks.insert },
}));
vi.mock("../src/core/db/schema", () => ({ feedback: { id: "feedback.id" } }));

import { POST } from "../src/app/api/feedback/route";

function request(body: unknown = {}): NextRequest {
  return new NextRequest("http://localhost:3000/api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveActor.mockResolvedValue({ id: "actor-1", ipHash: "ip-hash" });
  mocks.checkBurstLimit.mockResolvedValue({ allowed: true, remaining: 29, resetSec: 40 });
  mocks.insert.mockReturnValue({ values: mocks.values });
  mocks.values.mockReturnValue({ returning: mocks.returning });
  mocks.returning.mockResolvedValue([{ id: "fb-1" }]);
});

describe("POST /api/feedback", () => {
  it("throttles a visitor with 429 before touching the database", async () => {
    mocks.checkBurstLimit.mockResolvedValue({ allowed: false, remaining: 0, resetSec: 44 });

    const response = await POST(request());

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("44");
    const payload = (await response.json()) as {
      error: { code: string; retryAfterSec: number };
    };
    expect(payload.error.code).toBe("BURST_LIMIT_EXCEEDED");
    expect(payload.error.retryAfterSec).toBe(44);
    expect(mocks.checkBurstLimit).toHaveBeenCalledWith("actor-1", "feedback", 30);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("records feedback under the shared 30/min bucket", async () => {
    const response = await POST(
      request({ owner: "acme", repo: "project", commitSha: "abc123", rating: 1 })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, feedbackId: "fb-1" });
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });
});
