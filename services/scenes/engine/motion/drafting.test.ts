import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, NodeSpec, Resolved, Scene, Value } from "../core/types.ts";
import { DRAFTING, dimensionGeometry, dimensionSpec, dimensionText, isoAxis, isoFaces, isoLayer, isoPlane, isoPoint, isoStack } from "./drafting.ts";
import { area, ring, toPts, type Pt } from "./geometry.ts";
import { apply, local } from "./matrix.ts";
import { TRANSFORMS } from "./transforms.ts";
import { EFFECTS } from "./effects.ts";

const ctx: CompileContext = { fps: 30, width: 1000, height: 1000, frames: 200, features: { transforms: true }, theme: { colors: { ink: "#111111", accent: "#cc5500", paper: "#ffffff" }, fonts: { title: "sans-serif", body: "sans-serif" }, moveFrames: 10, ease: "linear" } };
const all = (ns: Resolved[]): Resolved[] => ns.flatMap((n) => [n, ...all(n.children)]);
const node = (s: Scene, id: string, frame: number) => all(evaluate(s, frame)).find((n) => n.id === id);
const prop = (s: Scene, id: string, frame: number, key: string): Value | undefined => node(s, id, frame)?.props[key];
const near = (a: unknown, b: number, tol = 1e-9) => assert.ok(typeof a === "number" && Math.abs(a - b) <= tol, `${String(a)} is not ${b}`);
const nearPt = (a: Pt, b: Pt, tol = 1e-9) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol, `${a} is not ${b}`);
const run = (nodes: NodeSpec[], ...play: { at: number; behavior: string; target: string; args?: Record<string, Value> }[]) =>
  compile({ steps: [{ at: 0, enter: "none", add: nodes }, ...play.map((p) => ({ at: p.at, play: [{ behavior: p.behavior, target: p.target, args: p.args ?? {} }] }))] }, ctx);
const box = (id: string, parent: string, x: number, y: number, z?: number): NodeSpec => ({ id, kind: "path", parent, props: { points: [-30, -10, 30, -10, 30, 10, -30, 10, -30, -10], closed: 1, x, y, stroke: "ink", ...(z !== undefined ? { z } : {}) } });

// --- isometric drawing

test("isometric projection puts the axes where a drafter expects them", () => {
  nearPt(isoPoint([0, 0, 0]), [0, 0]);
  const c = Math.cos(Math.PI / 6);
  nearPt(isoPoint([100, 0, 0]), [100 * c, 50]);
  nearPt(isoPoint([0, 100, 0]), [-100 * c, 50]);
  nearPt(isoPoint([0, 0, 100]), [0, -100]);
  nearPt(isoPoint([10, 20, 30], { scale: 2 }), [(10 - 20) * c * 2, ((10 + 20) * 0.5 - 30) * 2]);
  for (const a of ["x", "y", "z"] as const) near(Math.hypot(...isoAxis(a)), 1);
  nearPt(isoAxis("x", { angle: 0 }), [1, 0]);
});

test("isoFaces are the three seen faces of a box, closed, sharing their edges exactly", () => {
  const f = isoFaces(120, 80, 40);
  for (const face of [f.top, f.left, f.right]) {
    assert.equal(face.length, 5);
    nearPt(face[0]!, face.at(-1)!);
    assert.ok(Math.abs(area(ring(face))) > 1);
  }
  // The top's front corner is where the two side faces meet, at the top.
  nearPt(f.top[2]!, isoPoint([60, 40, 40]));
  nearPt(f.left[1]!, f.right[1]!);
  nearPt(f.left[2]!, f.right[2]!);
  nearPt(f.left[2]!, isoPoint([60, 40, 0]));
  // The left face sits to the left of the right one.
  assert.ok(Math.min(...f.left.map((p) => p[0])) < Math.min(...f.right.map((p) => p[0])));
});

test("isoPlane lays words onto a face without mirroring them", () => {
  for (const [across, down] of [["x", "y"], ["x", "-z"], ["-y", "-z"]] as const) {
    const pose = isoPlane(across, down, [0, 0, 0]);
    const m = local(pose);
    assert.ok(m[0] * m[3] - m[1] * m[2] > 0, `${across} ${down} keeps its handedness`);
    nearPt(apply(m, [1, 0]), (() => {
      const v = isoAxis(across.replace("-", "") as "x" | "y" | "z");
      return across.startsWith("-") ? [-v[0], -v[1]] : v;
    })(), 1e-9);
  }
  const top = isoPlane("x", "y", [0, 0, 50], { scale: 2 });
  nearPt([top.x, top.y], isoPoint([0, 0, 50], { scale: 2 }));
});

