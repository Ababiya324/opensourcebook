import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import { featureEnabled } from "../core/features.ts";
import type { CompileContext, NodeSpec, Resolved, SceneDoc } from "../core/types.ts";
import { cameraStyleOf, WORLD_CAMERA_FEELS } from "../style/world.ts";
import { themeFrom } from "../render/theme.ts";
import { cameraFeels, choreographyOf, clusterCameraBeats, planAutoCamera, svgPathBounds } from "./auto-camera.ts";
import { frameCameraBounds, usesCamera, type CameraBounds } from "./camera.ts";
import { apply, IDENTITY, local, mul, type Mat } from "./matrix.ts";
import { safeArea } from "../language/layout.ts";

const context = (): CompileContext => ({ width: 1000, height: 600, fps: 30, frames: 360, features: { autoCamera: true }, theme: { colors: {}, fonts: { title: "sans-serif", body: "sans-serif" }, moveFrames: 10, ease: "smooth" } });
const image = (id: string, x: number, y = 300, w = 200, h = 100): NodeSpec => ({ id, kind: "image", props: { x, y, w, h, src: "subject.png" } });
const board = (): SceneDoc => ({ steps: [{ at: 0, enter: "none", add: [image("left", 200)] }, { at: 100, enter: "none", add: [image("right", 800)] }] });
const moves = (doc: SceneDoc) => doc.steps.filter((s) => s.set?.camera);
const flat = (roots: Resolved[]): Resolved[] => roots.flatMap((r) => [r, ...flat(r.children)]);
function assertInside(doc: SceneDoc, ctx: CompileContext, frame: number) {
  const visit = (r: Resolved, parent: Mat, opacity: number) => {
    const p = r.props;
    const get = (key: string, fallback: number) => typeof p[key] === "number" ? p[key] as number : fallback;
    const matrix = mul(parent, local({ x: get("x", 0), y: get("y", 0), rotate: get("rotate", 0), skew: get("skew", 0), scaleX: get("scaleX", 1), scaleY: get("scaleY", 1) }));
    opacity *= get("opacity", 1);
    if (r.kind === "image" && opacity > 0.01 && !p.screen) {
      for (const point of [[-get("w", 0) / 2, -get("h", 0) / 2], [get("w", 0) / 2, get("h", 0) / 2]] as [number, number][]) {
        const [x, y] = apply(matrix, point);
        assert.ok(x >= 79.9 && x <= ctx.width - 79.9, `x ${x}`);
        assert.ok(y >= 47.9 && y <= ctx.height - 47.9, `y ${y}`);
      }
    }
    r.children.forEach((child) => visit(child, matrix, opacity));
  };
  evaluate(compile(doc, ctx), frame).forEach((r) => visit(r, IDENTITY, 1));
}

// A paused frame: every image showing is whole, never sliced by the frame's edge.
function assertComposed(doc: SceneDoc, ctx: CompileContext, frames = settledFrames(doc, ctx)) {
  const scene = compile(doc, ctx);
  // A node added with enter=none has no opacity track, so it is held back until its step by hand.
  const births = new Map<string, number>();
  for (const step of doc.steps) for (const n of step.add ?? []) births.set(n.id, Number(step.at));
  for (const frame of frames) {
    const visit = (r: Resolved, parent: Mat, opacity: number) => {
      const p = r.props;
      if (frame < (births.get(r.id) ?? 0)) return;
      const get = (key: string, fallback: number) => typeof p[key] === "number" ? p[key] as number : fallback;
      const matrix = mul(parent, local({ x: get("x", 0), y: get("y", 0), rotate: get("rotate", 0), skew: get("skew", 0), scaleX: get("scaleX", 1), scaleY: get("scaleY", 1) }));
      opacity *= get("opacity", 1);
      if (r.kind === "image" && opacity > 0.01 && !p.screen) {
        const [w, h] = [get("w", 0) / 2, get("h", 0) / 2];
        const pts = ([[-w, -h], [w, -h], [w, h], [-w, h]] as [number, number][]).map((q) => apply(matrix, q));
        const [x0, x1, y0, y1] = [Math.min(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[1]))];
        const whole = x0 >= -1 && x1 <= ctx.width + 1 && y0 >= -1 && y1 <= ctx.height + 1;
        const gone = x1 <= 1 || x0 >= ctx.width - 1 || y1 <= 1 || y0 >= ctx.height - 1;
        assert.ok(whole || gone, `frame ${frame}: ${r.id} is sliced at ${x0.toFixed(1)}..${x1.toFixed(1)} x ${y0.toFixed(1)}..${y1.toFixed(1)}`);
      }
      r.children.forEach((child) => visit(child, matrix, opacity));
    };
    evaluate(scene, frame).forEach((r) => visit(r, IDENTITY, 1));
  }
}
// Frames where no framing move is under way (a slow push during a hold is part of the hold).
function settledFrames(doc: SceneDoc, ctx: CompileContext): number[] {
  const moving = moves(doc).filter((s) => s.move?.ease !== "linear" || s.set!.camera!.panX !== undefined).map((s) => [Number(s.at), Number(s.at) + Number(s.move?.frames ?? 0)] as const);
  return Array.from({ length: ctx.frames }, (_, f) => f).filter((f) => !moving.some(([a, b]) => f >= a && f < b));
}
const views = (doc: SceneDoc) => moves(doc).filter((s) => s.set!.camera!.panX !== undefined).map((s) => s.set!.camera!);

