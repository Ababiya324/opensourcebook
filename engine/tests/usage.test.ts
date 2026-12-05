import { describe, expect, it } from "vitest";
import { SettlingUsageSink, safeRecord } from "../src/providers/usage";

describe("SettlingUsageSink", () => {
  it("waits for writes still in flight, failed ones included", async () => {
    const written: string[] = [];
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const sink = new SettlingUsageSink({
      async record(event) {
        if (event.model === "slow") await slow;
        if (event.model === "broken") throw new Error("write failed");
        written.push(event.model);
      },
    });
    const event = { provider: "p", latencyMs: 1, ok: true };
    safeRecord(sink, { ...event, model: "slow" });
    safeRecord(sink, { ...event, model: "broken" });
    safeRecord(sink, { ...event, model: "fast" });
    let settled = false;
    const waiting = sink.settled().then(() => void (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    release();
    await waiting;
    expect(written.sort()).toEqual(["fast", "slow"]);
  });
});
