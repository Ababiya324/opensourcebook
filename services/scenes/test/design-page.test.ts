/**
 * The page on designing from the idea is opened once per video before its first beat: the first write_beat is refused
 * with one line saying what to open and how until the page was opened, by read_skill or as a file with the agent's own
 * tools (as the connector passes the call on), and never again after that, across a restart and a polish. With
 * `ideaDesign` off there is no refusal.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { closeRenderer } from "../pipeline/stages/scene.ts";
import { useChrome } from "../src/chrome.ts";
import { Connector } from "../src/connector.ts";
import { Jobs } from "../src/jobs.ts";
import { emptyMaking, noteOwnTool } from "../src/making.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { createScenesServer } from "../src/server.ts";
import { DESIGN_FROM_IDEA_PAGE } from "../src/skills.ts";
import { allStyles, listStyles } from "../src/styles.ts";
import { callTool, emptyDraft, type Draft, type ToolContext } from "../src/tools.ts";
import { silentVoice, voiceFromEnv } from "../src/voice.ts";
import { PLAN_CALLS, plannedDraft } from "./fixtures/opened.ts";
import { passages, script } from "./fixtures/scenes.ts";

useChrome();
const folder = mkdtempSync(join(tmpdir(), "opensourcebook-design-page-"));
const servers: Server[] = [];
after(async () => {
  for (const s of servers) s.close();
  await closeRenderer();
  rmSync(folder, { recursive: true, force: true });
});

const LINE = "Before the first beat, open the page on designing from the idea once: read_skill make-a-video references/design-from-idea.md; then send this beat again.";
const request = { id: "dp", title: script.title, brief: "", assumes: [], frame: { width: 1080, height: 1920 }, targetSeconds: 12, style: "flat", passages, limits: DEFAULT_LIMITS } as never;

// The video is planned already (test/teaching-plan.test.ts has the plan's refusal), so only the page's is left.
function context(draft: Draft = { ...emptyDraft(), ...plannedDraft() }, at = folder): ToolContext {
  const ctx: ToolContext = { request, draft, folder: at, styles: listStyles(), voice: silentVoice(), step: () => undefined, save: () => writeFileSync(join(at, "draft.json"), JSON.stringify(ctx.draft)) };
  return ctx;
}

async function withEnv<T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  const set = (e: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(e)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  };
  set(env);
  try {
    return await fn();
  } finally {
    set(saved);
  }
}

const beat = (i: number) => ({ ...script.scenes[i]! });

test("the first beat is refused with one line until the page is opened by read_skill, then never again, after a restart and in a polish too", async () => {
  await withEnv({ SCENES_DISABLE: undefined, SCENES_ONLY: undefined }, async () => {
    const ctx = context();
    const first = await callTool("write_beat", beat(0), ctx);
    assert.equal(first.isError, true);
    assert.equal(first.text, LINE);
    assert.equal(ctx.draft.script?.scenes.length ?? 0, 0, "nothing was taken");
    // Not opened yet: still the same line, never a different one.
    assert.equal((await callTool("write_beat", beat(0), ctx)).text, LINE);
    // Another page does not count.
    await callTool("read_skill", { skill: "make-a-video", file: "references/scene-language.md" }, ctx);
    assert.equal((await callTool("write_beat", beat(0), ctx)).text, LINE);

    const read = await callTool("read_skill", { skill: "make-a-video", file: "./references/design-from-idea.md" }, ctx);
    assert.equal(read.isError, undefined);
    assert.equal(ctx.draft.made?.designPage, "read_skill");
    const taken = await callTool("write_beat", beat(0), ctx);
    assert.equal(taken.isError, undefined, taken.text);
    assert.equal(ctx.draft.made?.beatsRefused, 3);

    // Every beat removed: the page was opened, so a new first beat goes through.
    await callTool("write_beat", { beat: "s1", remove: true }, ctx);
    assert.equal((await callTool("write_beat", beat(0), ctx)).isError, undefined);

    // A restart reads the draft back from its file; a polish works on the same draft.
    const restarted = context(JSON.parse(readFileSync(join(folder, "draft.json"), "utf8")) as Draft);
    restarted.draft.script!.scenes = [];
    restarted.draft.review = { state: "polishing" } as never;
    const again = await callTool("write_beat", beat(1), restarted);
    assert.equal(again.isError, undefined, again.text);
  });
});

test("the line names the file in the agent's own folder when it has one", async () => {
  const at = mkdtempSync(join(folder, "job-"));
  const page = join(at, "work", "skills", DESIGN_FROM_IDEA_PAGE);
  mkdirSync(join(page, ".."), { recursive: true });
  writeFileSync(page, "# Designing from the idea\n");
  const refused = await callTool("write_beat", beat(0), context(emptyDraft(), at));
  assert.equal(refused.text, "Before the first beat, open the page on designing from the idea once: read_skill make-a-video references/design-from-idea.md, or read the file skills/make-a-video/references/design-from-idea.md in your folder; then send this beat again.");
});

test("a read of the page with the agent's own tools counts; a write, an edit or a search does not", () => {
  const opened = (what: string) => noteOwnTool(emptyMaking(), what);
  assert.ok(opened("Read /data/videos/v1/work/skills/make-a-video/references/design-from-idea.md"));
  assert.ok(opened("Bash cat skills/make-a-video/references/design-from-idea.md"));
  assert.ok(opened("command /bin/zsh -lc 'sed -n 1,200p skills/make-a-video/references/design-from-idea.md'"));
  assert.ok(!opened("Write /data/videos/v1/work/skills/make-a-video/references/design-from-idea.md"));
  assert.ok(!opened("Edit /data/videos/v1/work/skills/make-a-video/references/design-from-idea.md"));
  assert.ok(!opened("Grep /data/videos/v1/work/skills/make-a-video/references/design-from-idea.md"));
  assert.ok(!opened("Read /data/videos/v1/work/skills/make-a-video/references/scene-language.md"));
  // Only the first line that opens it is news; the record keeps how it was first opened.
  const log = { ...emptyMaking(), designPage: "read_skill" as const };
  assert.ok(!noteOwnTool(log, "Read skills/make-a-video/references/design-from-idea.md"));
  assert.equal(log.designPage, "read_skill");
});

test("with ideaDesign off, or a video that already has beats, nothing is refused", async () => {
  await withEnv({ SCENES_DISABLE: "ideaDesign" }, async () => {
    const off = await callTool("write_beat", beat(0), context());
    assert.equal(off.isError, undefined, off.text);
  });
  // A draft from before the page was asked for, carried on with its beats.
  const ctx = context();
  await withEnv({ SCENES_DISABLE: "ideaDesign" }, () => callTool("write_beat", beat(0), ctx));
  delete ctx.draft.made;
  const later = await callTool("write_beat", beat(1), ctx);
  assert.equal(later.isError, undefined, later.text);
});

// ---------------------------------------------------------------------------------------------------------------------
// Through the service: the connector passes the agent's own Read on, before its next call, and the record survives a
// restart of the service.

const TOKEN = "scenes-token-0123456789";
const CONNECTOR_TOKEN = "connector-token-0123456789";

async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

type Play = (call: (name: string, args: unknown) => Promise<any>, own: (what: string) => Promise<number>, start: any) => Promise<void>;

async function fakeConnector(play: Play) {
  const starts: any[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    if (request.url === "/status") {
      return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ agent: "fake", agents: [{ id: "fake", label: "Fake agent", installed: true, signedIn: true, workspace: true, workspaceAccess: "files" }] }));
    }
    if (request.method === "GET") return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ running: true }));
    if (/\/stop$/.test(request.url ?? "")) return response.writeHead(200).end("{}");
    const start = JSON.parse(raw);
    starts.push(start);
    response.writeHead(202, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, agent: "fake", workspace: true }));
    const headers = { authorization: `Bearer ${start.callback.token}`, "content-type": "application/json" };
    const call = async (name: string, args: unknown) => (await fetch(`${start.callback.url}/tools`, { method: "POST", headers, body: JSON.stringify({ name, arguments: args }) })).json();
    const own = async (what: string) => (await fetch(`${start.callback.url}/own-tool`, { method: "POST", headers, body: JSON.stringify({ what, calls: 0 }) })).status;
    await play(call, own, start).catch(() => undefined);
    await fetch(`${start.callback.url}/finish`, { method: "POST", headers, body: JSON.stringify({ outcome: "failed", problem: "stopped" }) });
  });
  return { url: await listen(server), starts };
}

async function service(play: Play, dir: string) {
  const connector = await fakeConnector(play);
  let base = "";
  const c = new Connector({ url: connector.url, token: CONNECTOR_TOKEN });
  const voice = voiceFromEnv({});
  const jobs = new Jobs({ dataDir: dir, connector: c, voice, styles: listStyles, callbackBase: () => base, log: () => undefined });
  base = await listen(createScenesServer({ token: TOKEN, jobs, connector: c, voice, styles: allStyles, dataDir: dir }));
  const api = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" } });
  const until = async (id: string, states: string[]) => {
    for (let i = 0; i < 600; i++) {
      const job = await api(`/videos/${id}`).then((r) => r.json()).catch(() => undefined);
      if (job && states.includes(job.state)) return job;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`${id} never reached ${states.join("/")}`);
  };
  return { api, until, connector, jobs };
}

test("a page read with the agent's own tools, passed on by the connector, opens the first beat, and is remembered after a restart", async () => {
  const dir = mkdtempSync(join(folder, "data-"));
  const said: Record<string, any> = {};
  const first = await service(async (call, own) => {
    said.before = await call("write_beat", beat(0));
    said.status = await own("Read /somewhere/work/skills/make-a-video/references/design-from-idea.md");
    for (const [name, args] of PLAN_CALLS) await call(name, args);
    said.after = await call("write_beat", beat(0));
  }, dir);
  const body = JSON.stringify({ id: "dp-own", title: "Levers", brief: "how a lever lifts a load", frame: { width: 1080, height: 1920 }, targetSeconds: 12, style: "flat", passages });
  assert.equal((await first.api("/videos", { method: "POST", body })).status, 202);
  await first.until("dp-own", ["stopped", "failed"]);
  assert.equal(first.connector.starts[0].ownTools, true, "the turn asks for the agent's own tool calls");
  assert.equal(said.before.isError, true);
  assert.match(said.before.text, /^Before the first beat, open the page on designing from the idea once: read_skill make-a-video references\/design-from-idea\.md, or read the file skills\/make-a-video\/references\/design-from-idea\.md in your folder/);
  assert.equal(said.status, 200);
  assert.equal(said.after.isError, undefined, said.after.text);
  const draft = JSON.parse(readFileSync(join(first.jobs.folder("dp-own"), "draft.json"), "utf8")) as Draft;
  assert.equal(draft.made?.designPage, "own tools");

  // A new service over the same data: the video is carried on, its beats removed, and a new first beat goes through.
  const again = await service(async (call) => {
    said.removed = await call("write_beat", { beat: "s1", remove: true });
    said.restarted = await call("write_beat", beat(1));
  }, dir);
  assert.equal((await again.api("/videos/dp-own/resume", { method: "POST", body: "{}" })).status, 200);
  await again.until("dp-own", ["stopped", "failed"]);
  assert.equal(said.removed.isError, undefined, said.removed.text);
  assert.equal(said.restarted.isError, undefined, said.restarted.text);
});

// ---------------------------------------------------------------------------------------------------------------------
// The words: designing from the idea, the style's toolkit and the mechanism controls read as how a video is made here.

const OPTIONAL = /\b(optional(ly)?|on[- ]demand|suggestions?, not rules|craft advice|to weigh|reorder or revisit|if you want|never blocks?|usual order)\b/i;

test("the always-given words on designing, the style's toolkit and the steps, and about_video's answer, read as how a video is made, never as optional", async () => {
  const { knowledgeText } = await import("../src/knowledge.ts");
  const { forVideo } = await import("../src/prompt.ts");
  const { readSkill } = await import("../src/skills.ts");
  const video = forVideo(request, "flat");
  const text = knowledgeText(video, { style: "flat", open: false, features: { ideaDesign: true } });
  const design = text.slice(text.indexOf("## Designing from the idea"), text.indexOf("## Making an Open Sourcebook video"));
  const toolkit = text.slice(text.indexOf("## Your style's toolkit"));
  assert.ok(design.length > 200 && toolkit.length > 200);
  assert.doesNotMatch(design, OPTIONAL);
  assert.doesNotMatch(toolkit.split("\n")[2]!, OPTIONAL);
  assert.match(design, /How a video is made here: you invent its pictures/);
  assert.match(design, /write_beat takes no beat until it is opened once/);
  assert.match(design, /toolkit \(last here\) draws, use that move/);
  assert.match(toolkit, /and how its videos are drawn: where a beat shows what a move draws, copy its snippet/);

  // The make-a-video page's steps and its line on about_video.
  const making = readSkill("make-a-video", undefined, video)!;
  const steps = making.slice(making.indexOf("## How a video is made"), making.indexOf("## What Open Sourcebook needs from a video"));
  assert.ok(steps.includes("How an Open Sourcebook video is made, and why each step is there."));
  assert.doesNotMatch(steps, OPTIONAL);
  assert.doesNotMatch(making.split("\n").find((l) => l.startsWith("- **`about_video`**"))!, OPTIONAL);

  // about_video's answer before the first beat, its description and its designPlan.
  const answer = await callTool("about_video", { title: script.title, idea: script.idea }, context());
  const pointer = answer.text.slice(answer.text.indexOf("Plan what this video will show"));
  assert.ok(pointer.length > 200, answer.text);
  assert.doesNotMatch(pointer, OPTIONAL);
  assert.match(pointer, /write_beat takes no beat until it is opened once/);
  const { TOOLS } = await import("../src/tools.ts");
  const about = TOOLS.find((t) => t.name === "about_video")!;
  assert.doesNotMatch(about.description, OPTIONAL);
  assert.doesNotMatch((about.inputSchema as any).properties.designPlan.description, OPTIONAL);
  // The style's leanings, said with about_video and the scene language.
  const { leansText } = await import("../engine/language/author.ts");
  const { themeFrom } = await import("../engine/render/theme.ts");
  const leans = leansText(themeFrom("blueprint"));
  assert.match(leans, /they are how it draws/);
  assert.doesNotMatch(leans, OPTIONAL);
  assert.doesNotMatch(leans, /suggestions/);
  // Once the page is opened, the answer does not ask for it again.
  const opened = context({ ...emptyDraft(), made: { ...emptyMaking(), designPage: "read_skill" } });
  assert.doesNotMatch((await callTool("about_video", { idea: script.idea }, opened)).text, /takes no beat until/);
});
