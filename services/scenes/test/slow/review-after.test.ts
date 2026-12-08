/**
 * A review the person asks for after a video is finished (POST /videos/:id/review), end to end with a fake connector
 * that plays the maker and the viewer: a copy of the finished video goes through the fresh viewer's one round, the
 * person's note reaches the maker and never the viewer, it is asked once, and a review that fails leaves the video as
 * it was. Building, rendering and watching are real; the voice is the silent one.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { closeRenderer } from "../../pipeline/stages/scene.ts";
import { useChrome } from "../../src/chrome.ts";
import { Connector } from "../../src/connector.ts";
import { Jobs, type JobsOptions } from "../../src/jobs.ts";
import { VIEWER_MINUTES, VIEWER_SYSTEM } from "../../src/review.ts";
import { createScenesServer } from "../../src/server.ts";
import { allStyles, listStyles } from "../../src/styles.ts";
import { silentVoice, voiceFromEnv, type Voice } from "../../src/voice.ts";
import { passages, script, seen, sources } from "../fixtures/scenes.ts";
import { PLAN_CALLS } from "../fixtures/opened.ts";

useChrome();
const TOKEN = "scenes-token-0123456789";
const CONNECTOR_TOKEN = "connector-token-0123456789";
const servers: Server[] = [];
const dirs: string[] = [];
after(async () => {
  for (const s of servers) s.close();
  await closeRenderer();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

type Call = (name: string, args: unknown) => Promise<any>;
type Play = (call: Call, start: any) => Promise<void | Record<string, unknown>>;

/** A connector whose agent plays `play` with each turn's tools, then reports its end; a stop ends the turn as stopped. */
async function fakeConnector(play: Play) {
  const starts: any[] = [];
  const stopped: string[] = [];
  const live = new Set<string>();
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    if (request.headers.authorization !== `Bearer ${CONNECTOR_TOKEN}`) return response.writeHead(401).end();
    if (request.url === "/status") return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ agent: "fake", agents: [{ id: "fake", label: "Fake agent", installed: true, signedIn: true }] }));
    const stop = /^\/turns\/(.+)\/stop$/.exec(request.url ?? "");
    if (stop) {
      stopped.push(decodeURIComponent(stop[1]!));
      return response.writeHead(200).end("{}");
    }
    const one = /^\/turns\/([^/]+)$/.exec(request.url ?? "");
    if (request.method === "GET" && one) return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ running: live.has(decodeURIComponent(one[1]!)) }));
    const start = JSON.parse(raw);
    starts.push(start);
    live.add(start.turnId);
    response.writeHead(202, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, agent: "fake" }));
    const headers = { authorization: `Bearer ${start.callback.token}`, "content-type": "application/json" };
    // The agent says what it saw in the last beat's frames with each write_beat (src/beat-frames.ts).
    const call: Call = async (name, args) => (await fetch(`${start.callback.url}/tools`, { method: "POST", headers, body: JSON.stringify({ name, arguments: name === "write_beat" ? { seen, ...(args as object) } : args }) })).json();
    let outcome = { outcome: "done", text: "done", model: "small-1" } as Record<string, unknown>;
    try {
      outcome = (await play(call, start)) ?? outcome;
    } catch (e) {
      outcome = { outcome: "failed", problem: "error", text: (e as Error).message };
    }
    live.delete(start.turnId);
    await fetch(`${start.callback.url}/finish`, { method: "POST", headers, body: JSON.stringify(outcome) });
  });
  return { url: await listen(server), starts, stopped };
}

async function service(play: Play, options: Partial<JobsOptions> = {}, dir = mkdtempSync(join(tmpdir(), "opensourcebook-scenes-review-after-"))) {
  dirs.push(dir);
  const connector = await fakeConnector(play);
  let base = "";
  const c = new Connector({ url: connector.url, token: CONNECTOR_TOKEN });
  const voice = voiceFromEnv({});
  const jobs = new Jobs({ dataDir: dir, connector: c, voice, styles: listStyles, callbackBase: () => base, log: () => undefined, ...options });
  base = await listen(createScenesServer({ token: TOKEN, jobs, connector: c, voice, styles: allStyles, dataDir: dir }));
  const api = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", ...(init.headers ?? {}) } });
  const until = async (id: string, states: string[], tries = 3000) => {
    const limit = tries * (process.platform === "win32" ? 3 : 1);
    for (let i = 0; i < limit; i++) {
      const job = await api(`/videos/${id}`).then((r) => r.json()).catch(() => undefined);
      if (job && states.includes(job.state)) return job;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`${id} never reached ${states.join("/")}`);
  };
  return { api, until, connector, jobs, dir };
}

