#!/usr/bin/env tsx
/**
 * Post-deploy smoke test.
 *
 * Usage:
 *   pnpm verify:deploy https://your-deployment.example
 *   pnpm verify:deploy https://your-deployment.example --cron-secret "$CRON_SECRET"
 *
 * The script prints PASS/FAIL for each check and exits 1 when any check fails.
 * It never prints the cron secret and sends no other secret.
 */

type CheckStatus = "PASS" | "FAIL" | "SKIP";

interface CheckResult {
  name: string;
  status: CheckStatus;
  detail: string;
}

interface QuotaShape {
  repos: { used: number; limit: number; remaining: number };
  questions: { used: number; limit: number; remaining: number };
  aiExtras: { used: number; limit: number; remaining: number };
  digests: { used: number; limit: number; remaining: number };
  cacheBytes: { used: number; limit: number; remaining: number };
  resetAt: string;
}

interface CuratedItem {
  owner: string;
  repo: string;
  ready: boolean;
}

const results: CheckResult[] = [];

function record(name: string, status: CheckStatus, detail: string): void {
  results.push({ name, status, detail });
}

function pass(name: string, detail: string): void {
  record(name, "PASS", detail);
}

function fail(name: string, detail: string): void {
  record(name, "FAIL", detail);
}

function skip(name: string, detail: string): void {
  record(name, "SKIP", detail);
}

function formatMs(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

function parseArgs(argv: string[]): { baseUrl: string; cronSecret?: string } {
  let baseUrl = "";
  let cronSecret: string | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--cron-secret") {
      cronSecret = argv[index + 1];
      index += 1;
    } else if (arg.startsWith("--cron-secret=")) {
      cronSecret = arg.slice("--cron-secret=".length);
    } else if (!arg.startsWith("-") && !baseUrl) {
      baseUrl = arg;
    }
  }

  if (!baseUrl) {
    throw new Error("Usage: pnpm verify:deploy <baseUrl> [--cron-secret <value>]");
  }

  const parsed = new URL(baseUrl);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("baseUrl must be an http or https URL");
  }

  return { baseUrl: parsed.origin, cronSecret };
}

function isQuotaShape(value: unknown): value is QuotaShape {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  for (const key of ["repos", "questions", "aiExtras", "digests", "cacheBytes"]) {
    const item = candidate[key];
    if (!item || typeof item !== "object") return false;
    const counters = item as Record<string, unknown>;
    if (
      typeof counters.used !== "number" ||
      typeof counters.limit !== "number" ||
      typeof counters.remaining !== "number"
    ) {
      return false;
    }
  }
  return typeof candidate.resetAt === "string";
}

function isCuratedShape(value: unknown): value is { items: CuratedItem[] } {
  if (!value || typeof value !== "object") return false;
  const items = (value as { items?: unknown }).items;
  if (!Array.isArray(items) || items.length === 0) return false;
  return items.every((item) => {
    if (!item || typeof item !== "object") return false;
    const entry = item as Record<string, unknown>;
    return (
      typeof entry.owner === "string" &&
      typeof entry.repo === "string" &&
      typeof entry.ready === "boolean"
    );
  });
}

async function request(
  url: string,
  init: RequestInit = {},
  timeoutMs = 30_000
): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

async function checkLanding(baseUrl: string): Promise<Response | null> {
  try {
    const response = await request(`${baseUrl}/`);
    const body = await response.text();
    if (response.status !== 200) {
      fail("GET /", `expected 200, received ${response.status}`);
      return response;
    }
    if (!body.includes("Replore")) {
      fail("GET /", "response body does not contain the product name");
      return response;
    }
    pass("GET /", `200, ${body.length} bytes`);
    return response;
  } catch (error: unknown) {
    fail("GET /", (error as Error).message);
    return null;
  }
}

async function checkQuota(baseUrl: string): Promise<void> {
  try {
    const response = await request(`${baseUrl}/api/quota`);
    const body = await response.text();
    if (response.status !== 200) {
      fail("GET /api/quota", `expected 200, received ${response.status}`);
      return;
    }
    const payload = JSON.parse(body) as unknown;
    if (!isQuotaShape(payload)) {
      fail("GET /api/quota", "response does not match the quota snapshot shape");
      return;
    }
    pass("GET /api/quota", "200, quota snapshot shape");
  } catch (error: unknown) {
    fail("GET /api/quota", (error as Error).message);
  }
}