test("isoLayer builds a plate from engine primitives, shaded by brightness only when it is filled", () => {
  const specs = isoLayer("plate", { w: 200, d: 100, h: 20, x: 300, y: 400, elevation: 30, fill: "accent", label: "base" });
  assert.deepEqual(specs.map((s) => s.id), ["plate", "plate.left", "plate.right", "plate.top", "plate.label"]);
  assert.ok(specs.every((s) => ["group", "path", "text"].includes(s.kind)));
  assert.equal(specs[0]!.props!.y, 370, "elevation lifts the plate");
  assert.deepEqual(specs.slice(1, 4).map((s) => s.props!.brightness), [0.84, 0.68, 1]);
  assert.equal(specs[3]!.props!.fill, "accent");
  const label = specs[4]!.props!;
  near(label.rotate, 30, 1e-9);
  assert.equal(label.text, "base");
  const outline = isoLayer("wire", {});
  assert.ok(outline.slice(1).every((s) => s.props!.fill === undefined && s.props!.brightness === undefined), "outlined only, without a fill");
  const upright = isoLayer("u", { label: "up", labelOn: "screen" }).at(-1)!.props!;
  assert.equal(upright.rotate, 0);
  // It compiles and renders as any other group.
  const scene = compile({ steps: [{ at: 0, enter: "none", add: specs }] }, ctx);
  assert.equal(node(scene, "plate", 0)!.children.length, 4);
});

test("isoStack lifts each layer by the ones beneath it and draws it over them", () => {
  const specs = isoStack("stack", [{ name: "base", h: 30 }, { h: 10, label: "middle" }, { name: "lid", h: 20, fill: "accent" }], { w: 160, d: 160, gap: 5, x: 500, y: 600 });
  const layers = specs.filter((s) => s.parent === "stack");
  assert.deepEqual(layers.map((s) => s.id), ["stack.base", "stack.1", "stack.lid"]);
  assert.deepEqual(layers.map((s) => s.props!.y), [0, -35, -50]);
  assert.deepEqual(layers.map((s) => s.props!.z), [0, 1, 2]);
  assert.equal(specs.find((s) => s.id === "stack.lid.top")!.props!.fill, "accent");
  assert.throws(() => isoStack("s", [{ name: "a" }, { name: "a" }]), /two layers called a/);
  assert.throws(() => isoStack("s", []), /at least one layer/);
});

// --- explode and reassemble

const stack = () => isoStack("asm", [{ name: "a", h: 20 }, { name: "b", h: 20 }, { name: "c", h: 20 }], { w: 120, d: 120, x: 400, y: 600 });

test("explode spreads parts along their axis in order, a spread apart, settling exactly", () => {
  const s = run(stack(), { at: 10, behavior: "explode", target: "asm", args: { axis: "z", spread: 50, frames: 20, stagger: 0 } });
  // The bottom stays; each layer above goes up by one more spread.
  assert.equal(prop(s, "asm.a", 40, "y"), 0);
  assert.equal(prop(s, "asm.b", 40, "y"), -20 - 50);
  assert.equal(prop(s, "asm.c", 40, "y"), -40 - 100);
  assert.equal(prop(s, "asm.c", 40, "x"), 0, "straight up, no drift");
  const ys = Array.from({ length: 21 }, (_, i) => prop(s, "asm.c", 10 + i, "y") as number);
  assert.ok(Math.max(...ys.slice(0, 5)) > -40, "eases off its seat first");
  assert.ok(Math.min(...ys) < -140, "passes its mark and settles back");
});

