import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../core/compile.ts";
import type { CompileContext, Scene } from "../core/types.ts";
import { build } from "../language/build.ts";
import { handoff } from "../language/continuity.ts";
import { measureTransition, type ClipTransition } from "./transitions.ts";
import { planTransition, SIGNATURE_LIMIT } from "./transition-planner.ts";

const ctx: CompileContext = { fps: 30, width: 800, height: 800, frames: 90, words: [{ start: 0 }], theme: { colors: { paper: "#ffffff", ink: "#111111", accent: "#ff6600" }, fonts: { title: "sans-serif", body: "sans-serif" }, moveFrames: 10, ease: "smooth" } };
const shape = (id: string, x = 200, points = [0,0,120,0,120,120,0,120,0,0]): Scene => compile({ steps: [{ at: 0, enter: "none", add: [{ id, kind: "path", props: { x, y: 300, points, closed: 1, stroke: "ink", fill: "accent" } }] }] }, ctx);
const pick = (text = "", same = false, extra: Partial<Parameters<typeof planTransition>[0]> = {}) => planTransition({ previous: handoff(shape("old")), scene: shape(same ? "old" : "new", same ? 400 : 700), narration: { text }, ...extra });

test("continuing ids carry and changed outlines morph with measurable anchors", () => {
  assert.equal(pick("", true).mode, "carry");
  const previous = handoff(shape("old"));
  const scene = shape("old", 200, [0,0,120,0,60,120,0,0]);
  const t = pick("The square becomes a triangle", true, { previous, scene });
  assert.equal(t.mode, "morph");
  assert.ok(measureTransition(t, shape("old"), scene).outlines);
});
test("rhyming shapes match across different ids and have renderer-ready anchors", () => {
  const before = shape("old"); const scene = shape("new", 230);
  const t = pick("", false, { scene });
  assert.equal(t.mode, "match-cut");
  assert.deepEqual(t.anchor, ["old", "new"]);
  assert.ok(measureTransition(t, before, scene).anchors);
  assert.equal(pick("", false, { scene: shape("far", 650) }).mode, "match-cut");
});
test("narration distinguishes related jumps, new topics, time jumps and list advances", () => {
  assert.equal(pick("The next step follows").mode, "wipe");
  assert.equal(pick("Years later, elsewhere").mode, "dip");
  const previous = { ...handoff(shape("old")), narration: { text: "Pressure changes the system" } };
  assert.equal(pick("Pressure moves rapidly", false, { previous, scene: shape("new", 700, [0,0,120,0,60,300,0,0]) }).mode, "whip-pan");
  assert.equal(pick("Turning to another topic").mode, "dip");
});
test("world preference breaks close choices, repetition varies them and signature effects stop at the limit", () => {
  assert.equal(pick("Elsewhere", false, { world: { mode: "iris" } }).mode, "iris");
  const previous = { ...handoff(shape("old")), transitionHistory: Array(SIGNATURE_LIMIT).fill("iris") as ClipTransition["mode"][] };
  assert.equal(pick("Elsewhere", false, { previous, world: { mode: "iris" } }).mode, "dip");
  const repeated = { ...previous, transitionHistory: ["dip", "dip"] as ClipTransition["mode"][] };
  assert.equal(pick("Elsewhere", false, { previous: repeated }).mode, "iris");
});
test("neverCut and continuous canvases hold, while explicit choices always win", () => {
  assert.equal(pick("Years later", false, { world: { mode: "continuous", neverCut: true } }).mode, "continuous");
  assert.equal(pick("Elsewhere", false, { world: { mode: "carry", neverCut: true } }).mode, "iris");
  const explicit: ClipTransition = { mode: "dip", frames: 40, color: "#000000" };
  assert.equal(pick("", true, { explicit, world: { mode: "continuous", neverCut: true } }), explicit);
});
test("pause length controls duration and fits short scenes", () => {
  const quick = pick("Next step");
  const slow = pick("Next step", false, { narration: { text: "Next step", leadingSilence: 0.5 } });
  assert.ok(slow.frames! > quick.frames!);
  assert.ok(pick("", false, { scene: { ...shape("new"), frames: 4 } }).frames! <= 3);
});
test("sequential language builds retain editing history, vary fitting joins and respect explicit overrides", async () => {
  const texts = ["Opening", "Same subject", "Next step", "Elsewhere", "Elsewhere", "Override"];
  const ids = ["a", "a", "b", "c", "d", "e"];
  const modes: (string | undefined)[] = [];
  let previous;
  for (let i = 0; i < texts.length; i++) {
    const result = await build(`@0\ntext ${ids[i]} "${texts[i]}"`, { ctx, previous, narration: { text: texts[i] }, ...(i === 5 ? { transition: { mode: "wipe" as const, frames: 17 } } : {}) });
    assert.deepEqual(result.problems, []);
    modes.push(result.transition?.mode);
    previous = result.handoff;
    if (i === 5) assert.equal(result.transition?.frames, 17);
  }
  assert.deepEqual(modes, [undefined, "carry", "wipe", "dip", "iris", "wipe"]);
  assert.equal(previous!.transitionHistory!.length, 5);
  const cut = await build('@0 cut\ntext a "Explicit"', { ctx, previous });
  assert.equal(cut.transition?.mode, "cut");
  const off = await build('@0\ntext fresh "New"', { ctx, previous, features: { autoTransitions: false } });
  assert.equal(off.transition, undefined);
});

