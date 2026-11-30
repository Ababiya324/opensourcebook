// The camera is an ordinary node called "camera", so every change and behavior works on it: set it, spring it, shake it.
// It looks at (panX, panY) in the scene, at `zoom`, leaning by `tilt` degrees, and tipped back by `pitch` degrees. Two
// more angles make it 2.5D: `yaw` turns the board about the screen's vertical through the look point, so the side that
// turns away shortens (positive yaw sends the right side back), and `orbit` turns the board about its own normal before
// it is tipped, the way a camera circles a table (orbit 45 with ISO_PITCH from geometry.ts is a true isometric view of
// a ground plan). Yaw and pitch together lean verticals, the shear a real turned plane shows. All of it is an exact
// orthographic projection of the board turned in space, so it stays one flat transform; things meant to sit in front
// of or behind the board get their depth from parallaxLayer. A scene that never mentions the camera does not have one.
import type { Behavior, CompileContext, Constraint, Props, Reader, SceneDoc } from "../core/types.ts";
import type { Pt } from "./geometry.ts";
import { apply, decompose, local, mul, type Mat } from "./matrix.ts";

export const CAMERA = "camera";

export const usesCamera = (doc: SceneDoc) => !!doc.camera || doc.steps.some((s) => s.set?.[CAMERA] || s.play?.some((p) => p.target === CAMERA));

export const cameraProps = (ctx: CompileContext): Props => ({ panX: ctx.width / 2, panY: ctx.height / 2, zoom: 1, tilt: 0, pitch: 0, yaw: 0, orbit: 0 });

// Bounds use scene coordinates and edges, before the camera transform.
export type CameraBounds = { x0: number; y0: number; x1: number; y1: number };
export type CameraAngles = { tilt?: number; pitch?: number; yaw?: number; orbit?: number };
export type CameraView = { panX: number; panY: number; zoom: number } & CameraAngles;
type Size = Pick<CompileContext, "width" | "height">;

// The board is never turned flatter than this share of itself, so the transform can always be undone.
const FLATTEST = 0.05;
const RAD = Math.PI / 180;
const finite = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);

// The board turned in space, one column of the rotation per scene axis: the page x and y of the board's own x and y
// axes, the page x and y of its depth axis (into the screen), and how far that depth axis points away from the viewer.
function turned(view: CameraAngles) {
  const [y, p, o] = [finite(view.yaw, 0) * RAD, finite(view.pitch, 0) * RAD, finite(view.orbit, 0) * RAD];
  const [cy, sy, cp, sp, co, so] = [Math.max(FLATTEST, Math.cos(y)), Math.sin(y), Math.max(FLATTEST, Math.cos(p)), Math.sin(p), Math.cos(o), Math.sin(o)];
  // Tip back by pitch after a turn by yaw: rows (cy, 0) and (sp*sy, cp) for the board, (-sy, sp*cy) for depth.
  const board: Mat = [cy * co, sp * sy * co + cp * so, -cy * so, -sp * sy * so + cp * co, 0, 0];
  return { board, depth: [-Math.sin(y), sp * Math.cos(y)] as Pt, away: Math.cos(p) * Math.cos(y) };
}

/** The camera's linear part at zoom 1: tilt after the turned board. Scene offsets from the look point map through it. */
export function cameraLens(view: CameraAngles): Mat {
  const r = finite(view.tilt, 0) * RAD;
  const [c, s] = [Math.cos(r), Math.sin(r)];
  return mul([c, s, -s, c, 0, 0], turned(view).board);
}

const flatView = (view: CameraAngles) => !finite(view.yaw, 0) && !finite(view.orbit, 0);

/** Scene to screen for one view, in the same form as matrix.ts. */
export function cameraMatrix(view: CameraView, ctx: Size): Mat {
  const zoom = finite(view.zoom, 1);
  // Without yaw or orbit the transform is built exactly as it always was, so older scenes render bit for bit the same.
  const lean = flatView(view)
    ? local({ x: 0, y: 0, rotate: finite(view.tilt, 0), skew: 0, scaleX: zoom, scaleY: zoom * Math.max(FLATTEST, Math.cos(finite(view.pitch, 0) * RAD)) })
    : mul([zoom, 0, 0, zoom, 0, 0], cameraLens(view));
  const seen = apply(lean, [finite(view.panX, ctx.width / 2), finite(view.panY, ctx.height / 2)]);
  return mul([1, 0, 0, 1, ctx.width / 2 - seen[0], ctx.height / 2 - seen[1]], lean);
}

