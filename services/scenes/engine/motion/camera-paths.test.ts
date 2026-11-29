import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../core/compile.ts";
import { evaluate, sample } from "../core/evaluate.ts";
import type { CompileContext, NodeSpec, Resolved, SceneDoc, Step } from "../core/types.ts";
import { arcPanPath, cameraEase, checkCameraPath, cranePullback, dollyPath, driftPush, orbitPath, type CameraPath, type FullView } from "./camera-paths.ts";
import { CAMERA, cameraConstraint, cameraLens, fillCameraZoom, cameraMatrix, cameraViewport, clampCameraView, fitCameraZoom, frameCameraBounds, isoCameraAngles, parallaxConstraint, parallaxLayer, viewFrames, viewOnCanvas, type CameraBounds, type CameraView } from "./camera.ts";
import { ISO_PITCH, isoProject, type Pt } from "./geometry.ts";
import { apply, decompose, local, mul, type Mat } from "./matrix.ts";
import { seeded } from "./random.ts";

const ctx = (frames = 240): CompileContext => ({ width: 1000, height: 600, fps: 30, frames, theme: { colors: {}, fonts: { title: "sans-serif", body: "sans-serif" }, moveFrames: 10, ease: "smooth" } });
const size = { width: 1000, height: 600 };
const close = (a: number, b: number, eps = 1e-9, why = "") => assert.ok(Math.abs(a - b) <= eps, `${why} ${a} vs ${b}`);
const closePt = (a: Pt, b: Pt, eps = 1e-9, why = "") => {
  close(a[0], b[0], eps, `${why} x`);
  close(a[1], b[1], eps, `${why} y`);
};
const flat = (roots: Resolved[]): Resolved[] => roots.flatMap((r) => [r, ...flat(r.children)]);
const dot = (id: string, x: number, y: number): NodeSpec => ({ id, kind: "path", props: { x, y, points: [-5, 0, 5, 0], stroke: "ink" } });
const nodeAt = (doc: SceneDoc, c: CompileContext, frame: number, id: string) => flat(evaluate(compile(doc, c), frame)).find((r) => r.id === id)!;
const matrixOf = (p: Resolved["props"]): Mat => local({ x: Number(p.x ?? 0), y: Number(p.y ?? 0), rotate: Number(p.rotate ?? 0), skew: Number(p.skew ?? 0), scaleX: Number(p.scaleX ?? 1), scaleY: Number(p.scaleY ?? 1) });
const closeMat = (a: Mat, b: Mat, eps = 1e-9, why = "") => a.forEach((v, i) => close(v, b[i]!, eps * Math.max(1, Math.abs(b[i]!)), `${why} [${i}]`));

// The full 3D turn the camera stands for: tip back by pitch after a turn by yaw after an orbit, then project straight.
function rotate3(view: CameraView, p: [number, number, number]): [number, number, number] {
  const r = Math.PI / 180;
  const [y, pi, o] = [(view.yaw ?? 0) * r, (view.pitch ?? 0) * r, (view.orbit ?? 0) * r];
  const rz = (v: number[]) => [Math.cos(o) * v[0]! - Math.sin(o) * v[1]!, Math.sin(o) * v[0]! + Math.cos(o) * v[1]!, v[2]!];
  const ry = (v: number[]) => [Math.cos(y) * v[0]! - Math.sin(y) * v[2]!, v[1]!, Math.sin(y) * v[0]! + Math.cos(y) * v[2]!];
  const rx = (v: number[]) => [v[0]!, Math.cos(pi) * v[1]! + Math.sin(pi) * v[2]!, -Math.sin(pi) * v[1]! + Math.cos(pi) * v[2]!];
  return rx(ry(rz(p))) as [number, number, number];
}
function seen3(view: CameraView, p: [number, number, number]): Pt {
  const q = rotate3(view, [p[0] - view.panX, p[1] - view.panY, p[2]]);
  const t = ((view.tilt ?? 0) * Math.PI) / 180;
  const [x, y] = [Math.cos(t) * q[0] - Math.sin(t) * q[1], Math.sin(t) * q[0] + Math.cos(t) * q[1]];
  return [size.width / 2 + view.zoom * x, size.height / 2 + view.zoom * y];
}

// ------------------------------------------------------------------------------------------------------------------
// The camera node

