// Camera moves with a shape: a dolly, a pan along an arc, an orbit, a crane pulling back, a slow drifting push. Each is
// a pure function of the frame, so any frame can be paused on, and each comes as tracks (exact at every frame) and as
// the same motion written as scene steps. No move overshoots: every ease here only ever goes forward, zoom changes at
// an even rate to the eye (it moves in proportion, not in pixels), and a point the move holds still on screen stays
// exactly still. Given a subject and a canvas, every frame of the move is checked: the subject stays whole inside the
// margin and the frame never shows past the canvas edge. A move that would break that is first made gentler, and only
// as a last resort is a frame pulled back into place (clampCameraView), which can leave a slight change of pace there.
import { EASES } from "../core/ease.ts";
import type { CompileContext, Key, Step, Track, Value } from "../core/types.ts";
import { CAMERA, cameraLens, clampCameraView, fillCameraZoom, fitCameraZoom, viewFrames, viewOnCanvas, type CameraBounds, type CameraView } from "./camera.ts";
import type { Pt } from "./geometry.ts";
import { apply, type Mat } from "./matrix.ts";

type Size = Pick<CompileContext, "width" | "height">;
export type FullView = Required<CameraView>;
export type CameraFeel = "linear" | "smooth" | "in" | "out" | "glide" | "drift";
export type PathTiming = { start?: number; frames: number; feel?: string };
export type PathFraming = { subject?: CameraBounds; canvas?: CameraBounds; margin?: number };
export type PathOptions = PathTiming & PathFraming;
// `adjusted` lists the frames the last-resort hold had to pull into framing; empty when the move's own shape held.
export type CameraPath = { start: number; frames: number; view: (frame: number) => FullView; tracks: Track[]; steps: Step[]; adjusted: number[] };
export type PathMiss = { frame: number; framed: boolean; onCanvas: boolean };

const PROPS = ["panX", "panY", "zoom", "tilt", "pitch", "yaw", "orbit"] as const;
const ANGLES = ["tilt", "pitch", "yaw", "orbit"] as const;
const finite = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
// Zoom in proportion: equal steps of time make equal ratios of size.
const ratio = (a: number, b: number, t: number) => (t <= 0 ? a : t >= 1 ? b : a * (b / a) ** t);

// Velocity rises smoothly over the first quarter, holds, and settles over the last quarter: a hand-cranked drift.
function shoulders(t: number, s = 0.25): number {
  const v = 1 / (1 - s);
  const rise = (x: number) => v * s * (x ** 3 - x ** 4 / 2); // the integral of smoothstep, so acceleration is continuous
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (t < s) return rise(t / s);
  if (t > 1 - s) return 1 - rise((1 - t) / s);
  return v * (s / 2 + (t - s));
}
const CURVES: Record<CameraFeel, (t: number) => number> = {
  linear: EASES.linear,
  smooth: EASES.smooth,
  in: EASES.in,
  out: EASES.out,
  glide: (t) => t * t * t * (t * (6 * t - 15) + 10), // still at both ends in speed and in acceleration
  drift: (t) => shoulders(t),
};

/** The ease for a feel that never overshoots; any other name, overshooting ones included, falls back. */
export function cameraEase(feel: string | undefined, fallback: CameraFeel = "glide"): (t: number) => number {
  const curve = feel && feel in CURVES ? CURVES[feel as CameraFeel] : CURVES[fallback];
  return (t) => curve(clamp01(t));
}

export const fullView = (v: CameraView, ctx: Size): FullView => ({
  panX: finite(v.panX, ctx.width / 2), panY: finite(v.panY, ctx.height / 2), zoom: Math.max(1e-6, finite(v.zoom, 1)),
  tilt: finite(v.tilt, 0), pitch: finite(v.pitch, 0), yaw: finite(v.yaw, 0), orbit: finite(v.orbit, 0),
});