/** The camera's settings at one frame, as the scene has them so far. */
export function readCameraView(read: Pick<Reader, "value">, frame: number, ctx: Size): Required<CameraView> {
  const get = (prop: string, d: number) => finite(read.value(CAMERA, prop, frame), d);
  return { panX: get("panX", ctx.width / 2), panY: get("panY", ctx.height / 2), zoom: get("zoom", 1), tilt: get("tilt", 0), pitch: get("pitch", 0), yaw: get("yaw", 0), orbit: get("orbit", 0) };
}

export function cameraConstraint(ctx: CompileContext): Constraint {
  return {
    target: CAMERA,
    props: ["x", "y", "rotate", "scaleX", "scaleY", "skew"],
    start: 0,
    end: ctx.frames,
    solve: (frame, read) => {
      const view = readCameraView(read, frame, ctx);
      const m = decompose(cameraMatrix(view, ctx));
      return { x: m.x, y: m.y, rotate: m.rotate, scaleX: m.scaleX, scaleY: m.scaleY, skew: flatView(view) || Math.abs(m.skew) < 1e-9 ? 0 : m.skew };
    },
  };
}

/**
 * Where a layer sits under the camera so it reads as `depth` behind the board (negative: in front of it, toward the
 * viewer). A layer's own point p is drawn at scale * p + offset. Turning the camera slides deep layers against the
 * board (the parallax of a real turn), and zoom is read as the camera moving closer from `distance` pixels away, so
 * deep layers grow more slowly than the board on a push. `distance` Infinity keeps only the turn's parallax.
 */
export function parallaxLayer(view: CameraView, depth: number, ctx: Size, distance = 3 * Math.max(ctx.width, ctx.height)): { scale: number; offset: Pt } {
  const { board, depth: lean, away } = turned(view);
  const det = board[0] * board[3] - board[1] * board[2];
  // The board point that the camera shows where the depth axis lands: the deep layer slides by this much per pixel.
  const slide: Pt = [(board[3] * lean[0] - board[2] * lean[1]) / det, (-board[1] * lean[0] + board[0] * lean[1]) / det];
  const zoom = finite(view.zoom, 1);
  const eye = Number.isFinite(distance) && distance > 0 ? distance : Infinity;
  const scale = eye === Infinity ? 1 : eye / Math.max(0.1 * eye, eye + zoom * away * depth);
  const look: Pt = [finite(view.panX, ctx.width / 2), finite(view.panY, ctx.height / 2)];
  return { scale, offset: [(1 - scale) * look[0] + scale * depth * slide[0], (1 - scale) * look[1] + scale * depth * slide[1]] };
}

/** Holds a group under the camera at a depth, from its own place and size, every frame. */
export function parallaxConstraint(target: string, depth: number, ctx: CompileContext, distance?: number): Constraint {
  return {
    target,
    props: ["x", "y", "scaleX", "scaleY"],
    start: 0,
    end: ctx.frames,
    solve: (frame, read, own) => {
      const { scale, offset } = parallaxLayer(readCameraView(read, frame, ctx), depth, ctx, distance);
      const mine = (prop: string, d: number) => finite(own(prop), d);
      return { x: scale * mine("x", 0) + offset[0], y: scale * mine("y", 0) + offset[1], scaleX: scale * mine("scaleX", 1), scaleY: scale * mine("scaleY", 1) };
    },
  };
}

export const CAMERA_BEHAVIORS: Record<string, Behavior> = {
  // Holds a part at a depth behind the board, so it slides against the board as the camera turns and grows more slowly
  // on a push: a backdrop that feels far away, or (negative) a near layer that feels close. From when it starts on.
  // args: depth (a share of the frame's longer side, -0.9 to 3; 0.4 is a backdrop, -0.2 a near layer), distance (how
  // far away the camera stands, in the same shares, 3 by default)
  parallax: ({ target, start, args, ctx, tools }) => {
    const depth = typeof args.depth === "number" ? args.depth : 0.4;
    const far = typeof args.distance === "number" ? args.distance : 3;
    if (!(depth >= -0.9 && depth <= 3)) throw new Error(`parallax depth is a share of the frame's longer side, from -0.9 to 3, not ${args.depth}`);
    if (!(far > 0) || depth <= -far) throw new Error(`parallax distance is how far away the camera stands, more than the depth in front of the board, not ${args.distance}`);
    const side = Math.max(ctx.width, ctx.height);
    tools.constrain({ ...parallaxConstraint(target, depth * side, ctx, far * side), start });
    return [];
  },
};

