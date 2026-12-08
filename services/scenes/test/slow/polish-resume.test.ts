/**
 * Resuming an interrupted polish turn: service restart mid-polish, cancelling a polish tool call (via stop/resume,
 * external turn cancellation, or a dropped turn), legacy drafts without a pre-polish snapshot, and truthful fallback
 * when polish genuinely cannot resume. The fresh viewer never runs more than once.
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
import { Jobs, MAX_RESUMES, type JobsOptions } from "../../src/jobs.ts";
import { createScenesServer } from "../../src/server.ts";
import { allStyles, listStyles } from "../../src/styles.ts";
import { voiceFromEnv } from "../../src/voice.ts";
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

async function fakeConnector(play: Play, running?: (turnId: string) => boolean | undefined) {
  const starts: any[] = [];
  const stopped: string[] = [];
  const live = new Set<string>();
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    if (request.headers.authorization !== `Bearer ${CONNECTOR_TOKEN}`) return response.writeHead(401).end();
    if (request.url === "/status") {
      return response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ agent: "fake", agents: [{ id: "fake", label: "Fake agent", installed: true, signedIn: true }] }));
    }
    const stop = /^\/turns\/(.+)\/stop$/.exec(request.url ?? "");
    if (stop) {
      stopped.push(decodeURIComponent(stop[1]!));
      return response.writeHead(200).end("{}");
    }
    const one = /^\/turns\/([^/]+)$/.exec(request.url ?? "");
    if (request.method === "GET" && one) {
      const id = decodeURIComponent(one[1]!);
      const override = running?.(id);
      return response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ running: override ?? live.has(id) }));
    }
    const start = JSON.parse(raw);
    starts.push(start);
    live.add(start.turnId);
    response.writeHead(202, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, agent: "fake" }));
    const headers = { authorization: `Bearer ${start.callback.token}`, "content-type": "application/json" };
    // The agent says what it saw in the last beat's frames with each write_beat (src/beat-frames.ts).
    const call: Call = async (name, args) =>
      (await fetch(`${start.callback.url}/tools`, { method: "POST", headers, body: JSON.stringify({ name, arguments: name === "write_beat" ? { seen, ...(args as object) } : args }) })).json();
    let outcome = { outcome: "done", text: "done", model: "small-1" } as Record<string, unknown>;
    try {
      outcome = (await play(call, start)) ?? outcome;
    } catch (e) {
      outcome = { outcome: "failed", problem: (e as Error).message === "stopped" ? "stopped" : "error", text: (e as Error).message };
    }
    live.delete(start.turnId);
    await fetch(`${start.callback.url}/finish`, { method: "POST", headers, body: JSON.stringify(outcome) }).catch(() => undefined);
  });
  return { url: await listen(server), starts, stopped, server };
}

async function service(
  play: Play,
  options: Partial<JobsOptions> & { running?: (turnId: string) => boolean | undefined } = {},
  dir = mkdtempSync(join(tmpdir(), "opensourcebook-scenes-polish-resume-")),
) {
  if (!dirs.includes(dir)) dirs.push(dir);
  const { running, ...jobOptions } = options;
  const connector = await fakeConnector(play, running);
  let base = "";
  const c = new Connector({ url: connector.url, token: CONNECTOR_TOKEN });
  const voice = voiceFromEnv({});
  const jobs = new Jobs({
    dataDir: dir,
    connector: c,
    voice,
    styles: listStyles,
    callbackBase: () => base,
    log: () => undefined,
    resumeDelaysMs: [10, 20, 30],
    connectorWait: { everyMs: 10, forMs: 200 },
    ...jobOptions,
  });
  const http = createScenesServer({ token: TOKEN, jobs, connector: c, voice, styles: allStyles, dataDir: dir });
  base = await listen(http);
  const api = (path: string, init: RequestInit = {}) =>
    fetch(`${base}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", ...(init.headers ?? {}) },
    });
  const until = async (id: string, states: string[], tries = 3000) => {
    const limit = tries * (process.platform === "win32" ? 3 : 1);
    for (let i = 0; i < limit; i++) {
      const job = await api(`/videos/${id}`)
        .then((r) => r.json())
        .catch(() => undefined);
      if (job && states.includes(job.state)) return job;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`${id} never reached ${states.join("/")}`);
  };
  return { api, until, connector, jobs, dir, http };
}

const body = (id: string, extra = {}) =>
  JSON.stringify({ id, title: "Levers", brief: "how a lever lifts a load", frame: { width: 1080, height: 1920 }, targetSeconds: 12, style: "auto", passages, ...extra });

const isViewer = (start: any) => start.tools.some((t: any) => t.name === "submit_review");
const isPolish = (start: any) => /# The viewer's notes/.test(start.prompt);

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

const FAULT_TEXT = "the second scene only lights a box instead of lifting the load";

async function viewerWithFault(call: Call): Promise<void> {
  const seen = await call("watch_video", {});
  if (seen.isError || !seen.images?.length) throw new Error(seen.text);
  const sent = await call("submit_review", {
    taught: "A lever is a bar that turns on a fixed point. Pushing far from it lifts a load close to it.",
    worked: { strengths: ["the bar is drawn plainly"], bestMoment: "the fulcrum appeared cleanly" },
    faults: [{ at: "0:06", what: FAULT_TEXT, lens: "picture" }],
    weakestMoment: "0:06, the static box",
    topChange: "Show the load rising.",
  });
  if (sent.isError) throw new Error(sent.text);
}

/** Runs maker + viewer into polish, makes a partial beat edit, then stops the first service to simulate a mid-polish crash/restart. */
async function crashMidPolish(id: string) {
  let stopFirst: () => Promise<unknown> = async () => undefined;
  let viewerRuns = 0;
  const first = await service(
    async (call, start) => {
      if (isViewer(start)) {
        viewerRuns += 1;
        return viewerWithFault(call);
      }
      if (!isPolish(start)) return maker(call);
      // Partial polish work before the service restarts.
      const edited = await call("write_beat", { beat: "s1", source: sources.s1.replace('"The lever"', '"How levers lift"') });
      if (edited.isError) throw new Error(edited.text);
      await stopFirst();
      return { outcome: "failed", problem: "stopped" };
    },
    { review: { on: true } },
  );
  stopFirst = () => first.api(`/videos/${id}/stop`, { method: "POST", body: "{}" });
  assert.equal((await first.api("/videos", { method: "POST", body: body(id) })).status, 202);
  assert.equal((await first.until(id, ["stopped", "done", "failed"])).state, "stopped");
  assert.equal(viewerRuns, 1);

  const draft = JSON.parse(readFileSync(join(first.dir, id, "draft.json"), "utf8"));
  assert.equal(draft.review.state, "polishing");
  assert.ok(existsSync(join(first.dir, id, "review", "cut-1-draft.json")), "pre-polish snapshot saved on disk");
  assert.ok(existsSync(join(first.dir, id, "review", "cut-1.mp4")), "first cut saved on disk");

  // Put job.json back into "writing" as an abrupt process exit leaves it on disk.
  const jobFile = join(first.dir, id, "job.json");
  const rawJob = JSON.parse(readFileSync(jobFile, "utf8"));
  delete rawJob.failure;
  rawJob.state = "writing";
  writeFileSync(jobFile, JSON.stringify(rawJob, null, 1));
  return { dir: first.dir, viewerRuns };
}

