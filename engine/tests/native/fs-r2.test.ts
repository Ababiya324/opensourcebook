/// <reference types="node" />
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FsR2Bucket } from "../../src/native/fs-r2";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("filesystem R2", () => {
  it("puts, heads, ranged-gets and deletes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-r2-"));
    dirs.push(dir);
    const bucket = new FsR2Bucket(dir);
    const bytes = new TextEncoder().encode("abcdefghijklmnopqrstuvwxyz");
    await bucket.put("assets/demo", bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
      httpMetadata: { contentType: "text/plain" },
      customMetadata: { kind: "test" },
    });

    const head = await bucket.head("assets/demo");
    expect(head).toMatchObject({ key: "assets/demo", size: 26, httpMetadata: { contentType: "text/plain" }, customMetadata: { kind: "test" } });

    const full = await bucket.get("assets/demo");
    expect(full?.size).toBe(26);
    expect(new TextDecoder().decode(await full!.arrayBuffer())).toBe("abcdefghijklmnopqrstuvwxyz");

    const ranged = await bucket.get("assets/demo", { range: { offset: 10, length: 5 } });
    expect(ranged?.size).toBe(26);
    expect(new TextDecoder().decode(await ranged!.arrayBuffer())).toBe("klmno");

    await bucket.delete("assets/demo");
    expect(await bucket.get("assets/demo")).toBeNull();
    expect(await bucket.head("assets/demo")).toBeNull();
  });

  it("accepts a string and a stream body", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-r2-"));
    dirs.push(dir);
    const bucket = new FsR2Bucket(dir);
    await bucket.put("uploads/a", "hello");
    expect(new TextDecoder().decode(await (await bucket.get("uploads/a"))!.arrayBuffer())).toBe("hello");

    const stream = new Response("from-stream").body!;
    await bucket.put("uploads/b", stream, { httpMetadata: { contentType: "text/plain" } });
    const got = await bucket.get("uploads/b");
    expect(got?.httpMetadata?.contentType).toBe("text/plain");
    expect(new TextDecoder().decode(await got!.arrayBuffer())).toBe("from-stream");
  });
});
