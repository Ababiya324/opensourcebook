/**
 * Native Node 24 entry for the engine: sqlite D1, filesystem R2, in-process
 * queues, and a plain HTTP server around the Worker's fetch/queue handlers.
 *
 *   node --experimental-strip-types src/native/main.ts --ip 127.0.0.1 --port 8787 --data <folder> [--env-file <file>]
 */
/// <reference types="node" />
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { WorkerBindings } from "../types";
import { loadEnvFile, flag } from "./env-file";
import { FsR2Bucket } from "./fs-r2";
import { NativeJobQueues } from "./job-queue";
import { migrateFromWrangler } from "./migrate-wrangler";
import { findRepoRoot, nativePaths } from "./paths";
import { createWaitUntilContext, queueBatchHandler, startHttpServer } from "./server";
import { openSqliteD1 } from "./sqlite-d1";

const BYTE_QUEUE = "re-byte-jobs";
const HEAVY_QUEUE = "re-heavy-jobs";
const DEAD_LETTER_QUEUE = "re-byte-jobs-dlq";

async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const envFile = flag(argv, "env-file");
  if (envFile) loadEnvFile(resolve(envFile));

  const ip = flag(argv, "ip") ?? "127.0.0.1";
  const port = Number(flag(argv, "port") ?? 8787);
  if (!Number.isFinite(port) || port <= 0) throw new Error(`Invalid --port: ${flag(argv, "port")}`);

  const dataFlag = flag(argv, "data");
  const dataDir = resolve(dataFlag ?? process.env.OPENSOURCEBOOK_ENGINE_DATA?.trim() ?? join(process.cwd(), ".opensourcebook-engine"));
  const paths = nativePaths(dataDir);

  const repoRoot = findRepoRoot();
  if (repoRoot && !process.env.OPENSOURCEBOOK_ROOT) process.env.OPENSOURCEBOOK_ROOT = repoRoot;
  if (repoRoot && !process.env.OPENSOURCEBOOK_VERSION) {
    const version = versionOf(repoRoot);
    if (version) process.env.OPENSOURCEBOOK_VERSION = version;
  }

  const wranglerV3 = resolveWranglerV3(dataDir);
  if (wranglerV3) {
    migrateFromWrangler({ dataDir: paths.root, wranglerV3 });
  }

  const db = openSqliteD1(paths.db);
  const assets = new FsR2Bucket(paths.r2);
  const ctx = createWaitUntilContext();

  const bindings: WorkerBindings = {
    ...varsFromProcess(process.env),
    OPENSOURCEBOOK_JOB_DB: db,
    OPENSOURCEBOOK_ASSETS: assets,
    OPENSOURCEBOOK_JOB_HEAVY_QUEUE: process.env.OPENSOURCEBOOK_JOB_HEAVY_QUEUE ?? HEAVY_QUEUE,
    OPENSOURCEBOOK_JOB_DEAD_LETTER_QUEUE: process.env.OPENSOURCEBOOK_JOB_DEAD_LETTER_QUEUE ?? DEAD_LETTER_QUEUE,
  };

  const queues = new NativeJobQueues({
    path: paths.queue,
    byteQueue: BYTE_QUEUE,
    heavyQueue: HEAVY_QUEUE,
    deadLetterQueue: DEAD_LETTER_QUEUE,
    onBatch: queueBatchHandler(bindings, ctx),
  });
  bindings.OPENSOURCEBOOK_BYTE_QUEUE = queues.sender(BYTE_QUEUE) as WorkerBindings["OPENSOURCEBOOK_BYTE_QUEUE"];
  bindings.OPENSOURCEBOOK_HEAVY_QUEUE = queues.sender(HEAVY_QUEUE) as WorkerBindings["OPENSOURCEBOOK_HEAVY_QUEUE"];

  queues.start();
  const http = await startHttpServer({ ip, port, bindings, ctx });
  console.log(`Ready on ${http.url}`);

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    await http.close().catch(() => undefined);
    await queues.stop().catch(() => undefined);
    db.close();
    process.exit(0);
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => void close());
  }
}

function resolveWranglerV3(dataDir: string): string | undefined {
  const named = process.env.OPENSOURCEBOOK_WRANGLER_V3?.trim();
  if (named) return resolve(named);
  const local = join(dataDir, "v3");
  return existsSync(local) ? local : undefined;
}

/** Copies string env vars the Worker reads; bindings are set separately. */
/** The root package.json's version, or undefined. */
function versionOf(root: string): string | undefined {
  try {
    const version = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown }).version;
    return typeof version === "string" ? version : undefined;
  } catch {
    return undefined;
  }
}

function varsFromProcess(env: NodeJS.ProcessEnv): WorkerBindings {
  const out: WorkerBindings = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (key.startsWith("OPENSOURCEBOOK_") || key.startsWith("RE_") || KNOWN_VARS.has(key)) {
      (out as Record<string, string>)[key] = value;
    }
  }
  return out;
}

const KNOWN_VARS = new Set([
  "ASSET_PUBLIC_BASE_URL",
  "YTDLP_SIDECAR_URL",
  "YTDLP_SIDECAR_TOKEN",
  "VIDEO_MAKER_DEFAULT",
  "SCENES_SERVICE_URL",
  "SCENES_SERVICE_TOKEN",
  "LOCAL_FILES_URL",
  "LOCAL_FILES_TOKEN",
  "CHAT_AGENT_URL",
  "CHAT_AGENT_TOKEN",
  "CHAT_AGENT",
  "CHAT_AGENT_MODEL",
  "CHAT_AGENT_EFFORT",
  "CHAT_AGENT_CALLBACK_URL",
  "CHAT_AGENT_TIMEOUT_MS",
  "ITEM_AGENT_MODEL",
  "ITEM_AGENT_EFFORT",
  "ITEM_MAKER_DEFAULT",
  "JINA_API_KEY",
  "PAPERS_CONTACT_EMAIL",
]);

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exit(1);
});