test("without yaw or orbit the camera solves exactly as before, with no skew", () => {
  const c = ctx();
  const views: Record<string, number>[] = [{ panX: 700, panY: 200, zoom: 1.7 }, { panX: 300, panY: 450, zoom: 0.8, tilt: 12, pitch: 35 }, { zoom: 2.2, pitch: 89.9 }, { tilt: -40 }, {}];
  for (const set of views) {
    // The earlier solve, written out: lean, then shift so the look point lands in the middle.
    const zoom = set.zoom ?? 1;
    const lean = local({ x: 0, y: 0, rotate: set.tilt ?? 0, skew: 0, scaleX: zoom, scaleY: zoom * Math.max(0.05, Math.cos(((set.pitch ?? 0) * Math.PI) / 180)) });
    const seen = apply(lean, [set.panX ?? 500, set.panY ?? 300]);
    const old = decompose(mul([1, 0, 0, 1, 500 - seen[0], 300 - seen[1]], lean));
    const read = { value: (id: string, prop: string) => (id === CAMERA ? set[prop] : undefined), matrix: () => [1, 0, 0, 1, 0, 0] };
    const solved = cameraConstraint(c).solve(7, read, () => undefined);
    for (const k of ["x", "y", "rotate", "scaleX", "scaleY"] as const) assert.equal(solved[k], old[k], `${k} bit for bit for ${JSON.stringify(set)}`);
    assert.equal(solved.skew, 0);
    // And through a compiled scene.
    const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [dot("a", 100, 100)], set: { camera: set }, move: { frames: 1 } }] };
    const cam = nodeAt(doc, c, 5, CAMERA).props;
    for (const k of ["x", "y", "rotate", "scaleX", "scaleY"] as const) close(Number(cam[k]), old[k], 1e-12, k);
    assert.equal(cam.skew, 0);
    assert.equal(cam.yaw, 0);
    assert.equal(cam.orbit, 0);
  }
  assert.deepEqual(cameraConstraint(c).props, ["x", "y", "rotate", "scaleX", "scaleY", "skew"]);
});

test("yaw and orbit are an exact orthographic turn of the board, carried by the compiled camera node", () => {
  const rand = seeded("camera-turn");
  const c = ctx();
  for (let i = 0; i < 40; i++) {
    const view = { panX: 200 + rand() * 600, panY: 100 + rand() * 400, zoom: 0.5 + rand() * 2, tilt: rand() * 60 - 30, pitch: rand() * 70, yaw: rand() * 140 - 70, orbit: rand() * 360 - 180 };
    const m = cameraMatrix(view, size);
    for (const p of [[0, 0], [400, -120], [-35, 770]] as Pt[]) closePt(apply(m, p), seen3(view, [p[0], p[1], 0]), 1e-6, "board point");
    const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [dot("a", 100, 100)], set: { camera: view }, move: { frames: 1 } }] };
    closeMat(matrixOf(nodeAt(doc, c, 3, CAMERA).props), m, 1e-9, "the node's transform is the camera's");
  }
});

test("yaw shortens across, and with pitch it leans verticals the way a turned plane does", () => {
  const m = cameraMatrix({ panX: 500, panY: 300, zoom: 1, yaw: 60 }, size);
  const [a, b] = [apply(m, [400, 300]), apply(m, [600, 300])];
  close(b[0] - a[0], 200 * Math.cos(Math.PI / 3), 1e-9, "half as wide at 60 degrees");
  close(b[1] - a[1], 0);
  const v = cameraMatrix({ panX: 500, panY: 300, zoom: 1, yaw: 30, pitch: 40 }, size);
  const [top, bottom] = [apply(v, [500, 200]), apply(v, [500, 400])];
  close(top[0], bottom[0], 1e-9, "a vertical at the look point stays vertical");
  const [left, right] = [apply(v, [300, 300]), apply(v, [700, 300])];
  assert.ok(Math.abs(right[1] - left[1]) > 1, "a level line tips when the board is both turned and tipped");
  // The constraint writes the lean as skew.
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [dot("a", 1, 1)], set: { camera: { yaw: 30, pitch: 40 } }, move: { frames: 1 } }] };
  assert.notEqual(nodeAt(doc, ctx(), 2, CAMERA).props.skew, 0);
});