const body = (id: string, extra = {}) => JSON.stringify({ id, title: "Levers", brief: "how a lever lifts a load", frame: { width: 1080, height: 1920 }, targetSeconds: 12, style: "auto", passages, ...extra });

const isViewer = (start: any) => start.tools.some((t: any) => t.name === "submit_review");
const isPolish = (start: any) => /# The viewer's notes|# What the person asked to fix/.test(start.prompt);

/** The maker's first turn: two beats, rendered, watched, finished. */
async function maker(call: Call): Promise<void> {
  await call("read_passages", { ids: ["p1"] });
  await call("about_video", { title: script.title, idea: script.idea, style: "flat" });
  await call("read_skill", { skill: "make-a-video", file: "references/design-from-idea.md" });
  for (const [name, args] of PLAN_CALLS) await call(name, args);
  for (const [i, id] of (["s1", "s2"] as const).entries()) {
    const built = await call("write_beat", { ...script.scenes[i], source: sources[id] });
    if (built.isError) throw new Error(built.text);
  }
  await call("sound", { music: [], effects: [] });
  const made = await call("render", {});
  if (made.isError) throw new Error(made.text);
  await call("watch", { phone: true });
  await call("finish", {});
}

const review = (faults: unknown[]) => ({
  taught: "A lever is a bar that turns on a fixed point. Pushing far from that point lifts a load close to it.",
  worked: { strengths: ["the bar is drawn plainly"], bestMoment: "the load lit up near the end" },
  faults,
  weakestMoment: faults.length ? "the second scene's title" : "",
  topChange: faults.length ? "Show the load rising." : "",
});

/** A viewer that watches the whole video and sends its review. */
const viewer = (faults: unknown[]) => async (call: Call) => {
  const seen = await call("watch_video", {});
  if (seen.isError || !seen.images?.length) throw new Error(seen.text);
  const sent = await call("submit_review", review(faults));
  if (sent.isError) throw new Error(sent.text);
};


const NOTE = "Make the load bigger in the second scene";

