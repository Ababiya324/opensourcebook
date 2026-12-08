import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Connector } from "../src/connector.ts";
import { Jobs, view } from "../src/jobs.ts";
import { readRequest, readReviewer } from "../src/request.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { listStyles } from "../src/styles.ts";
import { callTool, emptyDraft, type ToolContext } from "../src/tools.ts";
import { silentVoice } from "../src/voice.ts";
import { passages } from "./fixtures/scenes.ts";

// plan_scenes as it is with the teaching plan off; test/teaching-plan.test.ts has the pause with it on.
process.env.SCENES_DISABLE = "teachingPlan";

const request = { id: "draft", title: "The request", brief: "Explain the source", assumes: [], frame: { width: 1080, height: 1920 }, style: "auto", passages, limits: DEFAULT_LIMITS, approveScenes: true };

test("scene planning is optional, saves the list, and drawing waits only when requested", async () => {
  const draft = emptyDraft();
  const ctx: ToolContext = { draft, request, folder: tmpdir(), styles: listStyles(), voice: silentVoice(), save: () => undefined, step: () => undefined };
  assert.match((await callTool("write_beat", {}, ctx)).text, /approve the scene list/);
  assert.equal((await callTool("plan_scenes", { scenes: "1. The moving parts\n2. What changes" }, ctx)).isError, undefined);
  assert.match(draft.sceneList!, /moving parts/);
  draft.sceneListApproved = true;
  assert.doesNotMatch((await callTool("write_beat", {}, ctx)).text, /person asked to approve/);
  assert.ok("problems" in readRequest({ ...request, approveScenes: "yes" }, listStyles().map((s) => s.id)));
});

test("approval survives a restart and a changed stopped request keeps its saved draft", async () => {
  const dir = mkdtempSync(join(tmpdir(), "scene-approval-"));
  const folder = join(dir, request.id);
  mkdirSync(folder);
  const draft = { ...emptyDraft(), sceneList: "1. First\n2. Last", scenes: { s1: { source: "saved scene", built: true, looked: true, writes: 1, looks: 1 } }, finished: {} };
  writeFileSync(join(folder, "draft.json"), JSON.stringify(draft));
  writeFileSync(join(folder, "job.json"), JSON.stringify({ id: request.id, request, state: "stopped", awaitingApproval: true, sceneList: draft.sceneList, progress: 0.1, step: "Approve the scene list", steps: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), timings: { writingMs: 0, voiceMs: 0, buildMs: 0, renderMs: 0, toolCalls: 0, turns: 0 } }));
  const connector = new Connector({ url: "http://127.0.0.1:1", token: "test" }, async () => new Response(JSON.stringify({ agent: "test", agents: [{ id: "test", installed: false }] }), { headers: { "content-type": "application/json" } }));
  const jobs = new Jobs({ dataDir: dir, connector, voice: silentVoice(), styles: listStyles, callbackBase: () => "http://127.0.0.1:1", log: () => undefined });
  try {
    assert.equal(view(jobs.get(request.id)!).awaitingApproval, true);
    assert.match(jobs.resume(request.id).refused!, /Approve/);
    assert.ok(jobs.resume(request.id, { approveScenes: true, changes: { title: "Invalid", brief: "", targetSeconds: -1, style: "auto" } }).refused);
    assert.equal(jobs.get(request.id)!.awaitingApproval, true);
    assert.equal(JSON.parse(readFileSync(join(folder, "draft.json"), "utf8")).sceneListApproved, undefined);
    assert.ok(jobs.resume(request.id, { approveScenes: true, changes: { title: "Changed request", brief: "Show more detail", targetSeconds: 120, style: listStyles()[0]!.id, scenePlan: "Change the last scene" } }).job);
    const saved = JSON.parse(readFileSync(join(folder, "draft.json"), "utf8"));
    assert.equal(saved.sceneListApproved, true);
    assert.equal(saved.finished, undefined);
    assert.equal(saved.scenes.s1.source, "saved scene");
    assert.equal(saved.scenes.s1.built, false);
    assert.equal(jobs.get(request.id)!.request.targetSeconds, 120);
    assert.equal(jobs.get(request.id)!.request.scenePlan, "Change the last scene");
    await new Promise((resolve) => setTimeout(resolve, 30));
  } finally { await jobs.stop(request.id); rmSync(dir, { recursive: true, force: true }); }
});