test("a camera spring on yaw moves smoothly from the start value, since yaw is a known camera prop", () => {
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [dot("a", 500, 300)], set: { camera: { zoom: 1 } }, move: { frames: 1 } }, { at: 10, set: { camera: { yaw: 40, orbit: 20 } }, move: { frames: 20, ease: "smooth" } }] };
  const c = ctx(60);
  let last = 0;
  for (let f = 10; f <= 30; f++) {
    const yaw = Number(nodeAt(doc, c, f, CAMERA).props.yaw);
    assert.ok(yaw >= last - 1e-12 && yaw <= 40, `yaw ${yaw} at ${f}`);
    last = yaw;
  }
  assert.equal(last, 40);
});

test("parallax layers sit at their depth: a turn slides them, a push grows them less", () => {
  const rand = seeded("parallax");
  for (let i = 0; i < 30; i++) {
    const view = { panX: 400 + rand() * 200, panY: 200 + rand() * 200, zoom: 0.6 + rand(), tilt: rand() * 20 - 10, pitch: rand() * 60, yaw: rand() * 80 - 40, orbit: rand() * 90 };
    const depth = rand() * 400 - 200;
    const { scale, offset } = parallaxLayer(view, depth, size, Infinity);
    assert.equal(scale, 1);
    const m = cameraMatrix(view, size);
    for (const p of [[0, 0], [130, -40], [600, 500]] as Pt[]) closePt(apply(m, [p[0] + offset[0], p[1] + offset[1]]), seen3(view, [p[0], p[1], depth]), 1e-6, "depth point");
  }
  const flatView = { panX: 500, panY: 300, zoom: 1 };
  assert.deepEqual(parallaxLayer(flatView, 0, size), { scale: 1, offset: [0, 0] });
  // A layer behind the board: smaller, and smaller still relative to the board as the camera pushes in.
  const far = parallaxLayer(flatView, 500, size, 3000).scale;
  const pushed = parallaxLayer({ ...flatView, zoom: 2 }, 500, size, 3000).scale;
  close(far, 3000 / 3500);
  assert.ok(pushed < far);
  // A layer in front grows. The look point itself never moves, so the layer's scale is about the middle of the frame.
  const near = parallaxLayer(flatView, -500, size, 3000);
  assert.ok(near.scale > 1);
  closePt([near.scale * 500 + near.offset[0], near.scale * 300 + near.offset[1]], [500, 300]);
});

test("parallaxConstraint keeps a group's own place and applies its depth every frame", () => {
  const c = ctx(40);
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [{ id: "back", kind: "group", props: { x: 50, y: 20 } }, dot("back.mark", 0, 0)], set: { camera: { zoom: 1 } }, move: { frames: 1 } }, { at: 5, set: { camera: { yaw: 30, zoom: 1.4 } }, move: { frames: 20 } }] };
  const scene = compile(doc, c);
  // Solve it against the compiled camera, as the timeline would.
  const manual = parallaxConstraint("back", 200, c, 2400);
  assert.deepEqual(manual.props, ["x", "y", "scaleX", "scaleY"]);
  for (const f of [0, 12, 30]) {
    const cam = flat(evaluate(scene, f)).find((r) => r.id === CAMERA)!.props;
    const read = { value: (id: string, prop: string) => (id === CAMERA ? cam[prop] : undefined), matrix: () => [1, 0, 0, 1, 0, 0] };
    const solved = manual.solve(f, read, (prop) => ({ x: 50, y: 20, scaleX: 1, scaleY: 1 })[prop]);
    const { scale, offset } = parallaxLayer({ panX: Number(cam.panX), panY: Number(cam.panY), zoom: Number(cam.zoom), yaw: Number(cam.yaw) }, 200, c, 2400);
    close(Number(solved.x), scale * 50 + offset[0]);
    close(Number(solved.y), scale * 20 + offset[1]);
    close(Number(solved.scaleX), scale);
  }
});

// ------------------------------------------------------------------------------------------------------------------
// Framing

const canvas: CameraBounds = { x0: 0, y0: 0, x1: 2000, y1: 1200 };
const subject: CameraBounds = { x0: 800, y0: 500, x1: 1100, y1: 700 };

test("a view that already frames well is left alone", () => {
  const v = { panX: 950, panY: 600, zoom: 1.2 };
  assert.deepEqual(clampCameraView(v, subject, canvas, size), v);
});

