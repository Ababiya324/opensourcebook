/**
 * Plain Node HTTP server wrapping the Worker's `fetch` / `queue` handlers.
 */
/// <reference types="node" />
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { JobQueueBatch } from "../jobs/types";
import type { WorkerBindings, WorkerExecutionContext } from "../types";
import worker from "../index";

export interface WaitUntilTracker extends WorkerExecutionContext {
  /** Resolves when every waitUntil promise has settled. */
  drain(): Promise<void>;
  /** How many background promises are still running. */
  pending(): number;
}

/** A context that keeps waitUntil work alive past the HTTP response. */
export function createWaitUntilContext(): WaitUntilTracker {
  const pending = new Set<Promise<unknown>>();
  return {
    waitUntil(promise: Promise<unknown>) {
      const tracked = Promise.resolve(promise).finally(() => pending.delete(tracked));
      pending.add(tracked);
    },
    drain: async () => {
      while (pending.size) await Promise.allSettled([...pending]);
    },
    pending: () => pending.size,
  };
}

export interface NativeHttpServerOptions {
  ip: string;
  port: number;
  /** Worker bindings (D1, R2, queues, vars) under OPENSOURCEBOOK_ / RE_ names. */
  bindings: WorkerBindings;
  /** Shared waitUntil tracker (one per process is fine). */
  ctx?: WaitUntilTracker;
}

export interface NativeHttpServer {
  readonly server: Server;
  readonly ctx: WaitUntilTracker;
  url: string;
  close(): Promise<void>;
}

/** Starts listening and returns once the port is bound. */
export async function startHttpServer(options: NativeHttpServerOptions): Promise<NativeHttpServer> {
  const ctx = options.ctx ?? createWaitUntilContext();
  const server = createServer((req, res) => {
    void handleNodeRequest(req, res, options.bindings, ctx);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.ip, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address();
  const port = typeof address === "object" && address ? address.port : options.port;
  const url = `http://${options.ip}:${port}`;

  return {
    server,
    ctx,
    url,
    async close() {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      await ctx.drain();
    },
  };
}

/** Converts a Node request to a Fetch API Request, runs the Worker, writes the Response. */
export async function handleNodeRequest(
  req: IncomingMessage,
  res: ServerResponse,
  bindings: WorkerBindings,
  ctx: WorkerExecutionContext,
): Promise<void> {
  try {
    const request = await incomingToRequest(req);
    const response = await worker.fetch(request, bindings, ctx);
    await writeResponse(res, response);
  } catch (error) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      res.end(error instanceof Error ? error.message : String(error));
    } else {
      res.destroy(error instanceof Error ? error : undefined);
    }
  }
}

export async function incomingToRequest(req: IncomingMessage, host = "127.0.0.1"): Promise<Request> {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? host}`);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const item of value) headers.append(name, item);
    else headers.set(name, value);
  }
  const method = req.method ?? "GET";
  const hasBody = method !== "GET" && method !== "HEAD";
  const body = hasBody ? (Readable.toWeb(req) as ReadableStream<Uint8Array>) : undefined;
  return new Request(url, {
    method,
    headers,
    ...(body ? { body, duplex: "half" } : {}),
  } as RequestInit);
}

export async function writeResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => {
    if (name.toLowerCase() === "transfer-encoding") return;
    res.setHeader(name, value);
  });
  if (!response.body) {
    res.end();
    return;
  }
  const nodeStream = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
  await new Promise<void>((resolve, reject) => {
    nodeStream.on("error", reject);
    res.on("error", reject);
    res.on("finish", resolve);
    nodeStream.pipe(res);
  });
}

/** Builds the `onBatch` callback that drives `worker.queue`. */
export function queueBatchHandler(bindings: WorkerBindings, ctx: WorkerExecutionContext): (batch: JobQueueBatch) => Promise<void> {
  return (batch) => worker.queue(batch, bindings, ctx);
}
