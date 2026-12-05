/// <reference types="node" />
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FsR2Bucket } from "../../src/native/fs-r2";
import { createWaitUntilContext, startHttpServer } from "../../src/native/server";
import { openSqliteD1 } from "../../src/native/sqlite-d1";

const dirs: string[] = [];
const servers: Array<{ close(): Promise<void> }> = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("native HTTP server", () => {
  it("answers GET /health", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-http-"));
    dirs.push(dir);
    const db = openSqliteD1(join(dir, "db.sqlite"));
    const ctx = createWaitUntilContext();
    const http = await startHttpServer({
      ip: "127.0.0.1",
      port: 0,
      bindings: {
        OPENSOURCEBOOK_JOB_DB: db,
        OPENSOURCEBOOK_ASSETS: new FsR2Bucket(join(dir, "r2")),
      },
      ctx,
    });
    servers.push({
      close: async () => {
        await http.close();
        db.close();
      },
    });

    const response = await fetch(`${http.url}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});