test("explode along a screen angle or an iso axis, from any anchor, with depth kept in order", () => {
  const parts = [{ id: "row", kind: "group", props: { x: 500, y: 500 } } as NodeSpec, box("row.p", "row", 0, 0, 5), box("row.q", "row", 60, 0, 1), box("row.r", "row", -60, 0, 3)];
  const s = run(parts, { at: 0, behavior: "explode", target: "row", args: { angle: 0, spread: 40, anchor: "center", frames: 20, stagger: 0 } });
  // Ordered along x: r, p, q. The middle one stays put; the others go a spread further out.
  assert.equal(prop(s, "row.p", 40, "x"), 0);
  assert.equal(prop(s, "row.q", 40, "x"), 100);
  assert.equal(prop(s, "row.r", 40, "x"), -100);
  // The part furthest along the way it goes is drawn in front.
  assert.deepEqual(["row.r", "row.p", "row.q"].map((id) => prop(s, id, 5, "z")), [0, 1, 2]);
  assert.deepEqual(["row.r", "row.p", "row.q"].map((id) => prop(s, id, 0, "z")), [0, 1, 2]);
  const back = run(parts, { at: 10, behavior: "explode", target: "row", args: { angle: 0, front: "first", stagger: 0 } });
  assert.deepEqual(["row.r", "row.p", "row.q"].map((id) => prop(back, id, 5, "z")), [3, 5, 1], "the old order holds until it starts");
  assert.deepEqual(["row.r", "row.p", "row.q"].map((id) => prop(back, id, 12, "z")), [2, 1, 0]);
  const iso = run(stack(), { at: 0, behavior: "explode", target: "asm", args: { axis: "x", spread: 50, frames: 20, stagger: 0 } });
  const [ux, uy] = isoAxis("x");
  // Along iso x a higher layer sits further back, so the top one stays and the lower ones come toward the viewer,
  // the nearest drawn in front.
  assert.equal(prop(iso, "asm.c", 30, "x"), 0);
  near(prop(iso, "asm.b", 30, "x"), ux * 50, 1e-9);
  near(prop(iso, "asm.b", 30, "y"), -20 + uy * 50, 1e-9);
  near(prop(iso, "asm.a", 30, "x"), ux * 100, 1e-9);
  near(prop(iso, "asm.a", 30, "y"), uy * 100, 1e-9);
  assert.deepEqual(["asm.a", "asm.b", "asm.c"].map((id) => prop(iso, id, 30, "z")), [2, 1, 0]);
});

test("explode staggers outermost first, so no part passes through another, and emits a cue for each", () => {
  const s = run(stack(), { at: 10, behavior: "explode", target: "asm", args: { axis: "z", spread: 50, frames: 20, stagger: 6 } });
  assert.equal(prop(s, "asm.c", 11, "y") === -40, false, "the top leaves at once");
  assert.equal(prop(s, "asm.b", 15, "y"), -20, "the next waits its turn");
  assert.deepEqual(s.events.filter((e) => e.name === "separate").map((e) => [e.data!.target, e.at]), [["asm.b", 16], ["asm.c", 10]]);
});

test("radial explode scales the layout out from its middle; a trace line shows each part's way", () => {
  const parts = [{ id: "hub", kind: "group", props: { x: 500, y: 500 } } as NodeSpec, box("hub.n", "hub", 0, -50), box("hub.e", "hub", 100, 0), box("hub.m", "hub", 0, 0)];
  const s = run(parts, { at: 0, behavior: "explode", target: "hub", args: { axis: "radial", spread: 60, frames: 20, stagger: 0, trace: 1 } });
  const c: Pt = [100 / 3, -50 / 3];
  const far = Math.hypot(100 - c[0], 0 - c[1]);
  near(prop(s, "hub.e", 30, "x"), 100 + ((100 - c[0]) / far) * 60, 1e-9);
  near(prop(s, "hub.m", 30, "y"), 0 + ((0 - c[1]) / far) * 60, 1e-9);
  const trace = s.nodes.find((n) => n.id === "hub.trace.e")!;
  assert.equal(trace.parent, "hub");
  assert.ok(s.nodes.findIndex((n) => n.id === "hub.trace.e") < s.nodes.findIndex((n) => n.id === "hub.n"), "drawn beneath the parts");
  assert.equal(prop(s, "hub.trace.e", 0, "drawn"), 0);
  assert.equal(prop(s, "hub.trace.e", 20, "drawn"), 1);
  assert.deepEqual(prop(s, "hub.trace.e", 20, "dash"), [8, 7]);
});