const inverse = (m: Mat): Mat => {
  const det = m[0] * m[3] - m[1] * m[2];
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, 0, 0];
};
// Where scene point p sits on screen, as an offset from the frame's middle.
const offsetOf = (v: FullView, p: Pt): Pt => {
  const q = apply(cameraLens(v), [p[0] - v.panX, p[1] - v.panY]);
  return [q[0] * v.zoom, q[1] * v.zoom];
};
// The look point that puts scene point p at screen offset s, for these angles and zoom.
const lookFor = (v: Omit<FullView, "panX" | "panY">, p: Pt, s: Pt): Pt => {
  const q = apply(inverse(cameraLens(v)), [s[0] / v.zoom, s[1] / v.zoom]);
  return [p[0] - q[0], p[1] - q[1]];
};
const centerOf = (b: CameraBounds): Pt => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
const sameAngles = (a: FullView, b: FullView) => ANGLES.every((k) => Math.abs(a[k] - b[k]) < 1e-9);

/**
 * A move between two views that holds one scene point on a straight screen line, so nothing swims. Between views at
 * the same angles but different zoom that point is the move's still center: everything slides straight out from it
 * (or in toward it), so whatever both ends show stays in frame the whole way. Otherwise it is `anchor` (by default
 * the end view's look point, which arrives at the middle of the frame).
 */
function anchored(from: FullView, to: FullView, anchor?: Pt): (e: number, angles?: number) => FullView {
  const still = sameAngles(from, to) && Math.abs(to.zoom - from.zoom) > 1e-6 * from.zoom;
  const p: Pt = still
    ? [(to.zoom * to.panX - from.zoom * from.panX) / (to.zoom - from.zoom), (to.zoom * to.panY - from.zoom * from.panY) / (to.zoom - from.zoom)]
    : (anchor ?? [to.panX, to.panY]);
  const [s0, s1] = [offsetOf(from, p), offsetOf(to, p)];
  return (e, angles = e) => {
    if (e <= 0 && angles <= 0) return from;
    if (e >= 1 && angles >= 1) return to;
    const v = { zoom: ratio(from.zoom, to.zoom, e), tilt: lerp(from.tilt, to.tilt, angles), pitch: lerp(from.pitch, to.pitch, angles), yaw: lerp(from.yaw, to.yaw, angles), orbit: lerp(from.orbit, to.orbit, angles) };
    const look = lookFor(v, p, [lerp(s0[0], s1[0], e), lerp(s0[1], s1[1], e)]);
    return { ...v, panX: look[0], panY: look[1] };
  };
}

/** Every frame of a path at which the subject leaves the margin or the frame shows past the canvas. */
export function checkCameraPath(view: (frame: number) => CameraView, start: number, frames: number, ctx: Size, framing: PathFraming): PathMiss[] {
  const misses: PathMiss[] = [];
  const margin = framing.margin ?? 0.08;
  for (let f = start; f <= start + frames; f++) {
    const v = view(f);
    const framed = !framing.subject || viewFrames(v, framing.subject, ctx, margin);
    const onCanvas = !framing.canvas || viewOnCanvas(v, framing.canvas, ctx);
    if (!framed || !onCanvas) misses.push({ frame: f, framed, onCanvas });
  }
  return misses;
}

// One linear key a frame, without the keys a straight line through their neighbours already gives.
function keysOf(values: number[], start: number): Key[] {
  const keys: Key[] = [];
  values.forEach((value, i) => {
    const [a, b] = [keys.at(-2), keys.at(-1)];
    if (a && b) {
      const at = start + i;
      const guess = (a.value as number) + (((value - (a.value as number)) * (b.at - a.at)) / (at - a.at));
      if (Math.abs(guess - (b.value as number)) <= 1e-9 * Math.max(1, Math.abs(value))) keys.pop();
    }
    keys.push({ at: start + i, value, ease: "linear" });
  });
  return keys;
}