test("a restart mid-polish resumes the polish turn with the viewer's notes and beats as they stand, never re-runs the viewer, and ends in polished", async () => {
  const { dir } = await crashMidPolish("p-restart");

  // Even if SCENES_REVIEW is off on restart, an already-polishing job still resumes polish and finishes cleanly.
  const again = await service(
    async (call, start) => {
      assert.ok(!isViewer(start), "viewer must never run a second time");
      assert.ok(isPolish(start), "resumed turn must carry the viewer's notes");
      assert.match(start.prompt, /your turn was cut off \(the service restarted\)/);
      assert.match(start.prompt, new RegExp(FAULT_TEXT));
      assert.match(start.prompt, /How levers lift/, "beats as they stand include edits made before the restart");
      const built = await call("write_beat", { beat: "s2", source: sources.s2.replace('"the load rises"', '"the heavy load rises"') });
      if (built.isError) throw new Error(built.text);
      const made = await call("render", {});
      if (made.isError) throw new Error(made.text);
      await call("finish", {});
    },
    { review: { on: false } },
    dir,
  );

  const done = await again.until("p-restart", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.equal(again.connector.starts.length, 1, "exactly one resumed polish turn, no viewer turn");
  assert.ok(!again.connector.starts.some(isViewer));
  assert.ok(done.steps.some((x: any) => x.label === "Carrying on after a restart"));
  assert.ok(done.steps.some((x: any) => x.label === "Your agent is going over a viewer's notes"));
  assert.deepEqual(done.result.making.review, {
    state: "polished",
    cut: 1,
    faults: 1,
    via: "tool",
    changed: ["s1", "s2"],
    soundChanged: false,
    polishedCut: 2,
  });
  assert.equal(done.result.making.handedOver, 2);
  const draft = JSON.parse(readFileSync(join(dir, "p-restart", "draft.json"), "utf8"));
  assert.equal(draft.review.state, "polished");
});

test("cancelling a polish tool call via stop and resuming sends the viewer's notes and beats as they stand, never re-runs the viewer, and ends in polished", async () => {
  let stopJob: () => Promise<unknown> = async () => undefined;
  let viewerRuns = 0;
  let polishRuns = 0;

  const s = await service(
    async (call, start) => {
      if (isViewer(start)) {
        viewerRuns += 1;
        return viewerWithFault(call);
      }
      if (!isPolish(start)) return maker(call);
      polishRuns += 1;
      if (polishRuns === 1) {
        // Edit s1, then start a second tool call and cancel it mid-flight via stop.
        const firstEdit = await call("write_beat", { beat: "s1", source: sources.s1.replace('"The lever"', '"Levers in action"') });
        if (firstEdit.isError) throw new Error(firstEdit.text);
        const inFlight = call("render", {});
        await new Promise((r) => setTimeout(r, 30));
        await stopJob();
        await inFlight.catch(() => undefined);
        return { outcome: "failed", problem: "stopped" };
      }
      assert.match(start.prompt, /your turn was cut off \(the person stopped it\)/);
      assert.match(start.prompt, new RegExp(FAULT_TEXT));
      assert.match(start.prompt, /Levers in action/, "resumed polish sees the beat as it stood before cancellation");
      const built = await call("write_beat", { beat: "s2", source: sources.s2.replace('"the load rises"', '"the load climbs"') });
      if (built.isError) throw new Error(built.text);
      const made = await call("render", {});
      if (made.isError) throw new Error(made.text);
      await call("finish", {});
    },
    { review: { on: true } },
  );

  stopJob = () => s.api("/videos/p-cancel-stop/stop", { method: "POST", body: "{}" });
  assert.equal((await s.api("/videos", { method: "POST", body: body("p-cancel-stop") })).status, 202);
  const stopped = await s.until("p-cancel-stop", ["stopped", "done", "failed"]);
  assert.equal(stopped.state, "stopped");
  assert.equal(JSON.parse(readFileSync(join(s.dir, "p-cancel-stop", "draft.json"), "utf8")).review.state, "polishing");

  const resumed = await s.api("/videos/p-cancel-stop/resume", { method: "POST", body: "{}" });
  assert.equal(resumed.status, 200);
  const done = await s.until("p-cancel-stop", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.equal(viewerRuns, 1, "viewer never runs twice");
  assert.equal(polishRuns, 2, "initial cancelled polish turn plus one resumed polish turn");
  assert.equal(done.result.making.review.state, "polished");
  assert.deepEqual(done.result.making.review.changed, ["s1", "s2"]);
  assert.equal(JSON.parse(readFileSync(join(s.dir, "p-cancel-stop", "draft.json"), "utf8")).review.state, "polished");
});

test("an externally cancelled or dropped polish turn carries on automatically with the viewer's notes and never re-runs the viewer", async () => {
  let viewerRuns = 0;
  let polishRuns = 0;

  const s = await service(
    async (call, start) => {
      if (isViewer(start)) {
        viewerRuns += 1;
        return viewerWithFault(call);
      }
      if (!isPolish(start)) return maker(call);
      polishRuns += 1;
      if (polishRuns === 1) {
        const edited = await call("write_beat", { beat: "s1", source: sources.s1.replace('"The lever"', '"Levers explained"') });
        if (edited.isError) throw new Error(edited.text);
        // Simulate a cancelled tool call / turn from the connector side without stop() being called on the job.
        return { outcome: "failed", problem: "stopped", text: "tool call cancelled" };
      }
      assert.match(start.prompt, /your polish turn was cancelled/);
      assert.match(start.prompt, new RegExp(FAULT_TEXT));
      assert.match(start.prompt, /Levers explained/);
      const built = await call("write_beat", { beat: "s2", source: sources.s2.replace('"the load rises"', '"the load rises up"') });
      if (built.isError) throw new Error(built.text);
      const made = await call("render", {});
      if (made.isError) throw new Error(made.text);
      await call("finish", {});
    },
    { review: { on: true } },
  );

  assert.equal((await s.api("/videos", { method: "POST", body: body("p-cancel-ext") })).status, 202);
  const done = await s.until("p-cancel-ext", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.equal(viewerRuns, 1, "viewer never runs twice");
  assert.equal(polishRuns, 2);
  assert.deepEqual(done.result.making.review, {
    state: "polished",
    cut: 1,
    faults: 1,
    via: "tool",
    changed: ["s1", "s2"],
    soundChanged: false,
    polishedCut: 2,
  });
  assert.equal(done.result.making.handedOver, 2);
});

test("when polish genuinely cannot resume (missing notes or restart cap reached), the first cut is kept with a truthful state and plain reason in the result", async () => {
  // Case 1: viewer notes missing from draft.review on restart.
  const missing = await crashMidPolish("p-no-notes");
  const missingDraftFile = join(missing.dir, "p-no-notes", "draft.json");
  const missingDraft = JSON.parse(readFileSync(missingDraftFile, "utf8"));
  delete missingDraft.review.review;
  writeFileSync(missingDraftFile, JSON.stringify(missingDraft, null, 1));

  const s1 = await service(async () => assert.fail("no turn should start when notes are missing"), { review: { on: true } }, missing.dir);
  const done1 = await s1.until("p-no-notes", ["done", "failed"]);
  assert.equal(done1.state, "done", JSON.stringify(done1.failure));
  assert.equal(s1.connector.starts.length, 0, "neither viewer nor maker restarts");
  assert.equal(done1.result.making.review.state, "keptFirst");
  assert.match(done1.result.making.review.why, /notes are missing/);
  assert.equal(done1.result.making.handedOver, 1);
  const afterDraft1 = JSON.parse(readFileSync(missingDraftFile, "utf8"));
  assert.equal(afterDraft1.review.state, "keptFirst");
  assert.doesNotMatch(afterDraft1.scenes.s1.source, /How levers lift/, "pre-polish draft was restored");

  // Case 2: polish hit the restart cap (MAX_RESUMES).
  const capped = await crashMidPolish("p-capped");
  const cappedJobFile = join(capped.dir, "p-capped", "job.json");
  const cappedJob = JSON.parse(readFileSync(cappedJobFile, "utf8"));
  cappedJob.resumes = MAX_RESUMES;
  writeFileSync(cappedJobFile, JSON.stringify(cappedJob, null, 1));

  const s2 = await service(async () => assert.fail("no turn should start past MAX_RESUMES"), { review: { on: true } }, capped.dir);
  const done2 = await s2.until("p-capped", ["done", "failed"]);
  assert.equal(done2.state, "done", JSON.stringify(done2.failure));
  assert.equal(s2.connector.starts.length, 0);
  assert.equal(done2.result.making.review.state, "keptFirst");
  assert.match(done2.result.making.review.why, new RegExp(`cut off ${MAX_RESUMES} times`));
  assert.equal(done2.result.making.handedOver, 1);
  assert.equal(JSON.parse(readFileSync(join(capped.dir, "p-capped", "draft.json"), "utf8")).review.state, "keptFirst");
});

test("a legacy mid-polish draft with no pre-polish snapshot file still resumes polish with the viewer's notes and ends in polished", async () => {
  const { dir } = await crashMidPolish("p-legacy");
  rmSync(join(dir, "p-legacy", "review", "cut-1-draft.json"));

  const again = await service(
    async (call, start) => {
      assert.ok(!isViewer(start), "viewer must never run again");
      assert.ok(isPolish(start), "viewer notes must still reach the resumed turn");
      assert.match(start.prompt, new RegExp(FAULT_TEXT));
      assert.match(start.prompt, /How levers lift/);
      const built = await call("write_beat", { beat: "s2", source: sources.s2.replace('"the load rises"', '"the load lifts"') });
      if (built.isError) throw new Error(built.text);
      const made = await call("render", {});
      if (made.isError) throw new Error(made.text);
      await call("finish", {});
    },
    { review: { on: true } },
    dir,
  );

  const done = await again.until("p-legacy", ["done", "failed"]);
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.equal(again.connector.starts.length, 1);
  assert.equal(done.result.making.review.state, "polished");
  assert.equal(done.result.making.review.polishedCut, 2);
  assert.equal(done.result.making.handedOver, 2);
  assert.equal(JSON.parse(readFileSync(join(dir, "p-legacy", "draft.json"), "utf8")).review.state, "polished");
});

test("a polish turn dropped by the connector carries on with the viewer's notes and beats as they stand, never re-runs the viewer", async () => {
  let release: () => void = () => undefined;
  let viewerRuns = 0;
  let polishRuns = 0;
  let droppedTurnId = "";

  const s = await service(
    async (call, start) => {
      if (isViewer(start)) {
        viewerRuns += 1;
        return viewerWithFault(call);
      }
      if (!isPolish(start)) return maker(call);
      polishRuns += 1;
      if (polishRuns === 1) {
        droppedTurnId = start.turnId;
        const edited = await call("write_beat", { beat: "s1", source: sources.s1.replace('"The lever"', '"Levers dropped"') });
        if (edited.isError) throw new Error(edited.text);
        await new Promise<void>((resolve) => (release = resolve));
        return { outcome: "failed", problem: "stopped" };
      }
      assert.match(start.prompt, /your turn was cut off \(your agent's turn ended\)/);
      assert.match(start.prompt, new RegExp(FAULT_TEXT));
      assert.match(start.prompt, /Levers dropped/);
      const built = await call("write_beat", { beat: "s2", source: sources.s2.replace('"the load rises"', '"the load rises fast"') });
      if (built.isError) throw new Error(built.text);
      const made = await call("render", {});
      if (made.isError) throw new Error(made.text);
      await call("finish", {});
    },
    {
      review: { on: true },
      heartbeat: { everyMs: 20, endedMs: 200, silentMs: 500, sleptMs: 5_000 },
      running: (id) => (id === droppedTurnId ? false : undefined),
    },
  );

  assert.equal((await s.api("/videos", { method: "POST", body: body("p-dropped") })).status, 202);
  const done = await s.until("p-dropped", ["done", "failed"]);
  release();
  assert.equal(done.state, "done", JSON.stringify(done.failure));
  assert.equal(viewerRuns, 1, "viewer never runs twice");
  assert.equal(polishRuns, 2);
  assert.ok(s.connector.stopped.includes(droppedTurnId));
  assert.equal(done.result.making.review.state, "polished");
  assert.deepEqual(done.result.making.review.changed, ["s1", "s2"]);
  assert.equal(done.result.making.review.polishedCut, 2);
  assert.equal(done.result.making.handedOver, 2);
});
