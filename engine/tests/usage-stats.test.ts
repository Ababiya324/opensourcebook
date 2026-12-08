/**
 * Usage statistics (src/usage-stats.ts): nothing leaves while the person has not chosen Share, and a report holds only
 * the counter's fields, with codes and short names, never a message, a title, a brief or a source.
 */
import { describe, expect, it } from "vitest";
import type { GenerationJob } from "../src/jobs/types";
import type { JsonValue } from "../src/studio/types";
import type { AgentStatus } from "../src/chat/agent/connector";
import type { ScenesStatus } from "../src/engines/video/scenes/client";
import { MADE_ON_KEY, NO_NAMES, USAGE_INSTALL_KEY, USAGE_SHARE_KEY, UsageReporter, knownNamesOf, reportOf, setUsageSharing, shortName, usageSharing } from "../src/usage-stats";

function settingsStore() {
  const kept = new Map<string, JsonValue>();
  return {
    kept,
    ownerSettings: {
      get: async (_owner: string, key: string) => kept.get(key),
      set: async (_owner: string, key: string, value: JsonValue) => {
        if (value === null) kept.delete(key);
        else kept.set(key, value);
      },
    },
  };
}

function job(over: Partial<GenerationJob> = {}): GenerationJob {
  return {
    id: "job-1",
    ownerId: "owner",
    idempotencyKey: "k",
    kind: "output",
    type: "video",
    status: "done",
    stage: "done",
    progress: 1,
    attempt: 1,
    version: 3,
    retryable: false,
    errorMessage: "The agent said: my secret brief about cells failed",
    input: { title: "Private title", prompt: "Private brief", sources: [{ sourceId: "s1" }], settings: { style: "chalk", agent: "agent:codex:gpt-5" } },
    state: { [MADE_ON_KEY]: { agent: "claude", model: "opus" } },
    createdAt: "2026-12-07T10:00:00.000Z",
    updatedAt: "2026-12-07T10:02:00.000Z",
    startedAt: "2026-12-07T10:00:30.000Z",
    finishedAt: "2026-12-07T10:02:04.000Z",
    ...over,
  };
}

/** What the connector and the scenes service say, as the engine reads them. */
const CONNECTOR: AgentStatus = {
  reachable: true,
  agents: [
    {
      id: "claude",
      label: "Claude Code",
      installed: true,
      models: [{ id: "opus", label: "Opus", maker: "anthropic" }, { id: "sonnet", label: "Sonnet", maker: "anthropic" }],
      defaultModels: { work: "sonnet" },
    },
    {
      id: "codex",
      label: "Codex",
      installed: true,
      // A model the agent's own settings name (its maker unknown) is not a built-in one.
      models: [{ id: "gpt-5", label: "GPT-5", maker: "openai" }, { id: "my-private-finetune", label: "My private finetune" }],
    },
  ],
};
const SCENES: ScenesStatus = { reachable: true, styles: [{ id: "chalk", label: "Chalk", description: "d", offered: true }, { id: "ink", label: "Ink", description: "d", offered: false }] };
const KNOWN = knownNamesOf(CONNECTOR, SCENES);

function reporter(store: ReturnType<typeof settingsStore>, platform = "darwin") {
  const sent: Array<{ url: string; init: RequestInit | undefined }> = [];
  const r = new UsageReporter({
    repos: store,
    fetch: async (url, init) => {
      sent.push({ url: String(url), init });
      return new Response(null, { status: 204 });
    },
    version: "0.3.1",
    platform,
    known: async () => KNOWN,
  });
  return { r, sent };
}

const ALLOWED = ["agent", "errorCode", "event", "install", "model", "os", "seconds", "style", "version"];

