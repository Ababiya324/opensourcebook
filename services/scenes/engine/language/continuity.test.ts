import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../core/compile.ts";
import type { CompileContext, Scene } from "../core/types.ts";
import { build } from "./build.ts";
import { carry, handoff } from "./continuity.ts";
import { parse } from "./syntax.ts";
import { opening } from "../../src/scene.ts";
import { languagePrompt } from "./author.ts";

const ctx: CompileContext = { fps: 30, width: 800, height: 800, frames: 90, words: [{ start: 0 }, { start: 1 }], features: { continuity: true, transforms: true }, theme: { colors: { ink: "#111111", paper: "#ffffff", accent: "#ff0000" }, fonts: { title: "sans-serif", body: "sans-serif" }, moveFrames: 10, ease: "linear" } };
const scene = (x: number, color = "#ff0000"): Scene => compile({ steps: [{ at: 0, enter: "none", add: [{ id: "thing", kind: "path", props: { x, points: [0, 0, 20, 20], stroke: color } }] }] }, ctx);
const at = (s: Scene, frame: number) => handoff(s, frame).elements.find((n) => n.id === "thing")!;

test("handoff captures resolved end geometry, color, dimensions and hierarchy", () => {
  const s = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "group", kind: "group", props: { x: 100 } }, { id: "thing", kind: "path", parent: "group", props: { x: 20, points: [0,0,20,20], stroke: "ink" } }] }, { at: 10, set: { thing: { x: 40 } }, move: { frames: 20 } }] }, ctx);
  const h = handoff(s);
  assert.equal(h.width, 800);
  const n = h.elements.find((n) => n.id === "thing")!;
  assert.equal(n.parent, "group");
  assert.equal(n.matrix[4], 140);
  assert.equal(n.props.stroke, "#111111");
  n.props.x = 999;
  assert.equal(at(s, 89).props.x, 40);
});
test("sequential scenes carry position, geometry and colors smoothly", () => {
  const first = scene(100);
  const second = carry(scene(300, "#0000ff"), handoff(first), { mode: "carry", frames: 20 }, ctx.features);
  assert.equal(at(second, 0).props.x, 100);
  assert.equal(at(second, 10).props.x, 200);
  assert.equal(at(second, 20).props.x, 300);
  assert.equal(at(second, 0).props.stroke, "#ff0000");
  assert.notEqual(at(second, 10).props.stroke, "#ff0000");
  const third = carry(scene(500), handoff(second), { mode: "carry", frames: 20 }, ctx.features);
  assert.equal(at(third, 0).props.x, 300);
  assert.equal(at(third, 20).props.x, 500);
});
test("carry converts world position when an element changes parents", () => {
  const before = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "group", kind: "group", props: { x: 100, rotate: 30, scaleX: 2, scaleY: 2 } }, { id: "thing", kind: "path", parent: "group", props: { x: 40, points: [0,0,1,1] } }] }] }, ctx);
  const after = carry(scene(400), handoff(before), { mode: "carry", frames: 20 }, ctx.features);
  const a = at(before, 89).matrix;
  const b = at(after, 0).matrix;
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-8));
});
test("carry retains future motion and new subjects", () => {
  const next = scene(300);
  next.tracks.push({ target: "thing", prop: "x", keys: [{ at: 0, value: 300 }, { at: 40, value: 300 }, { at: 60, value: 500 }] });
  next.nodes.push({ id: "fresh", kind: "text", props: { text: "New" } });
  const s = carry(next, handoff(scene(100)), { mode: "carry", frames: 20 }, ctx.features);
  assert.equal(at(s, 60).props.x, 500);
  assert.ok(s.nodes.some((n) => n.id === "fresh"));
  assert.equal(at(next, 0).props.x, 300);
});
test("unused carry, explicit cuts and disabled continuity preserve original scenes", () => {
  const s = scene(300);
  assert.equal(carry(s, handoff(scene(100)), { mode: "cut" }, ctx.features), s);
  assert.equal(carry(s, handoff(scene(100)), { mode: "carry" }, { continuity: false }), s);
});
test("environment disables continuity without overriding per-build feature flags", () => {
  const was = process.env.SCENES_DISABLE;
  try {
    process.env.SCENES_DISABLE = "transforms,continuity";
    const s = scene(300);
    assert.equal(carry(s, handoff(scene(100))), s);
    assert.equal(at(carry(s, handoff(scene(100)), { mode: "carry" }, { continuity: true }), 0).props.x, 100);
  } finally { if (was === undefined) delete process.env.SCENES_DISABLE; else process.env.SCENES_DISABLE = was; }
});
test("carry syntax and opening retain a continuous entry", () => {
  assert.equal(parse("@0 carry move=20\ntext thing \"Next\"").doc.states[0]?.carry, true);
  assert.equal(opening("@0 carry\ntext thing \"Next\""), "@0 carry\ntext thing \"Next\"");
  assert.match(opening("@0\ntext thing \"Next\""), /@0 cut/);
});
test("language builds carry sequentially and rejects disabled carry", async () => {
  const first = await build('@0 cut\ntext thing "First"', { ctx });
  assert.deepEqual(first.problems, []);
  const next = await build('@0 carry move=20\ntext thing "Next"', { ctx, previous: first.handoff });
  assert.deepEqual(next.problems, []);
  assert.equal(next.transition?.mode, "carry");
  assert.ok(next.scene && next.handoff);
  const old = first.handoff!.elements.find((n) => n.id === "thing")!;
  assert.equal(at(next.scene!, 0).props.text, old.props.text);
  const off = await build('@0 carry\ntext thing "Next"', { ctx, features: { continuity: false } });
  assert.match(off.problems[0]!.message, /continuity feature/);
  const conflict = await build('@0 carry cut\ntext thing "Next"', { ctx });
  assert.match(conflict.problems[0]!.message, /carry or cut/);
});
test("language accepts transform aliases and rejects disabled transforms", async () => {
  const source = '@0 cut\ntext thing "First"\n@1 keep\ndo replace-in-place thing text="Next" frames=20';
  const on = await build(source, { ctx });
  assert.deepEqual(on.problems, []);
  const off = await build(source, { ctx, features: { transforms: false } });
  assert.ok(off.problems.some((p) => /transforms feature/.test(p.message)));
});
test("author guidance follows feature switches", () => {
  const on = languagePrompt({ ctx });
  assert.match(on, /@0 carry/);
  assert.match(on, /do lift-out/);
  const off = languagePrompt({ ctx, features: { transforms: false, continuity: false } });
  assert.doesNotMatch(off, /do lift-out|@0 carry|do liftOut/);
});
test("carry preserves inherited visibility when a child leaves a group", () => {
  const before = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "group", kind: "group", props: { opacity: 0.4 } }, { id: "thing", kind: "path", parent: "group", props: { points: [0,0,1,1], opacity: 0.5 } }] }] }, ctx);
  const after = carry(scene(400), handoff(before), { mode: "carry", frames: 20 }, ctx.features);
  assert.equal(at(after, 0).props.opacity, 0.2);
});
test("carry rejects incompatible frame sizes and invalid durations", () => {
  const before = handoff(scene(100));
  assert.throws(() => carry({ ...scene(300), width: 400 }, before, { mode: "carry" }, ctx.features), /same frame size/);
  assert.throws(() => carry(scene(300), before, { mode: "carry", frames: NaN }, ctx.features), /positive finite/);
});