test("clamping pulls a view off the void, zooms in to fill the canvas, and out to keep the subject whole", () => {
  const offEdge = clampCameraView({ panX: 100, panY: 50, zoom: 1 }, undefined, canvas, size);
  assert.deepEqual([offEdge.panX, offEdge.panY, offEdge.zoom], [500, 300, 1]);
  assert.ok(viewOnCanvas(offEdge, canvas, size));
  const wide = clampCameraView({ panX: 1000, panY: 600, zoom: 0.2 }, undefined, canvas, size);
  close(wide.zoom, 0.5);
  assert.ok(viewOnCanvas(wide, canvas, size));
  const tight = clampCameraView({ panX: 950, panY: 600, zoom: 6 }, subject, canvas, size);
  close(tight.zoom, fitCameraZoom({}, subject, size));
  assert.ok(viewFrames(tight, subject, size));
  // The subject wins when both cannot hold, and the canvas then sits centered.
  const huge: CameraBounds = { x0: -100, y0: 0, x1: 2100, y1: 300 };
  const both = clampCameraView({ panX: 1000, panY: 600, zoom: 1 }, huge, canvas, size);
  assert.ok(viewFrames(both, huge, size));
  close(both.panX, 1000, 1e-6);
});

test("clamping holds at every angle and finds the nearest pan that keeps the framing", () => {
  const rand = seeded("clamp");
  for (let i = 0; i < 120; i++) {
    const angles = i % 3 === 0 ? {} : { tilt: rand() * 30 - 15, pitch: rand() * 50, yaw: rand() * 50 - 25, orbit: i % 2 ? rand() * 40 - 20 : 0 };
    const view = { panX: rand() * 2400 - 200, panY: rand() * 1600 - 200, zoom: 0.3 + rand() * 4, ...angles };
    const out = clampCameraView(view, subject, canvas, size);
    assert.ok(viewFrames(out, subject, size, 0.08, 1e-6), `subject framed for ${JSON.stringify(view)}`);
    const canHold = clampCameraView({ ...view, zoom: fitCameraZoom(view, subject, size) }, subject, canvas, size);
    if (viewOnCanvas(canHold, canvas, size)) assert.ok(viewOnCanvas(out, canvas, size), `on canvas for ${JSON.stringify(view)}`);
    // Nearest: no pan on a fine grid around the answer, at the same zoom, keeps the framing and is closer.
    const gap = Math.hypot(out.panX - view.panX, out.panY - view.panY);
    for (let gx = -20; gx <= 20; gx++) {
      for (let gy = -20; gy <= 20; gy++) {
        const p = { ...out, panX: out.panX + gx * 2, panY: out.panY + gy * 2 };
        if (!viewFrames(p, subject, size, 0.08, -1e-6) || !viewOnCanvas(p, canvas, size, -1e-6)) continue;
        assert.ok(Math.hypot(p.panX - view.panX, p.panY - view.panY) >= gap - 1e-6, "a nearer framed pan exists");
      }
    }
  }
});

test("the viewport is the screen's corners taken back through the camera", () => {
  const v = { panX: 700, panY: 400, zoom: 1.5, tilt: 10, pitch: 30, yaw: -20, orbit: 15 };
  const m = cameraMatrix(v, size);
  const corners = cameraViewport(v, size).map((p) => apply(m, p));
  [[0, 0], [1000, 0], [1000, 600], [0, 600]].forEach((c, i) => closePt(corners[i]!, c as Pt, 1e-6));
  const flatOne = cameraViewport({ panX: 500, panY: 300, zoom: 2 }, size);
  assert.deepEqual(flatOne, [[250, 150], [750, 150], [750, 450], [250, 450]]);
  // isoCameraAngles is the same turn isoProject draws.
  const iso = cameraLens(isoCameraAngles());
  closePt(apply(iso, [10, 0]), isoProject(10, 0, 0));
  closePt(apply(iso, [0, 10]), isoProject(0, 10, 0, 45, ISO_PITCH));
});