test("reassemble puts every part back exactly where it sat, last out first in, and snaps as each lands", () => {
  const s = compile({ steps: [
    { at: 0, enter: "none", add: stack() },
    { at: 10, play: [{ behavior: "explode", target: "asm", args: { axis: "z", spread: 50, frames: 20, stagger: 4, trace: 1 } }] },
    { at: 60, play: [{ behavior: "reassemble", target: "asm", args: { frames: 20, stagger: 5 } }] },
  ] }, ctx);
  for (const [id, y] of [["asm.a", 0], ["asm.b", -20], ["asm.c", -40]] as const) {
    assert.equal(prop(s, id, 120, "y"), y);
    assert.equal(prop(s, id, 120, "x"), 0);
  }
  assert.deepEqual(["asm.a", "asm.b", "asm.c"].map((id) => prop(s, id, 120, "z")), [0, 1, 2]);
  // The top left first, so it comes back last.
  const snaps = s.events.filter((e) => e.name === "snap").map((e) => [e.data!.target, e.at]);
  assert.deepEqual(snaps, [["asm.b", 80], ["asm.c", 85]]);
  assert.equal(prop(s, "asm.c", 82, "y") === -40, false);
  assert.equal(prop(s, "asm.trace.c", 120, "drawn"), 0, "the traces are taken back up");
  assert.equal(prop(s, "asm.trace.b", 82, "drawn"), 0, "each trace goes home with its own part");
  assert.ok((prop(s, "asm.trace.c", 82, "drawn") as number) > 0);
  // Exploding again takes only the parts, not the traces it drew.
  const again = compile({ steps: [
    { at: 0, enter: "none", add: stack() },
    { at: 0, play: [{ behavior: "explode", target: "asm", args: { axis: "z", trace: 1, frames: 10 } }] },
    { at: 20, play: [{ behavior: "reassemble", target: "asm", args: { frames: 10 } }] },
    { at: 40, play: [{ behavior: "explode", target: "asm", args: { axis: "z", spread: 30, frames: 10, stagger: 0 } }] },
  ] }, ctx);
  assert.equal(prop(again, "asm.c", 60, "y"), -40 - 60);
  assert.equal(prop(again, "asm.trace.c", 60, "x"), 0);
});

test("reassemble without an explode returns parts to where they were made", () => {
  const s = compile({ steps: [
    { at: 0, enter: "none", add: stack() },
    { at: 0, set: { "asm.b": { x: 200 } }, move: { frames: 5 } },
    { at: 10, play: [{ behavior: "reassemble", target: "asm", args: { frames: 20 } }] },
  ] }, ctx);
  assert.equal(prop(s, "asm.b", 40, "x"), 0);
  assert.equal(prop(s, "asm.b", 40, "y"), -20);
});

test("explode and reassemble are transforms, and say what they need", () => {
  assert.ok(TRANSFORMS.explode && TRANSFORMS.reassemble);
  assert.throws(() => compile({ steps: [{ at: 0, enter: "none", add: stack() }, { at: 0, play: [{ behavior: "explode", target: "asm" }] }] }, { ...ctx, features: { transforms: false } }), /explode needs the transforms feature/);
  assert.throws(() => run([box("lone", "", 0, 0)].map((n) => ({ ...n, parent: undefined })), { at: 0, behavior: "explode", target: "lone" }), /explode needs a group with parts/);
  assert.throws(() => run(stack(), { at: 0, behavior: "explode", target: "asm", args: { axis: "w" } }), /axis is x, y, z or radial/);
  assert.throws(() => run(stack(), { at: 0, behavior: "explode", target: "asm", args: { anchor: "top" } }), /anchor is first, center or last/);
});

// --- dimensions

test("dimensionGeometry places witness lines, a line split at its middle, opposing heads and its words", () => {
  const g = dimensionGeometry({ from: [0, 0], to: [200, 0], offset: 40, gap: 6, extend: 10, arrow: 12, size: 20, strokeWidth: 2 });
  assert.equal(g.length, 200);
  assert.equal(g.text, "200");
  nearPt(g.n, [0, -1]);
  nearPt(g.a, [0, -40]);
  nearPt(g.b, [200, -40]);
  nearPt(g.center, [100, -40]);
  assert.deepEqual(g.witness[0], [[0, -6], [0, -50]]);
  // Each half runs from the middle outward.
  nearPt(g.halves[0][0]!, [100, -40]);
  nearPt(g.halves[0][1]!, [0, -40]);
  nearPt(g.halves[1][1]!, [200, -40]);
  // The heads point away from each other, tips on the line's ends.
  assert.ok(g.inside);
  assert.ok(g.heads[0].every((p) => p[0] >= -1e-9) && g.heads[1].every((p) => p[0] <= 1e-9));
  nearPt(g.label.at, [100, -40 - 20 * 0.75 - 2]);
  assert.equal(g.label.rotate, 0);
});

