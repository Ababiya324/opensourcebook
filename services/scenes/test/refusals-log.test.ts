/** A tool's refusal is cut to one short line in the service's log; the whole of it is kept in the job's folder. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Connector } from "../src/connector.ts";
import { Jobs, REFUSALS } from "../src/jobs.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { listStyles } from "../src/styles.ts";
import { silentVoice } from "../src/voice.ts";
import { passages } from "./fixtures/scenes.ts";

test("every refusal is kept whole in the job's folder, beside the short line in the log", async () => {
  const dir = mkdtempSync(join(tmpdir(), "scene-refusals-"));
  const request = { id: "refused", title: "The request", brief: "Explain the source", assumes: [], frame: { width: 1080, height: 1920 }, style: "auto", passages, limits: DEFAULT_LIMITS };
  let start: { turnId: string; callback: { token: string } } | undefined;
  const connector = new Connector({ url: "http://127.0.0.1:1", token: "test" }, async (url, init) => {
    if (String(url).endsWith("/status")) return Response.json({ agent: "test", agents: [{ id: "test", installed: true, signedIn: true }] });
    if (String(url).endsWith("/turns")) { start = JSON.parse(String(init?.body)); return Response.json({ ok: true, agent: "test" }); }
    return Response.json({});
  });
  const logged: string[] = [];
  const jobs = new Jobs({ dataDir: dir, connector, voice: silentVoice(), styles: listStyles, callbackBase: () => "http://127.0.0.1:1", log: (line) => logged.push(line), knowledge: false });
  try {
    jobs.create(request);
    for (let i = 0; i < 100 && !start; i++) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.ok(start);
    const call = (name: string, args: Record<string, unknown>) => jobs.toolCall(start!.turnId, `Bearer ${start!.callback.token}`, { name, arguments: args });
    // A long refusal: many problems in one answer.
    const long = await call("about_video", { title: "", idea: "x".repeat(900), style: "no-such-style" });
    const short = await call("look", { scene: "s9" });
    assert.equal(long?.isError, true);
    assert.equal(short?.isError, true);
    const kept = readFileSync(join(dir, request.id, REFUSALS), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { at: string; tool: string; beat?: string; text: string });
    assert.deepEqual(kept.map((k) => [k.tool, k.beat, k.text]), [["about_video", undefined, long!.text], ["look", "s9", short!.text]]);
    assert.ok(kept.every((k) => !Number.isNaN(Date.parse(k.at))));
    const line = logged.find((l) => l.includes("about_video refused"))!;
    assert.ok(line.length < long!.text.length + 80 && line.length <= 520, "the log's own line stays short");
    // An answer that was taken is not a refusal.
    await call("read_passages", { ids: ["p1"] });
    assert.equal(readFileSync(join(dir, request.id, REFUSALS), "utf8").trim().split("\n").length, 2);
  } finally { await jobs.stop(request.id); rmSync(dir, { recursive: true, force: true }); }
});