test("a ground plan through the camera at isoCameraAngles lines up with isoProject", () => {
    for (const [a, p] of [[45, ISO_PITCH], [30, 60], [-20, 35]] as const) {
    const m = cameraMatrix({ panX: 0, panY: 0, zoom: 1, ...isoCameraAngles(a, p) }, size);
    for (const q of [[10, 0], [0, 10], [37, -12]] as Pt[]) {
      const seen = apply(m, q);
      closePt([seen[0] - 500, seen[1] - 300], isoProject(q[0], q[1], 0, a, p), 1e-9);
    }
  }
});

// ------------------------------------------------------------------------------------------------------------------
// Paths

const FRAMING = { subject, canvas, margin: 0.08 };
const props = ["panX", "panY", "zoom", "tilt", "pitch", "yaw", "orbit"] as const;

// Every frame of the tracks and of the compiled steps is the path's own view.
function assertWritten(path: CameraPath, from: FullView, why: string) {
  const c = ctx(path.start + path.frames + 20);
  for (let f = path.start; f <= path.start + path.frames; f++) {
    const v = path.view(f);
    for (const t of path.tracks) close(sample(t.keys, f) as number, v[t.prop as keyof FullView], 1e-6 * Math.max(1, Math.abs(v[t.prop as keyof FullView])), `${why} track ${t.prop} at ${f}`);
  }
  for (const t of path.tracks) assert.ok(t.keys.every((k) => k.ease === "linear") && t.target === CAMERA);
  // The camera is set to the path's first view by frame 1, so the path's steps run two frames later than written.
  const later = 2;
  const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [dot("a", 500, 300)], set: { camera: from }, move: { frames: 1 } }, ...path.steps.map((s) => ({ ...s, at: (s.at as number) + later }))] };
  const scene = compile(doc, ctx(path.start + path.frames + later + 20));
  for (let f = path.start; f <= path.start + path.frames; f += 3) {
    const cam = flat(evaluate(scene, f + later)).find((r) => r.id === CAMERA)!.props;
    const v = path.view(f);
    for (const k of props) close(Number(cam[k]), v[k], 1e-6 * Math.max(1, Math.abs(v[k])), `${why} step ${k} at ${f}`);
    closeMat(matrixOf(cam), cameraMatrix(v, c), 1e-6, `${why} matrix at ${f}`);
  }
}
const monotone = (values: number[], why: string) => {
  const up = values.at(-1)! >= values[0]!;
  for (let i = 1; i < values.length; i++) assert.ok(up ? values[i]! >= values[i - 1]! - 1e-9 : values[i]! <= values[i - 1]! + 1e-9, `${why} turns back at ${i}`);
};
const series = (path: CameraPath, k: keyof FullView) => Array.from({ length: path.frames + 1 }, (_, i) => path.view(path.start + i)[k]);

test("eases never overshoot, and overshooting feels fall back", () => {
  for (const feel of ["linear", "smooth", "in", "out", "glide", "drift", "spring", "bounce", "overshoot", "elastic", "anticipate", "swing", "step", undefined, "nonsense"]) {
    const ease = cameraEase(feel);
    close(ease(0), 0);
    close(ease(1), 1);
    let last = 0;
    for (let i = 1; i <= 1000; i++) {
      const v = ease(i / 1000);
      assert.ok(v >= last - 1e-12 && v <= 1 + 1e-12, `${feel} at ${i / 1000}`);
      last = v;
    }
  }
  assert.equal(cameraEase("spring")(0.3), cameraEase("glide")(0.3));
  // Glide is still at both ends; drift holds an even speed through its middle.
  const g = cameraEase("glide");
  assert.ok(g(0.001) < 1e-8 && 1 - g(0.999) < 1e-8);
  const d = cameraEase("drift");
  close(d(0.5) - d(0.4), d(0.7) - d(0.6), 1e-12);
});