test("dimensions read upright on every side, and heads go outside a length too short for them", () => {
  const up = dimensionGeometry({ from: [0, 100], to: [0, 0] });
  assert.equal(up.label.rotate, 90);
  const down = dimensionGeometry({ from: [200, 0], to: [0, 0] });
  near(down.label.rotate, 0, 1e-9);
  nearPt(down.n, [0, 1]);
  const short = dimensionGeometry({ from: [0, 0], to: [20, 0], arrow: 12 });
  assert.equal(short.inside, false);
  assert.ok(short.halves[0][1]![0] < 0 && short.halves[1][1]![0] > 20, "the line runs past the witness lines");
  assert.ok(short.heads[0].every((p) => p[0] <= 1e-9), "the left head points back in");
  const along = dimensionGeometry({ from: [0, 0], to: [300, 400], along: [1, 0] });
  assert.equal(along.length, 300, "measured along the direction asked for");
  nearPt(along.a, [0, -40], 1e-9);
  nearPt(along.b, [300, -40]);
});

test("dimensionText formats a measured number with its unit", () => {
  assert.equal(dimensionText(123.456, { decimals: 1, unit: "mm" }), "123.5 mm");
  assert.equal(dimensionText(2, { per: 0.5, unit: "″" }), "1″");
  assert.equal(dimensionText(9, { label: "span", unit: "m" }), "span m");
  assert.equal(dimensionText(9, { label: "L" }), "L");
});

test("dimensionSpec builds the whole dimension from paths and words", () => {
  const specs = dimensionSpec("dim", { from: [0, 0], to: [100, 0], label: "100", unit: "mm", ends: "tick", stroke: "accent" });
  assert.deepEqual(specs.map((s) => s.id), ["dim", "dim.witness.a", "dim.witness.b", "dim.line.a", "dim.line.b", "dim.end.a", "dim.end.b", "dim.label"]);
  assert.equal(specs.at(-1)!.props!.text, "100 mm");
  assert.equal(specs.at(-1)!.props!.color, "accent");
  assert.equal(specs.find((s) => s.id === "dim.end.a")!.props!.closed, undefined, "a tick is a stroke, not a filled head");
  const dots = dimensionSpec("d2", { from: [0, 0], to: [100, 0], ends: "dot" });
  assert.equal(dots.find((s) => s.id === "d2.end.b")!.props!.closed, 1);
  const scene = compile({ steps: [{ at: 0, enter: "none", add: specs }] }, ctx);
  assert.equal(node(scene, "dim", 0)!.children.length, 7);
});

const part = (): NodeSpec[] => [{ id: "pcb", kind: "group", props: { x: 300, y: 300 } }, { id: "pcb.board", kind: "path", parent: "pcb", props: { points: [0, 0, 240, 0, 240, 120, 0, 120, 0, 0], closed: 1, stroke: "ink" } }];

test("the dimension behavior measures a thing on screen and grows from the middle outward", () => {
  const s = run(part(), { at: 10, behavior: "dimension", target: "pcb.board", args: { side: "bottom", offset: 30, unit: "px", frames: 30 } });
  const dim = "pcb.board.dimension";
  assert.equal(s.nodes.find((n) => n.id === dim)!.parent, "pcb", "drawn beside what it measures, in the same coordinates");
  // Hidden before it starts.
  assert.equal(prop(s, `${dim}.line.a`, 5, "drawn"), 0);
  assert.equal(prop(s, `${dim}.end.a`, 5, "opacity"), 0);
  assert.equal(prop(s, `${dim}.label`, 5, "opacity"), 0);
  // The witness lines come first, then the line runs out from its middle, then the heads arrive.
  const w = prop(s, `${dim}.witness.a`, 15, "drawn") as number;
  const l = prop(s, `${dim}.line.a`, 15, "drawn") as number;
  assert.ok(w > 0 && l === 0, `witness ${w}, line ${l}`);
  const mid = prop(s, `${dim}.line.b`, 26, "drawn") as number;
  assert.ok(mid > 0 && mid < 1);
  const pts = toPts(prop(s, `${dim}.line.b`, 26, "points") as number[]);
  nearPt(pts[0]!, [120, 150], 1e-9);
  assert.equal(prop(s, `${dim}.end.b`, 26, "opacity"), 0);
  // All there at the end: on the bottom, 30 below, measuring 240.
  assert.equal(prop(s, `${dim}.line.a`, 40, "drawn"), 1);
  assert.equal(prop(s, `${dim}.end.a`, 40, "scaleX"), 1);
  assert.equal(prop(s, `${dim}.label`, 40, "text"), "240 px");
  near(prop(s, `${dim}.end.a`, 40, "y"), 150);
  near(prop(s, `${dim}.label`, 40, "y"), 150 + 30 * 0.75 + 3, 1e-9);
  // The number counts up as the line runs out.
  const counting = prop(s, `${dim}.label`, 25, "text") as string;
  assert.match(counting, /^\d+ px$/);
  assert.ok(parseInt(counting, 10) > 0 && parseInt(counting, 10) < 240);
});

