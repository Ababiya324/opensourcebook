import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, NodeSpec, Resolved, Scene, Value } from "../core/types.ts";
import { languagePrompt, motionDocs } from "../language/author.ts";
import { inkSchedule } from "./effects.ts";
import { anticipateMove, drawStroke, springSettle, strokeSpeed } from "./moves.ts";
import { orderRanks } from "./parts.ts";
import { TRANSFORMS, transformName } from "./transforms.ts";

const ctx: CompileContext = { fps: 30, width: 800, height: 800, frames: 120, features: { transforms: true }, theme: { colors: { ink: "#111111" }, fonts: { title: "sans-serif", body: "sans-serif" }, moveFrames: 10, ease: "linear" } };
const path = (id: string, parent?: string, x = 0): NodeSpec => ({ id, kind: "path", parent, props: { points: [-20,-20,20,-20,20,20,-20,20,-20,-20], closed: 1, x, stroke: "ink" } });
const nodes = (): NodeSpec[] => [{ id: "g", kind: "group", props: { x: 100 } }, path("g.a", "g", -40), path("g.b", "g", 40), path("old"), path("next", undefined, 300), { id: "word", kind: "text", props: { text: "Before", x: 90 } }];
const prop = (scene: Scene, id: string, frame: number, key: string): Value | undefined => {
  const all = (ns: Resolved[]): Resolved[] => ns.flatMap((n) => [n, ...all(n.children)]);
  return all(evaluate(scene, frame)).find((n) => n.id === id)?.props[key];
};
const play = (behavior: string, target: string, args: Record<string, Value> = {}, features = ctx.features) => compile({ steps: [{ at: 0, add: nodes(), enter: "none" }, { at: 10, play: [{ behavior, target, args: { frames: 20, ...args } }] }] }, { ...ctx, features });