const world = (nodes: { id: string; kind?: string; parent?: string; props?: Record<string, number | string> }[]): Scene => compile({ steps: [{ at: 0, enter: "none", add: nodes.map((n) => ({ id: n.id, kind: n.kind ?? "path", ...(n.parent ? { parent: n.parent } : {}), props: n.kind === "group" ? { ...n.props } : { points: [0, 0, 20, 20], stroke: "ink", ...n.props } })) }] }, ctx);
const el = (s: Scene, id: string, frame: number) => handoff(s, frame).elements.find((n) => n.id === id);
const continuous = (previous: Scene, next: Scene, extra: { direction?: "left" | "right" | "up" | "down"; frames?: number } = {}) => carry(next, handoff(previous), { mode: "continuous", frames: 20, ...extra }, ctx.features);

test("continuous carries matching ids like carry, with the departing and arriving travelling the canvas", () => {
  const before = world([{ id: "thing", props: { x: 100 } }, { id: "gone", props: { x: 200, y: 50 } }]);
  const after = continuous(before, world([{ id: "thing", props: { x: 300 } }, { id: "fresh", props: { x: 400 } }]));
  assert.equal(after.transition?.mode, "continuous");
  assert.equal(after.transition?.frames, 20);
  assert.equal(el(after, "thing", 0)!.props.x, 100);
  assert.equal(el(after, "thing", 20)!.props.x, 300);
  // The departing thing is a copy under one group that travels a full frame left and fades out.
  assert.equal(el(after, "__continuous_exit", 0)!.kind, "group");
  assert.equal(el(after, "__prev.gone", 0)!.matrix[4], 200);
  assert.equal(el(after, "__prev.gone", 0)!.opacity, 1);
  assert.equal(el(after, "__prev.gone", 20)!.matrix[4], 200 - 800);
  assert.equal(el(after, "__prev.gone", 20)!.opacity, 0);
  assert.equal(el(after, "__prev.gone", 10)!.matrix[4], 200 - 400);
  assert.equal(el(after, "__prev.gone", 20)!.matrix[5], 50);
  // The arriving thing slides on from the opposite edge to where the scene put it.
  assert.equal(el(after, "fresh", 0)!.matrix[4], 400 + 800);
  assert.equal(el(after, "fresh", 20)!.matrix[4], 400);
  assert.equal(el(after, "fresh", 89)!.matrix[4], 400);
  assert.ok(!after.nodes.some((n) => n.id === "__prev.thing"), "a matched id is not also copied out");
});

