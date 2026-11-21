#!/usr/bin/env tsx
import fs from "node:fs";
import path from "node:path";

process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") process.exit(0);
});

function loadLocalEnv(): void {
  for (const name of [".env.local", ".env"]) {
    const envPath = path.join(process.cwd(), name);
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!match || process.env[match[1]!] !== undefined) continue;
      const raw = match[2]!.trim();
      process.env[match[1]!] = raw.replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, "$1$2");
    }
  }
}

function parseArgs(args: string[]) {
  const options: {
    repoArg?: string;
    question?: string;
    action?: "overview" | "explain_file" | "start_reading" | "how_to_run";
    pinnedFiles: string[];
    byok: boolean;
  } = {
    pinnedFiles: [],
    byok: false,
  };

  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg) continue;

    if (arg.startsWith("--action=")) {
      options.action = arg.slice("--action=".length) as "overview" | "explain_file" | "start_reading" | "how_to_run";
    } else if (arg === "--action") {
      options.action = args[++i] as "overview" | "explain_file" | "start_reading" | "how_to_run";
    } else if (arg.startsWith("--pin=")) {
      options.pinnedFiles.push(arg.slice("--pin=".length));
    } else if (arg === "--pin") {
      const p = args[++i];
      if (p) options.pinnedFiles.push(p);
    } else if (arg === "--byok") {
      options.byok = true;
    } else if (!arg.startsWith("--")) {
      positional.push(arg);
    }
  }

  options.repoArg = positional[0];
  options.question = positional.slice(1).join(" ");

  return options;
}

async function main() {
  loadLocalEnv();
  const { runChatPipeline } = await import("../src/core/chat/pipeline");
  const { env } = await import("../src/core/config/env");

  const args = process.argv.slice(2);
  const { repoArg, question, action, pinnedFiles, byok } = parseArgs(args);

  if (!repoArg) {
    console.error("Usage: pnpm tsx scripts/cli-ask.ts owner/repo [\"question\"] [--action=<action>] [--pin=<path>] [--byok]");
    process.exit(1);
  }

  const [owner, repo] = repoArg.split("/");
  if (!owner || !repo) {
    console.error("Error: repository must be in owner/repo format");
    process.exit(1);
  }

  const promptMessage = question || (action ? `Execute action: ${action}` : "Summarize this repository");

  console.log(`\n=== Replore CLI Chat Pipeline ===`);
  console.log(`Repository: ${owner}/${repo}`);
  console.log(`Question:   "${promptMessage}"`);
  if (action) console.log(`Action:     ${action}`);
  if (pinnedFiles.length > 0) console.log(`Pinned:     ${pinnedFiles.join(", ")}`);
  if (byok) console.log(`Mode:       BYOK Gemini Key enabled`);
  console.log(`---------------------------------\n`);

  const req = {
    owner,
    repo,
    message: promptMessage,
    action,
    pinnedFiles,
    apiKey: byok ? env.GEMINI_API_KEY : undefined,
  };

  const startTime = Date.now();
  let firstDeltaTime: number | null = null;
  const stageTimings: Array<{ stage: string; ms: number; detail?: Record<string, unknown> }> = [];

  let citationsTotal = 0;
  let citationsValid = 0;
  let filesLoadedCount = 0;
  let isCached = false;
  let providerUsed = "unknown";
  let modelUsed = "unknown";
  let hasPrintedAnswerHeader = false;

  const pipelineReq = {
    ...req,
    onStageTiming: (stage: string, ms: number, detail?: Record<string, unknown>) => {
      stageTimings.push({ stage, ms, detail });
    },
  };

  try {
    for await (const event of runChatPipeline(pipelineReq)) {
      if (event.type === "status") {
        const prefix = event.stage === "verifying" ? "\n" : "";
        console.log(`${prefix}[stage:${event.stage}] ${event.detail || ""}`);
      } else if (event.type === "files") {
        filesLoadedCount = event.files.length;
        console.log(`[files] Selected ${filesLoadedCount} files:`);
        for (const f of event.files.slice(0, 10)) {
          console.log(`  - ${f.path} (${f.lines} lines)`);
        }
        if (event.files.length > 10) {
          console.log(`  ... and ${event.files.length - 10} more`);
        }
      } else if (event.type === "delta") {
        if (!hasPrintedAnswerHeader) {
          console.log(`\n--- Streamed Answer ---`);
          hasPrintedAnswerHeader = true;
          firstDeltaTime = Date.now();
        }
        process.stdout.write(event.text);
      } else if (event.type === "block") {
        console.log(`\n[block:${event.block.type}]`);
        console.log(JSON.stringify(event.block.data, null, 2));
      } else if (event.type === "citations") {
        citationsTotal = event.items.length;
        citationsValid = event.items.filter((c) => c.valid).length;
        console.log(`\n\n--- Citations Verified (${citationsValid}/${citationsTotal} valid) ---`);
        for (const item of event.items) {
          const status = item.valid ? "VALID" : "INVALID";
          console.log(`[${status}] ${item.path}:${item.start}-${item.end} -> ${item.permalink}`);
        }
      } else if (event.type === "meta") {
        isCached = event.cached;
        providerUsed = event.provider;
        modelUsed = event.model;
        if (event.suggestDiagram) {
          console.log(`[meta] Suggests architectural diagram view`);
        }
      } else if (event.type === "error") {
        console.error(`\n[error:${event.code}] ${event.message}`);
      } else if (event.type === "done") {
        console.log(`\n[done] Pipeline complete.`);
      }
    }
  } catch (err: unknown) {
    console.error(`\nExecution Error: ${(err as Error).message}`);
  }

  const totalTime = Date.now() - startTime;
  const ttft = firstDeltaTime ? firstDeltaTime - startTime : null;

  if (stageTimings.length > 0) {
    console.log(`\n=== Stage Timings ===`);
    for (const timing of stageTimings) {
      const detail = timing.detail
        ? " " +
          Object.entries(timing.detail)
            .map(([key, value]) => `${key}=${String(value)}`)
            .join(" ")
        : "";
      console.log(`${timing.stage.padEnd(22)} ${String(timing.ms).padStart(6)} ms${detail}`);
    }
  }

  console.log(`\n=== Execution Summary ===`);
  console.log(`Total Latency:        ${totalTime} ms`);
  if (ttft !== null) console.log(`Time-to-first-token:  ${ttft} ms`);
  console.log(`Answer Cached:        ${isCached ? "YES" : "NO"}`);
  console.log(`Provider / Model:     ${providerUsed} / ${modelUsed}`);
  console.log(`Files Loaded:         ${filesLoadedCount}`);
  console.log(`Citations Verified:   ${citationsValid} / ${citationsTotal}`);
  console.log(`=========================\n`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