test("a dolly holds its still center still, pushes at an even ratio, and frames every frame", () => {
  const from = { panX: 1000, panY: 600, zoom: 0.5 };
  const to = { panX: 950, panY: 600, zoom: 1.6 };
  const path = dollyPath(from, to, size, { start: 12, frames: 48, ...FRAMING });
  assert.deepEqual(checkCameraPath(path.view, path.start, path.frames, size, FRAMING), []);
  assert.deepEqual(path.adjusted, [], "the dolly's own shape keeps the framing");
  assert.deepEqual(path.view(12), { ...from, tilt: 0, pitch: 0, yaw: 0, orbit: 0 });
  close(path.view(60).zoom, 1.6);
  closePt([path.view(60).panX, path.view(60).panY], [950, 600]);
  for (const k of ["zoom", "panX", "panY"] as const) monotone(series(path, k), `dolly ${k}`);
  // The still center: the point both ends put at the same place on screen stays there throughout.
  const still: Pt = [(1.6 * 950 - 0.5 * 1000) / 1.1, 600];
  const at0 = apply(cameraMatrix(path.view(12), size), still);
  for (let f = 12; f <= 60; f++) closePt(apply(cameraMatrix(path.view(f), size), still), at0, 1e-6, `still at ${f}`);
  // Even ratio at the even-speed middle of a linear feel.
  const lin = dollyPath(from, to, size, { frames: 40, feel: "linear" });
  close(lin.view(21).zoom / lin.view(20).zoom, lin.view(31).zoom / lin.view(30).zoom, 1e-12);
  assertWritten(path, path.view(12), "dolly");
});

test("a dolly to a view that would crop the subject or show the void lands on the nearest view that does not", () => {
  const path = dollyPath({ panX: 1000, panY: 600, zoom: 0.5 }, { panX: 1900, panY: 100, zoom: 4 }, size, { frames: 30, ...FRAMING });
  const end = path.view(30);
  assert.ok(viewFrames(end, subject, size) && viewOnCanvas(end, canvas, size));
  assert.deepEqual(checkCameraPath(path.view, 0, 30, size, FRAMING), []);
});

test("a dolly that also turns the camera still frames every frame", () => {
  const path = dollyPath({ panX: 950, panY: 600, zoom: 0.9 }, { panX: 950, panY: 600, zoom: 1.5, tilt: 8, pitch: 30, yaw: 20 }, size, { frames: 50, ...FRAMING });
  assert.deepEqual(checkCameraPath(path.view, 0, 50, size, FRAMING), []);
  close(path.view(50).yaw, clampCameraView({ panX: 950, panY: 600, zoom: 1.5, tilt: 8, pitch: 30, yaw: 20 }, subject, canvas, size).yaw!);
  assertWritten(path, path.view(0), "turning dolly");
});

test("an arc pan travels a true circular arc that bows by the asked share, and banks into it", () => {
  const from = { panX: 600, panY: 600, zoom: 1 };
  const to = { panX: 1400, panY: 600, zoom: 1 };
  const path = arcPanPath(from, to, size, { frames: 60, bow: 0.2, bank: 4, feel: "linear" });
  const looks = Array.from({ length: 61 }, (_, f) => [path.view(f).panX, path.view(f).panY] as Pt);
  // Bows left of travel: travelling right, left is up.
  const top = Math.min(...looks.map((p) => p[1]));
  close(top, 600 - 0.2 * 800, 1e-6);
  // Every point is on one circle.
  const h = 160;
  const radius = (800 * 800) / (8 * h) + h / 2;
  const center: Pt = [1000, 600 - h + radius];
  for (const p of looks) close(Math.hypot(p[0] - center[0], p[1] - center[1]), radius, 1e-6, "on the circle");
  monotone(looks.map((p) => p[0]), "arc x");
  close(path.view(30).tilt, -4, 1e-9, "banked into a left turn");
  close(path.view(60).tilt, 0, 1e-9);
  assertWritten(path, path.view(0), "arc");
});

test("an arc that would leave the canvas bows only as far as the canvas allows", () => {
  // The frame starts 100 pixels below the canvas top, so it may lift by at most that much.
  const from = { panX: 800, panY: 400, zoom: 1 };
  const to = { panX: 1200, panY: 400, zoom: 1 };
  const free = arcPanPath(from, to, size, { start: 3, frames: 40, bow: 0.5 });
  assert.ok(checkCameraPath(free.view, 3, 40, size, { canvas }).length > 0, "a half circle would show past the top");
  const held = arcPanPath(from, to, size, { start: 3, frames: 40, bow: 0.5, canvas });
  assert.deepEqual(checkCameraPath(held.view, 3, 40, size, { canvas }), []);
  const lift = 400 - Math.min(...Array.from({ length: 41 }, (_, f) => held.view(3 + f).panY));
  assert.ok(lift > 99 && lift <= 100 + 1e-6, `bowed ${lift}`);
  assertWritten(held, held.view(3), "held arc");
});