test("all transform verbs and aliases resolve", () => {
  for (const name of ["split", "merge", "liftOut", "unfold", "growFrom", "replaceInPlace", "buildUp", "takeApart", "eraseAndRedraw"]) assert.ok(TRANSFORMS[name]);
  for (const name of ["lift-out", "lift_out", "grow-from", "replace-in-place", "build-up", "take-apart", "erase-and-redraw"]) assert.ok(TRANSFORMS[transformName(name)]);
});
test("liftOut lifts a nested part and retains its geometry", () => {
  const s = play("liftOut", "g.a", { rise: 80, scale: 2 });
  assert.equal(prop(s, "g.a", 30, "y"), -80);
  assert.equal(prop(s, "g.a", 30, "scaleX"), 2);
  assert.equal(prop(s, "g.a", 10, "x"), -40);
});
test("unfold expands children from their group's origin", () => {
  const s = play("unfold", "g", { gap: 0 });
  assert.equal(prop(s, "g.a", 10, "x"), 0);
  assert.equal(prop(s, "g.a", 30, "x"), -40);
  assert.equal(prop(s, "g.b", 30, "opacity"), 1);
});
test("growFrom grows at an anchor and reaches its own location", () => {
  const s = play("grow-from", "next", { from: "g.a" });
  assert.equal(prop(s, "next", 10, "x"), 60);
  assert.equal(prop(s, "next", 10, "scaleX"), 0.01);
  assert.equal(prop(s, "next", 30, "x"), 300);
  assert.equal(prop(s, "next", 30, "scaleX"), 1);
});
test("replaceInPlace changes text at its existing anchor", () => {
  const s = play("replace-in-place", "word", { text: "After" });
  assert.equal(prop(s, "word", 30, "text"), "After");
  assert.equal(prop(s, "word", 30, "x"), 90);
  assert.equal(prop(s, "word", 20, "opacity"), 0);
});
for (const apart of [false, true]) test(apart ? "takeApart separates children" : "buildUp assembles children in order", () => {
  const s = play(apart ? "takeApart" : "buildUp", "g", { gap: 4 });
  assert.equal(prop(s, "g.a", 30, "opacity"), apart ? 0 : 1);
  assert.equal(prop(s, "g.b", 34, "opacity"), apart ? 0 : 1);
  assert.equal(prop(s, "g.b", 0, "opacity"), apart ? 1 : 0);
});
test("eraseAndRedraw erases then reveals replacement geometry", () => {
  const s = play("erase-and-redraw", "old", { into: "next" });
  assert.equal(prop(s, "next", 0, "opacity"), 0);
  assert.equal(prop(s, "next", 30, "opacity"), 1);
  assert.equal(prop(s, "old", 30, "opacity"), 0);
});
test("group split divides children into two editable trees", () => {
  const s = play("split", "g", { spread: 50 });
  assert.equal(s.nodes.filter((n) => n.id.startsWith("g.part.") && n.kind === "group").length, 2);
  assert.equal(prop(s, "g.part.0", 30, "x"), 50);
  assert.equal(prop(s, "g.part.1", 30, "x"), 150);
  assert.equal(prop(s, "g", 30, "opacity"), 0);
});
test("group split into destinations and merge preserve group hierarchy", () => {
  const split = play("split", "g", { into: "next,old" });
  assert.equal(prop(split, "next", 30, "opacity"), 1);
  assert.equal(prop(split, "old", 30, "opacity"), 1);
  assert.equal(prop(split, "g", 30, "opacity"), 0);
});
test("group merge travels the root without flattening children", () => {
  const s = play("merge", "g", { into: "next" });
  assert.equal(prop(s, "g", 30, "x"), 300);
  assert.equal(prop(s, "g", 30, "opacity"), 0);
  assert.equal(s.nodes.find((n) => n.id === "g.a")?.parent, "g");
});
test("disabled transforms reject new moves while retaining legacy path split", () => {
  assert.throws(() => play("liftOut", "old", {}, { transforms: false }), /transforms feature/);
  const s = play("split", "old", { parts: 2 }, { transforms: false });
  assert.ok(s.nodes.some((n) => n.id === "old.part.0"));
});
test("environment disables transforms without explicit overrides", () => {
  const was = process.env.SCENES_DISABLE;
  try {
    process.env.SCENES_DISABLE = "transforms,continuity";
    assert.throws(() => play("buildUp", "g", {}, {}), /transforms feature/);
  } finally { if (was === undefined) delete process.env.SCENES_DISABLE; else process.env.SCENES_DISABLE = was; }
});
test("two groups merge into a group while every child stays editable", () => {
  const s = compile({ steps: [{ at: 0, enter: "none", add: [
    { id: "left", kind: "group", props: { x: 20 } }, path("left.part", "left"),
    { id: "right", kind: "group", props: { x: 400 } }, path("right.part", "right"),
    { id: "whole", kind: "group", props: { x: 200 } }, path("whole.part", "whole"),
  ] }, { at: 10, play: [{ behavior: "merge", target: "left", args: { into: "whole", frames: 20 } }, { behavior: "merge", target: "right", args: { into: "whole", frames: 20 } }] }] }, ctx);
  assert.equal(prop(s, "left", 30, "x"), 200);
  assert.equal(prop(s, "right", 30, "x"), 200);
  assert.equal(prop(s, "whole", 30, "opacity"), 1);
  assert.equal(s.nodes.find((n) => n.id === "left.part")?.parent, "left");
});

// --- weight: calibrated springs, wind-up and follow-through, hand-drawn strokes

const peak = (f: (t: number) => number) => Math.max(...Array.from({ length: 2001 }, (_, i) => f(i / 2000)));
const low = (f: (t: number) => number) => Math.min(...Array.from({ length: 2001 }, (_, i) => f(i / 2000)));
const keyAt = (s: Scene, id: string, prop: string) => s.tracks.filter((t) => t.target === id && t.prop === prop);
const series = (s: Scene, id: string, key: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => prop(s, id, from + i, key) as number);

