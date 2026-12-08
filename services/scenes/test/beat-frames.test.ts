/**
 * A beat's frames come back with it, and the agent says what it saw in them before the next beat (src/beat-frames.ts):
 * the frames are the beat's own moments with the words said then and what was measured; a next beat waits for `seen`,
 * the same beat never does; it holds across a restart and in the polish turn; and the switch turns both off.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { closeRenderer, localRetry } from "../pipeline/stages/scene.ts";
import { judgeBefore, keyMoments, LOOK_STEP_OFF, LOOK_STEP_ON, meantAt, stepStarts } from "../src/beat-frames.ts";
import { useChrome } from "../src/chrome.ts";
import { PROMPT_BYTES } from "../src/knowledge.ts";
import { forVideo, systemPrompt } from "../src/prompt.ts";
import { buildScene } from "../src/scene.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { allStyles, listStyles } from "../src/styles.ts";
import { callTool, listing, sceneContext, type Draft, type ToolContext } from "../src/tools.ts";
import { silentVoice } from "../src/voice.ts";
import { openedDraft, step } from "./fixtures/opened.ts";
import { passages, script, seen, sources } from "./fixtures/scenes.ts";

useChrome();
const folder = mkdtempSync(join(tmpdir(), "opensourcebook-beat-frames-"));
after(async () => {
  await closeRenderer();
  rmSync(folder, { recursive: true, force: true });
});

const request = { id: "bf", title: "Levers", brief: "how a lever lifts a load", assumes: [], frame: { width: 1080, height: 1920 }, targetSeconds: 12, style: "flat", passages, limits: DEFAULT_LIMITS };
function context(name: string, draft: Draft = openedDraft()): ToolContext {
  const dir = join(folder, name);
  const ctx: ToolContext = { request, draft, folder: dir, styles: listStyles(), voice: silentVoice(), step: () => undefined, save: () => writeFileSync(join(folder, `${name}.json`), JSON.stringify(ctx.draft)) };
  return ctx;
}
const beat = (i: number, extra: Record<string, unknown> = {}) => ({ ...script.scenes[i]!, ...extra });
const REFUSED = /^First say, in seen, what each frame of s1 showed and what you'll change\./;

/** With the switch set as given in the environment, for the length of `run`. */
async function switched<T>(off: boolean, run: () => Promise<T>): Promise<T> {
  const was = process.env.SCENES_DISABLE;
  if (off) process.env.SCENES_DISABLE = "beatFrames";
  else delete process.env.SCENES_DISABLE;
  try {
    return await run();
  } finally {
    if (was === undefined) delete process.env.SCENES_DISABLE;
    else process.env.SCENES_DISABLE = was;
  }
}