test("beat clusters concurrent arrivals without chaining a long stagger", () => {
  assert.deepEqual(clusterCameraBeats([{ at: 7, id: "c" }, { at: 0, id: "a" }, { at: 4, id: "b" }], 5), [{ at: 0, ids: ["a", "b"] }, { at: 7, ids: ["c"] }]);
  const ctx = context();
  const planned = planAutoCamera({ steps: [{ at: 0, enter: "none", add: [image("a", 400), image("b", 600)] }] }, ctx);
  assert.equal(moves(planned).length, 2);
  assert.equal(moves(planned)[0]!.set!.camera!.panX, 500);
  assertInside(planned, ctx, 24);
});

test("negligible pushes leave the document unchanged", () => {
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("wide", 500, 260, 780, 400)] }] };
  assert.equal(planAutoCamera(doc, context(), { minZoomGain: 0.2 }), doc);
  assert.equal(usesCamera(doc), false);
  assert.ok(moves(planAutoCamera(doc, context(), { minZoomGain: 0.01 })).length > 0);
});

test("hold and zoom gap both measure from the last landing, including pullback", () => {
  const doc: SceneDoc = { steps: [0, 20, 50, 85, 130, 160].map((at, i) => ({ at, enter: "none", add: [image(`item${i}`, i % 2 ? 800 : 200, 300, 60, 50)] })) };
  for (const [holdFrames, zoomGapFrames] of [[45, 5], [5, 45]]) {
    const shots = moves(planAutoCamera(doc, context(), { holdFrames, zoomGapFrames, moveFrames: 12 }));
    assert.ok(shots.length >= 3);
    for (let i = 1; i < shots.length; i++) assert.ok(Number(shots[i]!.at) - Number(shots[i - 1]!.at) >= 12 + Math.max(holdFrames!, zoomGapFrames!));
  }
});

test("end pullback frames the full active board with a reading hold and smooth compiled tracks", () => {
  const ctx = context();
  const planned = planAutoCamera(board(), ctx);
  const shots = moves(planned);
  assert.equal(shots.at(-1)!.set!.camera!.zoom, 1);
  assert.equal(shots.at(-1)!.set!.camera!.panX, 500);
  assert.ok(Number(shots.at(-1)!.at) + shots.at(-1)!.move!.frames! <= ctx.frames - 1 - 36);
  assertInside(planned, ctx, 359);
  const scene = compile(planned, ctx);
  assert.ok(scene.tracks.some((t) => t.target === "camera" && t.prop === "zoom"));
  const mid = flat(evaluate(scene, 12)).find((r) => r.id === "camera")!.props.zoom as number;
  assert.ok(mid > 1 && mid < 3);
});

test("manual sets and camera behaviors are honored verbatim", () => {
  for (const camera of [{ at: 90, set: { camera: { zoom: 1.2 } } }, { at: 90, play: [{ target: "camera", behavior: "shake" }] }]) {
    const doc: SceneDoc = { steps: [...board().steps, camera] };
    assert.equal(planAutoCamera(doc, context()), doc);
  }
});

test("generic camera parameters control zoom, timing, easing, and pullback", () => {
  const planned = planAutoCamera(board(), context(), { feel: "linear", maxZoom: 1.8, moveFrames: 9, holdFrames: 3, zoomGapFrames: 3, endPullback: false });
  assert.equal(moves(planned)[0]!.move!.ease, "linear");
  assert.equal(moves(planned)[0]!.move!.frames, 9);
  assert.equal(moves(planned).at(-1)!.set!.camera!.zoom, 1.8);
  assert.equal(moves(planAutoCamera(board(), context(), { feel: "unfamiliar" }))[0]!.move!.ease, "smooth");
  assert.equal(moves(planAutoCamera(board(), context(), { minZoomGain: 10 })).length, 0);
});

test("disabled feature produces no camera steps, nodes, or tracks, including environment flags", () => {
  assert.equal(featureEnabled("autoCamera", undefined, { SCENES_DISABLE: "autoCamera" }), false);
  const ctx = { ...context(), features: { autoCamera: false } };
  const doc = board();
  assert.equal(planAutoCamera(doc, ctx), doc);
  const scene = compile(planAutoCamera(doc, ctx), ctx);
  assert.equal(scene.tracks.filter((t) => t.target === "camera").length, 0);
  assert.equal(scene.nodes.some((n) => n.id === "camera"), false);
  if (process.env.SCENES_DISABLE === "autoCamera") assert.equal(planAutoCamera(doc, { ...ctx, features: undefined }), doc);
});

test("parent rotation, scale, and translation contribute to real bounds", () => {
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [{ id: "group", kind: "group", props: { x: 500, y: 300, rotate: 90, scaleX: 2, scaleY: 2 } }, { ...image("nested", 0, 0), parent: "group" }] }] };
  const planned = planAutoCamera(doc, context(), { endPullback: false, minZoomGain: 0.05 });
  // 400 tall once turned and doubled, in the framed area's 439.2 (from 8% of the height down to the captions' line).
  assert.ok(Math.abs(Number(moves(planned)[0]!.set!.camera!.zoom) - 1.098) < 1e-9);
  assertInside(planned, context(), 30);
});