test("a maker's scene list pauses the live job before any scene is drawn", async () => {
  const dir = mkdtempSync(join(tmpdir(), "scene-list-live-"));
  let start: { turnId: string; callback: { token: string }; prompt: string } | undefined;
  const connector = new Connector({ url: "http://127.0.0.1:1", token: "test" }, async (url, init) => {
    if (String(url).endsWith("/status")) return Response.json({ agent: "test", agents: [{ id: "test", installed: true, signedIn: true }] });
    if (String(url).endsWith("/turns")) { start = JSON.parse(String(init?.body)); return Response.json({ ok: true, agent: "test" }); }
    return Response.json({});
  });
  const jobs = new Jobs({ dataDir: dir, connector, voice: silentVoice(), styles: listStyles, callbackBase: () => "http://127.0.0.1:1", log: () => undefined, knowledge: false });
  try {
    jobs.create(request);
    for (let i = 0; i < 100 && !start; i++) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.ok(start);
    assert.match(start.prompt, /plan_scenes/);
    const answer = await jobs.toolCall(start.turnId, `Bearer ${start.callback.token}`, { name: "plan_scenes", arguments: { scenes: "1. Parts\n2. Motion" } });
    assert.equal(answer?.isError, undefined);
    assert.equal(jobs.get(request.id)!.state, "stopped");
    assert.equal(jobs.get(request.id)!.awaitingApproval, true);
    assert.equal(view(jobs.get(request.id)!).sceneList, "1. Parts\n2. Motion");
    const draft = JSON.parse(readFileSync(join(dir, request.id, "draft.json"), "utf8"));
    assert.deepEqual(draft.scenes, {});
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally { await jobs.stop(request.id); rmSync(dir, { recursive: true, force: true }); }
});

test("a stopped video goes on with the reviewer the person has now, and a bad one is not taken", async () => {
  const dir = mkdtempSync(join(tmpdir(), "scene-reviewer-"));
  const first = { ...request, id: "reviewed", approveScenes: false, review: false };
  const folder = join(dir, first.id);
  mkdirSync(folder);
  writeFileSync(join(folder, "draft.json"), JSON.stringify(emptyDraft()));
  writeFileSync(join(folder, "job.json"), JSON.stringify({ id: first.id, request: first, state: "stopped", progress: 0.1, step: "Stopped", steps: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), timings: { writingMs: 0, voiceMs: 0, buildMs: 0, renderMs: 0, toolCalls: 0, turns: 0 } }));
  const connector = new Connector({ url: "http://127.0.0.1:1", token: "test" }, async () => new Response(JSON.stringify({ agent: "test", agents: [{ id: "test", installed: false }] }), { headers: { "content-type": "application/json" } }));
  const jobs = new Jobs({ dataDir: dir, connector, voice: silentVoice(), styles: listStyles, callbackBase: () => "http://127.0.0.1:1", log: () => undefined });
  try {
    assert.equal(readReviewer({ reviewModel: "big" }), undefined);
    assert.equal(readReviewer({ review: "yes" }), undefined);
    assert.deepEqual(readReviewer({}), {});
    assert.ok(jobs.resume(first.id, { reviewer: { review: true, reviewAgent: "other", reviewModel: "big", reviewEffort: "high" } }).job);
    const now = jobs.get(first.id)!.request;
    assert.deepEqual([now.review, now.reviewAgent, now.reviewModel, now.reviewEffort], [true, "other", "big", "high"]);
    assert.equal(JSON.parse(readFileSync(join(folder, "job.json"), "utf8")).request.reviewAgent, "other");
    await new Promise((resolve) => setTimeout(resolve, 30));
  } finally { await jobs.stop(first.id); rmSync(dir, { recursive: true, force: true }); }
});