/** Makes a finished video with the viewer off, and reads its file. */
async function finished(s: Awaited<ReturnType<typeof service>>, id: string) {
  assert.equal((await s.api("/videos", { method: "POST", body: body(id, { review: false, model: "maker-model", effort: "high" }) })).status, 202);
  const done = await s.until(id, ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.ok(!("review" in done.result));
  return { done, file: Buffer.from(await (await s.api(`/videos/${id}/file`)).arrayBuffer()) };
}

const askReview = (s: Awaited<ReturnType<typeof service>>, id: string, extra: Record<string, unknown>) => s.api(`/videos/${id}/review`, { method: "POST", body: JSON.stringify(extra) });

test("a finished video is reviewed afterwards as a copy: the viewer watches blind, the person's note reaches only the maker, first, and the finished video stays as it was", async () => {
  const s = await service(async (call, start) => {
    // The viewer finds nothing; the person's note still sends the maker its turn.
    if (isViewer(start)) return viewer([])(call);
    if (!isPolish(start)) return maker(call);
    assert.match(start.prompt, /# What the person asked to fix\n\nThis comes from the person this video is for, in their own words, not from a viewer\. It must be fixed:\nMake the load bigger in the second scene/);
    assert.ok(start.prompt.indexOf("# What the person asked to fix") < start.prompt.indexOf("# The viewer's notes"), "the person's note comes before the viewer's");
    const built = await call("write_beat", { beat: "s2", source: sources.s2.replace('"the load rises"', '"the big load rises"') });
    if (built.isError) throw new Error(built.text);
    const made = await call("render", {});
    if (made.isError) throw new Error(made.text);
    await call("finish", {});
  });
  const { file: before } = await finished(s, "a-one");
  assert.equal(s.connector.starts.length, 1, "made with no viewer");
  assert.equal((await askReview(s, "a-one", { id: "a-one-r", note: NOTE })).status, 202);
  const done = await s.until("a-one-r", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.deepEqual(done.reviewOf, { id: "a-one" });
  assert.deepEqual(done.result.review, { state: "polished", asked: true });
  // One viewer turn and one maker turn, nothing written before them.
  const [, view, polish] = s.connector.starts;
  assert.equal(s.connector.starts.length, 3);
  assert.ok(isViewer(view) && isPolish(polish));
  assert.deepEqual(view.target, { type: "video-review", id: "a-one-r" });
  // The viewer is whoever made the video, on the model its agent said it ran on and its effort, and never hears the note.
  assert.deepEqual([view.agent, view.model, view.effort], ["fake", "small-1", "high"]);
  assert.doesNotMatch(view.prompt, /load bigger/);
  assert.doesNotMatch(view.systemPrompt, /load bigger/);
  // The maker's turn runs on the video's own pick.
  assert.deepEqual([polish.model, polish.effort], ["maker-model", "high"]);
  // The viewer's time is the review's own.
  assert.equal(done.result.timing.review.agent, "fake");
  // The finished one is untouched: still done, its file as it was, and it says it was sent once.
  const old = await (await s.api("/videos/a-one")).json();
  assert.equal(old.state, "done");
  assert.equal(old.reviewedAs, "a-one-r");
  assert.deepEqual(Buffer.from(await (await s.api("/videos/a-one/file")).arrayBuffer()), before);
  const after = Buffer.from(await (await s.api("/videos/a-one-r/file")).arrayBuffer());
  assert.notDeepEqual(after, before);
  const draft = JSON.parse(readFileSync(join(s.dir, "a-one-r", "draft.json"), "utf8"));
  assert.equal(draft.review.asked, NOTE);
  assert.ok(existsSync(join(s.dir, "a-one-r", "review", "cut-1.mp4")), "the cut watched is kept");
});

test("a review is asked once a video: a second ask is refused plainly, the same ask again is the same review, and one reviewed when made is refused", async () => {
  const s = await service(async (call, start) => (isViewer(start) ? viewer([])(call) : maker(call)));
  await finished(s, "a-twice");
  assert.equal((await askReview(s, "a-twice", { id: "a-twice-r" })).status, 202);
  // The same id again: the same review, nothing new started.
  assert.equal((await askReview(s, "a-twice", { id: "a-twice-r" })).status, 202);
  const second = await askReview(s, "a-twice", { id: "a-twice-r2", note: "again" });
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error, "already_reviewed");
  const done = await s.until("a-twice-r", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  // No note and nothing in the viewer's way: no maker turn, the video handed over as it was.
  assert.deepEqual(done.result.review, { state: "noFaults", asked: true });
  assert.equal(s.connector.starts.length, 2);
  // The reviewed copy cannot be sent again either.
  const again = await askReview(s, "a-twice-r", { id: "a-twice-r3" });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error, "already_reviewed");
  // A video reviewed when it was made is not reviewed again.
  assert.equal((await s.api("/videos", { method: "POST", body: body("a-made", { review: true }) })).status, 202);
  assert.equal((await s.until("a-made", ["done", "failed"])).state, "done");
  const made = await askReview(s, "a-made", { id: "a-made-r" });
  assert.equal(made.status, 409);
  assert.match((await made.json()).message, /already reviewed when it was made/);
  // Not finished, or not there: refused, or not found.
  assert.equal((await askReview(s, "nothing", { id: "nothing-r" })).status, 404);
  assert.equal((await askReview(s, "a-twice", { id: "bad id!" })).status, 400);
});

test("a review that fails costs nothing: the viewer cut off, the copy hands over the finished video as it was, and the original stays", async () => {
  const s = await service(async (call, start) => (isViewer(start) ? { outcome: "failed", problem: "agentLimit", text: "limit" } : maker(call)));
  const { file: before } = await finished(s, "a-fail");
  assert.equal((await askReview(s, "a-fail", { id: "a-fail-r" })).status, 202);
  const done = await s.until("a-fail-r", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.equal(done.result.review.state, "failed");
  assert.equal(s.connector.starts.length, 2, "no maker turn");
  assert.deepEqual(Buffer.from(await (await s.api("/videos/a-fail-r/file")).arrayBuffer()), before);
  assert.deepEqual(Buffer.from(await (await s.api("/videos/a-fail/file")).arrayBuffer()), before);
  assert.equal((await (await s.api("/videos/a-fail")).json()).state, "done");
});

test("with a note, a viewer that cannot answer still sends the maker its turn, and a maker cut off puts the finished video back", async () => {
  const s = await service(async (call, start) => {
    if (isViewer(start)) return { outcome: "failed", problem: "agentLimit", text: "limit" };
    if (!isPolish(start)) return maker(call);
    assert.match(start.prompt, /no viewer's notes came back/);
    assert.doesNotMatch(start.prompt, /# The viewer's notes/);
    await call("write_beat", { beat: "s2", source: sources.s2.replace('"the load rises"', '"half done"') });
    return { outcome: "failed", problem: "agentLimit", text: "limit" };
  });
  const { file: before } = await finished(s, "a-cut");
  assert.equal((await askReview(s, "a-cut", { id: "a-cut-r", note: NOTE })).status, 202);
  const done = await s.until("a-cut-r", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.equal(s.connector.starts.length, 3);
  assert.deepEqual(done.result.review, { state: "keptFirst", asked: true });
  assert.deepEqual(Buffer.from(await (await s.api("/videos/a-cut-r/file")).arrayBuffer()), before);
});

/** A voice that makes sound and counts what it is asked to say, so a test sees any voicing it did not expect. */
function countingVoice(id: string) {
  const said: string[] = [];
  const quiet = silentVoice();
  const voice: Voice = { ...quiet, id, label: `Voice ${id}`, real: true, sound: () => id, async speak(segments, folder, signal, style) {
    said.push(...segments.map((s) => s.id));
    return quiet.speak(segments, folder, signal, style);
  } };
  return { voice, said };
}

test("a review keeps how the video sounds: one made without sound stays silent when a voice is set up since, and one in another voice is refused, not voiced again", async () => {
  const made = silentVoice();
  const later = countingVoice("later");
  let current: Voice = made;
  const s = await service(async (call, start) => (isViewer(start) ? { outcome: "failed", problem: "agentLimit", text: "limit" } : maker(call)), { voice: () => current });
  const { file: before } = await finished(s, "a-quiet");
  // A voice is set up after the video was made.
  current = later.voice;
  // A video whose cut speaks in a voice that is not set up now is refused, and can still be asked once that changes.
  const draftFile = join(s.dir, "a-quiet", "draft.json");
  const kept = readFileSync(draftFile, "utf8");
  const other = JSON.parse(kept);
  other.cut.voice = { id: "other", label: "Voice other", real: true };
  writeFileSync(draftFile, JSON.stringify(other));
  const refused = await askReview(s, "a-quiet", { id: "a-quiet-x" });
  assert.equal(refused.status, 409);
  const why = await refused.json();
  assert.equal(why.error, "voice_changed");
  assert.match(why.message, /Voice other/);
  writeFileSync(draftFile, kept);
  // Made without sound: the copy stays without, nothing is said in the new voice, and the video is the one it was.
  assert.equal((await askReview(s, "a-quiet", { id: "a-quiet-r" })).status, 202);
  const done = await s.until("a-quiet-r", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.equal(done.result.voice.id, "silent");
  assert.deepEqual(later.said, []);
  assert.deepEqual(Buffer.from(await (await s.api("/videos/a-quiet-r/file")).arrayBuffer()), before);
});

test("a video finished without sound, as the person chose, is reviewed without sound too", async () => {
  const later = countingVoice("later");
  let current: Voice = silentVoice();
  const s = await service(async (call, start) => (isViewer(start) ? { outcome: "failed", problem: "agentLimit", text: "limit" } : maker(call)), { voice: () => current });
  await finished(s, "a-chose");
  s.jobs.get("a-chose")!.withoutSound = { because: "the voice ran out of credits" };
  current = later.voice;
  assert.equal((await askReview(s, "a-chose", { id: "a-chose-r" })).status, 202);
  const done = await s.until("a-chose-r", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.deepEqual(s.jobs.get("a-chose-r")!.withoutSound, { because: "the voice ran out of credits" });
  assert.equal(done.result.voice.id, "silent");
  assert.deepEqual(later.said, []);
});