test("spoken arrivals, kit expansion, and removals use compiled timing", () => {
  const ctx = context();
  ctx.words = [{ start: 0 }, { start: 3 }];
  ctx.kits = [{ name: "subjects", kinds: { subject: (n) => [image(n.id, 200)] } }];
  const doc: SceneDoc = { steps: [{ at: { word: 0 }, enter: "fade", add: [{ id: "first", kind: "subject" }] }, { at: { word: 1 }, move: { frames: 10 }, remove: ["first"], enter: "none", add: [image("last", 800)] }] };
  const planned = planAutoCamera(doc, ctx);
  assert.equal(moves(planned).at(-2)!.set!.camera!.panX, 800);
  assertInside(planned, ctx, 359);
});

test("screen overlays, hidden groups, empty scenes and short scenes do not create focus moves", () => {
  const docs: SceneDoc[] = [{ steps: [] }, { steps: [{ at: 0, enter: "none", add: [{ ...image("overlay", 50), props: { ...image("overlay", 50).props, screen: 1 } }] }] }, { steps: [{ at: 0, enter: "none", add: [{ id: "hidden", kind: "group", props: { opacity: 0 } }, { ...image("child", 200), parent: "hidden" }] }] }];
  for (const doc of docs) assert.equal(planAutoCamera(doc, context()), doc);
  const doc = board();
  assert.equal(planAutoCamera(doc, { ...context(), frames: 30 }), doc);
});

test("text anchors, measured widths and path control points contribute to framing", () => {
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [{ id: "words", kind: "text", props: { x: 300, y: 300, text: "A clear idea", tw: 300, size: 40, anchor: "start" } }, { id: "line", kind: "path", props: { x: 300, y: 300, points: [0, 0, 150, -60, 300, 0], smooth: 1, strokeWidth: 8 } }] }] };
  const view = moves(planAutoCamera(doc, context(), { endPullback: false }))[0]!.set!.camera!;
  assert.ok(Number(view.zoom) <= 840 / 308);
  assert.ok(Number(view.panX) > 440 && Number(view.panX) < 460);
});

test("SVG d paths are measured and framed, and an empty or unreadable one leaves the scene unchanged", () => {
  const ctx = context();
  const svg = (d: unknown, extra: Record<string, unknown> = {}): SceneDoc => ({ steps: [{ at: 0, enter: "none", add: [{ id: "svg", kind: "path", props: { x: 400, y: 250, d, ...extra } as NodeSpec["props"] }] }] });
  // A cubic bowl reaches 75 below its ends, not the 100 its controls do.
  const bowl = moves(planAutoCamera(svg("M0 0 C0 100 100 100 100 0"), ctx, { endPullback: false }))[0]!.set!.camera!;
  // Its middle lands on the framed area's middle, 32.4 above the frame's: 10.8 lower in the scene at zoom 3.
  assert.deepEqual(bowl, { panX: 450, panY: 298.3, zoom: 3 });
  const line = moves(planAutoCamera(svg("M0 0 L500 200", { strokeWidth: 10 }), ctx, { endPullback: false }))[0]!.set!.camera!;
  assert.deepEqual({ ...line, panY: Math.round(Number(line.panY) * 1e6) / 1e6 }, { panX: 650, panY: Math.round((350 + 32.4 / (840 / 510)) * 1e6) / 1e6, zoom: 840 / 510 });
  assertComposed(planAutoCamera(svg("M0 0 L500 200", { strokeWidth: 10 }), ctx), ctx);
  // A path the renderer draws from `d` is measured from `d`, even when it also carries points.
  const both = moves(planAutoCamera(svg("M0 0 L100 0 L100 60", { points: [0, 0, 900, 900] }), ctx, { endPullback: false }))[0]!.set!.camera!;
  assert.equal(both.panX, 450);
  for (const bad of ["", "   ", "L0 0 L10 10", "M0", "M0 0 L1", "M0 0 X1 1", "M0 0 Z 5 5", "M0 0 A1 1 0 2 0 5 5", "M0 0 L# 4", 42]) {
    const doc = svg(bad);
    assert.equal(planAutoCamera(doc, ctx), doc, `d ${JSON.stringify(bad)}`);
  }
  // A lone moveto draws nothing, so it is not a subject.
  const nothing = svg("M10 10");
  assert.equal(planAutoCamera(nothing, ctx), nothing);
});