test("a dimension between two parts, and one with its own label, stroke and ends", () => {
  const nodes = [...part(), { id: "pcb.chip", kind: "path", parent: "pcb", props: { x: 200, y: 60, points: [-10, -10, 10, -10, 10, 10, -10, 10, -10, -10], closed: 1 } } as NodeSpec, { id: "pcb.pin", kind: "path", parent: "pcb", props: { x: 40, y: 90, points: [0, 0, 1, 1] } } as NodeSpec];
  const s = run(nodes, { at: 0, behavior: "dimension", target: "pcb.pin", args: { to: "pcb.chip", axis: "x", label: "pitch", stroke: "accent", ends: "tick", frames: 20, offset: 20 } });
  const dim = "pcb.pin.dimension";
  assert.equal(prop(s, `${dim}.label`, 30, "text"), "pitch");
  assert.equal(prop(s, `${dim}.line.a`, 30, "stroke"), "#cc5500");
  // Measured on x, above the higher of the two.
  near(prop(s, `${dim}.end.a`, 30, "y"), 60 - 20);
  const xs = [prop(s, `${dim}.end.a`, 30, "x"), prop(s, `${dim}.end.b`, 30, "x")].map(Number).sort((a, b) => a - b);
  assert.deepEqual(xs, [40, 200]);
  const left = run(nodes, { at: 0, behavior: "dimension", target: "pcb.board", args: { side: "left", frames: 10 } });
  assert.equal(prop(left, "pcb.board.dimension.label", 20, "rotate"), 90);
  assert.equal(prop(left, "pcb.board.dimension.label", 20, "text"), "120");
});

test("a dimension measures a whole group, and says what it needs", () => {
  const s = run(stack(), { at: 0, behavior: "dimension", target: "asm", args: { side: "top", frames: 10 } });
  assert.ok(s.nodes.some((n) => n.id === "asm.dimension.label"));
  assert.throws(() => run(part(), { at: 0, behavior: "dimension", target: "pcb.board", args: { side: "under" } }), /side is bottom, top, left, right/);
  assert.throws(() => run(part(), { at: 0, behavior: "dimension", target: "pcb.board", args: { to: "nothing" } }), /names nothing on screen/);
  assert.throws(() => run(part(), { at: 0, behavior: "dimension", target: "pcb.board", args: { ends: "star" } }), /ends are arrow, tick or dot/);
  assert.ok(EFFECTS.dimension === DRAFTING.dimension, "taught and run as an effect, without a feature switch");
});

test("every drafting frame is pure: the same scene asked in any order gives the same frames", () => {
  const s = compile({ steps: [
    { at: 0, enter: "none", add: [...stack(), ...isoLayer("tag", { x: 100, y: 100, label: "x", labelOn: "front" })] },
    { at: 5, play: [{ behavior: "explode", target: "asm", args: { axis: "z", trace: 1 } }, { behavior: "dimension", target: "tag", args: { side: "right" } }] },
    { at: 50, play: [{ behavior: "reassemble", target: "asm" }] },
  ] }, ctx);
  const frames = [90, 7, 33, 51, 0, 64];
  const first = frames.map((f) => JSON.stringify(evaluate(s, f)));
  const again = [...frames].reverse().map((f) => JSON.stringify(evaluate(s, f))).reverse();
  assert.deepEqual(first, again);
});