// The same keys as steps: each run between two keys is one straight change, so the compiled scene matches the tracks.
function stepsOf(tracks: Track[]): Step[] {
  const byRun = new Map<string, Step>();
  for (const t of tracks) {
    for (let i = 1; i < t.keys.length; i++) {
      const [a, b] = [t.keys[i - 1]!, t.keys[i]!];
      const id = `${a.at}:${b.at - a.at}`;
      const step = byRun.get(id) ?? byRun.set(id, { at: a.at, move: { frames: b.at - a.at, ease: "linear" }, set: { [CAMERA]: {} } }).get(id)!;
      (step.set![CAMERA] as Record<string, Value>)[t.prop] = b.value;
    }
  }
  return [...byRun.values()].sort((x, y) => (x.at as number) - (y.at as number));
}

// Turns a shape over progress into a finished path: timing, the last-resort hold on framing, tracks and steps.
function finish(shape: (t: number) => FullView, ctx: Size, opts: PathOptions): CameraPath {
  const start = Math.max(0, Math.round(finite(opts.start, 0)));
  const frames = Math.max(1, Math.round(finite(opts.frames, 1)));
  const framing = !!(opts.subject || opts.canvas);
  const raw = (f: number) => shape(clamp01((f - start) / frames));
  const adjusted: number[] = [];
  const held = (f: number): FullView => {
    const v = raw(f);
    if (!framing) return v;
    const ok = (!opts.subject || viewFrames(v, opts.subject, ctx, opts.margin ?? 0.08)) && (!opts.canvas || viewOnCanvas(v, opts.canvas, ctx));
    if (ok) return v;
    adjusted.push(f);
    return { ...v, ...clampCameraView(v, opts.subject, opts.canvas, ctx, opts.margin ?? 0.08) } as FullView;
  };
  const sampled = Array.from({ length: frames + 1 }, (_, i) => held(start + i));
  const view = (frame: number) => sampled[Math.max(0, Math.min(frames, Math.round(frame) - start))]!;
  const tracks: Track[] = [];
  for (const prop of PROPS) {
    const values = sampled.map((v) => v[prop]);
    const angle = (ANGLES as readonly string[]).includes(prop);
    if (angle && values.every((v) => v === 0)) continue;
    tracks.push({ target: CAMERA, prop, keys: keysOf(values, start) });
  }
  return { start, frames, view, tracks, steps: stepsOf(tracks), adjusted };
}

// The largest share k in [0, 1] of a move's flourish that keeps every frame framed, by halving.
function largestSafe(make: (k: number) => (t: number) => FullView, ctx: Size, opts: PathOptions): (t: number) => FullView {
  if (!opts.subject && !opts.canvas) return make(1);
  const frames = Math.max(1, Math.round(finite(opts.frames, 1)));
  const passes = (k: number) => checkCameraPath((f) => make(k)(f / frames), 0, frames, ctx, opts).length === 0;
  if (passes(1)) return make(1);
  if (!passes(0)) return make(0);
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (passes(mid)) lo = mid;
    else hi = mid;
  }
  return make(lo);
}

// Where a move ends: as asked, or the nearest view to it that keeps the framing.
const landing = (to: CameraView, ctx: Size, opts: PathFraming): FullView =>
  fullView(opts.subject || opts.canvas ? clampCameraView(fullView(to, ctx), opts.subject, opts.canvas, ctx, opts.margin ?? 0.08) : to, ctx);

/** A straight push in or pull out between two views, with its still center held still. */
export function dollyPath(from: CameraView, to: CameraView, ctx: Size, opts: PathOptions): CameraPath {
  const [a, b] = [fullView(from, ctx), landing(to, ctx, opts)];
  const ease = cameraEase(opts.feel, "glide");
  const move = anchored(a, b, opts.subject ? centerOf(opts.subject) : undefined);
  return finish((t) => move(ease(t)), ctx, opts);
}

/**
 * A pan whose look point travels a circular arc instead of a straight line, bowing to the left of the travel by
 * `bow` times the distance (negative bows right; at most half, a half circle). `bank` rolls the frame into the
 * turn by that many degrees at its middle and back out, as a camera on a curved track leans. Both are reduced as far as needed to keep the framing.
 */
