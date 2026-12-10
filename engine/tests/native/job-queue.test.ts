/// <reference types="node" />
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import type { JobQueueBatch } from "../../src/jobs/types";
import { NativeJobQueues } from "../../src/native/job-queue";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("in-process job queue", () => {
  it("retries with delaySeconds and moves to the dead-letter queue", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-q-"));
    dirs.push(dir);
    const deliveries: Array<{ queue: string; attempts: number }> = [];
    let now = Date.parse("2026-12-05T10:00:00.000Z");

    const queues = new NativeJobQueues({
      path: join(dir, "queue.sqlite"),
      byteQueue: "re-byte-jobs",
      heavyQueue: "re-heavy-jobs",
      deadLetterQueue: "re-byte-jobs-dlq",
      maxRetries: 2,
      now: () => now,
      onBatch: async (batch) => {
        for (const message of batch.messages) {
          deliveries.push({ queue: batch.queue, attempts: message.attempts ?? 1 });
          if (batch.queue === "re-byte-jobs-dlq") {
            message.ack();
            continue;
          }
          message.retry({ delaySeconds: 5 });
        }
      },
    });

    await queues.sender("re-byte-jobs").send({ jobId: "job-1" });
    await queues.poll();
    expect(deliveries).toEqual([{ queue: "re-byte-jobs", attempts: 1 }]);
    expect(queues.pending("re-byte-jobs")).toBe(1);

    now += 5_000;
    await queues.poll();
    expect(deliveries).toEqual([
      { queue: "re-byte-jobs", attempts: 1 },
      { queue: "re-byte-jobs", attempts: 2 },
    ]);

    now += 5_000;
    await queues.poll();
    expect(deliveries).toEqual([
      { queue: "re-byte-jobs", attempts: 1 },
      { queue: "re-byte-jobs", attempts: 2 },
      { queue: "re-byte-jobs", attempts: 3 },
    ]);

    await queues.poll();
    expect(deliveries.some((d) => d.queue === "re-byte-jobs-dlq")).toBe(true);
    await queues.stop();
  });

  it("keeps heavy deliveries one batch at a time with consumer concurrency 1", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-q-"));
    dirs.push(dir);
    let running = 0;
    let maxRunning = 0;
    const finished: string[] = [];

    const queues = new NativeJobQueues({
      path: join(dir, "queue.sqlite"),
      byteQueue: "re-byte-jobs",
      heavyQueue: "re-heavy-jobs",
      deadLetterQueue: "re-byte-jobs-dlq",
      onBatch: async (batch: JobQueueBatch) => {
        for (const message of batch.messages) {
          running += 1;
          maxRunning = Math.max(maxRunning, running);
          await wait(20);
          running -= 1;
          finished.push(message.body.jobId);
          message.ack();
        }
      },
    });
    await queues.sender("re-heavy-jobs").send({ jobId: "h1" });
    await queues.sender("re-heavy-jobs").send({ jobId: "h2" });
    await queues.poll();
    // First poll may take both in one batch (serialized inside onBatch).
    if (finished.length < 2) await queues.poll();
    expect(finished).toEqual(["h1", "h2"]);
    expect(maxRunning).toBe(1);
    await queues.stop();
  });

  it("writes in WAL mode with synchronous NORMAL", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-q-"));
    dirs.push(dir);
    const queues = new NativeJobQueues({
      path: join(dir, "queue.sqlite"),
      byteQueue: "re-byte-jobs",
      heavyQueue: "re-heavy-jobs",
      deadLetterQueue: "re-byte-jobs-dlq",
      onBatch: async () => {},
    });
    const db = (queues as unknown as { db: DatabaseSync }).db;
    expect(db.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    // 1 is NORMAL; the default, 2, is FULL.
    expect(db.prepare("PRAGMA synchronous").get()).toEqual({ synchronous: 1 });
    await queues.stop();
  });

  it("survives a process restart for a pending retry", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-q-"));
    dirs.push(dir);
    const path = join(dir, "queue.sqlite");
    let now = 1_000;

    const first = new NativeJobQueues({
      path,
      byteQueue: "re-byte-jobs",
      heavyQueue: "re-heavy-jobs",
      deadLetterQueue: "re-byte-jobs-dlq",
      now: () => now,
      onBatch: async (batch) => {
        for (const message of batch.messages) message.retry({ delaySeconds: 60 });
      },
    });
    await first.sender("re-byte-jobs").send({ jobId: "persist-me" });
    await first.poll();
    await first.stop();

    const seen: string[] = [];
    now = 1_000 + 60_000;
    const second = new NativeJobQueues({
      path,
      byteQueue: "re-byte-jobs",
      heavyQueue: "re-heavy-jobs",
      deadLetterQueue: "re-byte-jobs-dlq",
      now: () => now,
      onBatch: async (batch) => {
        for (const message of batch.messages) {
          seen.push(message.body.jobId);
          message.ack();
        }
      },
    });
    await second.poll();
    expect(seen).toEqual(["persist-me"]);
    await second.stop();
  });
});