test("SVG path bounds read every command, curve and arc extreme, relative step and compact number", () => {
  const close = (actual: CameraBounds | null | undefined, expected: CameraBounds) => {
    assert.ok(actual, "measured");
    for (const k of ["x0", "y0", "x1", "y1"] as const) assert.ok(Math.abs(actual[k] - expected[k]) < 1e-6, `${k} ${actual[k]} vs ${expected[k]}`);
  };
  close(svgPathBounds("M0 0 L10 20"), { x0: 0, y0: 0, x1: 10, y1: 20 });
  close(svgPathBounds("m5 5 l10 0 l0 10 h-20 v-30 z"), { x0: -5, y0: -15, x1: 15, y1: 15 });
  close(svgPathBounds("M0 0 H40 V-10 H-5"), { x0: -5, y0: -10, x1: 40, y1: 0 });
  close(svgPathBounds("M0 0 C0 100 100 100 100 0"), { x0: 0, y0: 0, x1: 100, y1: 75 });
  close(svgPathBounds("M0 0 c0 100 100 100 100 0 s100 -100 100 0"), { x0: 0, y0: -75, x1: 200, y1: 75 });
  close(svgPathBounds("M0 0 Q50 100 100 0"), { x0: 0, y0: 0, x1: 100, y1: 50 });
  close(svgPathBounds("M0 0 Q50 100 100 0 T200 0"), { x0: 0, y0: -50, x1: 200, y1: 50 });
  close(svgPathBounds("M0 0 q50 100 100 0 t100 0"), { x0: 0, y0: -50, x1: 200, y1: 50 });
  // Arcs: a half circle bulges by its radius, on the side its sweep says, and radii too small to reach are scaled up.
  close(svgPathBounds("M0 0 A50 50 0 0 1 100 0"), { x0: 0, y0: -50, x1: 100, y1: 0 });
  close(svgPathBounds("M0 0 A50 50 0 0 0 100 0"), { x0: 0, y0: 0, x1: 100, y1: 50 });
  close(svgPathBounds("M0 0 A10 10 0 0 1 100 0"), { x0: 0, y0: -50, x1: 100, y1: 0 });
  close(svgPathBounds("M0 0 a50 50 0 1 1 0 100"), { x0: 0, y0: 0, x1: 50, y1: 100 });
  close(svgPathBounds("M0 0 A60 30 90 0 1 0 120"), { x0: 0, y0: 0, x1: 30, y1: 120 });
  close(svgPathBounds("M0 0 A0 10 0 0 1 30 40"), { x0: 0, y0: 0, x1: 30, y1: 40 });
  // Compact forms: flags run into numbers, signs and dots separate numbers, exponents, implicit repeats.
  close(svgPathBounds("M0,0a50,50,0,01100,0"), { x0: 0, y0: -50, x1: 100, y1: 0 });
  close(svgPathBounds("M10-20.5L.5.5h3e1"), { x0: 0.5, y0: -20.5, x1: 30.5, y1: 0.5 });
  close(svgPathBounds("M0 0 10 10 20 -5"), { x0: 0, y0: -5, x1: 20, y1: 10 });
  close(svgPathBounds("M0 0 L10 10 M100 100 L110 90"), { x0: 0, y0: 0, x1: 110, y1: 100 });
  assert.equal(svgPathBounds("M3 4"), null);
  assert.equal(svgPathBounds("M3 4 m10 10"), null);
  for (const bad of ["", " ", "Z", "L1 1", "M1", "M1 1 C1 2", "M0 0 A1 1 0 2 0 5 5", "M0 0 Q1 1 2 2 3", "M0 0 L1e 2", "M0 0 Z 1 1", "M0 0 B1 1", undefined, null, 7]) {
    assert.equal(svgPathBounds(bad), undefined, `d ${JSON.stringify(bad)}`);
  }
});

test("moving subjects fit throughout their reading hold", () => {
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("moving", 200)] }, { at: 20, move: { frames: 40 }, set: { moving: { x: 800 } } }] };
  const planned = planAutoCamera(doc, context(), { endPullback: false });
  for (const frame of [60, 100, 359]) assertInside(planned, context(), frame);
});

test("overview can zoom below one for an oversized board", () => {
  const view = frameCameraBounds({ x0: -500, x1: 1500, y0: 0, y1: 600 }, context(), 1);
  assert.equal(view.zoom, 0.42);
  assert.equal(view.panX, 500);
});

test("later arrivals within the clustering window share a single focus region", () => {
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("a", 400)] }, { at: 5, enter: "none", add: [image("b", 600)] }] };
  const shots = moves(planAutoCamera(doc, context(), { endPullback: false }));
  assert.equal(shots.length, 1);
  assert.equal(shots[0]!.set!.camera!.panX, 500);
});

test("measured text uses its known width without requesting another font measurement", () => {
  const ctx = context();
  ctx.measure = () => { throw new Error("already measured"); };
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [{ id: "text", kind: "text", props: { text: "Clear", tw: 200, size: 40, x: 500, y: 300 } }] }] };
  assert.ok(moves(planAutoCamera(doc, ctx)).length > 0);
});

test("planning preserves author steps and a second pass preserves generated camera moves", () => {
  const doc = board();
  const before = structuredClone(doc);
  const planned = planAutoCamera(doc, context());
  assert.deepEqual(doc, before);
  assert.equal(planned.steps[0], doc.steps[0]);
  assert.equal(planAutoCamera(planned, context()), planned);
});

test("a later arrival that needs no push-in is reached by travel at the zoom already set", () => {
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("a", 200, 300, 60, 50)] }, { at: 100, enter: "none", add: [image("b", 800, 300, 60, 50)] }] };
  const shots = moves(planAutoCamera(doc, context(), { endPullback: false }));
  assert.equal(shots.length, 2);
  assert.equal(shots[0]!.set!.camera!.zoom, 3);
  assert.deepEqual(shots[1]!.set!.camera, { panX: 800, panY: 310.8, zoom: 3 });
});

