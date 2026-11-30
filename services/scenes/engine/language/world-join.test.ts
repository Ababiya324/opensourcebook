// A style world's way between scenes reaches the built scene as itself, and a camera line can turn the board.
import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext } from "../core/types.ts";
import { normalizeTransition } from "../motion/transitions.ts";
import { themeFrom } from "../render/theme.ts";
import type { StyleWorld, WorldTransition } from "../style/world.ts";
import { build } from "./build.ts";
import { CONTINUOUS_EXIT, handoff, worldJoin } from "./continuity.ts";

const world = (transition: WorldTransition, space: StyleWorld["space"] = "canvas"): StyleWorld => ({
  space, transition, transforms: [], pointing: { mode: "dim" }, camera: { feel: "glide" },
  pacing: { holdFrames: 20, maxConcurrent: 2 }, text: { maxWordsPerFrame: 12, titleRatio: 2 }, sound: {},
  rules: { lineWeight: { min: 2, max: 8, boldThinRatio: 2.5 }, fullness: { maxItems: 6, minEmptyShare: 0.3 }, pacingMinHoldFrames: 12, titleLabelRatio: 2.5, maxAccentShare: 0.2 },
});
const ctxOf = (transition?: WorldTransition, space?: StyleWorld["space"]): CompileContext => {
  const theme = themeFrom("ink");
  return { fps: 30, width: 800, height: 800, frames: 90, words: [{ start: 0 }, { start: 1 }], features: { continuity: true, autoCamera: false }, theme: transition ? { ...theme, design: { ...theme.design!, world: world(transition, space) } } : theme };
};
const pair = async (transition: WorldTransition, next = '@0 cut\ntext other "Next"', space?: StyleWorld["space"]) => {
  const ctx = ctxOf(transition, space);
  const first = await build('@0 cut\ntext thing "First"', { ctx });
  assert.deepEqual(first.problems, []);
  const second = await build(next, { ctx, previous: first.handoff });
  assert.deepEqual(second.problems, []);
  return second;
};

test("a world's drawn transitions come back whole on the scene and the result, and the timeline takes them", async () => {
  for (const mode of ["dip", "wipe", "whip-pan", "iris"] as const) {
    const direction = mode === "wipe" || mode === "whip-pan" ? "up" as const : undefined;
    const r = await pair({ mode, frames: 14, ...(direction ? { direction } : {}) });
    assert.deepEqual(r.transition, { mode, frames: 14, ...(direction ? { direction } : {}) }, mode);
    assert.deepEqual((r.scene as { transition?: unknown }).transition, r.transition, `${mode} rides on the scene`);
    assert.deepEqual(normalizeTransition(r.transition), r.transition);
  }
  // Without a scene before, there is nothing to join.
  const alone = await build('@0 cut\ntext thing "First"', { ctx: ctxOf({ mode: "dip" }) });
  assert.equal(alone.transition, undefined);
});

test("a continuous world travels the canvas its way instead of being carried, and a writer's carry still wins", async () => {
  // A world whose space is not one canvas: a canvas that joins continuously is one board instead (one-board.test.ts).
  const r = await pair({ mode: "continuous", frames: 20, direction: "up" }, '@0\ntext other "Next"', "stage");
  assert.equal(r.transition?.mode, "continuous");
  assert.equal(r.transition?.direction, "up");
  assert.ok(r.scene!.nodes.some((n) => n.id === CONTINUOUS_EXIT), "what the scene before had leaves as one group");
  assert.deepEqual(normalizeTransition(r.transition), r.transition, "the timeline reads a continuous direction");
  const own = await pair({ mode: "dip" }, '@0 carry move=12\ntext thing "Next"');
  assert.equal(own.transition?.mode, "carry");
});

test("a match-cut or morph world turns on a part both scenes show, and carries when they share none", () => {
  const ctx = ctxOf();
  const shape = (id: string, x: number) => ({ id, kind: "path" as const, props: { x, y: 400, points: [-40, -40, 40, -40, 40, 40, -40, 40], stroke: "ink" } });
  const before = compile({ steps: [{ at: 0, enter: "none", add: [shape("ring", 200)] }] }, ctx);
  const after = compile({ steps: [{ at: 0, enter: "none", add: [shape("dot", 100), shape("ring", 600)] }] }, ctx);
  assert.deepEqual(worldJoin({ mode: "match-cut" }, { previous: handoff(before), scene: after, carryFrames: 20 }), { drawn: { mode: "match-cut", anchor: "ring" } });
  assert.deepEqual(worldJoin({ mode: "morph", frames: 30 }, { previous: handoff(before), scene: after, carryFrames: 20 }), { drawn: { mode: "morph", frames: 30, anchor: "ring" } });
  const apart = compile({ steps: [{ at: 0, enter: "none", add: [shape("dot", 100)] }] }, ctx);
  assert.deepEqual(worldJoin({ mode: "match-cut" }, { previous: handoff(before), scene: apart, carryFrames: 20 }), { seamless: { mode: "carry", frames: 20 } });
  assert.equal(worldJoin({ mode: "cut" }, { previous: handoff(before), scene: apart, carryFrames: 20 }), undefined);
});

test("a camera line turns the board with yaw and orbit, and the next plain state sets it flat again", async () => {
  const ctx = ctxOf();
  const r = await build('@0 cut\nbox card "Card"\ncamera card yaw=20 orbit=30\n@1\nbox card "Card"', { ctx });
  assert.deepEqual(r.problems, []);
  const cam = (f: number) => evaluate(r.scene!, f).find((n) => n.id === "camera")!.props;
  assert.equal(cam(20).yaw, 20);
  assert.equal(cam(20).orbit, 30);
  assert.equal(cam(89).yaw, 0);
  const flat = await build('@0 cut\nbox card "Card"\ncamera card zoom=1.1', { ctx });
  assert.ok(!flat.doc!.steps.some((s) => s.set?.camera && "yaw" in (s.set.camera as object)), "a camera that never turns writes no angles");
  const wrong = await build('@0 cut\nbox card "Card"\ncamera card yaw=90', { ctx });
  assert.match(wrong.problems[0]!.message, /camera yaw .* -60 to 60/);
});

test("parallax holds a backdrop at depth, so it shrinks toward the look point and slides as the camera turns", async () => {
  const ctx = ctxOf();
  const r = await build('@0 cut\nbox back "Back" at=0.3,0.5\nbox card "Card"\ndo parallax back depth=0.5\ncamera card yaw=25', { ctx });
  assert.deepEqual(r.problems, []);
  const back = evaluate(r.scene!, 60).flatMap(function all(n): typeof n[] { return [n, ...n.children.flatMap(all)]; }).find((n) => n.id === "back")!;
  assert.ok(Number(back.props.scaleX) < 1, `scale ${back.props.scaleX}`);
  assert.throws(() => compile({ steps: [{ at: 0, enter: "none", add: [{ id: "b", kind: "group", props: {} }], play: [{ target: "b", behavior: "parallax", args: { depth: 9 } }] }] }, ctx), /parallax depth/);
});
