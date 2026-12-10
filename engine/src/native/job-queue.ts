/**
 * In-process queues that stand in for Cloudflare Queues: a shared (byte) line,
 * a heavy line (one job at a time), and a dead-letter queue. Messages persist
 * in SQLite so an in-flight retry survives a process restart.
 */
/// <reference types="node" />
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { JobQueueBatch, JobQueueMessage, JobQueueMessageBody } from "../jobs/types";

export interface NativeJobQueueOptions {
  /** SQLite file that holds pending messages. */
  path: string;
  byteQueue: string;
  heavyQueue: string;
  deadLetterQueue: string;
  /** Retries before a message moves to the dead-letter queue (Cloudflare default 3). */
  maxRetries?: number;
  /** How many messages a shared-queue batch may carry. */
  byteBatchSize?: number;
  /** How many messages a heavy-queue batch may carry (still run one at a time by the consumer). */
  heavyBatchSize?: number;
  now?: () => number;
  /** Delivers a batch the way the Worker `queue` handler does. */
  onBatch: (batch: JobQueueBatch) => Promise<void>;
  log?: (line: string) => void;
}

interface Row {
  id: number;
  queue: string;
  body_json: string;
  attempts: number;
  ready_at: number;
}

/**
 * Two producers (byte + heavy) sharing one poller. `sender(name)` is what the
 * engine env binds as OPENSOURCEBOOK_BYTE_QUEUE / OPENSOURCEBOOK_HEAVY_QUEUE.
 */
export class NativeJobQueues {
  private readonly db: DatabaseSync;
  private readonly maxRetries: number;
  private readonly byteBatchSize: number;
  private readonly heavyBatchSize: number;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopping = false;
  private ticking = false;
  /** Queues currently delivering a batch (Miniflare: one batch at a time per queue). */
  private readonly busy = new Set<string>();

  readonly byteQueue: string;
  readonly heavyQueue: string;
  readonly deadLetterQueue: string;

  constructor(private readonly options: NativeJobQueueOptions) {
    mkdirSync(dirname(options.path), { recursive: true });
    this.db = new DatabaseSync(options.path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        queue TEXT NOT NULL,
        body_json TEXT NOT NULL,
        attempts INTEGER NOT NULL,
        ready_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS messages_ready ON messages (queue, ready_at, id);
    `);
    this.maxRetries = options.maxRetries ?? 3;
    this.byteBatchSize = options.byteBatchSize ?? 5;
    this.heavyBatchSize = options.heavyBatchSize ?? 10;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.warn(line));
    this.byteQueue = options.byteQueue;
    this.heavyQueue = options.heavyQueue;
    this.deadLetterQueue = options.deadLetterQueue;
  }

  /** A Queue-like sender for one named queue. */
  sender(queue: string): { send(body: JobQueueMessageBody): Promise<unknown> } {
    return {
      send: async (body) => {
        this.enqueue(queue, body, 1, 0);
        this.kick();
        return {};
      },
    };
  }

  start(): void {
    this.stopping = false;
    this.kick();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    while (this.ticking || this.busy.size) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    this.db.close();
  }

  /** Pending messages for a queue (tests). */
  pending(queue: string): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE queue = ?").get(queue) as { n: number };
    return Number(row.n);
  }

  /** Runs one poll immediately (tests with a manual clock). */
  async poll(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    await this.tick();
  }

  private enqueue(queue: string, body: JobQueueMessageBody, attempts: number, delaySeconds: number): void {
    this.db
      .prepare("INSERT INTO messages (queue, body_json, attempts, ready_at) VALUES (?, ?, ?, ?)")
      .run(queue, JSON.stringify(body), attempts, this.now() + delaySeconds * 1000);
  }

  private kick(): void {
    if (this.stopping || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.tick();
    }, 0);
  }

  private async tick(): Promise<void> {
    if (this.stopping || this.ticking) return;
    this.ticking = true;
    try {
      await Promise.all([
        this.deliverQueue(this.byteQueue, this.byteBatchSize),
        this.deliverQueue(this.heavyQueue, this.heavyBatchSize),
        this.deliverQueue(this.deadLetterQueue, 10),
      ]);
    } finally {
      this.ticking = false;
    }
    if (this.stopping) return;
    const next = this.db.prepare("SELECT MIN(ready_at) AS ready_at FROM messages").get() as { ready_at: number | null };
    if (next.ready_at == null) return;
    const wait = Math.max(0, next.ready_at - this.now());
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.tick();
    }, Math.min(wait, 1000));
  }

  private async deliverQueue(queue: string, limit: number): Promise<void> {
    if (this.busy.has(queue) || this.stopping) return;
    const rows = this.db
      .prepare("SELECT id, queue, body_json, attempts, ready_at FROM messages WHERE queue = ? AND ready_at <= ? ORDER BY ready_at, id LIMIT ?")
      .all(queue, this.now(), limit) as unknown as Row[];
    if (!rows.length) return;

    this.busy.add(queue);
    const ids = rows.map((row) => row.id);
    this.db.exec("BEGIN");
    try {
      for (const id of ids) this.db.prepare("DELETE FROM messages WHERE id = ?").run(id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      this.busy.delete(queue);
      throw error;
    }

    const settlements = new Map<number, { kind: "ack" } | { kind: "retry"; delaySeconds?: number }>();
    const messages: JobQueueMessage[] = rows.map((row, index) => {
      const body = JSON.parse(row.body_json) as JobQueueMessageBody;
      return {
        body,
        attempts: row.attempts,
        ack: () => void settlements.set(index, settlements.get(index) ?? { kind: "ack" }),
        retry: (options) => void settlements.set(index, settlements.get(index) ?? { kind: "retry", delaySeconds: options?.delaySeconds }),
      };
    });

    let crashed = false;
    try {
      await this.options.onBatch({ queue, messages });
    } catch (error) {
      crashed = true;
      this.log(`Queue ${queue}: batch failed: ${error instanceof Error ? error.message : String(error)}`);
    }

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i]!;
      const body = JSON.parse(row.body_json) as JobQueueMessageBody;
      if (crashed) {
        this.requeue(queue, body, row.attempts, 0);
        continue;
      }
      const settled = settlements.get(i);
      if (settled?.kind === "retry") {
        this.requeue(queue, body, row.attempts, settled.delaySeconds ?? 0);
      }
      // Returning without ack/retry counts as ack, as in Cloudflare Queues.
    }
    this.busy.delete(queue);
    this.kick();
  }

  private requeue(queue: string, body: JobQueueMessageBody, attempts: number, delaySeconds: number): void {
    if (attempts > this.maxRetries) {
      if (queue !== this.deadLetterQueue) {
        this.enqueue(this.deadLetterQueue, body, 1, 0);
      }
      return;
    }
    this.enqueue(queue, body, attempts + 1, delaySeconds);
  }
}
