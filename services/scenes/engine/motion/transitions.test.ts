import assert from "node:assert/strict";
import { test } from "node:test";
import type { Scene } from "../core/types.ts";
import { apply, type Mat } from "./matrix.ts";
import {
  anchorShape,
  coverRadius,
  coversFrame,
  dipCover,
  drawnTransition,
  iris,
  irisCenters,
  isSeamless,
  matchCut,
  measureTransition,
  MORPH_POINTS,
  morph,
  morphCover,
  normalizeTransition,
  planBoundaries,
  planMorph,
  progressAt,
  sideFrames,
  similarityBetween,
  similarityPower,
  transformRect,
  transitionHalf,
  TRANSITION_MODES,
  whipPan,
  whipProgress,
  whipVelocity,
  wipe,
  type AnchorPose,
  type ClipTransition,
  type Rect,
} from "./transitions.ts";

const W = 1080;
const H = 1920;
const near = (a: number, b: number, eps = 1e-6, what = "") => assert.ok(Math.abs(a - b) <= eps, `${what} ${a} is not ${b} (±${eps})`);
const center = (r: Rect): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];
// Whether a point is inside a polygon (flat x, y pairs), by crossings.
const inside = (poly: number[], x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = poly.length / 2 - 1; i < poly.length / 2; j = i++) {
    const [xi, yi, xj, yj] = [poly[i * 2]!, poly[i * 2 + 1]!, poly[j * 2]!, poly[j * 2 + 1]!];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const area = (poly: number[]) => {
  let s = 0;
  for (let i = 0; i < poly.length / 2; i++) {
    const j = (i + 1) % (poly.length / 2);
    s += poly[i * 2]! * poly[j * 2 + 1]! - poly[j * 2]! * poly[i * 2 + 1]!;
  }
  return Math.abs(s / 2);
};
const scene = (nodes: Scene["nodes"], frames = 60, tracks: Scene["tracks"] = []): Scene => ({ fps: 30, width: W, height: H, frames, background: "#ffffff", nodes, tracks, events: [] });
const square = (size: number) => [-size / 2, -size / 2, size / 2, -size / 2, size / 2, size / 2, -size / 2, size / 2];

// ── The vocabulary ──

test("every mode reads, and the legacy { mode, frames } shape stays exactly as it was", () => {
  for (const mode of TRANSITION_MODES) {
    const extra = mode === "match-cut" || mode === "morph" ? { anchor: "a" } : {};
    assert.deepEqual(normalizeTransition({ mode, ...extra }), { mode, ...extra });
  }
  assert.deepEqual(normalizeTransition({ mode: "carry", frames: 18 }), { mode: "carry", frames: 18 });
  assert.deepEqual(normalizeTransition({ mode: "cut" }), { mode: "cut" });
  // A carry's blend may run longer than any drawn change, as long as its scene.
  assert.deepEqual(normalizeTransition({ mode: "carry", frames: 400 }), { mode: "carry", frames: 400 });
  assert.throws(() => normalizeTransition({ mode: "dip", frames: 400 }), /at most 240/);
  assert.equal(normalizeTransition(undefined), undefined);
  const legacy: { mode: "cut" | "carry"; frames?: number } = { mode: "carry", frames: 12 };
  const widened: ClipTransition = legacy; // the old type is one of the new
  assert.equal(widened.mode, "carry");
});

test("a transition with a field its mode does not read, or a bad value, is refused with what is wrong", () => {
  assert.throws(() => normalizeTransition({ mode: "dip", direction: "left" }), /dip takes no direction \(direction is for continuous, wipe, whip-pan\)/);
  assert.throws(() => normalizeTransition({ mode: "spin" }), /mode must be one of/);
  assert.throws(() => normalizeTransition({ mode: "wipe", direction: "sideways" }), /direction must be one of/);
  assert.throws(() => normalizeTransition({ mode: "dip", frames: 0 }), /frames must be a number above 0/);
  assert.throws(() => normalizeTransition({ mode: "iris", focus: [1] }), /focus must be \[x, y\]/);
  assert.throws(() => normalizeTransition({ mode: "wipe", feather: -2 }), /feather/);
  assert.throws(() => normalizeTransition({ mode: "match-cut" }), /needs an anchor/);
  assert.throws(() => normalizeTransition({ mode: "morph", outlines: { from: { points: [1, 2] }, to: { points: [0, 0, 1, 1] } } }), /at least two x, y pairs/);
  assert.deepEqual(normalizeTransition({ mode: "match-cut", anchor: ["dot", "sun"] }), { mode: "match-cut", anchor: ["dot", "sun"] });
});

test("cut, carry and continuous draw nothing between scenes; a clip with none takes its style's dip or wipe", () => {
  for (const mode of ["cut", "carry", "continuous"] as const) {
    assert.ok(isSeamless({ mode }));
    assert.equal(drawnTransition({ mode }, { cut: "dip", cutFrames: 12 }), undefined, mode);
  }
  assert.equal(drawnTransition(undefined, { cut: "cut", cutFrames: 6 }), undefined);
  assert.equal(drawnTransition(undefined), undefined);
  assert.deepEqual(drawnTransition(undefined, { cut: "dip", cutFrames: 12 }), { mode: "dip", frames: 12 });
  assert.deepEqual(drawnTransition(undefined, { cut: "wipe", cutFrames: 10 }), { mode: "wipe", direction: "right", color: "paper", frames: 10 });
  assert.deepEqual(drawnTransition({ mode: "iris" }, { cut: "cut", cutFrames: 6 }), { mode: "iris" });
});

test("a change sits across its cut, never more than a third of either scene, and leaves only from a drawn scene", () => {
  // The style's 12 frames: 6 either side, as the timeline always drew them.
  assert.equal(transitionHalf({ mode: "dip", frames: 12 }, { fps: 30, before: 300, after: 300 }), 6);
  assert.equal(transitionHalf({ mode: "dip", frames: 12 }, { fps: 30, before: 12, after: 300 }), 4);
  assert.equal(transitionHalf({ mode: "morph" }, { fps: 30, before: 300, after: 300 }), 12);
  assert.equal(transitionHalf({ mode: "dip", frames: 1 }, { fps: 30, before: 2, after: 2 }), 1);
  const clips = [
    { from: 0, frames: 90, scene: true },
    { from: 90, frames: 90, scene: true, transition: { mode: "carry" as const } },
    { from: 180, frames: 90, scene: true, transition: { mode: "whip-pan" as const, frames: 10 } },
    { from: 270, frames: 60, scene: true },
    { from: 330, frames: 60, scene: false },
    { from: 390, frames: 60, scene: false },
  ];
  const plan = planBoundaries(clips, { fps: 30, style: { cut: "dip", cutFrames: 12 } });
  assert.deepEqual(plan.map((b) => [b.index, b.start, b.frames, b.transition.mode]), [[2, 175, 10, "whip-pan"], [3, 264, 12, "dip"], [4, 324, 12, "dip"]]);
  assert.throws(() => planBoundaries([{ from: 0, frames: 60, scene: true }, { from: 60, frames: 60, transition: { mode: "match-cut", anchor: "a" } }], { fps: 30 }), /measured/);
});

test("both scenes show exactly their own frames during a change: the one before holds its last, the one after its first", () => {
  assert.deepEqual(sideFrames(0, 12, 90), { outgoing: 84, incoming: 0 });
  assert.deepEqual(sideFrames(5, 12, 90), { outgoing: 89, incoming: 0 });
  assert.deepEqual(sideFrames(6, 12, 90), { outgoing: 89, incoming: 0 });
  assert.deepEqual(sideFrames(11, 12, 90), { outgoing: 89, incoming: 5 });
  near(progressAt(6, 12), 0.5);
});

// ── Dip ──

test("a dip is clear at both ends, covers on the cut, and is smooth and symmetric", () => {
  near(dipCover(0), 0);
  near(dipCover(1), 0);
  near(dipCover(0.5), 1);
  for (const t of [0.1, 0.2, 0.3, 0.4]) near(dipCover(t), dipCover(1 - t));
  for (let i = 1; i <= 50; i++) assert.ok(dipCover(i / 100) >= dipCover((i - 1) / 100));
  // It leaves zero and arrives at one with no jolt.
  assert.ok(dipCover(0.01) < 1e-3 && 1 - dipCover(0.49) < 1e-3);
});

// ── Wipe ──

test("the style's wipe through the page is exactly the timeline's old one, frame for frame", () => {
  const ease = (x: number) => x * x * (3 - 2 * x);
  for (let f = 0; f < 12; f++) {
    const t = f / 12;
    const [from, to] = t < 0.5 ? [0, ease(t * 2)] : [ease((t - 0.5) * 2), 1];
    const old = `inset(0 ${(1 - to) * 100}% 0 ${from * 100}%)`;
    const now = wipe(t, { width: W, height: H, direction: "right", through: true }).clipPath;
    const nums = (s: string) => [...s.matchAll(/-?\d+(\.\d+)?(e-?\d+)?/g)].map((m) => Number(m[0]));
    nums(old).forEach((v, i) => near(nums(now)[i]!, v, 1e-3, `frame ${f}`));
  }
});

test("a wipe through a color covers the whole frame on the cut and nothing at either end, in every direction", () => {
  for (const direction of ["left", "right", "up", "down", "diag"] as const) {
    const at = (t: number) => wipe(t, { width: W, height: H, direction, through: true });
    assert.equal(at(0).polygon.length, 0, `${direction} starts clear`);
    near(area(at(0.5).polygon), W * H, 1e-3, `${direction} covers`);
    assert.equal(at(1).polygon.length, 0, `${direction} ends clear`);
  }
});

test("a wipe without a color uncovers the next scene from the side it travels from", () => {
  const cases = { right: [[10, H / 2], [W - 10, H / 2]], left: [[W - 10, H / 2], [10, H / 2]], down: [[W / 2, 10], [W / 2, H - 10]], up: [[W / 2, H - 10], [W / 2, 10]], diag: [[10, 10], [W - 10, H - 10]] } as const;
  for (const [direction, [first, last]] of Object.entries(cases)) {
    const at = (t: number) => wipe(t, { width: W, height: H, direction: direction as keyof typeof cases, through: false });
    assert.equal(at(0).polygon.length, 0);
    const mid = at(0.5).polygon;
    assert.ok(inside(mid, first[0], first[1]), `${direction}: the near side is uncovered by the middle`);
    assert.ok(!inside(mid, last[0], last[1]), `${direction}: the far side is not yet`);
    near(area(at(0.5).polygon), W * H / 2, W * H * 1e-6, `${direction} half`);
    near(area(at(1).polygon), W * H, 1e-3, `${direction} whole`);
  }
});

test("a feathered wipe softens its edge with a mask and still starts and ends as one whole scene", () => {
  const start = wipe(0, { width: W, height: H, direction: "right", feather: 80, through: false });
  const end = wipe(1, { width: W, height: H, direction: "right", feather: 80, through: false });
  assert.match(start.mask!, /^linear-gradient\(90deg, #000 0px, #000 -80px, transparent 0px\)$/);
  assert.match(end.mask!, /#000 1080px, transparent 1160px\)$/);
  const diag = wipe(0.5, { width: W, height: H, direction: "diag", feather: 40, through: true });
  assert.match(diag.mask!, /^linear-gradient\(135deg, /);
  assert.match(diag.clipPath, /^polygon\(/);
});

// ── Whip-pan ──

test("a whip-pan starts and ends at rest and sharp, peaks before the cut, and keeps its speed continuous", () => {
  near(whipProgress(0), 0);
  near(whipProgress(1), 1);
  near(whipVelocity(0), 0);
  near(whipVelocity(1), 0);
  const peakAt = Array.from({ length: 1001 }, (_, i) => i / 1000).reduce((a, b) => (whipVelocity(b) > whipVelocity(a) ? b : a));
  assert.ok(peakAt > 0.35 && peakAt < 0.5, `peaks at ${peakAt}`);
  near(whipVelocity(0.42 - 1e-7), whipVelocity(0.42 + 1e-7), 1e-4, "speed through the peak");
  for (let i = 1; i <= 100; i++) assert.ok(whipProgress(i / 100) >= whipProgress((i - 1) / 100));
  const ends = [whipPan(0, { width: W, height: H, frames: 12 }), whipPan(1, { width: W, height: H, frames: 12 })];
  assert.deepEqual(ends[0]!.outgoing, [0, 0]);
  assert.deepEqual(ends[1]!.incoming.map((v) => Math.abs(v)), [0, 0]);
  for (const e of ends) assert.deepEqual([e.blur, e.stretch], [[0, 0], [1, 1]]);
});

test("a whip-pan travels the way it is told, blurs and stretches only along that way, and no gap opens between scenes", () => {
  for (const [direction, sign] of [["left", [-1, 0]], ["right", [1, 0]], ["up", [0, -1]], ["down", [0, 1]], ["diag", [1, 1]]] as const) {
    const f = whipPan(0.42, { width: W, height: H, frames: 12, direction });
    assert.ok(f.outgoing[0] * sign[0] >= 0 && f.outgoing[1] * sign[1] >= 0, `${direction} moves its way`);
    // The scene after is one whole frame behind the scene before, always.
    near(f.outgoing[0] - f.incoming[0], f.span[0]);
    near(f.outgoing[1] - f.incoming[1], f.span[1]);
    if (sign[1] === 0) assert.deepEqual([f.blur[1], f.stretch[1]], [0, 1]);
    if (sign[0] === 0) assert.deepEqual([f.blur[0], f.stretch[0]], [0, 1]);
    assert.ok(f.blur[0] + f.blur[1] > 20, `${direction} smears at speed`);
    assert.ok(Math.max(...f.blur) <= 0.06 * H + 1e-9);
    assert.ok(f.stretch[0] >= 1 && f.stretch[1] >= 1);
  }
});

// ── Iris ──

test("an iris through a color closes on the scene before to nothing on the cut and opens on the scene after to the whole frame", () => {
  const o = { width: W, height: H, from: [200, 300] as [number, number], to: [W / 2, H / 2] as [number, number], through: true };
  const start = iris(0, o);
  assert.equal(start.showing, "outgoing");
  near(start.radius, coverRadius(o.from, W, H));
  near(start.radius, Math.hypot(W - 200, H - 300), 1e-9, "the farthest corner");
  assert.deepEqual(start.center, o.from);
  near(iris(0.5, o).radius, 0);
  assert.equal(iris(0.5, o).showing, "incoming");
  const end = iris(1, o);
  near(end.radius, Math.hypot(W / 2, H / 2));
  assert.deepEqual(end.center, o.to);
  for (let i = 1; i < 50; i++) assert.ok(iris(i / 100, o).radius <= iris((i - 1) / 100, o).radius);
  assert.match(iris(0.25, o).mask!, /^radial-gradient\(circle at 200px 300px, transparent /);
});

test("an iris without a color opens the scene after from its focus, covering every corner by the end", () => {
  const o = { width: W, height: H, from: [W / 2, H / 2] as [number, number], to: [100, 1700] as [number, number], through: false, feather: 30 };
  near(iris(0, o).radius, 0);
  const end = iris(1, o);
  // Every corner is inside the solid part of the soft edge.
  for (const c of [[0, 0], [W, 0], [0, H], [W, H]]) assert.ok(Math.hypot(c[0]! - 100, c[1]! - 1700) <= end.radius - 15 + 1e-9);
  assert.match(end.clipPath, /^circle\(/);
  assert.ok(end.mask);
  assert.deepEqual(irisCenters({ anchors: { from: { box: { x: 0, y: 0, w: 100, h: 100 } }, to: { box: { x: 500, y: 500, w: 20, h: 40 } } } }, W, H), { from: [50, 50], to: [510, 520] });
  assert.deepEqual(irisCenters({ focus: [3, 4] }, W, H), { from: [3, 4], to: [3, 4] });
  assert.deepEqual(irisCenters({}, W, H), { from: [W / 2, H / 2], to: [W / 2, H / 2] });
});

// ── Match-cut ──

const poses = (from: Rect, to: Rect, rotate: [number, number] = [0, 0]): { from: AnchorPose; to: AnchorPose } => ({ from: { box: from, rotate: rotate[0] }, to: { box: to, rotate: rotate[1] } });
const boxAt = (m: Mat, r: Rect) => transformRect(m, r);

test("the similarity between two parts lands one's box on the other's, and its powers compose", () => {
  const a = poses({ x: 100, y: 200, w: 100, h: 100 }, { x: 600, y: 900, w: 300, h: 300 }, [0, 30]);
  const S = similarityBetween(a.from, a.to);
  const whole = similarityPower(S, 1);
  const [cx, cy] = apply(whole, center(a.from.box));
  near(cx, 750);
  near(cy, 1050);
  near(Math.hypot(whole[0], whole[1]), 3);
  near((Math.atan2(whole[1], whole[0]) * 180) / Math.PI, 30);
  const half = similarityPower(S, 0.5);
  const twice = [half[0] * half[0] + half[2] * half[1], half[1] * half[0] + half[3] * half[1]];
  near(twice[0]!, whole[0]);
  near(twice[1]!, whole[1]);
  const p = apply(half, apply(half, [10, 20]));
  const q = apply(whole, [10, 20]);
  near(p[0], q[0]);
  near(p[1], q[1]);
  assert.deepEqual(similarityPower(S, 0).map((v) => +v.toFixed(9)), [1, 0, -0, 1, 0, 0].map((v) => +v.toFixed(9)));
  const back = apply(similarityPower(S, -1), [750, 1050]);
  near(back[0], 150);
  near(back[1], 250);
});

test("a match-cut stands both scenes' parts in the same place, at the same size, on the cut", () => {
  for (const [label, a] of [
    ["bigger after", poses({ x: 100, y: 300, w: 120, h: 80 }, { x: 300, y: 700, w: 480, h: 320 })],
    ["smaller after", poses({ x: 200, y: 500, w: 600, h: 600 }, { x: 700, y: 1400, w: 150, h: 150 })],
    ["the same size, moved", poses({ x: 100, y: 100, w: 200, h: 200 }, { x: 700, y: 1500, w: 200, h: 200 })],
    ["turned", poses({ x: 400, y: 800, w: 200, h: 200 }, { x: 420, y: 760, w: 260, h: 260 }, [10, -35])],
  ] as const) {
    const cut = matchCut(0.5, { width: W, height: H, anchors: a });
    const before = boxAt(cut.outgoing, a.from.box);
    const after = boxAt(cut.incoming, a.to.box);
    near(center(before)[0], center(after)[0], 1e-6, `${label} x`);
    near(center(before)[1], center(after)[1], 1e-6, `${label} y`);
    near(Math.hypot(cut.outgoing[0], cut.outgoing[1]) * Math.sqrt(a.from.box.w * a.from.box.h), Math.hypot(cut.incoming[0], cut.incoming[1]) * Math.sqrt(a.to.box.w * a.to.box.h), 1e-6, `${label} size`);
    near(Math.atan2(cut.outgoing[1], cut.outgoing[0]) + ((a.from.rotate ?? 0) * Math.PI) / 180, Math.atan2(cut.incoming[1], cut.incoming[0]) + ((a.to.rotate ?? 0) * Math.PI) / 180, 1e-6, `${label} turn`);
    // Each scene is itself, unmoved, at its own end.
    const ident = (m: Mat) => m.forEach((v, i) => near(v, [1, 0, 0, 1, 0, 0][i]!, 1e-9, label));
    ident(matchCut(0, { width: W, height: H, anchors: a }).outgoing);
    ident(matchCut(1, { width: W, height: H, anchors: a }).incoming);
    // Neither scene ever shows its edges.
    for (let i = 0; i <= 40; i++) {
      const f = matchCut(i / 40, { width: W, height: H, anchors: a });
      const m = f.showing === "outgoing" ? f.outgoing : f.incoming;
      assert.ok(coversFrame(m, W, H), `${label}: an edge shows at ${i / 40}`);
    }
  }
});

test("a match-cut pushes in on the scene before when the part is much bigger after, and pulls out of the scene after when it was much bigger before", () => {
  // The middle of the frame stays still, so the moves need no zoom of their own.
  const small = { x: 490, y: 910, w: 100, h: 100 };
  const big = { x: 340, y: 760, w: 400, h: 400 };
  const grow = (t: number) => matchCut(t, { width: W, height: H, anchors: poses(small, big) });
  assert.equal(grow(0.25).split, 1);
  const sizes = [0, 0.1, 0.2, 0.3, 0.4, 0.49].map((t) => Math.hypot(grow(t).outgoing[0], grow(t).outgoing[1]));
  for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i]! > sizes[i - 1]!, "the scene before zooms in, faster and faster");
  assert.ok(sizes[5]! - sizes[4]! > sizes[2]! - sizes[1]!);
  for (const t of [0.5, 0.75, 1]) grow(t).incoming.forEach((v, i) => near(v, [1, 0, 0, 1, 0, 0][i]!, 1e-9, "the scene after stands still"));
  const shrink = (t: number) => matchCut(t, { width: W, height: H, anchors: poses(big, small) });
  assert.equal(shrink(0.75).split, 0);
  for (const t of [0, 0.25, 0.49]) shrink(t).outgoing.forEach((v, i) => near(v, [1, 0, 0, 1, 0, 0][i]!, 1e-9, "the scene before stands still"));
  near(Math.hypot(shrink(0.5).incoming[0], shrink(0.5).incoming[1]), 4, 1e-9, "the scene after starts four times as close");
  const after = [0.5, 0.6, 0.7, 0.8, 0.9, 1].map((t) => Math.hypot(shrink(t).incoming[0], shrink(t).incoming[1]));
  for (let i = 1; i < after.length; i++) assert.ok(after[i]! < after[i - 1]!, "and pulls back, slower and slower");
  near(after[5]!, 1);
  assert.equal(grow(0.25).zoom, 1);
});

test("a match-cut on a part that travels is followed by both scenes, as fast either side of the cut", () => {
  const a = poses({ x: 300, y: 800, w: 200, h: 200 }, { x: 420, y: 860, w: 200, h: 200 });
  const at = (t: number) => {
    const f = matchCut(t, { width: W, height: H, anchors: a });
    return f.showing === "outgoing" ? apply(f.outgoing, center(a.from.box)) : apply(f.incoming, center(a.to.box));
  };
  assert.equal(matchCut(0.2, { width: W, height: H, anchors: a }).split, 0.5);
  const e = 1e-4;
  const [b1, b2, a1, a2] = [at(0.5 - 2 * e), at(0.5 - e), at(0.5 + e), at(0.5 + 2 * e)];
  const before = [(b2[0] - b1[0]) / e, (b2[1] - b1[1]) / e];
  const after = [(a2[0] - a1[0]) / e, (a2[1] - a1[1]) / e];
  assert.ok(Math.hypot(before[0]!, before[1]!) > 10, "the part is moving on the cut");
  near(before[0]!, after[0]!, Math.abs(before[0]!) * 0.01 + 1e-3, "across");
  near(before[1]!, after[1]!, Math.abs(before[1]!) * 0.01 + 1e-3, "down");
});

// ── Morph ──

test("a morph's outlines are paired and resampled to one count, and its frames run from one outline to the other", () => {
  const circle = Array.from({ length: 40 }, (_, i) => [500 + 100 * Math.cos((i / 40) * 2 * Math.PI), 900 + 100 * Math.sin((i / 40) * 2 * Math.PI)]).flat();
  const box = [300, 300, 500, 300, 500, 500, 300, 500, 300, 300];
  const outlines = { from: { points: box, closed: true, stroke: "#000000", fill: "#ff0000", width: 4, id: "a" }, to: { points: circle, closed: true, stroke: "#000000", fill: "#0000ff", width: 8, id: "b" } };
  const plan = planMorph(outlines);
  assert.equal(plan.from.length, MORPH_POINTS * 2);
  assert.equal(plan.to.length, MORPH_POINTS * 2);
  assert.ok(plan.closed);
  // Every point of each plan lies on its own outline: the corners of the box are kept.
  for (let i = 0; i < MORPH_POINTS; i++) {
    const [x, y] = [plan.from[i * 2]!, plan.from[i * 2 + 1]!];
    assert.ok(Math.min(Math.abs(x - 300), Math.abs(x - 500), Math.abs(y - 300), Math.abs(y - 500)) < 1e-6, `point ${i} on the box`);
    near(Math.hypot(plan.to[i * 2]! - 500, plan.to[i * 2 + 1]! - 900), 100, 2, `point ${i} on the circle`);
  }
  const start = morph(0, plan, outlines);
  const end = morph(1, plan, outlines);
  assert.deepEqual(start.points, plan.from);
  assert.deepEqual(end.points, plan.to);
  assert.deepEqual([start.cover, end.cover, start.id, end.id, start.fill, end.fill], [0, 0, "a", "b", "#ff0000", "#0000ff"]);
  // The page covers before the outline moves, and the outline has arrived before the page lifts.
  for (const t of [0, 0.1, 0.2, 0.25]) assert.deepEqual(morph(t, plan, outlines).points, plan.from);
  for (const t of [0.75, 0.9, 1]) assert.deepEqual(morph(t, plan, outlines).points, plan.to);
  near(morphCover(0.25), 1);
  near(morphCover(0.5), 1);
  const mid = morph(0.5, plan, outlines);
  near(mid.progress, 0.5);
  near(mid.width, 6);
  assert.notEqual(mid.fill, "#ff0000");
  mid.points.forEach((v, i) => near(v, (plan.from[i]! + plan.to[i]!) / 2, 1e-9));
});

test("an open line morphs into an open line", () => {
  const plan = planMorph({ from: { points: [0, 0, 100, 0, 200, 0] }, to: { points: [0, 100, 0, 300] } }, 10);
  assert.equal(plan.closed, false);
  assert.equal(plan.from.length, 20);
  near(plan.from[0]!, 0);
  near(plan.from.at(-2)!, 200);
});

// ── Measuring the parts in the scenes ──

test("a part is measured through its groups, turns and scales, on the frame either side of the cut", () => {
  const before = scene(
    [
      { id: "g", kind: "group", props: { x: 200, y: 300, scaleX: 2, scaleY: 2 } },
      { id: "g.dot", kind: "path", parent: "g", props: { points: square(50), closed: 1, stroke: "ink", strokeWidth: 3 } },
      { id: "label", kind: "text", props: { text: "abcd", size: 50, x: 500, y: 500 } },
      { id: "pic", kind: "image", props: { src: "x.png", w: 300, h: 200, x: 800, y: 1000, rotate: 90 } },
    ],
    60,
    [{ target: "g", prop: "x", keys: [{ at: 0, value: 200 }, { at: 59, value: 400 }] }],
  );
  const dot = anchorShape(before, "g.dot", 59)!;
  assert.deepEqual(dot.box, { x: 350, y: 250, w: 100, h: 100 });
  near(dot.width, 6);
  assert.equal(dot.closed, true);
  assert.equal(dot.stroke, "ink");
  const group = anchorShape(before, "g", 0)!;
  assert.deepEqual(group.box, { x: 150, y: 250, w: 100, h: 100 });
  const text = anchorShape(before, "label", 0)!;
  near(text.box.w, 4 * 50 * 0.56);
  near(center(text.box)[0], 500);
  const pic = anchorShape(before, "pic", 0)!;
  near(pic.box.w, 200, 1e-9);
  near(pic.box.h, 300, 1e-9);
  near(pic.rotate, 90);
  assert.equal(anchorShape(before, "nothing", 0), undefined);
});

test("the timeline's measure fills a match-cut's anchors and a morph's outlines from the two scenes", () => {
  const before = scene([{ id: "sun", kind: "path", props: { points: square(100), closed: 1, x: 200, y: 400, fill: "accent" } }]);
  const after = scene([{ id: "sun", kind: "path", props: { points: square(400), closed: 1, x: 540, y: 960 } }, { id: "moon", kind: "path", props: { points: [0, 0, 100, 0], x: 10, y: 10 } }]);
  const cut = measureTransition({ mode: "match-cut", anchor: "sun" }, before, after);
  assert.deepEqual(cut.anchors, { from: { box: { x: 150, y: 350, w: 100, h: 100 }, rotate: 0 }, to: { box: { x: 340, y: 760, w: 400, h: 400 }, rotate: 0 } });
  const m = measureTransition({ mode: "morph", anchor: ["sun", "moon"] }, before, after);
  assert.equal(m.outlines!.from.closed, true);
  assert.equal(m.outlines!.from.fill, "accent");
  assert.equal(m.outlines!.to.closed, false);
  assert.deepEqual(m.outlines!.to.points, [10, 10, 110, 10]);
  const ir = measureTransition({ mode: "iris", anchor: "sun", color: "ink" }, before, after);
  assert.deepEqual(irisCenters(ir, W, H), { from: [200, 400], to: [540, 960] });
  // What a transition already gives is kept, and a transition with nothing to measure is untouched.
  const given = { mode: "match-cut" as const, anchor: "sun", anchors: poses({ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 2, h: 2 }) };
  assert.equal(measureTransition(given, before, after), given);
  const dip = { mode: "dip" as const };
  assert.equal(measureTransition(dip, before, after), dip);
  assert.throws(() => measureTransition({ mode: "match-cut", anchor: "star" }, before, after), /scene before has no part called "star"/);
  assert.throws(() => measureTransition({ mode: "morph", anchor: ["sun", "star"] }, before, after), /scene after has no part called "star"/);
});

test("every drawn mode is continuous with the scenes at both ends of its change", () => {
  // At t = 0 the frame is the scene before untouched, at t = 1 the scene after untouched.
  near(dipCover(0) + dipCover(1), 0);
  assert.equal(wipe(0, { width: W, height: H, through: false }).polygon.length, 0);
  near(area(wipe(1, { width: W, height: H, through: false }).polygon), W * H, 1e-3);
  near(iris(0, { width: W, height: H, from: [0, 0], to: [0, 0], through: false }).radius, 0);
  const w0 = whipPan(0, { width: W, height: H, frames: 10 });
  const w1 = whipPan(1, { width: W, height: H, frames: 10 });
  assert.deepEqual([w0.outgoing, w1.incoming.map(Math.abs)], [[0, 0], [0, 0]]);
  near(morphCover(0) + morphCover(1), 0);
});