test("continuous travels the way it is told", () => {
  const before = world([{ id: "gone", props: { x: 200, y: 300 } }]);
  const next = () => world([{ id: "fresh", props: { x: 400, y: 100 } }]);
  const right = continuous(before, next(), { direction: "right" });
  assert.equal(el(right, "__prev.gone", 20)!.matrix[4], 200 + 800);
  assert.equal(el(right, "fresh", 0)!.matrix[4], 400 - 800);
  const up = continuous(before, next(), { direction: "up" });
  assert.equal(el(up, "__prev.gone", 20)!.matrix[5], 300 - 800);
  assert.equal(el(up, "fresh", 0)!.matrix[5], 100 + 800);
  assert.equal(el(up, "fresh", 0)!.matrix[4], 400);
  const down = continuous(before, next(), { direction: "down" });
  assert.equal(el(down, "__prev.gone", 20)!.matrix[5], 300 + 800);
  assert.equal(el(down, "fresh", 0)!.matrix[5], 100 - 800);
});

test("continuous copies a departing group whole, with its children under prefixed ids", () => {
  const before = world([{ id: "crate", kind: "group", props: { x: 150 } }, { id: "crate.lid", parent: "crate", props: { x: 10 } }, { id: "thing", props: { x: 50 } }]);
  const after = continuous(before, world([{ id: "thing", props: { x: 60 } }]));
  const lid = after.nodes.find((n) => n.id === "__prev.crate.lid")!;
  assert.equal(lid.parent, "__prev.crate");
  assert.equal(after.nodes.find((n) => n.id === "__prev.crate")!.parent, "__continuous_exit");
  assert.equal(el(after, "__prev.crate.lid", 0)!.matrix[4], 160);
  assert.equal(el(after, "__prev.crate.lid", 20)!.matrix[4], 160 - 800);
});

test("continuous leaves alone what is kept, fixed to the screen, faint, or the camera", () => {
  const before = world([
    { id: "crate", kind: "group", props: { x: 150 } },
    { id: "crate.lid", parent: "crate", props: { x: 10 } },
    { id: "label", props: { x: 20, screen: 1 } },
    { id: "ghost", props: { x: 30, opacity: 0.01 } },
    { id: "solo", props: { x: 40 } },
  ]);
  // The lid is in the new scene on its own, so its whole old group is not copied out a second time.
  const after = continuous(before, world([{ id: "crate.lid", props: { x: 5 } }]));
  const copied = after.nodes.filter((n) => n.id.startsWith("__prev.")).map((n) => n.id);
  assert.deepEqual(copied, ["__prev.solo"]);
  assert.equal(after.nodes.filter((n) => n.id === "__continuous_exit").length, 1);
});

test("continuous without anything departing adds no exit group, and without a previous scene only records the transition", () => {
  const before = world([{ id: "thing", props: { x: 100 } }]);
  const same = continuous(before, world([{ id: "thing", props: { x: 300 } }]));
  assert.ok(!same.nodes.some((n) => n.id === "__continuous_exit"));
  const first = scene(300);
  const alone = carry(first, undefined, { mode: "continuous", direction: "up" }, ctx.features);
  assert.deepEqual(alone.nodes, first.nodes);
  assert.equal(alone.transition?.mode, "continuous");
});

test("continuous respects the switch, cuts, and validates like carry", () => {
  const before = world([{ id: "gone", props: { x: 200 } }]);
  const next = world([{ id: "fresh", props: { x: 400 } }]);
  assert.equal(carry(next, handoff(before), { mode: "continuous" }, { continuity: false }), next);
  assert.equal(carry(next, handoff(before), { mode: "cut" }, ctx.features), next);
  assert.throws(() => carry({ ...next, width: 400 }, handoff(before), { mode: "continuous" }, ctx.features), /same frame size/);
  assert.throws(() => carry(next, handoff(before), { mode: "continuous", frames: 0 }, ctx.features), /positive finite/);
  // The other modes keep their own shape, so carry never grows an exit group.
  const carried = carry(next, handoff(before), { mode: "carry", frames: 20 }, ctx.features);
  assert.ok(!carried.nodes.some((n) => n.id.startsWith("__")));
});

test("opening keeps a joining scene's first state, and still cuts by default", () => {
  const source = "@0\ntext thing \"Next\"";
  assert.equal(opening(source, "continuous"), source);
  assert.equal(opening(source, "carry"), source);
  assert.match(opening(source, "cut"), /@0 cut/);
  assert.match(opening(source), /@0 cut/);
});

test("continuous adds the arrival to the new thing's own motion and keeps what it does later", () => {
  const before = world([{ id: "gone", props: { x: 200 } }]);
  const next = world([{ id: "fresh", props: { x: 400 } }]);
  next.tracks.push({ target: "fresh", prop: "x", keys: [{ at: 0, value: 400 }, { at: 40, value: 400 }, { at: 60, value: 500 }] });
  const after = continuous(before, next);
  assert.equal(el(after, "fresh", 0)!.matrix[4], 1200);
  assert.equal(el(after, "fresh", 20)!.matrix[4], 400);
  assert.equal(el(after, "fresh", 40)!.matrix[4], 400);
  assert.equal(el(after, "fresh", 60)!.matrix[4], 500);
  assert.equal(next.tracks.length, 1, "the scene given is not changed");
  assert.equal(el(next, "fresh", 0)!.matrix[4], 400);
});