test("springSettle starts and lands exactly, and its first overshoot is the bounce it was asked for", () => {
  for (const bounce of [0, 0.1, 0.2, 0.35, 0.6]) {
    assert.equal(springSettle(0, { bounce }), 0);
    assert.equal(springSettle(1, { bounce }), 1);
    const over = peak((t) => springSettle(t, { bounce })) - 1;
    assert.ok(Math.abs(over - bounce) < 0.01, `bounce ${bounce} overshoots by ${over}`);
    // At rest well before the end: the last tenth stays within a hair of the goal.
    for (let t = 0.92; t < 1; t += 0.01) assert.ok(Math.abs(springSettle(t, { bounce }) - 1) < 5e-3, `bounce ${bounce} at ${t}`);
  }
  // Critically damped never passes the goal and never goes back.
  let last = 0;
  for (let i = 1; i <= 200; i++) {
    const v = springSettle(i / 200, { bounce: 0 });
    assert.ok(v >= last - 1e-12 && v <= 1 + 1e-12);
    last = v;
  }
  // A move that is already going keeps going: an early frame is further along with speed than from rest.
  assert.ok(springSettle(0.05, { bounce: 0.2, velocity: 4 }) > springSettle(0.05, { bounce: 0.2 }));
  assert.equal(springSettle(0.37, { bounce: 0.2 }), springSettle(0.37, { bounce: 0.2 }), "the same time always gives the same answer");
});

test("anticipateMove winds up against the move, launches with no jump in speed, passes the mark and lands", () => {
  const feel = { back: 0.12, lead: 0.25, bounce: 0.15 };
  const f = (t: number) => anticipateMove(t, feel);
  assert.equal(f(0), 0);
  assert.equal(f(1), 1);
  assert.ok(Math.abs(low(f) + 0.12) < 1e-6, "winds up by exactly `back`");
  assert.ok(Math.abs(f(0.25) + 0.12) < 1e-9, "the wind-up ends at the turn");
  assert.ok(peak(f) > 1.1, "follows through past the mark");
  const h = 1e-5;
  const speed = (t: number) => (f(t + h) - f(t - h)) / (2 * h);
  assert.ok(Math.abs(speed(0.25 - 2 * h)) < 1e-2 && Math.abs(speed(0.25 + 2 * h)) < 1e-2, "still at the turn, from both sides");
  assert.equal(anticipateMove(0.5, { back: 0 }), springSettle(0.5, { bounce: 0.12 }), "with no wind-up it is the spring alone");
});

test("drawStroke is still at both ends, fastest where asked, and strokeSpeed reads it from 0 to 1", () => {
  for (const attack of [0.3, 0.5, 0.7]) {
    assert.equal(drawStroke(0, attack), 0);
    assert.equal(drawStroke(1, attack), 1);
    let best = 0;
    let at = 0;
    for (let i = 1; i < 1000; i++) {
      const v = strokeSpeed(i / 1000, attack);
      if (v > best) [best, at] = [v, i / 1000];
    }
    assert.ok(Math.abs(at - attack) < 0.02, `fastest at ${at}, asked for ${attack}`);
    assert.ok(Math.abs(best - 1) < 1e-3);
    assert.ok(strokeSpeed(0.005, attack) < 0.05 && strokeSpeed(0.995, attack) < 0.05);
  }
  for (let i = 1; i < 100; i++) assert.ok(drawStroke(i / 100) >= drawStroke((i - 1) / 100), "a stroke never goes back");
  assert.ok(Math.abs(drawStroke(0.3) + drawStroke(0.7) - 1) < 1e-12, "symmetric by default");
});

test("liftOut dips before it rises, passes its mark, tips and rights itself, and lands exactly", () => {
  const s = play("liftOut", "g.a", { rise: 80, scale: 2 });
  const ys = series(s, "g.a", "y", 10, 30);
  assert.ok(Math.max(...ys.slice(0, 6)) > 0, "dips first");
  assert.ok(Math.min(...ys) < -80, "rises past its mark");
  assert.equal(ys.at(-1), -80);
  assert.ok(series(s, "g.a", "scaleX", 10, 30).some((v) => v > 2), "grows past its size and settles");
  const turn = series(s, "g.a", "rotate", 10, 30);
  assert.ok(Math.max(...turn.map(Math.abs)) > 1, "tips as it goes");
  assert.equal(turn.at(-1), 0);
  assert.equal(prop(s, "g.a", 11, "layer"), 1);
  const shadow = play("liftOut", "g.a", { rise: 80, shadow: 12 });
  assert.equal(prop(shadow, "g.a", 30, "shadowY"), 12);
  assert.equal(keyAt(s, "g.a", "shadowY").length, 0, "no shadow unless asked");
});