describe("usage statistics", () => {
  it("sends nothing until the person answers, and nothing after No thanks", async () => {
    const store = settingsStore();
    const { r, sent } = reporter(store);
    expect(await usageSharing(store, "owner")).toBeNull();
    await r.onJobFinished(job());
    expect(sent).toHaveLength(0);
    await setUsageSharing(store, "owner", false);
    expect(await usageSharing(store, "owner")).toBe(false);
    expect(store.kept.has(USAGE_INSTALL_KEY)).toBe(false);
    await r.onJobFinished(job({ id: "job-2" }));
    await r.onJobFinished(job({ id: "job-3", status: "failed" }));
    expect(sent).toHaveLength(0);
  });

  it("with Share on, a made video sends only the allowed fields, once", async () => {
    const store = settingsStore();
    await setUsageSharing(store, "owner", true);
    const install = store.kept.get(USAGE_INSTALL_KEY);
    expect(install).toMatch(/^[0-9a-f]{32}$/);
    const { r, sent } = reporter(store);
    await r.onJobFinished(job());
    await r.onJobFinished(job());
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe("https://api.opensourcebook.app/v1/usage");
    expect(sent[0]!.init?.method).toBe("POST");
    const body = JSON.parse(String(sent[0]!.init?.body)) as Record<string, unknown>;
    expect(body).toEqual({ install, event: "video_made", agent: "claude", model: "opus", style: "chalk", seconds: 94, version: "0.3.1", os: "mac" });
    for (const key of Object.keys(body)) expect(ALLOWED).toContain(key);
    expect(String(sent[0]!.init?.body)).not.toMatch(/Private|secret|s1/);
  });

  it("a failed video sends its code, never its message, and the agent its settings picked when the maker said none", async () => {
    const store = settingsStore();
    await setUsageSharing(store, "owner", true);
    const { r, sent } = reporter(store, "win32");
    await r.onJobFinished(job({ status: "failed", state: { failure: "timed_out" } }));
    const body = JSON.parse(String(sent[0]!.init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ event: "video_failed", errorCode: "timed_out", agent: "codex", model: "gpt-5", os: "windows" });
    expect(Object.keys(body).sort()).toEqual(ALLOWED);
    expect(String(sent[0]!.init?.body)).not.toContain("secret");
  });

  it("counts only videos that are settled: not other shapes, a retry to come, a cancel or a scene made again", async () => {
    const store = settingsStore();
    await setUsageSharing(store, "owner", true);
    const { r, sent } = reporter(store);
    await r.onJobFinished(job({ id: "a", type: "quiz" }));
    await r.onJobFinished(job({ id: "b", status: "failed", retryable: true }));
    await r.onJobFinished(job({ id: "c", status: "cancelled" }));
    await r.onJobFinished(job({ id: "d", input: { sources: [], remakeOf: { outputId: "o", scene: 1 } as unknown as JsonValue } }));
    expect(sent).toHaveLength(0);
  });

  it("a send that fails is dropped without a word, and turning sharing off drops the id", async () => {
    const store = settingsStore();
    await setUsageSharing(store, "owner", true);
    const r = new UsageReporter({ repos: store, fetch: async () => Promise.reject(new Error("offline")), version: "0.3.1", platform: "linux" });
    await expect(r.onJobFinished(job())).resolves.toBeUndefined();
    await setUsageSharing(store, "owner", false);
    expect(store.kept.get(USAGE_SHARE_KEY)).toBe(false);
    expect(store.kept.has(USAGE_INSTALL_KEY)).toBe(false);
  });

  it("names are cut to what the counter takes, and an unknown agent reads as auto", () => {
    expect(shortName("claude code (beta)", "auto")).toBe("claude-code--beta-");
    expect(shortName("", "auto")).toBe("auto");
    expect(shortName(undefined, "auto")).toBe("auto");
    expect(shortName("x".repeat(80), "auto")).toHaveLength(48);
    const plain = reportOf(job({ state: {}, input: { sources: [] } }), { install: "0".repeat(32), version: "0.3.1", os: "linux" });
    expect(plain).toMatchObject({ agent: "auto", model: "auto", style: "auto" });
  });

  it("only built-in names leave as they are: a name typed by the person, or one not known, goes as other", async () => {
    const at = { install: "0".repeat(32), version: "0.3.1", os: "mac" as const };
    const typed = job({ state: { [MADE_ON_KEY]: { agent: "codex", model: "my-private-finetune" } }, input: { sources: [], settings: { style: "my secret style" } } });
    expect(reportOf(typed, at, KNOWN)).toMatchObject({ agent: "codex", model: "other", style: "other" });
    const unknownAgent = job({ state: { [MADE_ON_KEY]: { agent: "my-own-agent", model: "opus" } }, input: { sources: [], settings: { style: "ink" } } });
    expect(reportOf(unknownAgent, at, KNOWN)).toMatchObject({ agent: "other", model: "other", style: "ink" });
    // A model known for one agent is not known for another.
    const crossed = job({ state: { [MADE_ON_KEY]: { agent: "codex", model: "opus" } } });
    expect(reportOf(crossed, at, KNOWN)).toMatchObject({ agent: "codex", model: "other", style: "chalk" });
    // An adapter's own default model counts as built in.
    expect(reportOf(job({ state: { [MADE_ON_KEY]: { agent: "claude", model: "sonnet" } } }), at, KNOWN)?.model).toBe("sonnet");
    // Nothing known (the connector and scenes not reachable): every picked name goes as other, an unpicked one as auto.
    expect(reportOf(job(), at, knownNamesOf({ reachable: false }, { reachable: false, styles: [] }))).toMatchObject({ agent: "other", model: "other", style: "other" });
    expect(reportOf(job(), at, NO_NAMES)).toMatchObject({ agent: "other", model: "other", style: "other" });
    expect(reportOf(job({ state: {}, input: { sources: [] } }), at, NO_NAMES)).toMatchObject({ agent: "auto", model: "auto", style: "auto" });
  });

  it("a reporter without the known names sends every picked name as other, and one whose lookup fails too", async () => {
    const store = settingsStore();
    await setUsageSharing(store, "owner", true);
    for (const known of [undefined, async () => Promise.reject(new Error("down"))]) {
      const sent: string[] = [];
      const r = new UsageReporter({ repos: store, fetch: async (_url, init) => (sent.push(String(init?.body)), new Response(null, { status: 204 })), version: "0.3.1", platform: "darwin", ...(known ? { known } : {}) });
      await r.onJobFinished(job());
      expect(JSON.parse(sent[0]!)).toMatchObject({ agent: "other", model: "other", style: "other" });
    }
  });
});