export function arcPanPath(from: CameraView, to: CameraView, ctx: Size, opts: PathOptions & { bow?: number; bank?: number }): CameraPath {
  const [a, b] = [fullView(from, ctx), landing(to, ctx, opts)];
  const ease = cameraEase(opts.feel, "glide");
  const base = anchored(a, b, opts.subject ? centerOf(opts.subject) : undefined);
  const [dx, dy] = [b.panX - a.panX, b.panY - a.panY];
  const chord = Math.hypot(dx, dy);
  const bow = Math.max(-0.5, Math.min(0.5, finite(opts.bow, 0.12)));
  const bank = finite(opts.bank, 0);
  const make = (k: number) => {
    const h = bow * k * chord;
    const [nx, ny] = chord > 0 ? [dy / chord, -dx / chord] : [0, 0];
    // The circle through both ends and the bow's top, as its height over the chord.
    const radius = h ? (chord * chord) / 4 / Math.abs(h) / 2 + Math.abs(h) / 2 : 0;
    const rise = (x: number) => (h ? Math.sign(h) * (Math.sqrt(Math.max(0, radius * radius - x * x)) - (radius - Math.abs(h))) : 0);
    return (t: number): FullView => {
      const e = ease(t);
      const v = base(e);
      if (!chord) return v;
      const along = clamp01(((v.panX - a.panX) * dx + (v.panY - a.panY) * dy) / (chord * chord));
      const lift = rise((along - 0.5) * chord);
      return { ...v, panX: v.panX + nx * lift, panY: v.panY + ny * lift, tilt: v.tilt - bank * k * Math.sign(bow || 1) * Math.sin(Math.PI * e) };
    };
  };
  return finish(largestSafe(make, ctx, opts), ctx, opts);
}

/**
 * Circles the subject: `sweep` degrees of orbit about the board's normal (it reads as circling once the board is
 * tipped, pitch above 0), easing yaw and pitch to the values given on the way. The pivot (`around`, else the
 * subject's middle, else the look point) stays where it is on screen. If the subject would leave the margin as it
 * turns the camera eases back while it circles, and if the canvas edge would come into view it eases in, each by no
 * more than it must.
 */
export function orbitPath(view: CameraView, ctx: Size, opts: PathOptions & { sweep?: number; yaw?: number; pitch?: number; around?: Pt }): CameraPath {
  const a = fullView(view, ctx);
  const ease = cameraEase(opts.feel, "drift");
  const pivot: Pt = opts.around ?? (opts.subject ? centerOf(opts.subject) : [a.panX, a.panY]);
  const held = offsetOf(a, pivot);
  const end = { tilt: a.tilt, pitch: finite(opts.pitch, a.pitch), yaw: finite(opts.yaw, a.yaw), orbit: a.orbit + finite(opts.sweep, 30) };
  // The zoom the turn needs: close enough at every angle to keep the canvas filled, far enough to keep the subject
  // whole. k = 1 lands on the least change from the start that satisfies both at the sampled angles; smaller k goes
  // further the same way, for a turn whose tightest moment falls between samples or before the zoom has arrived.
  const angleAt = (e: number) => ({ ...a, ...Object.fromEntries(ANGLES.map((p) => [p, lerp(a[p], end[p], e)])) });
  const turns = Array.from({ length: 13 }, (_, i) => angleAt(i / 12));
  const need = opts.canvas ? Math.max(...turns.map((v) => fillCameraZoom(v, opts.canvas!, ctx))) : 0;
  const fit = opts.subject ? Math.min(...turns.map((v) => fitCameraZoom(v, opts.subject!, ctx, opts.margin ?? 0.08))) : Infinity;
  const least = Math.min(fit, Math.max(need, a.zoom));
  const make = (k: number) => {
    const last = least > a.zoom ? least * (2 - k) : least < a.zoom ? least * (0.1 + 0.9 * k) : a.zoom;
    return (t: number): FullView => {
      const e = ease(t);
      const v = { zoom: ratio(a.zoom, last, e), tilt: lerp(a.tilt, end.tilt, e), pitch: lerp(a.pitch, end.pitch, e), yaw: lerp(a.yaw, end.yaw, e), orbit: lerp(a.orbit, end.orbit, e) };
      const look = lookFor(v, pivot, held);
      return { ...v, panX: look[0], panY: look[1] };
    };
  };
  return finish(largestSafe(make, ctx, opts), ctx, opts);
}