async function checkCurated(baseUrl: string): Promise<CuratedItem[]> {
  try {
    const response = await request(`${baseUrl}/api/curated`);
    const body = await response.text();
    if (response.status !== 200) {
      fail("GET /api/curated", `expected 200, received ${response.status}`);
      return [];
    }
    const payload = JSON.parse(body) as unknown;
    if (!isCuratedShape(payload)) {
      fail("GET /api/curated", "response does not contain a curated items array");
      return [];
    }
    const ready = payload.items.filter((item) => item.ready).length;
    pass("GET /api/curated", `200, ${payload.items.length} items (${ready} ready)`);
    return payload.items;
  } catch (error: unknown) {
    fail("GET /api/curated", (error as Error).message);
    return [];
  }
}

function originOf(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

async function checkCanonical(baseUrl: string): Promise<void> {
  try {
    const robotsResponse = await request(`${baseUrl}/robots.txt`);
    const robots = await robotsResponse.text();
    if (robotsResponse.status !== 200) {
      fail("GET /robots.txt", `expected 200, received ${robotsResponse.status}`);
      return;
    }

    const hostLine = robots
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => /^host:/i.test(line));
    const sitemapLine = robots
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => /^sitemap:/i.test(line));

    if (!hostLine || !sitemapLine) {
      fail("GET /robots.txt", "missing Host or Sitemap directive");
      return;
    }

    const canonical = hostLine.replace(/^host:\s*/i, "").replace(/\/$/, "");
    const canonicalOrigin = originOf(canonical);
    const sitemapUrl = sitemapLine.replace(/^sitemap:\s*/i, "");
    const sitemapOrigin = originOf(sitemapUrl);

    if (!canonicalOrigin || !sitemapOrigin) {
      fail("GET /robots.txt", "Host or Sitemap is not a valid URL");
      return;
    }
    if (canonicalOrigin !== sitemapOrigin) {
      fail("GET /robots.txt", "Host and Sitemap use different origins");
      return;
    }

    const base = new URL(baseUrl);
    const isLocal = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(base.hostname);
    if (!isLocal && canonicalOrigin !== base.origin) {
      fail(
        "GET /robots.txt",
        `canonical origin ${canonicalOrigin} does not match ${base.origin}`
      );
      return;
    }

    const sitemapResponse = await request(`${baseUrl}/sitemap.xml`);
    const sitemap = await sitemapResponse.text();
    if (sitemapResponse.status !== 200) {
      fail("GET /sitemap.xml", `expected 200, received ${sitemapResponse.status}`);
      return;
    }

    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!);
    if (locs.length === 0) {
      fail("GET /sitemap.xml", "no <loc> entries found");
      return;
    }
    const foreign = locs.filter((loc) => originOf(loc) !== canonicalOrigin);
    if (foreign.length > 0) {
      fail("GET /sitemap.xml", `${foreign.length} URL(s) use a different origin`);
      return;
    }

    pass("GET /robots.txt", `200, canonical ${canonicalOrigin}`);
    pass("GET /sitemap.xml", `200, ${locs.length} URLs on ${canonicalOrigin}`);
  } catch (error: unknown) {
    fail("GET /robots.txt + /sitemap.xml", (error as Error).message);
  }
}

function checkSecurityHeaders(response: Response | null): void {
  if (!response) {
    fail("Security headers", "landing response unavailable");
    return;
  }

  const csp = response.headers.get("content-security-policy") ?? "";
  const hsts = response.headers.get("strict-transport-security") ?? "";
  const nosniff = response.headers.get("x-content-type-options") ?? "";
  const frame = response.headers.get("x-frame-options") ?? "";

  const problems: string[] = [];
  if (!csp.includes("default-src 'self'")) problems.push("CSP default-src");
  if (!csp.includes("frame-ancestors 'none'")) problems.push("CSP frame-ancestors");
  if (!hsts) problems.push("HSTS");
  if (nosniff.toLowerCase() !== "nosniff") problems.push("nosniff");
  if (frame.toUpperCase() !== "DENY") problems.push("X-Frame-Options");

  if (problems.length > 0) {
    fail("Security headers", `missing or invalid: ${problems.join(", ")}`);
    return;
  }
  pass("Security headers", "CSP, HSTS, nosniff, frame protection");
}