test("an orbit circles its pivot, which stays put on screen, through the full sweep", () => {
  const view = { panX: 950, panY: 600, zoom: 1.2, pitch: ISO_PITCH, orbit: 0 };
  const path = orbitPath(view, size, { frames: 90, sweep: 90, yaw: 10 });
  close(path.view(90).orbit, 90);
  close(path.view(90).yaw, 10);
  monotone(series(path, "orbit"), "orbit");
  const pivot: Pt = [950, 600];
  for (let f = 0; f <= 90; f++) closePt(apply(cameraMatrix(path.view(f), size), pivot), [500, 300], 1e-6, `pivot at ${f}`);
  assertWritten(path, path.view(0), "orbit");
});

test("an orbit that would crop the subject eases back as it circles, no more than it must", () => {
  const wide: CameraBounds = { x0: 650, y0: 550, x1: 1250, y1: 650 };
  const start = { panX: 950, panY: 600, zoom: fitCameraZoom({ pitch: 40 }, wide, size), pitch: 40 };
  const free = orbitPath(start, size, { frames: 60, sweep: 90 });
  assert.ok(checkCameraPath(free.view, 0, 60, size, { subject: wide }).length > 0);
  const held = orbitPath(start, size, { frames: 60, sweep: 90, subject: wide });
  assert.deepEqual(checkCameraPath(held.view, 0, 60, size, { subject: wide }), []);
  assert.deepEqual(held.adjusted, [], "easing back is enough, no frame needs pulling into place");
  monotone(series(held, "zoom"), "zoom only eases back");
  // Within a whisker of the tightest zoom that holds at the widest moment.
  const tightest = Math.min(...Array.from({ length: 61 }, (_, f) => fitCameraZoom(held.view(f), wide, size)));
  assert.ok(held.view(60).zoom <= tightest + 1e-9 && held.view(60).zoom > tightest * 0.9, `${held.view(60).zoom} vs ${tightest}`);
});

test("an orbit that would show past the canvas eases in as it circles, no more than it must", () => {
  const view = { panX: 1000, panY: 600, zoom: 0.75, pitch: 30 };
  const free = orbitPath(view, size, { frames: 40, sweep: 60 });
  assert.ok(checkCameraPath(free.view, 0, 40, size, { canvas }).length > 0, "a tipped board turning shows its edge");
  const held = orbitPath(view, size, { start: 2, frames: 40, sweep: 60, canvas });
  assert.deepEqual(checkCameraPath(held.view, 2, 40, size, { canvas }), []);
  assert.deepEqual(held.adjusted, []);
  monotone(series(held, "zoom"), "zoom only eases in");
  // Least: zoom grows at an even ratio over the move's progress, so the lowest end zoom that covers every frame's need
  // is the largest of z0 * (need / z0) ^ (1 / progress). The path lands within the search's precision of it.
  let least = view.zoom;
  for (let f = 3; f <= 42; f++) {
    const v = held.view(f);
    const progress = v.orbit / 60;
    const need = fillCameraZoom(v, canvas, size);
    if (need > view.zoom) least = Math.max(least, view.zoom * (need / view.zoom) ** (1 / progress));
  }
  close(held.view(42).zoom, least, least * 1e-3, "no more zoom than the turn needs");
});

test("when no gentler shape holds, each frame is pulled into framing and the path says which", () => {
  // Circling a pivot near the canvas corner while holding it in place on screen would swing the frame off the canvas.
  const view = { panX: 520, panY: 320, zoom: 1, pitch: 20 };
  const path = orbitPath(view, size, { start: 2, frames: 40, sweep: 70, around: [150, 150], canvas });
  assert.ok(path.adjusted.length > 0);
  assert.deepEqual(checkCameraPath(path.view, path.start, path.frames, size, { canvas }), []);
  // What it holds to is continuous: no frame jumps far from the one before.
  for (let f = 3; f <= 42; f++) {
    const [p, q] = [path.view(f - 1), path.view(f)];
    assert.ok(Math.abs(Math.log(q.zoom / p.zoom)) < 0.05 && Math.hypot(q.panX - p.panX, q.panY - p.panY) < 40, `jump at ${f}`);
  }
});