test("unfold fans children out on arcs to alternate sides, staggered by any order, landing exactly", () => {
  const s = play("unfold", "g", { gap: 0, bend: 0.3 });
  const [a, b] = [prop(s, "g.a", 12, "y") as number, prop(s, "g.b", 12, "y") as number];
  assert.ok(Math.abs(a) > 1 && Math.abs(b) > 1 && Math.sign(a) === Math.sign(b), `bows off the straight line to the same side, as a fan: ${a} ${b}`);
  assert.equal(prop(s, "g.a", 30, "y"), 0);
  assert.equal(prop(s, "g.b", 30, "x"), 40);
  assert.ok(Math.max(...series(s, "g.b", "x", 10, 30)) > 40, "springs past its place");
  const reversed = play("unfold", "g", { gap: 5, order: "reverse" });
  assert.equal(prop(reversed, "g.a", 14, "opacity"), 0, "the first child waits its turn when the order is reversed");
  assert.ok((prop(reversed, "g.b", 14, "opacity") as number) > 0);
});

test("growFrom pops past its full size on its way out of the anchor", () => {
  const s = play("grow-from", "next", { from: "g.a" });
  assert.ok(Math.max(...series(s, "next", "scaleX", 10, 30)) > 1.1);
  const ys = series(s, "next", "y", 10, 30);
  assert.ok(Math.max(...ys.map(Math.abs)) > 5, "travels on an arc, not a straight slide");
  assert.equal(ys.at(-1), 0);
});

test("replaceInPlace lifts the old words away and settles the new ones in place", () => {
  const s = play("replace-in-place", "word", { text: "After", lift: 20 });
  assert.ok((prop(s, "word", 18, "y") as number) < -10, "old words rise away");
  assert.ok((prop(s, "word", 21, "y") as number) > 5, "new words come up from beneath");
  assert.equal(prop(s, "word", 30, "y"), 0);
  assert.equal(prop(s, "word", 30, "scaleX"), 1);
  const odd = play("replace-in-place", "word", { text: "After", frames: 15 });
  assert.equal(prop(odd, "word", 17.5, "opacity"), 0);
  assert.equal(prop(odd, "word", 25, "y"), 0);
});

test("buildUp lands each part with a settle and a squash; takeApart draws in before it flies apart", () => {
  const up = play("buildUp", "g", { gap: 4, spread: 60 });
  const ys = series(up, "g.a", "y", 10, 30);
  assert.equal(ys[0], 60);
  assert.ok(Math.min(...ys) < 0, "passes its place");
  assert.equal(ys.at(-1), 0);
  assert.ok(series(up, "g.a", "scaleY", 10, 30).some((v) => v < 0.99), "squashes as it lands");
  assert.equal(prop(up, "g.a", 30, "scaleY"), 1);
  assert.equal(prop(up, "g.a", 30, "x"), -40);
  const apart = play("takeApart", "g", { gap: 0, spread: 60 });
  const xs = series(apart, "g.a", "x", 10, 30);
  assert.ok(xs[3]! > -40, "draws in toward the other part first");
  assert.equal(xs.at(-1), -100, "then flies away from it");
  assert.equal(series(apart, "g.b", "x", 10, 30).at(-1), 100);
  assert.notEqual(prop(apart, "g.a", 25, "rotate"), 0, "tumbles as it goes");
});

test("group split presses the halves together before they part, then tips them back upright", () => {
  const s = play("split", "g", { spread: 50 });
  const left = series(s, "g.part.0", "x", 10, 30);
  assert.ok(left[3]! > 100, "presses toward the other half first");
  assert.ok(Math.min(...left) < 50, "passes its mark");
  assert.equal(left.at(-1), 50);
  assert.equal(prop(s, "g.part.0", 30, "rotate"), 0);
  assert.ok(Math.abs(prop(s, "g.part.1", 15, "rotate") as number) > 0.5);
});