export function frameCameraBounds(box: CameraBounds, ctx: Pick<CompileContext, "width" | "height">, maxZoom = 3, margin = 0.08): CameraView {
  return {
    panX: (box.x0 + box.x1) / 2,
    panY: (box.y0 + box.y1) / 2,
    zoom: Math.min(maxZoom, ctx.width * (1 - 2 * margin) / Math.max(1, box.x1 - box.x0), ctx.height * (1 - 2 * margin) / Math.max(1, box.y1 - box.y0)),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Framing checks. The frame's margin is a share of its width at the sides and of its height at top and bottom, as in
// frameCameraBounds.

const corners = (b: CameraBounds): Pt[] => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
const spread = (pts: Pt[]) => {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
const invert2 = (m: Mat): Mat => {
  const det = m[0] * m[3] - m[1] * m[2];
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, 0, 0];
};

/** The four scene points at the screen's corners, clockwise from the top left. */
export function cameraViewport(view: CameraView, ctx: Size): Pt[] {
  const back = invert2(cameraLens(view));
  const zoom = Math.max(1e-9, finite(view.zoom, 1));
  const look: Pt = [finite(view.panX, ctx.width / 2), finite(view.panY, ctx.height / 2)];
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pt[]).map(([sx, sy]) => {
    const p = apply(back, [(sx * ctx.width) / 2 / zoom, (sy * ctx.height) / 2 / zoom]);
    return [look[0] + p[0], look[1] + p[1]];
  });
}

/** Whether a scene box shows whole inside the frame's margin. */
export function viewFrames(view: CameraView, box: CameraBounds, ctx: Size, margin = 0.08, slack = 1e-6): boolean {
  const m = cameraMatrix(view, ctx);
  const s = spread(corners(box).map((p) => apply(m, p)));
  return s.x0 >= ctx.width * margin - slack && s.x1 <= ctx.width * (1 - margin) + slack && s.y0 >= ctx.height * margin - slack && s.y1 <= ctx.height * (1 - margin) + slack;
}

/** Whether everything the frame shows lies on the canvas, so no empty space past its edge comes into view. */
export function viewOnCanvas(view: CameraView, canvas: CameraBounds, ctx: Size, slack = 1e-6): boolean {
  const s = spread(cameraViewport(view, ctx));
  return s.x0 >= canvas.x0 - slack && s.x1 <= canvas.x1 + slack && s.y0 >= canvas.y0 - slack && s.y1 <= canvas.y1 + slack;
}

/** The closest the camera can come, at its angles, with the box still whole inside the margin. */
export function fitCameraZoom(view: CameraAngles, box: CameraBounds, ctx: Size, margin = 0.08): number {
  const s = spread(corners(box).map((p) => apply(cameraLens(view), p)));
  const [w, h] = [s.x1 - s.x0, s.y1 - s.y0];
  return Math.min(w > 0 ? (ctx.width * (1 - 2 * margin)) / w : Infinity, h > 0 ? (ctx.height * (1 - 2 * margin)) / h : Infinity);
}

/** The farthest the camera can stand back, at its angles, with everything it shows still on the canvas. */
export function fillCameraZoom(view: CameraAngles, canvas: CameraBounds, ctx: Size): number {
  const reach = spread(cameraViewport({ ...view, panX: 0, panY: 0, zoom: 1 }, ctx));
  const [cw, ch] = [canvas.x1 - canvas.x0, canvas.y1 - canvas.y0];
  return Math.max(cw > 0 ? (reach.x1 - reach.x0) / cw : Infinity, ch > 0 ? (reach.y1 - reach.y0) / ch : Infinity);
}

/** The camera angles that show a flat ground plan as the projection of geometry.ts's isoProject draws it. */
export const isoCameraAngles = (angleDeg = 45, pitchDeg = (Math.atan(Math.SQRT2) * 180) / Math.PI): CameraAngles => ({ orbit: angleDeg, pitch: pitchDeg });

// One side of a line, n . p <= d, for finding the nearest place that keeps every rule.
type Half = { n: Pt; d: number };
const holds = (p: Pt, hs: Half[], eps: number) => hs.every((h) => h.n[0] * p[0] + h.n[1] * p[1] <= h.d + eps);

// The nearest point to q that keeps every half-plane, exactly: it is q itself, on one boundary, or where two meet.
function nearestKeeping(q: Pt, hs: Half[], eps: number): Pt | undefined {
  if (holds(q, hs, eps)) return q;
  let best: Pt | undefined;
  let gap = Infinity;
  const consider = (p: Pt) => {
    const g = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (g < gap && holds(p, hs, eps)) [best, gap] = [p, g];
  };
  for (const h of hs) {
    const len2 = h.n[0] * h.n[0] + h.n[1] * h.n[1];
    if (len2 === 0) continue;
    const over = (h.n[0] * q[0] + h.n[1] * q[1] - h.d) / len2;
    consider([q[0] - over * h.n[0], q[1] - over * h.n[1]]);
  }
  for (let i = 0; i < hs.length; i++) {
    for (let j = i + 1; j < hs.length; j++) {
      const [a, b] = [hs[i]!, hs[j]!];
      const det = a.n[0] * b.n[1] - a.n[1] * b.n[0];
      if (Math.abs(det) < 1e-12) continue;
      consider([(a.d * b.n[1] - a.n[1] * b.d) / det, (a.n[0] * b.d - a.d * b.n[0]) / det]);
    }
  }
  return best;
}

// A range as two half-planes along a direction; a range that cannot be met closes to its middle.
const between = (n: Pt, lo: number, hi: number): Half[] => {
  const [a, b] = lo <= hi ? [lo, hi] : [(lo + hi) / 2, (lo + hi) / 2];
  return [{ n, d: b }, { n: [-n[0], -n[1]], d: -a }];
};

/**
 * The view nearest to the one asked for whose frame keeps `subject` whole inside the margin and never shows past the
 * edge of `canvas`, so any frame it lands on looks composed when paused. Angles are kept; only zoom and pan move.
 * When both cannot hold (the subject is too large for the canvas at any zoom that fits it), the subject stays whole
 * and the canvas sits centered in the frame, so the empty space is even on both sides.
 */
export function clampCameraView(view: CameraView, subjectBox: CameraBounds | undefined, canvasBounds: CameraBounds | undefined, ctx: Size, margin = 0.08): CameraView {
  const lens = cameraLens(view);
  const m = Math.max(0, Math.min(0.49, finite(margin, 0.08)));
  let zoom = Math.max(1e-6, finite(view.zoom, 1));
  const look: Pt = [finite(view.panX, ctx.width / 2), finite(view.panY, ctx.height / 2)];
  // Zoom first: close enough that the frame fits on the canvas, far enough that the subject fits in the frame.
  const reach = canvasBounds ? spread(cameraViewport({ ...view, panX: 0, panY: 0, zoom: 1 }, ctx)) : undefined;
  if (canvasBounds) zoom = Math.max(zoom, fillCameraZoom(view, canvasBounds, ctx));
  if (subjectBox) zoom = Math.min(zoom, fitCameraZoom(view, subjectBox, ctx, m));
  if (!Number.isFinite(zoom) || zoom <= 0) zoom = Math.max(1e-6, finite(view.zoom, 1));

  const scale = Math.max(1, ...[subjectBox, canvasBounds].flatMap((b) => (b ? [Math.abs(b.x0), Math.abs(b.x1), Math.abs(b.y0), Math.abs(b.y1)] : [])));
  const eps = 1e-9 * scale;
  const onCanvas: Half[] = [];
  if (canvasBounds && reach) {
    onCanvas.push(...between([1, 0], canvasBounds.x0 - reach.x0 / zoom, canvasBounds.x1 - reach.x1 / zoom));
    onCanvas.push(...between([0, 1], canvasBounds.y0 - reach.y0 / zoom, canvasBounds.y1 - reach.y1 / zoom));
  }
  const framed: Half[] = [];
  if (subjectBox) {
    // In screen terms the subject's corners, less the look point's own image, must sit inside the margin.
    const s = spread(corners(subjectBox).map((p) => apply(lens, p)));
    const [hx, hy] = [(ctx.width * (1 - 2 * m)) / 2 / zoom, (ctx.height * (1 - 2 * m)) / 2 / zoom];
    framed.push(...between([lens[0], lens[2]], s.x1 - hx, s.x0 + hx));
    framed.push(...between([lens[1], lens[3]], s.y1 - hy, s.y0 + hy));
  }
  let at = nearestKeeping(look, [...framed, ...onCanvas], eps);
  if (!at) {
    // Keep the subject whole, as near the canvas as it can come: the nearest pair of points of the two regions.
    const reachable = (hs: Half[]) => {
      const out: Pt[] = [];
      for (let i = 0; i < hs.length; i++) {
        for (let j = i + 1; j < hs.length; j++) {
          const [a, b] = [hs[i]!, hs[j]!];
          const det = a.n[0] * b.n[1] - a.n[1] * b.n[0];
          if (Math.abs(det) < 1e-12) continue;
          const p: Pt = [(a.d * b.n[1] - a.n[1] * b.d) / det, (a.n[0] * b.d - a.d * b.n[0]) / det];
          if (holds(p, hs, eps)) out.push(p);
        }
      }
      return out;
    };
    let gap = Infinity;
    for (const p of reachable(framed)) {
      const q = nearestKeeping(p, onCanvas, eps) ?? p;
      const g = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (g < gap - eps) [gap, at] = [g, p];
    }
    for (const c of reachable(onCanvas)) {
      const p = nearestKeeping(c, framed, eps);
      if (!p) continue;
      const g = Math.hypot(p[0] - c[0], p[1] - c[1]);
      if (g < gap - eps) [gap, at] = [g, p];
    }
    at ??= nearestKeeping(look, framed, eps) ?? look;
  }
  return { ...view, panX: at[0], panY: at[1], zoom };
}
