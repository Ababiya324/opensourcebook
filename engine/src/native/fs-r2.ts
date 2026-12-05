/**
 * An R2 bucket whose objects are files under a root folder. Metadata sits
 * beside each object as `<key>.meta.json`.
 */
/// <reference types="node" />
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import type { R2BucketLike, R2ObjectBodyLike, R2ObjectHeadLike, R2RangeLike } from "../types";

interface ObjectMeta {
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
}

export class FsR2Bucket implements R2BucketLike {
  constructor(readonly root: string) {
    mkdirSync(root, { recursive: true });
  }

  async get(key: string, options?: { range?: R2RangeLike }): Promise<R2ObjectBodyLike | null> {
    const file = this.objectPath(key);
    if (!existsSync(file)) return null;
    const size = statSync(file).size;
    const meta = this.readMeta(key);
    const range = options?.range;
    if (!range) {
      const bytes = readFileSync(file);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      return {
        key,
        size,
        ...meta,
        body: new Response(buffer).body ?? undefined,
        arrayBuffer: async () => buffer.slice(0),
      };
    }
    const start = Math.max(0, range.offset);
    const end = Math.min(size, range.offset + range.length) - 1;
    if (start >= size || end < start) {
      const empty = new ArrayBuffer(0);
      return { key, size, ...meta, body: new Response(empty).body ?? undefined, arrayBuffer: async () => empty };
    }
    const stream = createReadStream(file, { start, end });
    const web = Readable.toWeb(stream) as ReadableStream<Uint8Array>;
    return {
      key,
      size,
      ...meta,
      body: web,
      arrayBuffer: async () => {
        const bytes = readFileSync(file).subarray(start, end + 1);
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      },
    };
  }

  async put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | string | ReadableStream<Uint8Array>,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
  ): Promise<{ key: string }> {
    const file = this.objectPath(key);
    mkdirSync(dirname(file), { recursive: true });
    const bytes = await toBytes(value);
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(temp, Buffer.from(bytes));
    renameSync(temp, file);
    const meta: ObjectMeta = {};
    if (options?.httpMetadata) meta.httpMetadata = options.httpMetadata;
    if (options?.customMetadata) meta.customMetadata = options.customMetadata;
    if (meta.httpMetadata || meta.customMetadata) {
      writeFileSync(this.metaPath(key), JSON.stringify(meta));
    } else if (existsSync(this.metaPath(key))) {
      rmSync(this.metaPath(key), { force: true });
    }
    return { key };
  }

  async head(key: string): Promise<R2ObjectHeadLike | null> {
    const file = this.objectPath(key);
    if (!existsSync(file)) return null;
    return { key, size: statSync(file).size, ...this.readMeta(key) };
  }

  async delete(key: string): Promise<void> {
    rmSync(this.objectPath(key), { force: true });
    rmSync(this.metaPath(key), { force: true });
  }

  private objectPath(key: string): string {
    return join(this.root, ...safeSegments(key));
  }

  private metaPath(key: string): string {
    return `${this.objectPath(key)}.meta.json`;
  }

  private readMeta(key: string): ObjectMeta {
    const path = this.metaPath(key);
    if (!existsSync(path)) return {};
    try {
      return JSON.parse(readFileSync(path, "utf8")) as ObjectMeta;
    } catch {
      return {};
    }
  }
}

function safeSegments(key: string): string[] {
  const parts = key.replace(/^\/+/, "").split(/[/\\]+/).filter(Boolean);
  if (!parts.length || parts.some((part) => part === ".." || part === ".")) {
    throw new Error(`Invalid R2 key: ${key}`);
  }
  const joined = join(...parts);
  if (joined.split(sep).includes("..")) throw new Error(`Invalid R2 key: ${key}`);
  return parts;
}

async function toBytes(value: ArrayBuffer | ArrayBufferView | string | ReadableStream<Uint8Array>): Promise<Uint8Array> {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof ReadableStream) {
    const buffer = await new Response(value).arrayBuffer();
    return new Uint8Array(buffer);
  }
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
}

/** Absolute path of an object file under a bucket root (tests / migration). */
export function objectFileFor(root: string, key: string): string {
  return resolve(join(root, ...safeSegments(key)));
}