test("automatic camera parenting does not hide shared subjects from the editor", () => {
  const before = shape("subject");
  const after = shape("subject", 400);
  for (const s of [before, after]) {
    s.nodes[0].parent = "camera";
    s.nodes.unshift({ id: "camera", kind: "group", props: { x: 0, y: 0 } });
  }
  assert.equal(pick("", true, { previous: handoff(before), scene: after }).mode, "carry");
});

// A subject drawn again under a new id: a group holding parts, as a program or kit mounts it.
const subject = (id: string, o: { program?: string; source?: string; parts?: string[]; x?: number; w?: number; row?: boolean } = {}): Scene => {
  const { parts = ["wheel", "fork", "spring", "pin"], x = 200, w = 120 } = o;
  const [columns, rows] = o.row ? [parts.length, 1] : [2, Math.ceil(parts.length / 2)];
  return compile({ steps: [{ at: 0, enter: "none", add: [
    { id, kind: "group", props: { x: 0, y: 0, ...(o.program ? { program: o.program } : {}), ...(o.source ? { programSource: o.source } : {}) } },
    ...parts.map((p, i) => ({ id: `${id}.${p}`, kind: "path" as const, parent: id, props: { x: x + (i % columns) * (w / 2), y: 300 + Math.floor(i / columns) * (w / 2) * (rows > 1 ? 1 : 0), points: [0,0,w / 2,0,w / 2,w / 2,0,w / 2,0,0], closed: 1, fill: "ink" } })),
  ] }] }, ctx);
};
const after = (before: Scene, scene: Scene, text = "Years later, elsewhere", leadingSilence = 0.5) =>
  planTransition({ previous: { ...handoff(before), narration: { text: "Before", trailingSilence: 0.3 } }, scene, narration: { text, leadingSilence } });

test("a subject that continues under a new id is kept across the cut, never dipped or irised", () => {
  const program = after(subject("b2", { program: "esc", x: 100 }), subject("b3", { program: "esc", parts: ["a", "b", "c"], x: 500 }));
  assert.equal(program.mode, "match-cut");
  assert.deepEqual(program.anchor, ["b2", "b3"]);
  assert.equal(after(subject("one", { source: "k1", x: 100 }), subject("two", { source: "k1", parts: ["a", "b", "c"], x: 500 })).mode, "match-cut");
  // The same parts inside, with one gained.
  assert.equal(after(subject("b2", { x: 100 }), subject("b3", { parts: ["wheel", "fork", "spring", "pin", "balance"], x: 500 })).mode, "match-cut");
  // The same body in the same place, with other part names.
  assert.equal(after(subject("b2"), subject("b3", { parts: ["a", "b", "c", "d"] })).mode, "match-cut");
  // An id that stays is carried even over a time jump.
  assert.equal(after(subject("b2"), subject("b2", { x: 260 })).mode, "carry");
  for (const world of [{ mode: "dip" as const }, { mode: "iris" as const }]) {
    const t = planTransition({ previous: handoff(subject("b2", { program: "esc" })), scene: subject("b3", { program: "esc" }), world, narration: { text: "Meanwhile", leadingSilence: 0.8 } });
    assert.ok(!["dip", "iris"].includes(t.mode), `${world.mode} world planned ${t.mode}`);
  }
});

test("a real change of subject still dips", () => {
  const before = subject("b2", { program: "esc", source: "k1", x: 80, w: 100 });
  const scene = subject("c1", { program: "orbit", source: "k2", parts: ["sun", "planet", "path"], x: 420, w: 160, row: true });
  assert.equal(after(before, scene, "Turning to the planets").mode, "dip");
  assert.equal(after(before, scene, "The planets circle", 0.5).mode, "dip");
});
