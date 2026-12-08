// A stopped video goes on with the person's own script as the item has it now: checked as the first time, a changed
// script counts as a change, and a script left out (Use my script turned off) is taken away.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Connector } from "../src/connector.ts";
import { Jobs } from "../src/jobs.ts";
import { scriptMinWords } from "../src/own-script.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { listStyles } from "../src/styles.ts";
import { emptyDraft } from "../src/tools.ts";
import { silentVoice } from "../src/voice.ts";
import { passages } from "./fixtures/scenes.ts";

const words = (n: number, word: string) => Array.from({ length: n }, () => word).join(" ") + ".";
const SCRIPT = words(scriptMinWords(DEFAULT_LIMITS) + 5, "lever");

test("a stopped video takes the person's script as it is now, refuses one that does not fit, and drops it when they no longer use one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "scene-resume-script-"));
  const request = { id: "own", title: "Levers", brief: "How a lever lifts", assumes: [], frame: { width: 1080, height: 1920 }, style: "auto", passages, limits: DEFAULT_LIMITS, script: SCRIPT };
  const folder = join(dir, request.id);
  mkdirSync(folder);
  writeFileSync(join(folder, "draft.json"), JSON.stringify({ ...emptyDraft(), finished: {} }));
  writeFileSync(join(folder, "job.json"), JSON.stringify({ id: request.id, request, state: "stopped", progress: 0.1, step: "Stopped", steps: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), timings: { writingMs: 0, voiceMs: 0, buildMs: 0, renderMs: 0, toolCalls: 0, turns: 0 } }));
  const connector = new Connector({ url: "http://127.0.0.1:1", token: "test" }, async () => new Response(JSON.stringify({ agent: "test", agents: [{ id: "test", installed: false }] }), { headers: { "content-type": "application/json" } }));
  const jobs = new Jobs({ dataDir: dir, connector, voice: silentVoice(), styles: listStyles, callbackBase: () => "http://127.0.0.1:1", log: () => undefined });
  const same = { title: request.title, brief: request.brief, style: "auto", targetSeconds: null };
  try {
    // Too short, or not text: refused plainly, and nothing changes.
    assert.match(jobs.resume(request.id, { changes: { ...same, script: "Too short." } }).refused!, /too short for a video\. Write at least \d+ words/);
    assert.match(jobs.resume(request.id, { changes: { ...same, script: 7 as unknown as string } }).refused!, /must be text/);
    assert.equal(jobs.get(request.id)!.request.script, SCRIPT);
    // A changed script is a change: the finished draft is set aside and the new script is the request's.
    const changed = words(scriptMinWords(DEFAULT_LIMITS) + 9, "fulcrum");
    assert.ok(jobs.resume(request.id, { changes: { ...same, script: `  ${changed}  ` } }).job);
    assert.equal(jobs.get(request.id)!.request.script, changed);
    assert.equal(JSON.parse(readFileSync(join(folder, "draft.json"), "utf8")).finished, undefined);
    await jobs.stop(request.id);
    // No script sent: Use my script is off, so the script goes.
    assert.ok(jobs.resume(request.id, { changes: same }).job);
    assert.equal(jobs.get(request.id)!.request.script, undefined);
    assert.equal(JSON.parse(readFileSync(join(folder, "job.json"), "utf8")).request.script, undefined);
    await new Promise((resolve) => setTimeout(resolve, 30));
  } finally { await jobs.stop(request.id); rmSync(dir, { recursive: true, force: true }); }
});