test("eraseAndRedraw draws the replacement stroke by stroke", () => {
  const s = play("erase-and-redraw", "old", { into: "next" });
  const drawn = series(s, "next", "drawn", 20, 30);
  assert.equal(drawn[0], 0);
  assert.ok(drawn[5]! > 0 && drawn[5]! < 1);
  assert.equal(drawn.at(-1), 1);
});

test("merge into a group winds up, then arrives exactly without passing it", () => {
  const s = play("merge", "g", { into: "next" });
  const xs = series(s, "g", "x", 10, 30);
  assert.ok(xs[2]! < 100, "eases back before it goes");
  assert.ok(Math.max(...xs) <= 300 + 1e-9);
  assert.equal(xs.at(-1), 300);
});

// --- staggered entrances and shaped orders

test("orderRanks: cascade sweeps along an angle, radial spreads from a centre, wave ripples the front", () => {
  const grid: [number, number][] = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) grid.push([x * 100, y * 100]);
  const cascade = orderRanks(grid, "cascade", { angle: 45 });
  assert.equal(cascade[0], 0);
  assert.equal(cascade[8], 8);
  assert.equal(cascade[1], cascade[3], "the same diagonal goes together");
  const right = orderRanks(grid, "cascade", { angle: 0 });
  assert.deepEqual([right[0], right[3], right[6]], [0, 0, 0], "a sweep to the right takes a column at a time");
  const radial = orderRanks(grid, "radial");
  assert.equal(radial[4], 0, "the middle first");
  assert.equal(radial[0], 8);
  assert.equal(radial[1], radial[3]);
  const fromCorner = orderRanks(grid, "radial", { from: [0, 0] });
  assert.equal(fromCorner[0], 0);
  assert.equal(fromCorner[8], 8);
  const wave = orderRanks(grid, "wave", { angle: 0, cycles: 0.5, amplitude: 0.5 });
  assert.ok(wave[3]! > wave[0]! && wave[3]! > wave[6]!, "the middle row lags behind its column");
  assert.deepEqual(orderRanks(grid, "random", { seed: 4 }), orderRanks(grid, "random", { seed: 4 }));
  assert.throws(() => orderRanks(grid, "sideways"), /unknown stagger order sideways; the orders are/);
});

test("staggeredEnter brings parts in by their order, hidden until their turn, landing exactly", () => {
  const dots = [0, 1, 2, 3].map((i): NodeSpec => ({ id: `row.${i}`, kind: "path", props: { points: [-5, -5, 5, -5, 5, 5, -5, 5, -5, -5], closed: 1, x: i * 100, y: 50, stroke: "ink" } }));
  const s = compile({ steps: [{ at: 0, add: dots, enter: "none" }, { at: 10, play: [{ behavior: "staggeredEnter", target: "row.*", args: { order: "reverse", gap: 5, frames: 20, dy: 30, scale: 0.5, turn: 20 } }] }] }, ctx);
  assert.equal(prop(s, "row.0", 20, "opacity"), 0, "the last in this order is still waiting");
  assert.ok((prop(s, "row.3", 14, "opacity") as number) > 0);
  assert.equal(prop(s, "row.3", 10, "y"), 80);
  assert.ok(Math.min(...series(s, "row.3", "y", 10, 30)) < 50, "rises past its place");
  for (const id of ["row.0", "row.3"]) {
    assert.equal(prop(s, id, 60, "y"), 50);
    assert.equal(prop(s, id, 60, "rotate"), 0);
    assert.equal(prop(s, id, 60, "scaleX"), 1);
    assert.equal(prop(s, id, 60, "opacity"), 1);
  }
  assert.ok(Math.max(...series(s, "row.3", "scaleX", 10, 30)) > 1, "pops past its size");
  const radial = compile({ steps: [{ at: 0, add: dots, enter: "none" }, { at: 0, play: [{ behavior: "staggeredEnter", target: "row.*", args: { order: "radial", gap: 10 } }] }] }, ctx);
  assert.ok((prop(radial, "row.1", 5, "opacity") as number) > 0 && prop(radial, "row.0", 5, "opacity") === 0, "the middle comes first");
});