async function checkNotFound(baseUrl: string): Promise<void> {
  try {
    const response = await request(`${baseUrl}/__replore_missing_page__`);
    const body = await response.text();
    if (response.status !== 404) {
      fail("Styled 404", `expected 404, received ${response.status}`);
      return;
    }
    if (!body.includes("This page does not exist.")) {
      fail("Styled 404", "404 page is missing the expected copy");
      return;
    }
    pass("Styled 404", "404 with the styled page");
  } catch (error: unknown) {
    fail("Styled 404", (error as Error).message);
  }
}

async function checkCrossOrigin(baseUrl: string): Promise<void> {
  try {
    const response = await request(`${baseUrl}/api/feedback`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://cross-origin.example",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({}),
    });
    if (response.status !== 403) {
      fail("Cross-origin feedback", `expected 403, received ${response.status}`);
      return;
    }
    pass("Cross-origin feedback", "403 for a cross-origin POST");
  } catch (error: unknown) {
    fail("Cross-origin feedback", (error as Error).message);
  }
}

async function checkCronUnauthorized(baseUrl: string): Promise<void> {
  try {
    const response = await request(`${baseUrl}/api/cron/daily`);
    if (response.status !== 401) {
      fail("Cron without bearer", `expected 401, received ${response.status}`);
      return;
    }
    pass("Cron without bearer", "401");
  } catch (error: unknown) {
    fail("Cron without bearer", (error as Error).message);
  }
}

interface OpenOutcome {
  commitSha?: string;
  stageTimes: Array<{ stage: string; ms: number }>;
}

async function checkOpen(baseUrl: string, items: CuratedItem[]): Promise<OpenOutcome> {
  const chosen = items.find((item) => item.ready) ?? items[0] ?? {
    owner: "colinhacks",
    repo: "zod",
    ready: false,
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  const started = Date.now();
  const stageTimes: Array<{ stage: string; ms: number }> = [];
  const seen = new Set<string>();

  try {
    const response = await fetch(
      `${baseUrl}/api/repos/${encodeURIComponent(chosen.owner)}/${encodeURIComponent(chosen.repo)}/open`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
        signal: controller.signal,
      }
    );

    if (response.status !== 200) {
      const body = await response.text();
      fail(
        `POST /open ${chosen.owner}/${chosen.repo}`,
        `expected 200, received ${response.status}: ${body.slice(0, 180)}`
      );
      return { stageTimes };
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/x-ndjson")) {
      fail(
        `POST /open ${chosen.owner}/${chosen.repo}`,
        `expected NDJSON, received ${contentType || "no content type"}`
      );
      return { stageTimes };
    }

    const reader = response.body?.getReader();
    if (!reader) {
      fail(`POST /open ${chosen.owner}/${chosen.repo}`, "response has no body");
      return { stageTimes };
    }

    const decoder = new TextDecoder();
    let buffer = "";
    let ready: Record<string, unknown> | null = null;
    let streamError: { code?: string; message?: string } | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const event = JSON.parse(trimmed) as Record<string, unknown>;
        if (event.type === "status" && typeof event.stage === "string") {
          const stage = event.stage;
          if (!seen.has(stage)) {
            seen.add(stage);
            stageTimes.push({ stage, ms: Date.now() - started });
          }
        } else if (event.type === "ready") {
          ready = event;
          break;
        } else if (event.type === "error") {
          streamError = (event.error ?? {}) as { code?: string; message?: string };
          break;
        }
      }

      if (ready || streamError) break;
    }

    await reader.cancel().catch(() => {});

    const stages = stageTimes.map((item) => `${item.stage} ${formatMs(item.ms)}`).join(", ");

    if (streamError) {
      fail(
        `POST /open ${chosen.owner}/${chosen.repo}`,
        `${streamError.code ?? "ERROR"}: ${streamError.message ?? "stream failed"} (${stages})`
      );
      return { stageTimes };
    }

    if (!ready) {
      fail(
        `POST /open ${chosen.owner}/${chosen.repo}`,
        `stream ended before ready (${stages})`
      );
      return { stageTimes };
    }

    const total = Date.now() - started;
    pass(
      `POST /open ${chosen.owner}/${chosen.repo}`,
      `ready in ${formatMs(total)} (${stages})`
    );
    return {
      commitSha: typeof ready.commitSha === "string" ? ready.commitSha : undefined,
      stageTimes,
    };
  } catch (error: unknown) {
    const message =
      (error as Error).name === "AbortError"
        ? "did not reach ready within 60s"
        : (error as Error).message;
    fail(`POST /open ${chosen.owner}/${chosen.repo}`, message);
    return { stageTimes };
  } finally {
    clearTimeout(timeout);
  }
}