test("a taken beat comes back as frames at its own moments, each with its time, the words said then and what was measured", async () => {
  const ctx = context("answer");
  const started = Date.now();
  const taken = await callTool("write_beat", beat(0, { source: sources.s1 }), ctx);
  const ms = Date.now() - started;
  assert.equal(taken.isError, undefined, taken.text);
  const shown = ctx.draft.framesShown!;
  assert.equal(shown.beat, "s1");
  const n = shown.frames.length;
  assert.ok(n >= 2 && n <= 6, `${n} frames`);
  assert.equal(taken.images?.length, n, "one phone-size still a frame");
  assert.match(taken.text, new RegExp(`What s1 shows at its own moments, at phone size: ${n} frames below, in this order\\.`));
  const lines = taken.text.split("\n").filter((l) => /^\d\. \d+\.\d s, /.test(l));
  assert.equal(lines.length, n, taken.text);
  for (const l of lines) assert.match(l, /Said: (".+" \(@\d+(\.\.@\d+)?\)|the voice waits|nothing).*On screen: .*Measured: fills \d+% of the frame above the captions, \d+% of its lower half/);
  assert.match(lines[0]!, /how it opens/);
  assert.match(lines.at(-1)!, /how it ends, just before the cut/);
  // Its scene's plan (the fixture's one step, "Here it is.", is not in these words) stands beside each frame by order.
  assert.match(taken.text, /Under each frame, a step of this scene's plan, matched by order only: the say words of step 1 are not in the narration as said/);
  assert.equal(taken.text.split("\n").filter((l) => /^   Meant \(step 1, by order\): show The one thing, drawn large\.; where .+; move .+/.test(l)).length, n, taken.text);
  assert.match(taken.text, /Does each frame show what is being said at that moment and what its plan step meant, does it look good, and does it open the video well\? Before another beat is taken, say in seen one line a frame: what it shows against what is said and what was meant,/);
  assert.equal(ctx.draft.scenes.s1!.looked, true, "its stills came back, so it counts as looked at");
  assert.doesNotMatch(taken.text, /The video so far: s1 [\d.]+ s \([^)]*not looked at/);
  // Chosen from the beat itself: the tag "fulcrum" comes in at its own state (@11), and a frame is taken just after it.
  const timed = ctx.draft.timings.s1!.timing;
  const tagAt = timed.words[11]!.start;
  assert.ok(shown.frames.some((f) => f.t >= tagAt && f.t <= tagAt + 1.2 && /point/.test(f.words)), JSON.stringify(shown.frames));
  assert.ok(lines.some((l) => /tag comes in/.test(l)), "says what changed at that moment");
  // Not an even spread: the gaps between frames differ.
  const gaps = shown.frames.slice(1).map((f, i) => Math.round((f.t - shown.frames[i]!.t) * 10));
  assert.ok(new Set(gaps).size > 1, `gaps ${gaps.join(", ")}`);
  console.log(`write_beat with frames: ${ms} ms in all, ${shown.ms} ms for the ${n} frames`);
});

test("each frame stands beside the plan step meant then: by when its say words begin when every step is said, else by order", () => {
  const words = "A lever is a stiff bar that turns on one fixed point, the fulcrum.".split(" ").map((text, i) => ({ text, start: 0.5 + i * 0.5 }));
  const plan = {
    opens: "The board is empty.",
    steps: [step("A lever is a stiff bar", "A long bar.", { where: "Across the middle.", move: "Drawn left to right." }), step("the Fulcrum.", "A small triangle under the bar.", { where: "Under its middle.", move: "Pops in." })],
  };
  // Found whole and in order, case and punctuation aside: step 2's words begin at "the", the thirteenth word.
  assert.deepEqual(stepStarts(plan.steps, words), [0.5, 6.5]);
  const timed = meantAt(plan, words, [0.2, 1.0, 6.4, 7.0]);
  assert.match(timed.head, /found by when its say words begin in the narration/);
  assert.equal(timed.lines[0], "   Meant (before step 1's words, as the plan opens): The board is empty.");
  assert.equal(timed.lines[1], '   Meant (step 1, from "A lever is a stiff bar" at 0.5 s): show A long bar.; where Across the middle.; move Drawn left to right.');
  assert.match(timed.lines[2]!, /^   Meant \(step 1, /, "the frame before step 2's words still shows step 1");
  assert.match(timed.lines[3]!, /^   Meant \(step 2, from "the Fulcrum\." at 6\.5 s\): show A small triangle/);
  // A step whose words are not said, or said before the step before it, cannot be placed: all go by order, and which is said.
  const unsaid = { ...plan, steps: [...plan.steps, step("and that is all", "The bar fades.")] };
  assert.deepEqual(stepStarts(unsaid.steps, words), [0.5, 6.5, undefined]);
  const ordered = meantAt(unsaid, words, [0.2, 2, 3, 5]);
  assert.match(ordered.head, /matched by order only: the say words of step 3 are not in the narration as said/);
  assert.deepEqual(ordered.lines.map((l) => /step (\d)/.exec(l)![1]), ["1", "2", "2", "3"]);
  assert.deepEqual(stepStarts([plan.steps[1]!, plan.steps[0]!], words), [6.5, undefined]);
});

test("key moments follow what a scene does, a state the writer made among them, never an even spread", async () => {
  const ctx = context("moments");
  await callTool("write_beat", beat(1, { source: sources.s2 }), ctx);
  const frames = ctx.draft.framesShown!.frames;
  // s2 lights the load at @4 and brings in the answer at @8: each is a moment of its own.
  const words = ctx.draft.timings.s1!.timing.words;
  assert.ok(frames.some((f) => f.t > words[4]!.start && f.t < words[8]!.start), `${frames.map((f) => f.t)} (the light at ${words[4]!.start})`);
  assert.ok(frames.some((f) => f.t > words[8]!.start && f.t < words[11]!.start), `${frames.map((f) => f.t)} (the answer at ${words[8]!.start})`);
  // On its own, a scene's moments open and end it, with what changes between.
  const built = await buildScene(sceneContext(ctx, "s1")!, sources.s2, join(ctx.folder, "build"));
  const { moments } = keyMoments(built.scene!);
  assert.equal(moments[0]!.why, "opens");
  assert.equal(moments.at(-1)!.why, "ends");
  assert.ok(moments.some((m) => m.came.includes("answer")), JSON.stringify(moments));
});

test("a next beat without seen is refused with one plain line and the frames again, and taken with it", async () => {
  const ctx = context("gate");
  await callTool("write_beat", beat(0, { source: sources.s1 }), ctx);
  const n = ctx.draft.framesShown!.frames.length;
  const refused = await callTool("write_beat", beat(1, { source: sources.s2 }), ctx);
  assert.equal(refused.isError, true);
  assert.match(refused.text, REFUSED);
  assert.equal(refused.text.split("\n").length, 1, "one plain line");
  assert.equal(refused.images?.length, n, "its frames, again");
  assert.equal(ctx.draft.script!.scenes.length, 1, "nothing was added");
  // A call that only reads a beat back is never held.
  const read = await callTool("write_beat", { beat: "s1" }, ctx);
  assert.equal(read.isError, undefined, read.text);
  // Fewer lines than frames: asked for one a frame.
  const short = await callTool("write_beat", beat(1, { source: sources.s2, seen: "fits" }), ctx);
  assert.equal(short.isError, true);
  assert.match(short.text, new RegExp(`^seen has 1 line for s1's ${n} frames: say one line a frame`));
  const lines = Array.from({ length: n }, (_, i) => `${i + 1}: the bar and the fulcrum show as they are named; fits`);
  const taken = await callTool("write_beat", beat(1, { source: sources.s2, seen: lines.join("\n") }), ctx);
  assert.equal(taken.isError, undefined, taken.text);
  assert.equal(ctx.draft.script!.scenes.length, 2);
  assert.deepEqual(ctx.draft.judgments!.map((j) => [j.beat, j.lines]), [["s1", lines]]);
  assert.equal(ctx.draft.framesShown!.beat, "s2", "now s2's frames wait");
  assert.match(taken.text, /does it follow from s1\?/);
});

test("rewriting the same beat needs no seen, and shows its new frames", async () => {
  const ctx = context("same");
  await callTool("write_beat", beat(0, { source: sources.s1 }), ctx);
  const again = await callTool("write_beat", { beat: "s1", source: sources.s1.replace('"The lever"', '"How a lever turns"') }, ctx);
  assert.equal(again.isError, undefined, again.text);
  assert.equal(ctx.draft.framesShown!.writes, 2, "the new write's frames wait");
  assert.equal(ctx.draft.judgments, undefined);
  // Its words alone, built again on new times, are the same beat too.
  const words = await callTool("write_beat", { beat: "s1", narration: "A lever is a stiff bar that turns on one fixed point, called the fulcrum." }, ctx);
  assert.equal(words.isError, undefined, words.text);
  assert.match((await callTool("write_beat", beat(1, { source: sources.s2 }), ctx)).text, REFUSED);
});

test("what waits for seen survives a restart, and is answered after it", async () => {
  const ctx = context("restart");
  await callTool("write_beat", beat(0, { source: sources.s1 }), ctx);
  const saved = JSON.parse(readFileSync(join(folder, "restart.json"), "utf8")) as Draft;
  assert.equal(saved.framesShown?.beat, "s1");
  const after = context("restart", saved);
  const refused = await callTool("write_beat", beat(1, { source: sources.s2 }), after);
  assert.match(refused.text, REFUSED);
  assert.ok(refused.images?.length, "the frames come from disk again");
  const taken = await callTool("write_beat", beat(1, { source: sources.s2, seen }), after);
  assert.equal(taken.isError, undefined, taken.text);
  assert.equal(JSON.parse(readFileSync(join(folder, "restart.json"), "utf8")).judgments[0].beat, "s1", "the judgment is kept in the draft");
});

test("in the polish turn, frames shown before it wait for nothing, and a beat changed in it waits for seen", async () => {
  const ctx = context("polish");
  await callTool("write_beat", beat(0, { source: sources.s1 }), ctx);
  await callTool("write_beat", beat(1, { source: sources.s2, seen }), ctx);
  ctx.draft.review = { state: "polishing" } as never;
  const first = await callTool("write_beat", { beat: "s1", source: sources.s1.replace('"The lever"', '"Levers"') }, ctx);
  assert.equal(first.isError, undefined, first.text);
  assert.equal(ctx.draft.framesShown!.polish, true);
  const next = await callTool("write_beat", { beat: "s2", source: sources.s2.replace('"the load rises"', '"up it goes"') }, ctx);
  assert.match(next.text, REFUSED);
  const taken = await callTool("write_beat", { beat: "s2", source: sources.s2.replace('"the load rises"', '"up it goes"'), seen }, ctx);
  assert.equal(taken.isError, undefined, taken.text);
  assert.equal(ctx.draft.judgments!.at(-1)!.polish, true);
});

test("the switch turns both off: the strip comes back as before, nothing waits for seen, and the tool and pages say nothing of it", async () => {
  await switched(true, async () => {
    const ctx = context("off");
    const first = await callTool("write_beat", beat(0, { source: sources.s1 }), ctx);
    assert.match(first.text, /What it draws over its \d+\.\d s is in the \d+ small frames below/);
    assert.equal(first.images?.length, 1, "the strip");
    assert.equal(ctx.draft.framesShown, undefined);
    const next = await callTool("write_beat", beat(1, { source: sources.s2 }), ctx);
    assert.equal(next.isError, undefined, next.text);
    const tool = listing().find((t) => t.name === "write_beat")!;
    assert.ok(!("seen" in (tool.inputSchema.properties as object)));
    assert.doesNotMatch(tool.description, /\bseen\b/);
    assert.equal(judgeBefore({ framesShown: { beat: "s1", writes: 1, frames: [{ t: 0.4, words: "" }] } }, { narration: "x" }, undefined, ["s1"]), undefined);
    const prompt = systemPrompt("files", [], { video: forVideo(request as never, "flat"), style: "flat", open: false });
    assert.ok(prompt.includes(LOOK_STEP_OFF) && !prompt.includes(LOOK_STEP_ON));
  });
  const tool = listing().find((t) => t.name === "write_beat")!;
  assert.ok("seen" in (tool.inputSchema.properties as object));
  assert.match(tool.description, /say in seen what each showed/);
});

test("the pages say frames come back and seen is expected, and every style's system prompt stays within the budget", async () => {
  const page = readFileSync(new URL("../skills/make-a-video/SKILL.md", import.meta.url), "utf8");
  assert.ok(page.includes(LOOK_STEP_ON));
  for (const off of [false, true]) {
    await switched(off, async () => {
      for (const { id: style } of allStyles()) {
        for (const [access, beside] of [[undefined, false], ["files", false], ["full", false], ["full", true]] as const) {
          const prompt = systemPrompt(access, [], { video: forVideo({ ...request, style } as never, style), style, open: false }, beside);
          assert.ok(Buffer.byteLength(prompt) <= PROMPT_BYTES, `${style}/${access}/${beside}: ${Buffer.byteLength(prompt)} bytes`);
          assert.ok(prompt.includes(off ? LOOK_STEP_OFF : LOOK_STEP_ON), `${style}: the step on seeing each beat`);
        }
      }
    });
  }
});

test("a still whose local page load drops (as on Windows, net::ERR_CONNECTION_RESET) is tried again; a scene's own error is not", async () => {
  let calls = 0;
  const made = await localRetry(async () => {
    if (++calls < 3) throw new Error("net::ERR_CONNECTION_RESET at http://localhost:3000/index.html");
    return "still";
  });
  assert.deepEqual([made, calls], ["still", 3]);
  calls = 0;
  await assert.rejects(localRetry(async () => (calls++, Promise.reject(new Error("net::ERR_SOCKET_NOT_CONNECTED")))), /SOCKET_NOT_CONNECTED/);
  assert.equal(calls, 3, "three tries at most");
  calls = 0;
  await assert.rejects(localRetry(async () => (calls++, Promise.reject(new Error("x is not defined")))), /not defined/);
  assert.equal(calls, 1, "a scene's own error is said at once");
});