test("stagger passes a used behavior's own angle through unless the order is shaped by it", () => {
  const dots = [0, 1].map((i): NodeSpec => ({ id: `p.${i}`, kind: "path", props: { points: [0, 0, 40, 0, 40, 40, 0, 40, 0, 0], closed: 1, x: i * 100, stroke: "ink" } }));
  const run = (order: string) => compile({ steps: [{ at: 0, add: dots, enter: "none" }, { at: 0, play: [{ behavior: "stagger", target: "p.*", args: { use: "settle", order, gap: 4, angle: 90, x: 300, frames: 10 } }] }] }, ctx);
  assert.equal(prop(run("index"), "p.0", 40, "angle"), 90, "the used behavior gets angle");
  const shaped = run("cascade");
  assert.ok(!shaped.tracks.some((t) => t.prop === "angle"), "a cascade keeps its angle");
  assert.equal(prop(shaped, "p.1", 40, "x"), 300);
});

// --- settle, anticipate, inkDraw

test("settle reaches its values on time with the bounce asked for, keeping the speed it had", () => {
  const s = play("settle", "old", { x: 100, bounce: 0.3 });
  const xs = series(s, "old", "x", 10, 30);
  assert.equal(xs[0], 0);
  assert.equal(xs.at(-1), 100);
  assert.ok(Math.abs(Math.max(...xs) - 130) < 3, `overshoots by about the bounce: ${Math.max(...xs)}`);
  assert.throws(() => play("settle", "old", {}), /at least one value/);
});

test("anticipate winds up, launches, and can stretch along the way it travels", () => {
  const s = play("anticipate", "old", { x: 200, back: 0.1, squash: 0.2 });
  const xs = series(s, "old", "x", 10, 30);
  assert.ok(Math.min(...xs) < -15, "pulls back first");
  assert.equal(xs.at(-1), 200);
  const sx = series(s, "old", "scaleX", 10, 30);
  assert.ok(Math.min(...sx) < 0.95 && Math.max(...sx) > 1.1, "squashes in the wind-up, stretches with speed");
  assert.equal(sx.at(-1), 1);
  const area = series(s, "old", "scaleY", 10, 30).map((v, i) => v * sx[i]!);
  assert.ok(area.every((v) => Math.abs(v - 1) < 1e-9), "keeps its area");
});

test("inkSchedule shares time by length with a floor, lifts between strokes, and fills the time exactly", () => {
  const slots = inkSchedule([100, 400, 5], 60, 3, 4);
  assert.equal(slots.length, 3);
  assert.equal(slots[0]!.start, 0);
  const last = slots.at(-1)!;
  assert.equal(last.start + last.frames, 60);
  assert.equal(slots[1]!.start, slots[0]!.frames + 3);
  assert.ok(slots[1]!.frames > slots[0]!.frames && slots[1]!.frames < slots[0]!.frames * 4, "longer takes longer, not in proportion");
  assert.equal(slots[2]!.frames, 4, "never shorter than the floor");
  const tight = inkSchedule([1, 1, 1, 1], 8, 5, 3);
  assert.equal(tight.at(-1)!.start + tight.at(-1)!.frames, 8, "lifts shrink when the time is short");
  assert.ok(tight.every((s) => s.frames >= 1));
  assert.deepEqual(inkSchedule([], 10), []);
});

