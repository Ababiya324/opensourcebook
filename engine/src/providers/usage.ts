import type { ModelPrice, UsageEvent, UsageSink } from "../types/provider";

/** Estimates USD from token counts; undefined when the model has no price or no counts. */
export function estimateUSD(
  price: ModelPrice | undefined,
  tokensIn: number | undefined,
  tokensOut: number | undefined,
): number | undefined {
  if (!price || tokensIn === undefined || tokensOut === undefined) return undefined;
  const usd = (tokensIn * price.inputPerMillion + tokensOut * price.outputPerMillion) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

/** Collects events in memory; used by tests and by local dev without D1. */
export class InMemoryUsageSink implements UsageSink {
  readonly events: UsageEvent[] = [];

  record(event: UsageEvent): void {
    this.events.push(event);
  }

  totalUSD(): number {
    return this.events.reduce((sum, event) => sum + (event.usd ?? 0), 0);
  }
}

/** Swallows events. Default when no sink is configured. */
export const nullUsageSink: UsageSink = { record() {} };

/**
 * Wraps a sink so that a failing record() never fails a generation call.
 */

export function safeRecord(sink: UsageSink | undefined, event: UsageEvent): void {
  if (!sink) return;
  try {
    const result = sink.record(event);
    if (result && typeof (result as Promise<void>).catch === "function") {
      (result as Promise<void>).catch(() => undefined);
    }
  } catch {
    // Usage logging is best effort.
  }
}

/**
 * Passes events through to `inner` and remembers the writes still in
 * flight, so a job can wait for every call it made to be logged before it
 * sums its cost.
 */
export class SettlingUsageSink implements UsageSink {
  private readonly pending = new Set<Promise<unknown>>();

  constructor(private readonly inner: UsageSink) {}

  record(event: UsageEvent): void | Promise<void> {
    const result = this.inner.record(event);
    if (result && typeof (result as Promise<void>).then === "function") {
      const write = (result as Promise<void>).catch(() => undefined).finally(() => this.pending.delete(write));
      this.pending.add(write);
    }
    return result;
  }

  /** Resolves once every write started so far has finished (failed writes included). */
  async settled(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }
}
