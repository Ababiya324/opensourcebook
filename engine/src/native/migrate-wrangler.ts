/**
 * One-time copy of a person's local Miniflare D1 + R2 into the native data
 * folder. Leaves `.wrangler/` untouched as a backup. A marker file records
 * that the copy already ran.
 */
/// <reference types="node" />
import { createHash, createHmac } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MIGRATED_FROM_WRANGLER, nativePaths } from "./paths.ts";

/** Default local database id from the committed `engine/wrangler.toml`. */
export const DEFAULT_DATABASE_ID = "00000000-0000-0000-0000-000000000000";
/** Default local R2 bucket name from the committed `engine/wrangler.toml`. */
export const DEFAULT_BUCKET_NAME = "re-assets";
const PREVIEW_BUCKET_NAME = "re-assets-preview";

export interface MigrateWranglerOptions {
  /** Native data folder (`--data`). */
  dataDir: string;
  /**
   * Miniflare resource root that already includes `v3` (e.g.
   * `engine/.wrangler/state/v3` or `<appData>/data/v3`).
   */
  wranglerV3: string;
  databaseId?: string;
  /** A sole earlier database selected by the launcher when the current one is empty. */
  databaseFile?: string;
  bucketName?: string;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface MigrateWranglerResult {
  migrated: boolean;
  reason: string;
  database?: boolean;
  objects?: number;
}

/**
 * The SQLite file Miniflare keeps for a D1 database id (same HMAC naming as
 * `cli/database.ts` `databaseFile`).
 */
export function miniflareObjectFile(objectsDir: string, uniqueKey: string, name: string): string {
  const key = createHash("sha256").update(uniqueKey).digest();
  const first = createHmac("sha256", key).update(name).digest().subarray(0, 16);
  const second = createHmac("sha256", key).update(first).digest().subarray(0, 16);
  return join(objectsDir, `${Buffer.concat([first, second]).toString("hex")}.sqlite`);
}

export function d1FileInWrangler(wranglerV3: string, databaseId: string = DEFAULT_DATABASE_ID): string {
  return miniflareObjectFile(join(wranglerV3, "d1", "miniflare-D1DatabaseObject"), "miniflare-D1DatabaseObject", databaseId);
}

export function r2MetaFileInWrangler(wranglerV3: string, bucketName: string = DEFAULT_BUCKET_NAME): string {
  return miniflareObjectFile(join(wranglerV3, "r2", "miniflare-R2BucketObject"), "miniflare-R2BucketObject", bucketName);
}

export function r2BlobDirInWrangler(wranglerV3: string, bucketName: string = DEFAULT_BUCKET_NAME): string {
  return join(wranglerV3, "r2", bucketName, "blobs");
}

/**
 * Copies Miniflare D1 + R2 into the native folder when that folder is new and
 * the marker is absent. Idempotent once `.migrated-from-wrangler` exists.
 */
export function migrateFromWrangler(options: MigrateWranglerOptions): MigrateWranglerResult {
  const paths = nativePaths(options.dataDir);
  const log = options.log ?? ((line) => console.log(line));
  mkdirSync(paths.root, { recursive: true });

  if (existsSync(paths.migratedMarker)) {
    return { migrated: false, reason: "already migrated" };
  }
  const stage = nativePaths(join(paths.root, ".wrangler-import"));
  if (!existsSync(stage.migratedMarker)) {
    if (existsSync(paths.db) || hasR2Objects(paths.r2)) {
      return { migrated: false, reason: "native data already present" };
    }

    const databaseId = options.databaseId ?? DEFAULT_DATABASE_ID;
    const d1Source = options.databaseFile ?? d1FileInWrangler(options.wranglerV3, databaseId);
    const buckets = options.bucketName ? [options.bucketName] : [PREVIEW_BUCKET_NAME, DEFAULT_BUCKET_NAME];
    const bucketName = buckets.find((name) => existsSync(r2MetaFileInWrangler(options.wranglerV3, name)));
    const hasD1 = existsSync(d1Source);
    if (!hasD1 && !bucketName) {
      return { migrated: false, reason: "no wrangler state" };
    }

    // A failed copy can be retried from scratch. Once ready, a restart can finish
    // moving either staged resource into place, even if the other already moved.
    rmSync(stage.root, { recursive: true, force: true });
    mkdirSync(stage.root);
    if (hasD1) vacuumInto(d1Source, stage.db);
    const objects = bucketName
      ? copyR2Objects(r2MetaFileInWrangler(options.wranglerV3, bucketName), r2BlobDirInWrangler(options.wranglerV3, bucketName), stage.r2)
      : 0;
    const ready = join(stage.root, "ready.json");
    writeMarker(ready, options, { databaseId, bucketName, database: hasD1, objects, from: options.wranglerV3 });
    renameSync(ready, stage.migratedMarker);
  }

  const { database, objects } = JSON.parse(readFileSync(stage.migratedMarker, "utf8")) as { database: boolean; objects: number };
  if (existsSync(stage.r2)) renameSync(stage.r2, paths.r2);
  if (existsSync(stage.db)) renameSync(stage.db, paths.db);
  renameSync(stage.migratedMarker, paths.migratedMarker);
  rmSync(stage.root, { recursive: true, force: true });
  if (database) log("  Copied your projects from the earlier local database.");
  if (objects) log(`  Copied ${objects} stored file${objects === 1 ? "" : "s"}.`);
  return { migrated: true, reason: "copied from wrangler", database, objects };
}

function hasR2Objects(r2Root: string): boolean {
  if (!existsSync(r2Root)) return false;
  return readdirSync(r2Root, { recursive: true }).some((name) => typeof name === "string" && !name.endsWith(".meta.json"));
}

function writeMarker(path: string, options: MigrateWranglerOptions, detail: Record<string, unknown>): void {
  const at = (options.now ?? (() => new Date()))().toISOString();
  writeFileSync(path, `${JSON.stringify({ at, ...detail }, null, 2)}\n`);
}

/** Read-only VACUUM INTO so WAL pages are included without writing the source. */
function vacuumInto(source: string, target: string): void {
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    db.prepare("VACUUM INTO ?").run(target);
  } finally {
    db.close();
  }
  const copy = new DatabaseSync(target);
  try {
    const row = copy.prepare("PRAGMA quick_check").get() as { quick_check: string };
    if (row.quick_check !== "ok") throw new Error(`Migrated database failed integrity check: ${row.quick_check}`);
    if (copy.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'd1_migrations'").get()) {
      copy.exec(`
        CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL);
        INSERT OR IGNORE INTO _migrations (name, applied_at) SELECT name, applied_at FROM d1_migrations;
      `);
    }
  } finally {
    copy.close();
  }
}