/**
 * Rises and pulls back to reveal `reveal` (by default the canvas, else the subject): zoom leads and the rise follows
 * a fifth of the move later, which is what gives a crane its lift. `rise` is the change of pitch in degrees; by
 * default a tipped board turns up to 20 degrees toward overhead and a flat one stays flat. The subject's middle
 * travels a straight screen line from where it starts to where the reveal puts it.
 */
export function cranePullback(view: CameraView, ctx: Size, opts: PathOptions & { reveal?: CameraBounds; rise?: number }): CameraPath {
  const a = fullView(view, ctx);
  const ease = cameraEase(opts.feel, "glide");
  const rise = finite(opts.rise, a.pitch > 0 ? -Math.min(a.pitch, 20) : 0);
  const angles = { tilt: a.tilt, pitch: Math.max(-80, Math.min(80, a.pitch + rise)), yaw: a.yaw, orbit: a.orbit };
  const reveal = opts.reveal ?? opts.canvas ?? opts.subject;
  const goal: CameraView = reveal
    ? { ...angles, panX: centerOf(reveal)[0], panY: centerOf(reveal)[1], zoom: Math.min(a.zoom, fitCameraZoom(angles, reveal, ctx, opts.margin ?? 0.08)) }
    : { ...angles, panX: a.panX, panY: a.panY, zoom: a.zoom / 2 };
  const b = landing(goal, ctx, opts);
  const pulled: FullView = { ...b, zoom: Math.min(b.zoom, a.zoom) };
  const move = anchored(a, pulled, opts.subject ? centerOf(opts.subject) : [a.panX, a.panY]);
  const lag = 0.2;
  return finish((t) => move(ease(t), ease((t - lag) / (1 - lag))), ctx, opts);
}

/**
 * A slow push that drifts: zoom grows by `push` (0.06 is six percent) toward `toward` (else the subject's middle, else
 * the look point) while that point drifts across the frame by `drift`, as shares of the frame's width and height.
 * The push stops short of cropping the subject, and the drift shrinks as far as the framing needs.
 */
export function driftPush(view: CameraView, ctx: Size, opts: PathOptions & { push?: number; drift?: Pt; toward?: Pt }): CameraPath {
  const a = fullView(view, ctx);
  const ease = cameraEase(opts.feel, "drift");
  const toward: Pt = opts.toward ?? (opts.subject ? centerOf(opts.subject) : [a.panX, a.panY]);
  const goal = a.zoom * (1 + Math.max(-0.9, finite(opts.push, 0.06)));
  const last = opts.subject ? Math.min(goal, Math.max(a.zoom, fitCameraZoom(a, opts.subject, ctx, opts.margin ?? 0.08))) : goal;
  const drift: Pt = [finite(opts.drift?.[0], 0) * ctx.width, finite(opts.drift?.[1], 0) * ctx.height];
  const s0 = offsetOf(a, toward);
  const make = (k: number) => (t: number): FullView => {
    const e = ease(t);
    const v = { zoom: ratio(a.zoom, lerp(a.zoom, last, Math.min(1, 2 * k)), e), tilt: a.tilt, pitch: a.pitch, yaw: a.yaw, orbit: a.orbit };
    const kd = Math.max(0, 2 * k - 1); // the drift gives way first, then the push
    const look = lookFor(v, toward, [s0[0] + drift[0] * kd * e, s0[1] + drift[1] * kd * e]);
    return { ...v, panX: look[0], panY: look[1] };
  };
  return finish(largestSafe(make, ctx, opts), ctx, opts);
}
