import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { env } from "@/core/config/env";
import { runDailyJob } from "@/core/jobs/daily";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(request: NextRequest): boolean {
  const secret = env.CRON_SECRET;
  const received = request.headers.get("authorization");
  if (!secret || !received) return false;
  const expected = `Bearer ${secret}`;
  const actualBytes = Buffer.from(received); const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

async function handle(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Cron authorization failed." } }, { status: 401 });
  return NextResponse.json(await runDailyJob());
}

export const GET = handle;
export const POST = handle;