test("an arrival too big for the current zoom steps back to keep what is in view with it", () => {
  const ctx = context();
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("a", 200, 300, 60, 50)] }, { at: 100, enter: "none", add: [image("b", 500, 300, 300, 200)] }] };
  const planned = planAutoCamera(doc, ctx, { endPullback: false });
  const shots = moves(planned);
  assert.equal(shots.length, 2);
  const back = shots[1]!.set!.camera!;
  assert.ok(Number(back.zoom) < 3);
  assert.ok(Math.abs(Number(back.panX) - 410) < 1e-9, `panX ${back.panX}`);
  // Both the subject that stays and the new arrival are framed, not just the arrival.
  for (const frame of [140, 359]) assertInside(planned, ctx, frame);
});

test("every world camera feel has its own choreography, and easing names keep the plain one", () => {
  assert.deepEqual([...cameraFeels()].sort(), [...WORLD_CAMERA_FEELS].sort());
  assert.equal(choreographyOf("travel").pace > 0, true);
  assert.equal(choreographyOf("orbit").projected, true);
  assert.ok(choreographyOf("glide").drift > 0);
  for (const feel of ["snappy", "step", "panel"]) assert.equal(choreographyOf(feel).ease, "out");
  assert.equal(choreographyOf("linear").ease, "linear");
  assert.deepEqual(choreographyOf("unfamiliar"), choreographyOf(undefined));
  assert.equal(choreographyOf("toString").ease, "smooth");
  const plans = ["travel", "orbit", "glide", "snappy"].map((feel) => JSON.stringify(moves(planAutoCamera(board(), context(), { feel }))));
  assert.equal(new Set(plans).size, plans.length, "each feel moves differently on the same board");
});

test("travel takes long trips longer and short adjustments quicker, landing before the overview", () => {
  const ctx = context();
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("a", 200, 300, 60, 50)] }, { at: 100, enter: "none", add: [image("b", 330, 300, 60, 50)] }, { at: 200, enter: "none", add: [image("c", 800, 300, 60, 50)] }] };
  const style = { moveFrames: 24, holdFrames: 12, zoomGapFrames: 12 };
  const plain = moves(planAutoCamera(doc, ctx, style));
  const travel = moves(planAutoCamera(doc, ctx, { ...style, feel: "travel" }));
  assert.ok(plain.every((s) => s.move!.frames === 24 && s.move!.ease === "smooth"));
  assert.equal(travel.length, plain.length);
  const [first, short, long] = travel.map((s) => s.move!.frames!);
  assert.ok(short! < 24 && short! >= 18, `short trip ${short}`);
  assert.ok(long! > 24 && long! <= 36, `long trip ${long}`);
  assert.ok(first! > short!);
  assert.deepEqual(views(planAutoCamera(doc, ctx, { ...style, feel: "travel" })), views(planAutoCamera(doc, ctx, style)), "same framing, different pacing");
  assert.equal(travel.at(-1)!.set!.camera!.zoom, 1);
  assertComposed(planAutoCamera(doc, ctx, { ...style, feel: "travel" }), ctx);
});

test("orbit tips the board into a drafting projection, leans side to side per beat, and returns flat for the overview", () => {
  const ctx = context();
  const planned = planAutoCamera(board(), ctx, { feel: "orbit" });
  const shots = views(planned);
  assert.equal(shots.length, 3);
  assert.deepEqual(shots.map((v) => [v.pitch, v.tilt]), [[16, 2.5], [16, -2.5], [0, 0]]);
  // The swing shifts each subject sideways into the room the framing leaves, toward alternating sides.
  assert.ok(Number(shots[0]!.panX) < 200 && Number(shots[1]!.panX) > 800, `${shots[0]!.panX} ${shots[1]!.panX}`);
  assert.deepEqual({ panX: shots[2]!.panX, panY: shots[2]!.panY, zoom: shots[2]!.zoom }, { panX: 500, panY: 300, zoom: 1 });
  assertComposed(planned, ctx);
  const custom = views(planAutoCamera(board(), ctx, { feel: "orbit", pitch: 30, tilt: -6, orbit: 0 }));
  assert.deepEqual(custom.map((v) => [v.pitch, v.tilt]), [[30, -6], [30, 6], [0, 0]]);
  // Aiming above the captions on a leaning board moves the aim a little sideways, never by a swing.
  assert.ok(Math.abs(Number(custom[0]!.panX) - 200) < 2, "no swing without an orbit");
  // Out-of-range settings are held to the projection's limits.
  assert.deepEqual(views(planAutoCamera(board(), ctx, { feel: "orbit", pitch: 90, tilt: 40 }))[0]!.pitch, 40);
  // Flat feels never write a projection.
  for (const feel of ["travel", "glide", "snappy", undefined]) for (const v of views(planAutoCamera(board(), ctx, { feel, pitch: 20, tilt: 4 }))) assert.deepEqual(Object.keys(v).sort(), ["panX", "panY", "zoom"]);
  // A tipped and leaning frame still keeps the subject inside the margin.
  const wide: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("wide", 500, 300, 600, 80)] }] };
  assertComposed(planAutoCamera(wide, ctx, { feel: "orbit", tilt: 15, pitch: 40 }), ctx);
});