function copyR2Objects(metaDbPath: string, blobsDir: string, r2Root: string): number {
  mkdirSync(r2Root, { recursive: true });
  const db = new DatabaseSync(metaDbPath, { readOnly: true });
  let count = 0;
  try {
    const rows = db
      .prepare("SELECT key, blob_id, size, http_metadata, custom_metadata FROM _mf_objects WHERE blob_id IS NOT NULL")
      .all() as Array<{ key: string; blob_id: string; size: number; http_metadata: string; custom_metadata: string }>;
    for (const row of rows) {
      const blob = join(blobsDir, row.blob_id);
      if (!existsSync(blob)) continue;
      const parts = row.key.replace(/^\/+/, "").split(/[/\\]+/).filter(Boolean);
      if (!parts.length || parts.some((part) => part === ".." || part === ".")) continue;
      const file = join(r2Root, ...parts);
      mkdirSync(dirname(file), { recursive: true });
      copyFileSync(blob, file);
      const httpMetadata = parseJsonRecord(row.http_metadata);
      const customMetadata = parseStringRecord(row.custom_metadata);
      const meta: Record<string, unknown> = {};
      if (httpMetadata?.contentType) meta.httpMetadata = { contentType: String(httpMetadata.contentType) };
      if (customMetadata) meta.customMetadata = customMetadata;
      if (Object.keys(meta).length) writeFileSync(`${file}.meta.json`, JSON.stringify(meta));
      count += 1;
    }
  } finally {
    db.close();
  }
  return count;
}

function parseJsonRecord(text: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function parseStringRecord(text: string): Record<string, string> | undefined {
  const record = parseJsonRecord(text);
  if (!record) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === "string") out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

// Re-export the marker name for callers that only need the constant.
export { MIGRATED_FROM_WRANGLER };