test("a crane pulls back to reveal the canvas, the rise trailing the pull, framed every frame", () => {
  const view = { panX: 950, panY: 600, zoom: 2.2, pitch: 35 };
  const path = cranePullback(view, size, { frames: 80, ...FRAMING });
  assert.deepEqual(checkCameraPath(path.view, 0, 80, size, FRAMING), []);
  assert.deepEqual(path.adjusted, []);
  const end = path.view(80);
  close(end.pitch, 15);
  assert.ok(end.zoom < view.zoom);
  monotone(series(path, "zoom"), "crane zoom");
  monotone(series(path, "pitch"), "crane pitch");
  // The pull leads: early on zoom has moved while pitch has barely started.
  const early = path.view(12);
  const zoomDone = Math.log(view.zoom / early.zoom) / Math.log(view.zoom / end.zoom);
  const riseDone = (view.pitch - early.pitch) / (view.pitch - end.pitch);
  assert.ok(zoomDone > riseDone * 3, `${zoomDone} vs ${riseDone}`);
  // It ends on the widest view that keeps the canvas filled.
  assert.ok(viewOnCanvas(end, canvas, size));
  assertWritten(path, path.view(0), "crane");
  // A flat board stays flat; with no canvas the crane steps back by half.
  const plain = cranePullback({ panX: 500, panY: 300, zoom: 2 }, size, { frames: 20 });
  close(plain.view(20).zoom, 1);
  close(plain.view(20).pitch, 0);
});

test("a drift push grows by its share at an even pace and drifts the subject without cropping it", () => {
  const view = { panX: 950, panY: 600, zoom: 1 };
  const path = driftPush(view, size, { frames: 150, push: 0.08, drift: [0.03, -0.02], ...FRAMING });
  assert.deepEqual(checkCameraPath(path.view, 0, 150, size, FRAMING), []);
  assert.deepEqual(path.adjusted, []);
  close(path.view(150).zoom, 1.08);
  monotone(series(path, "zoom"), "push");
  // The subject's middle drifts by the asked share of the frame.
  const mid: Pt = [950, 600];
  const [a, b] = [apply(cameraMatrix(path.view(0), size), mid), apply(cameraMatrix(path.view(150), size), mid)];
  closePt([b[0] - a[0], b[1] - a[1]], [30, -12], 1e-6);
  // Even ratio through the middle of the move.
  const r = (f: number) => path.view(f + 1).zoom / path.view(f).zoom;
  close(r(60), r(80), 1e-12);
  assertWritten(path, path.view(0), "drift");
  // A push that would crop stops where the subject just fits.
  const big = driftPush({ panX: 950, panY: 600, zoom: 2.5 }, size, { frames: 60, push: 1, subject });
  close(big.view(60).zoom, fitCameraZoom({}, subject, size));
  assert.deepEqual(checkCameraPath(big.view, 0, 60, size, { subject }), []);
});

test("a drift that would carry the frame off the canvas is reined in", () => {
  const view = { panX: 500, panY: 300, zoom: 1 };
  const free = driftPush(view, size, { frames: 60, drift: [0.2, 0.2] });
  assert.ok(checkCameraPath(free.view, 0, 60, size, { canvas }).length > 0);
  const held = driftPush(view, size, { frames: 60, drift: [0.2, 0.2], canvas });
  assert.deepEqual(checkCameraPath(held.view, 0, 60, size, { canvas }), []);
});

test("paths are pure: the same frame always gives the same view, and outside the move it holds its ends", () => {
  const path = arcPanPath({ panX: 900, panY: 600, zoom: 1 }, { panX: 1000, panY: 650, zoom: 1.3, pitch: 10 }, size, { start: 30, frames: 20, ...FRAMING });
  assert.deepEqual(path.view(37), path.view(37));
  assert.deepEqual(path.view(0), path.view(30));
  assert.deepEqual(path.view(999), path.view(50));
  // Steps chain end to end: each starts where the last one for its prop ended.
  const runs = path.steps.map((s: Step) => [s.at as number, (s.at as number) + s.move!.frames!]);
  for (const [a, b] of runs) assert.ok(a! >= 30 && b! <= 50 && b! > a!);
  assert.deepEqual(frameCameraBounds({ x0: 0, y0: 0, x1: 100, y1: 100 }, size), { panX: 50, panY: 50, zoom: 3 });
});