test("inkDraw draws a group's paths one after another, writes its words in turn, and a nib rides each stroke", () => {
  const nodes: NodeSpec[] = [
    { id: "sk", kind: "group", props: { x: 100, y: 100 } },
    { id: "sk.a", kind: "path", parent: "sk", props: { points: [0, 0, 200, 0], stroke: "ink", strokeWidth: 4 } },
    { id: "sk.b", kind: "path", parent: "sk", props: { points: [0, 100, 0, 300], stroke: "ink", strokeWidth: 4 } },
    { id: "sk.w", kind: "text", parent: "sk", props: { text: "note", x: 50, y: 50 } },
  ];
  const s = compile({ steps: [{ at: 0, add: nodes, enter: "none" }, { at: 10, play: [{ behavior: "inkDraw", target: "sk", args: { frames: 40, gap: 2, pen: 1 } }] }] }, ctx);
  const slots = inkSchedule([200, 200, "note".length * 60 * 0.55], 40, 2, 3);
  const [a0, b0] = [10 + slots[0]!.start, 10 + slots[1]!.start];
  assert.equal(prop(s, "sk.a", 5, "drawn"), 0);
  assert.equal(prop(s, "sk.b", b0 - 1, "drawn"), 0, "the second stroke waits for the first");
  assert.equal(prop(s, "sk.a", b0, "drawn"), 1);
  assert.equal(prop(s, "sk.w", 5, "text"), "");
  assert.equal(prop(s, "sk.w", 60, "text"), "note");
  // The nib sits on the head of the line as it is drawn.
  const mid = a0 + Math.round(slots[0]!.frames / 2);
  const shown = prop(s, "sk.a", mid, "drawn") as number;
  assert.ok(Math.abs((prop(s, "sk.pen", mid, "x") as number) - 200 * shown) < 1e-6);
  assert.ok(Math.abs(prop(s, "sk.pen", mid, "y") as number) < 1e-6);
  assert.equal(prop(s, "sk.pen", 0, "opacity"), 0);
  assert.equal(prop(s, "sk.pen", mid, "opacity"), 1);
  assert.ok((prop(s, "sk.pen", mid, "scaleX") as number) > 1.1, "fuller at speed");
  assert.equal(prop(s, "sk.pen", 80, "opacity"), 0, "gone when the drawing is done");
  // Lifted between strokes: travels from the end of one to the start of the next.
  const lift = a0 + slots[0]!.frames + 1;
  assert.ok((prop(s, "sk.pen", lift, "opacity") as number) < 1);
  assert.equal(s.nodes.find((n) => n.id === "sk.pen")?.parent, "sk");
});

test("the guide teaches the new motion with its settings", () => {
  const docs = motionDocs();
  for (const name of ["settle", "anticipate", "staggeredEnter", "inkDraw", "dimension", "explode", "reassemble"]) assert.match(docs[name] ?? "", /Settings:/, name);
  const off = languagePrompt({ ctx, features: { transforms: false } });
  assert.doesNotMatch(off, /do explode|do reassemble/);
  assert.match(off, /do inkDraw/);
});

test("burst surrounds a custom group in its parent space and trims away after the impact", () => {
  const burst = () => compile({ steps: [{ at: 0, add: nodes().filter((n) => n.kind !== "text"), enter: "none" }, { at: 10, play: [{ behavior: "burst", target: "g", args: { count: 8, seed: 3, frames: 20 } }] }] }, ctx);
  const s = burst();
  const group = s.nodes.find((n) => n.id === "g.burst")!;
  assert.ok(group, "no kit is needed to burst a hand-drawn group");
  assert.equal(group.parent, undefined);
  assert.equal(group.props.x, 100, "its centre includes the group's translation");
  const rays = s.nodes.filter((n) => n.parent === "g.burst");
  assert.ok(rays.length >= 3 && rays.length <= 8);
  assert.equal(prop(s, "g.burst", 9, "opacity"), 0);
  assert.equal(prop(s, "g.burst", 15, "opacity"), 1);
  for (const ray of rays) {
    assert.equal(prop(s, ray.id, 10, "trimEnd"), 0);
    assert.equal(prop(s, ray.id, 30, "trimStart"), 1);
    assert.equal(prop(s, ray.id, 30, "trimEnd"), 1);
  }
  assert.equal(prop(s, "g.burst", 31, "opacity"), 0);
  assert.deepEqual(burst().tracks, s.tracks, "seeking is deterministic");
});