test("orbit keeps a shot that stays near rest flat and head-on, never tipping or leaning a barely changed zoom", () => {
  const ctx = context();
  // Two wide subjects, each just past the framing margin: framing them barely changes the zoom.
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("top", 540, 200, 800, 100)] }, { at: 100, enter: "none", add: [image("bottom", 460, 420, 800, 100)] }] };
  const planned = planAutoCamera(doc, ctx, { feel: "orbit", pitch: 16, tilt: 0.6, orbit: 12 });
  const shots = views(planned);
  assert.ok(shots.length >= 1, "the camera still travels to frame them");
  for (const v of shots) {
    assert.ok(Number(v.zoom) < 1.15, `zoom ${v.zoom} stays near rest`);
    assert.deepEqual([v.pitch, v.tilt], [0, 0], "near rest the board is never tipped or leaned");
  }
  assertComposed(planned, ctx);
  // A real push in on the same feel still tips and leans.
  assert.ok(views(planAutoCamera(board(), ctx, { feel: "orbit" })).some((v) => v.pitch === 16));
});

test("glide pushes slowly through a long hold, within maxZoom and short of the frame's edge", () => {
  const ctx = context();
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("a", 400, 300, 300, 100)] }] };
  const planned = planAutoCamera(doc, ctx, { feel: "glide", maxZoom: 4, endPullback: false });
  const steps = moves(planned);
  assert.equal(steps.length, 2);
  const [land, push] = steps;
  assert.equal(land!.move!.ease, "smooth");
  assert.deepEqual(Object.keys(push!.set!.camera!), ["zoom"]);
  assert.equal(push!.move!.ease, "linear");
  assert.equal(Number(push!.at), Number(land!.at) + land!.move!.frames!);
  assert.equal(Number(push!.at) + push!.move!.frames!, ctx.frames - 1);
  const [from, to] = [Number(land!.set!.camera!.zoom), Number(push!.set!.camera!.zoom)];
  assert.ok(to > from && to <= 4, `${from} -> ${to}`);
  assert.ok(to / from <= 0.46 / 0.42 + 1e-6, "stops short of the breathing room");
  assertComposed(planned, ctx, [Number(push!.at), ctx.frames - 1]);
  // A gentler rate pushes less; none, or a hold too short to read, does not push at all.
  const gentle = moves(planAutoCamera(doc, ctx, { feel: "glide", maxZoom: 4, endPullback: false, drift: 0.005 }))[1]!;
  assert.ok(Number(gentle.set!.camera!.zoom) < to);
  assert.equal(moves(planAutoCamera(doc, ctx, { feel: "glide", maxZoom: 4, endPullback: false, drift: 0 })).length, 1);
  assert.equal(moves(planAutoCamera(doc, { ...ctx, frames: 80 }, { feel: "glide", maxZoom: 4, endPullback: false, holdFrames: 20 })).length, 1);
  // Never past maxZoom, even when the subject has room to grow.
  const small: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("a", 400, 300, 60, 40)] }] };
  assert.equal(moves(planAutoCamera(small, ctx, { feel: "glide", endPullback: false })).length, 1);
  // A drift is generic: any feel may ask for one.
  assert.equal(moves(planAutoCamera(doc, ctx, { feel: "travel", maxZoom: 4, endPullback: false, drift: 0.04 })).length, 2);
});

test("glide holds back its push for a subject that arrives later in the hold", () => {
  const ctx = context();
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("a", 400, 300, 300, 150)] }, { at: 120, enter: "none", add: [image("b", 820, 300, 60, 60)] }] };
  const planned = planAutoCamera(doc, ctx, { feel: "glide", endPullback: false, holdFrames: 400 });
  assertComposed(planned, ctx);
});

test("snappy, step and panel arrive crisply, landing with the subject rather than after it", () => {
  const ctx = context();
  for (const feel of ["snappy", "step", "panel"]) {
    const shots = moves(planAutoCamera(board(), ctx, { feel }));
    assert.ok(shots.every((s) => s.move!.ease === "out"), feel);
    assert.equal(shots[0]!.at, 0);
    assert.equal(shots[1]!.at, 100 - 12, `${feel} starts half a move early`);
    assert.equal(Number(shots[1]!.at) + shots[1]!.move!.frames!, 112);
    assertComposed(planAutoCamera(board(), ctx, { feel }), ctx);
  }
  assert.equal(moves(planAutoCamera(board(), ctx))[1]!.at, 100);
});

test("minZoomGain reads as a ratio of zooms from one and as a fraction below one, as cameraStyleOf hands it over", () => {
  const ctx = context();
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("wide", 500, 260, 780, 400)] }] };
  for (const [ratio, fraction] of [[1.25, 0.25], [1.05, 0.05], [1.5, 0.5], [1, 0]]) {
    assert.deepEqual(planAutoCamera(board(), ctx, { minZoomGain: ratio }), planAutoCamera(board(), ctx, { minZoomGain: fraction }), `${ratio}`);
    assert.deepEqual(planAutoCamera(doc, ctx, { minZoomGain: ratio }), planAutoCamera(doc, ctx, { minZoomGain: fraction }), `${ratio}`);
  }
  assert.equal(planAutoCamera(doc, ctx, { minZoomGain: 1.1 }), doc);
  assert.ok(moves(planAutoCamera(doc, ctx, { minZoomGain: 1.05 })).length > 0);
  for (const name of ["whiteboard", "blueprint", "flat", "documentary"]) {
    const world = themeFrom(name).design.world!;
    assert.deepEqual(planAutoCamera(board(), ctx, cameraStyleOf(world)), planAutoCamera(board(), ctx, world.camera), name);
  }
});

