/// <reference types="node" />
import { createHash, createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_BUCKET_NAME,
  DEFAULT_DATABASE_ID,
  d1FileInWrangler,
  migrateFromWrangler,
  miniflareObjectFile,
  r2BlobDirInWrangler,
  r2MetaFileInWrangler,
} from "../../src/native/migrate-wrangler";
import { MIGRATED_FROM_WRANGLER, nativePaths } from "../../src/native/paths";
import { openSqliteD1 } from "../../src/native/sqlite-d1";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("migrate from wrangler", () => {
  it("uses the same D1 object file naming as the launcher", () => {
    const dir = "/tmp/v3/d1/miniflare-D1DatabaseObject";
    const a = miniflareObjectFile(dir, "miniflare-D1DatabaseObject", DEFAULT_DATABASE_ID);
    const key = createHash("sha256").update("miniflare-D1DatabaseObject").digest();
    const first = createHmac("sha256", key).update(DEFAULT_DATABASE_ID).digest().subarray(0, 16);
    const second = createHmac("sha256", key).update(first).digest().subarray(0, 16);
    expect(a).toBe(join(dir, `${Buffer.concat([first, second]).toString("hex")}.sqlite`));
  });

  it("copies D1 and R2 once into an empty native folder", async () => {
    const root = mkdtempSync(join(tmpdir(), "osb-mig-"));
    dirs.push(root);
    const wranglerV3 = join(root, "wrangler", "v3");
    const dataDir = join(root, "native");
    mkdirSync(wranglerV3, { recursive: true });

    const d1Path = d1FileInWrangler(wranglerV3, DEFAULT_DATABASE_ID);
    mkdirSync(join(d1Path, ".."), { recursive: true });
    const source = openSqliteD1(d1Path);
    await source
      .prepare("INSERT INTO projects (id, owner_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
      .bind("p1", "owner", "Migrated", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z")
      .run();
    source.close();

    const previewBucket = `${DEFAULT_BUCKET_NAME}-preview`;
    const metaPath = r2MetaFileInWrangler(wranglerV3, previewBucket);
    mkdirSync(join(metaPath, ".."), { recursive: true });
    const blobs = r2BlobDirInWrangler(wranglerV3, previewBucket);
    mkdirSync(blobs, { recursive: true });
    writeFileSync(join(blobs, "blob-1"), "figure-bytes");
    const meta = new DatabaseSync(metaPath);
    meta.exec(`
      CREATE TABLE _mf_objects (
        key TEXT PRIMARY KEY,
        blob_id TEXT,
        version TEXT NOT NULL,
        size INTEGER NOT NULL,
        etag TEXT NOT NULL,
        uploaded INTEGER NOT NULL,
        checksums TEXT NOT NULL,
        http_metadata TEXT NOT NULL,
        custom_metadata TEXT NOT NULL
      )
    `);
    meta
      .prepare(
        "INSERT INTO _mf_objects (key, blob_id, version, size, etag, uploaded, checksums, http_metadata, custom_metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        "assets/fig",
        "blob-1",
        "v1",
        12,
        "etag",
        Date.now(),
        "{}",
        JSON.stringify({ contentType: "image/png" }),
        JSON.stringify({ kind: "figure" }),
      );
    meta.close();

    const first = migrateFromWrangler({ dataDir, wranglerV3 });
    expect(first.migrated).toBe(true);
    expect(first.objects).toBe(1);

    const paths = nativePaths(dataDir);
    expect(readFileSync(join(paths.r2, "assets", "fig"), "utf8")).toBe("figure-bytes");
    expect(JSON.parse(readFileSync(join(paths.r2, "assets", "fig.meta.json"), "utf8"))).toEqual({
      httpMetadata: { contentType: "image/png" },
      customMetadata: { kind: "figure" },
    });

    const db = openSqliteD1(paths.db);
    const row = await db.prepare("SELECT title FROM projects WHERE id = ?").bind("p1").first<{ title: string }>();
    expect(row?.title).toBe("Migrated");
    db.close();

    expect(JSON.parse(readFileSync(join(dataDir, MIGRATED_FROM_WRANGLER), "utf8"))).toMatchObject({
      database: true,
      objects: 1,
      bucketName: previewBucket,
    });

    const second = migrateFromWrangler({ dataDir, wranglerV3 });
    expect(second).toEqual({ migrated: false, reason: "already migrated" });
  });
});
