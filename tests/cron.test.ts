import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const runDailyJobMock = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({ CRON_SECRET: "cron-test-secret" as string | undefined }));
vi.mock("../src/core/config/env", () => ({ env: envMock }));
vi.mock("../src/core/jobs/daily", () => ({ runDailyJob: runDailyJobMock }));

import { GET, POST, maxDuration } from "../src/app/api/cron/daily/route";

describe("daily cron authorization", () => {
  it("fails closed without a valid cron bearer secret", async () => {
    expect((await GET(new NextRequest("http://localhost/api/cron/daily"))).status).toBe(401);
    expect((await GET(new NextRequest("http://localhost/api/cron/daily", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
    expect(runDailyJobMock).not.toHaveBeenCalled();
  });

  it("fails closed when CRON_SECRET is unset", async () => {
    envMock.CRON_SECRET = undefined;
    expect((await GET(new NextRequest("http://localhost/api/cron/daily", { headers: { authorization: "Bearer cron-test-secret" } }))).status).toBe(401);
    envMock.CRON_SECRET = "cron-test-secret";
  });

  it("accepts both GET and POST with the right secret and has the required duration", async () => {
    runDailyJobMock.mockResolvedValue({ ok: true, tasks: [] });
    const headers = { authorization: "Bearer cron-test-secret" };
    expect((await GET(new NextRequest("http://localhost/api/cron/daily", { headers }))).status).toBe(200);
    expect((await POST(new NextRequest("http://localhost/api/cron/daily", { method: "POST", headers }))).status).toBe(200);
    expect(runDailyJobMock).toHaveBeenCalledTimes(2);
    expect(maxDuration).toBe(300);
  });
});