test("a board that already fits the frame is never shown smaller than laid out", () => {
  const ctx = context();
  const big = image("big", 500, 300, 900, 500);
  // Framing it with the margin would need 0.93; the camera stays home instead and adds nothing.
  const alone: SceneDoc = { steps: [{ at: 0, enter: "none", add: [big] }] };
  assert.equal(planAutoCamera(alone, ctx), alone);
  const after: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("small", 200, 300, 60, 50)] }, { at: 100, enter: "none", add: [big] }] };
  for (const feel of [undefined, "travel", "orbit", "glide", "snappy"]) {
    const planned = planAutoCamera(after, ctx, { feel, endPullback: false });
    const back = views(planned).at(-1)!;
    assert.deepEqual({ panX: back.panX, panY: back.panY, zoom: back.zoom }, { panX: 500, panY: 300, zoom: 1 }, String(feel));
    for (const v of views(planned)) assert.ok(Number(v.zoom) >= 1, `${feel} zoom ${v.zoom}`);
    assertComposed(planned, ctx);
  }
  // A board bigger than the frame still pulls back past one to show it whole.
  const huge: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("a", 200, 300, 60, 50)] }, { at: 100, enter: "none", add: [image("b", -400, 300, 200, 100), image("c", 1400, 300, 200, 100)] }] };
  assert.ok(Number(views(planAutoCamera(huge, ctx)).at(-1)!.zoom) < 1);
  assertComposed(planAutoCamera(huge, ctx), ctx);
});

test("a subject the edge would slice is nudged out when it is a sliver, and framed in when it is not", () => {
  const ctx = context();
  const row = (bx: number): SceneDoc => ({ steps: [{ at: 0, enter: "none", add: [image("a", 300, 300, 160, 100)] }, { at: 100, enter: "none", add: [image("b", bx, 300, 160, 100)] }] });
  // At b's travel framing a's right edge would show as a sliver: the camera travels a little further instead.
  const sliver = planAutoCamera(row(520), ctx, { endPullback: false });
  const nudged = views(sliver).at(-1)!;
  assert.equal(nudged.zoom, 3);
  assert.ok(Math.abs(Number(nudged.panX) - (380 + 500 / 3)) < 1e-6, `panX ${nudged.panX}`);
  assertComposed(sliver, ctx);
  // Closer neighbors cannot be split apart, so both are framed together.
  const pair = planAutoCamera(row(450), ctx, { endPullback: false });
  const both = views(pair).at(-1)!;
  assert.ok(Number(both.zoom) < 3);
  assert.ok(Math.abs(Number(both.panX) - 375) < 1e-6, `panX ${both.panX}`);
  assertComposed(pair, ctx);
});

test("a surface wider than the frame never forces the camera home", () => {
  const ctx = context();
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("backdrop", 500, 300, 1000, 600), image("a", 200, 300, 60, 50)] }, { at: 100, enter: "none", add: [image("b", 800, 300, 60, 50)] }] };
  const shots = views(planAutoCamera(doc, ctx, { endPullback: false }));
  assert.ok(shots.length >= 1 && shots.every((v) => Number(v.zoom) > 1), JSON.stringify(shots));
});

test("every feel keeps every settled frame composed and never repeats a view", () => {
  const ctx = context();
  const scenes: SceneDoc[] = [
    board(),
    { steps: [0, 40, 80, 120, 160, 200].map((at, i) => ({ at, enter: "none" as const, add: [image(`r${i}`, 120 + i * 150, 200 + (i % 2) * 200, 140, 90)] })) },
    { steps: [{ at: 0, enter: "none", add: [image("a", 300, 300, 160, 100)] }, { at: 60, enter: "none", add: [image("b", 520, 300, 160, 100)] }, { at: 150, enter: "none", add: [image("c", 700, 150, 120, 80)] }] },
    { steps: [{ at: 0, enter: "none", add: [{ id: "g", kind: "group", props: { x: 500, y: 300, rotate: 20 } }, { ...image("n", -150, 0, 160, 120), parent: "g" }, { ...image("m", 150, 0, 160, 120), parent: "g" }] }] },
  ];
  for (const feel of [undefined, ...cameraFeels()]) {
    for (const [k, doc] of scenes.entries()) {
      for (const endPullback of [true, false]) {
        const planned = planAutoCamera(doc, ctx, { feel, endPullback });
        assertComposed(planned, ctx);
        const seen = views(planned);
        for (let i = 1; i < seen.length; i++) assert.notDeepEqual(seen[i], seen[i - 1], `${feel} scene ${k}: no-op move ${i}`);
        // Every one of these boards fits the frame, so none is ever shown smaller than laid out.
        for (const v of seen) assert.ok(Number(v.zoom) >= 1, `${feel} scene ${k}: zoom ${v.zoom}`);
      }
    }
  }
});