async function checkOverviewAndGraph(
  baseUrl: string,
  items: CuratedItem[],
  outcome: OpenOutcome
): Promise<void> {
  const chosen = items.find((item) => item.ready) ?? items[0] ?? {
    owner: "colinhacks",
    repo: "zod",
    ready: false,
  };
  const query = outcome.commitSha ? `?sha=${encodeURIComponent(outcome.commitSha)}` : "";
  const base = `${baseUrl}/api/repos/${encodeURIComponent(chosen.owner)}/${encodeURIComponent(chosen.repo)}`;

  try {
    const response = await request(`${base}/overview${query}`);
    const body = await response.text();
    if (response.status !== 200) {
      fail(
        `GET /overview ${chosen.owner}/${chosen.repo}`,
        `expected 200, received ${response.status}`
      );
    } else {
      const payload = JSON.parse(body) as Record<string, unknown>;
      if (payload.owner !== chosen.owner || payload.repo !== chosen.repo) {
        fail(`GET /overview ${chosen.owner}/${chosen.repo}`, "unexpected owner/repo in payload");
      } else {
        pass(`GET /overview ${chosen.owner}/${chosen.repo}`, "200");
      }
    }
  } catch (error: unknown) {
    fail(`GET /overview ${chosen.owner}/${chosen.repo}`, (error as Error).message);
  }

  try {
    const response = await request(`${base}/graph${query}`);
    const body = await response.text();
    if (response.status !== 200) {
      fail(
        `GET /graph ${chosen.owner}/${chosen.repo}`,
        `expected 200, received ${response.status}`
      );
      return;
    }
    const payload = JSON.parse(body) as { graph?: { nodes?: unknown } };
    if (!payload.graph || !Array.isArray(payload.graph.nodes)) {
      fail(`GET /graph ${chosen.owner}/${chosen.repo}`, "response has no graph nodes");
      return;
    }
    pass(`GET /graph ${chosen.owner}/${chosen.repo}`, `200, ${payload.graph.nodes.length} nodes`);
  } catch (error: unknown) {
    fail(`GET /graph ${chosen.owner}/${chosen.repo}`, (error as Error).message);
  }
}

async function checkCronAuthorized(baseUrl: string, cronSecret?: string): Promise<void> {
  if (!cronSecret) {
    skip("Cron with bearer", "not run; pass --cron-secret to enable");
    return;
  }

  try {
    const response = await request(`${baseUrl}/api/cron/daily`, {
      headers: { authorization: `Bearer ${cronSecret}` },
    });
    if (response.status !== 200) {
      fail("Cron with bearer", `expected 200, received ${response.status}`);
      return;
    }
    pass("Cron with bearer", "200");
  } catch (error: unknown) {
    fail("Cron with bearer", (error as Error).message);
  }
}

async function main(): Promise<void> {
  const { baseUrl, cronSecret } = parseArgs(process.argv.slice(2));
  console.log(`Replore deploy verification · ${baseUrl}`);
  console.log("");

  const landing = await checkLanding(baseUrl);
  checkSecurityHeaders(landing);
  await checkQuota(baseUrl);
  const curated = await checkCurated(baseUrl);
  await checkCanonical(baseUrl);
  await checkNotFound(baseUrl);
  await checkCrossOrigin(baseUrl);
  await checkCronUnauthorized(baseUrl);
  const openOutcome = await checkOpen(baseUrl, curated);
  await checkOverviewAndGraph(baseUrl, curated, openOutcome);
  await checkCronAuthorized(baseUrl, cronSecret);

  const width = Math.max(...results.map((result) => result.name.length));
  for (const result of results) {
    console.log(`${result.status.padEnd(5)}  ${result.name.padEnd(width)}  ${result.detail}`);
  }

  const failed = results.filter((result) => result.status === "FAIL").length;
  const skipped = results.filter((result) => result.status === "SKIP").length;
  console.log("");
  console.log(
    `${results.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped.`
  );
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error: unknown) => {
  console.error(`verify:deploy failed: ${(error as Error).message}`);
  process.exit(1);
});