test("writing on screen stays wholly inside the frame at every frame, so a push-in never leaves a title behind", () => {
  const ctx = context();
  const title: NodeSpec = { id: "title", kind: "text", props: { x: 500, y: 60, text: "A long title across the top", size: 40, tw: 620 } };
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [title, image("left", 200, 300, 160, 90)] }, { at: 120, enter: "none", add: [image("corner", 880, 520, 120, 70)] }] };
  const planned = planAutoCamera(doc, ctx, { feel: "glide", minZoomGain: 1.1 });
  const scene = compile(planned, ctx);
  for (let frame = 0; frame < ctx.frames; frame++) {
    const visit = (r: Resolved, parent: Mat) => {
      const p = r.props;
      const get = (key: string, fallback: number) => typeof p[key] === "number" ? p[key] as number : fallback;
      const matrix = mul(parent, local({ x: get("x", 0), y: get("y", 0), rotate: get("rotate", 0), skew: get("skew", 0), scaleX: get("scaleX", 1), scaleY: get("scaleY", 1) }));
      if (r.id === "title") {
        for (const q of [[-310, -26], [310, 26]] as [number, number][]) {
          const [x, y] = apply(matrix, q);
          assert.ok(x >= -1 && x <= ctx.width + 1 && y >= -1 && y <= ctx.height + 1, `frame ${frame}: the title runs out of the frame at ${x.toFixed(1)}, ${y.toFixed(1)}`);
        }
      }
      r.children.forEach((child) => visit(child, matrix));
    };
    evaluate(scene, frame).forEach((r) => visit(r, IDENTITY));
  }
});

test("a world that bleeds keeps a subject running past the frame cropped, and never pulls back or slides at rest to show it", () => {
  const ctx = context();
  // A small subject first, then a large one laid out running off the left edge.
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("small", 700, 200, 160, 80)] }, { at: 90, enter: "none", add: [image("big", 80, 420, 600, 300)] }] };
  const plain = planAutoCamera(doc, ctx, { feel: "snappy" });
  const bleeding = planAutoCamera(doc, ctx, { feel: "snappy", bleed: true });
  const zooms = (d: SceneDoc) => Array.from({ length: ctx.frames }, (_, f) => evaluate(compile(d, ctx), f).find((n) => n.id === "camera")?.props);
  assert.ok(zooms(plain).some((p) => Number(p?.zoom ?? 1) < 0.99), "without bleed the camera pulls back to show the big subject whole");
  for (const p of zooms(bleeding)) {
    const zoom = Number(p?.zoom ?? 1);
    assert.ok(zoom >= 1 - 1e-6, `with bleed it never pulls back (${zoom})`);
    if (zoom <= 1 + 1e-6) assert.ok(Math.abs(Number(p?.panX ?? 500) - 500) < 1e-6 && Math.abs(Number(p?.panY ?? 300) - 300) < 1e-6, "at rest scale it stays at rest");
  }
});

test("a drawing low in the frame stays above the captions once the camera frames it", () => {
  const ctx: CompileContext = { ...context(), width: 1080, height: 1920, frames: 600 };
  const safe = safeArea(ctx.width, ctx.height);
  const captions = safe.y + safe.h / 2;
  // A server and a browser low on the page, laid out above the captions: framing them both pushes in, and a framing
  // centred on the frame put the browser under the captions.
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("server", 540, 500, 460, 340), image("browser", 540, 1250, 520, 300)] }] };
  for (const feel of [undefined, "glide", "orbit", "travel"]) {
    const planned = planAutoCamera(doc, ctx, { feel });
    assert.ok(moves(planned).length > 0, `${feel}: the camera moves`);
    const scene = compile(planned, ctx);
    // Every paused frame: where the camera holds or slowly pushes, not on its way between views.
    for (const frame of settledFrames(planned, ctx)) {
      const visit = (r: Resolved, parent: Mat, opacity: number) => {
        const p = r.props;
        const get = (key: string, fallback: number) => typeof p[key] === "number" ? p[key] as number : fallback;
        const matrix = mul(parent, local({ x: get("x", 0), y: get("y", 0), rotate: get("rotate", 0), skew: get("skew", 0), scaleX: get("scaleX", 1), scaleY: get("scaleY", 1) }));
        opacity *= get("opacity", 1);
        if (r.kind === "image" && opacity > 0.01) {
          const [w, h] = [get("w", 0) / 2, get("h", 0) / 2];
          const ys = ([[-w, -h], [w, -h], [w, h], [-w, h]] as [number, number][]).map((q) => apply(matrix, q)[1]);
          const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
          // Out of view below the frame is fine; in view, it ends above the captions.
          assert.ok(top >= ctx.height - 1 || bottom <= captions + 1, `${feel} frame ${frame}: ${r.id} reaches ${bottom.toFixed(1)}, under the captions at ${captions.toFixed(1)}`);
        }
        r.children.forEach((child) => visit(child, matrix, opacity));
      };
      evaluate(scene, frame).forEach((r) => visit(r, IDENTITY, 1));
    }
  }
});
