// Plans from the expanded scene, so kit geometry, word timing and parent transforms share the renderer's coordinates.
//
// Every frame the camera settles on must read as a composed still, as if the video were paused there: each subject in
// view is whole, the newest arrival sits inside the framing margin, a board that already fits the frame is never
// shown smaller than it was laid out, and a move that would change nothing is not made.
import { compile, when } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import { featureEnabled } from "../core/features.ts";
import type { CompileContext, Ease, NodeSpec, Props, Resolved, SceneDoc, Step } from "../core/types.ts";
import { CAMERA, cameraProps, frameCameraBounds, usesCamera, type CameraBounds, type CameraView } from "./camera.ts";
import { parseSvgPath, polyline, svgPathBounds as pathBounds, type Pt } from "./geometry.ts";
import { apply, IDENTITY, invert, local, mul, type Mat } from "./matrix.ts";

export type AutoCameraStyle = {
  // A camera feel names a choreography (cameraFeels()); a non-overshooting easing name keeps the plain choreography
  // with that easing; anything else falls back to the plain choreography with smooth motion.
  feel?: string;
  // How much closer a push-in must get to be worth making: a ratio of zooms when at least 1 (1.25 is a quarter
  // closer), or a fraction over the current zoom when below 1 (0.25 is the same push).
  minZoomGain?: number;
  holdFrames?: number;
  zoomGapFrames?: number;
  endPullback?: boolean;
  maxZoom?: number;
  moveFrames?: number;
  // A drafting projection, read by the orbit feel: how far the board tips back (degrees, 0 to 40), how far the camera
  // leans, alternating side to side across focus beats (degrees, -15 to 15), and how far it swings around the board
  // between them (degrees, 0 to 35).
  pitch?: number;
  tilt?: number;
  orbit?: number;
  // A slow, steady push during a long settled hold, as a share of zoom per second (0 to 0.15).
  drift?: number;
  // Subjects laid out running past the frame's edge mean to be cropped by it: the camera frames only the part of them
  // inside the frame, and never pulls back to show them whole.
  bleed?: boolean;
};
export type CameraBeat = { at: number; ids: string[] };

// How a feel moves. `lead` starts a move that share of its length early, so the camera lands as the subject does.
// `pace` lengthens a long trip and shortens a short one. `projected` tips the board into a drafting projection and
// swings around it beat by beat. `drift` is the default slow push during long holds.
export type CameraChoreography = { ease: Ease; lead: number; pace: number; projected: boolean; drift: number };

const PLAIN: CameraChoreography = { ease: "smooth", lead: 0, pace: 0, projected: false, drift: 0 };
const CRISP: CameraChoreography = { ease: "out", lead: 0.5, pace: 0, projected: false, drift: 0 };
const CHOREOGRAPHY: Record<string, CameraChoreography> = {
  // A traveling camera across a growing board: long trips take longer, reading holds between, an overview at the end.
  travel: { ease: "smooth", lead: 0, pace: 0.6, projected: false, drift: 0 },
  // A drafting table seen from above and to the side: tipped back, leaning and swinging a little at each beat.
  orbit: { ease: "smooth", lead: 0, pace: 0.3, projected: true, drift: 0 },
  // Unhurried editorial moves, with a slow push while a frame holds.
  glide: { ease: "smooth", lead: 0, pace: 0, projected: false, drift: 0.04 },
  // Crisp arrivals that land with the subject.
  snappy: CRISP,
  step: CRISP,
  panel: CRISP,
};
const PASSTHROUGH: Ease[] = ["linear", "in", "out"];

/** The feels the planner choreographs, each distinct; any other feel moves the plain way. */
export const cameraFeels = (): string[] => Object.keys(CHOREOGRAPHY);

export function choreographyOf(feel: string | undefined): CameraChoreography {
  if (feel && Object.hasOwn(CHOREOGRAPHY, feel)) return CHOREOGRAPHY[feel]!;
  return PASSTHROUGH.includes(feel as Ease) ? { ...PLAIN, ease: feel as Ease } : PLAIN;
}

// Anchor each cluster to its first arrival: a long stagger must not chain into one endless beat.
export function clusterCameraBeats(arrivals: { at: number; id: string }[], windowFrames: number): CameraBeat[] {
  const beats: CameraBeat[] = [];
  for (const arrival of [...arrivals].sort((a, b) => a.at - b.at)) {
    const previous = beats.at(-1);
    if (previous && arrival.at - previous.at <= windowFrames) previous.ids.push(arrival.id);
    else beats.push({ at: arrival.at, ids: [arrival.id] });
  }
  return beats;
}
const number = (v: unknown, fallback: number) => typeof v === "number" && Number.isFinite(v) ? v : fallback;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const union = (boxes: CameraBounds[]): CameraBounds | undefined => boxes.length ? {
  x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)),
  x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)),
} : undefined;
const corners = (b: CameraBounds): Pt[] => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];

// --- SVG path bounds -------------------------------------------------------------------------------------------------

/**
 * The exact bounds of what an SVG path draws (M, L, H, V, C, S, Q, T, A, Z, absolute and relative), curve extremes
 * and arc extremes included, read by geometry.ts. `null` when it is well formed but draws nothing; `undefined` when it
 * is empty or cannot be read, so nobody frames around a guess.
 */
export function svgPathBounds(d: unknown): CameraBounds | null | undefined {
  if (typeof d !== "string" || !d.trim()) return undefined;
  const segs = parseSvgPath(d);
  if (!segs?.length) return undefined;
  // An arc that ends where it starts draws nothing, as the SVG rules say.
  if (!segs.some((s) => s.kind !== "move" && !(s.kind === "arc" && s.from[0] === s.to[0] && s.from[1] === s.to[1]))) return null;
  const b = pathBounds(d);
  return b ? { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 } : undefined;
}

// --- subjects --------------------------------------------------------------------------------------------------------

// Full subject bounds, including the part still being drawn, with opacity inherited down the tree. `words` collects
// the ids that are writing, which a paused frame must show whole and never leave out of the frame.
function subjects(roots: Resolved[], ctx: CompileContext, births: Map<string, number>, frame: number, words?: Set<string>): Map<string, CameraBounds> | undefined {
  const found = new Map<string, CameraBounds>();
  let unknown = false;
  const visit = (r: Resolved, parent: Mat, opacity: number) => {
    const p: Props = r.props;
    if (p.screen || frame < (births.get(r.id) ?? 0)) return;
    opacity *= number(p.opacity, 1);
    if (opacity <= 0.001) return;
    const m = mul(parent, local({ x: number(p.x, 0), y: number(p.y, 0), rotate: number(p.rotate, 0), skew: number(p.skew, 0), scaleX: number(p.scaleX, 1), scaleY: number(p.scaleY, 1) }));
    let points: Pt[] = [];
    if (r.kind === "path" && number(p.drawn, 1) > 0) {
      // The renderer draws `d` when a path has one, so it is measured first.
      if (typeof p.d === "string") {
        const box = svgPathBounds(p.d);
        if (box === undefined) unknown = true; // Never guess framing around a path that cannot be read.
        else if (box) points = corners(box);
      } else if (Array.isArray(p.points)) {
        // The control polygon encloses a smooth path, including its quadratic curves.
        points = polyline(p.points, false);
      } else unknown = true;
    } else if (r.kind === "text" && number(p.drawn, 1) > 0) {
      words?.add(r.id);
      const size = number(p.size, 60);
      const text = String(p.text ?? "");
      const measured = p.tw === undefined ? ctx.measure?.({ clusters: [text], font: String(p.font ?? ctx.theme.fonts.body), weight: number(p.weight, 400) }) : undefined;
      const w = number(p.tw, measured ? (measured.edges.at(-1) ?? 0) * size : text.length * size) + Math.max(0, text.length - 1) * Math.abs(number(p.tracking, 0));
      const h = Math.max(size * 1.3, measured ? (measured.ascent + measured.descent) * size : 0);
      const x = p.anchor === "start" ? 0 : p.anchor === "end" ? -w : -w / 2;
      // All four corners are needed when the text rotates or skews.
      points = corners({ x0: x, y0: -h / 2, x1: x + w, y1: h / 2 });
    } else if (r.kind === "image") {
      const w = number(p.w, 0) / 2, h = number(p.h, 0) / 2;
      points = corners({ x0: -w, y0: -h, x1: w, y1: h });
    }
    if (points.length) {
      const pad = Math.max(number(p.strokeWidth, 0), number(p.borderWidth, 0)) / 2;
      const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
      const world = corners({ x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad }).map((p) => apply(m, p));
      found.set(r.id, { x0: Math.min(...world.map((p) => p[0])), y0: Math.min(...world.map((p) => p[1])), x1: Math.max(...world.map((p) => p[0])), y1: Math.max(...world.map((p) => p[1])) });
    }
    for (const child of r.children) visit(child, m, opacity);
  };
  roots.forEach((r) => visit(r, IDENTITY, 1));
  return unknown ? undefined : found;
}

// --- views -----------------------------------------------------------------------------------------------------------

// A settled camera: where it looks, how close, and, for a projected feel, how it tips and leans.
type View = CameraView & { pitch?: number; tilt?: number };
const MARGIN = 0.42; // the framed half-width, as a share of the frame, that frameCameraBounds leaves
const EDGE = 0.5;
const BREATH = 0.46; // how far a slow push may carry a subject toward the edge

/** Returns the original document when disabled, manually framed, unmeasurable, or too short for a readable move. */
export function planAutoCamera(doc: SceneDoc, ctx: CompileContext, style: AutoCameraStyle = {}): SceneDoc {
  if (!featureEnabled("autoCamera", ctx.features) || usesCamera(doc)) return doc;
  const choreo = choreographyOf(style.feel);
  const move = Math.max(1, Math.round(number(style.moveFrames, ctx.fps * 0.8)));
  const hold = Math.max(0, Math.round(number(style.holdFrames, ctx.fps * 1.2)));
  const gap = Math.max(0, Math.round(number(style.zoomGapFrames, ctx.fps * 0.8)));
  const spacing = Math.max(hold, gap);
  const rawGain = Math.max(0, number(style.minZoomGain, 0.15));
  const ratio = rawGain >= 1 ? rawGain : 1 + rawGain;
  const maxZoom = Math.max(1, number(style.maxZoom, 3));
  const pitch = choreo.projected ? clamp(number(style.pitch, 16), 0, 40) : 0;
  const lean = choreo.projected ? clamp(number(style.tilt, 2.5), -15, 15) : 0;
  const swing = choreo.projected ? clamp(number(style.orbit, 12), 0, 35) : 0;
  const drift = clamp(number(style.drift, choreo.drift), 0, 0.15);
  const last = ctx.frames - 1;
  const pullback = style.endPullback !== false;
  const returnAt = last - move - hold;
  const latest = pullback ? returnAt - spacing - move : last - move - hold;
  if (latest < 0) return doc;
  const { width: W, height: H } = ctx;

  const births = new Map<string, number>();
  const kinds = Object.assign({}, ...(ctx.kits ?? []).map((kit) => kit.kinds)) as NonNullable<NonNullable<CompileContext["kits"]>[number]["kinds"]>;
  const expand = (node: NodeSpec, at: number): NodeSpec[] => {
    const make = kinds[node.kind];
    if (make && !["group", "path", "text", "image"].includes(node.kind)) return make(node, ctx).flatMap((part) => expand(part, at));
    births.set(node.id, at);
    return [node];
  };
  // enter=none intentionally has no opacity track; retain its authored birth separately.
  const expanded: SceneDoc = { ...doc, steps: doc.steps.map((step) => ({ ...step, ...(step.add ? { add: step.add.flatMap((node) => expand(node, when(step.at, ctx))) } : {}) })) };
  const scene = compile(expanded, ctx);
  const samples: Map<string, CameraBounds>[] = [];
  const arrivals: { at: number; id: string }[] = [];
  const words = new Set<string>();
  let previous = new Set<string>();
  for (let f = 0; f <= last; f++) {
    const sample = subjects(evaluate(scene, f), ctx, births, f, words);
    if (!sample) return doc;
    if (style.bleed) {
      for (const [id, b] of sample) {
        const inside = { x0: Math.max(0, b.x0), y0: Math.max(0, b.y0), x1: Math.min(W, b.x1), y1: Math.min(H, b.y1) };
        if (inside.x1 - inside.x0 < 1 || inside.y1 - inside.y0 < 1) sample.delete(id);
        else sample.set(id, inside);
      }
    }
    for (const id of sample.keys()) if (!previous.has(id)) arrivals.push({ at: f, id });
    previous = new Set(sample.keys());
    samples.push(sample);
  }
  const beats = clusterCameraBeats(arrivals, Math.max(1, Math.round(ctx.fps * 0.2)));
  // Each subject's bounds over a stretch of frames, so a subject that moves stays whole throughout.
  const each = (from: number, to: number) => {
    const out = new Map<string, CameraBounds>();
    for (let f = Math.max(0, from); f <= Math.min(last, to); f++) {
      for (const [id, b] of samples[f]!) out.set(id, union([...(out.has(id) ? [out.get(id)!] : []), b])!);
    }
    return out;
  };
  const envelope = (ids: Set<string> | undefined, from: number, to: number) => union([...each(from, to)].filter(([id]) => !ids || ids.has(id)).map(([, b]) => b));

  // Where a scene box lands on screen under a view, tipped and leaning included.
  const lens = (v: View): Mat => local({ x: 0, y: 0, rotate: v.tilt ?? 0, skew: 0, scaleX: v.zoom, scaleY: v.zoom * Math.max(0.05, Math.cos(((v.pitch ?? 0) * Math.PI) / 180)) });
  const screen = (box: CameraBounds, v: View): CameraBounds => {
    const m = lens(v);
    const pts = corners(box).map(([x, y]) => apply(m, [x - v.panX, y - v.panY])).map(([x, y]): Pt => [x + W / 2, y + H / 2]);
    return { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) };
  };
  // Within a share of the frame around its center; `EDGE` is the frame itself.
  const within = (box: CameraBounds, v: View, share: number, slack = 0.5) => {
    const s = screen(box, v);
    return s.x0 >= W * (0.5 - share) - slack && s.x1 <= W * (0.5 + share) + slack && s.y0 >= H * (0.5 - share) - slack && s.y1 <= H * (0.5 + share) + slack;
  };
  const overlaps = (box: CameraBounds, v: View) => {
    const s = screen(box, v);
    return s.x1 > 0.5 && s.x0 < W - 0.5 && s.y1 > 0.5 && s.y0 < H - 0.5;
  };
  // A subject wider or taller than the frame is a surface behind the subjects, never something to keep whole.
  const spans = (box: CameraBounds, v: View) => {
    const s = screen(box, v);
    return (s.x0 <= 0.5 && s.x1 >= W - 0.5) || (s.y0 <= 0.5 && s.y1 >= H - 0.5);
  };
  const cut = (box: CameraBounds, v: View) => overlaps(box, v) && !within(box, v, EDGE) && !spans(box, v);
  const fitsBoard = (box: CameraBounds) => box.x0 >= -0.5 && box.y0 >= -0.5 && box.x1 <= W + 0.5 && box.y1 <= H + 0.5;
  const home = (): View => ({ panX: W / 2, panY: H / 2, zoom: 1, ...(choreo.projected ? { pitch: 0, tilt: 0 } : {}) });
  const flat = (v: View): View => (choreo.projected ? { ...v, pitch: 0, tilt: 0 } : v);
  // Frame a box under a pose. A board that already fits the frame is never shown smaller than it was laid out.
  const fit = (box: CameraBounds, most: number, pose: { pitch?: number; tilt?: number } = {}): View => {
    const plain = frameCameraBounds(box, ctx, most);
    let view: View = flat(plain);
    if (choreo.projected && (pose.pitch || pose.tilt)) {
      const m = lens({ panX: 0, panY: 0, zoom: 1, ...pose });
      const [hw, hh] = [(box.x1 - box.x0) / 2, (box.y1 - box.y0) / 2];
      const pts = corners({ x0: -hw, y0: -hh, x1: hw, y1: hh }).map((p) => apply(m, p));
      const [ex, ey] = [Math.max(...pts.map((p) => Math.abs(p[0]))), Math.max(...pts.map((p) => Math.abs(p[1])))];
      const zoom = Math.min(most, (W * MARGIN) / Math.max(0.5, ex), (H * MARGIN) / Math.max(0.5, ey));
      if (zoom >= 1) view = { panX: plain.panX, panY: plain.panY, zoom, pitch: pose.pitch ?? 0, tilt: pose.tilt ?? 0 };
    }
    return view.zoom < 1 && fitsBoard(box) ? home() : view;
  };
  const same = (a: View, b: View) => Math.abs(a.zoom - b.zoom) <= 1e-6 && Math.abs(a.panX - b.panX) <= 1 && Math.abs(a.panY - b.panY) <= 1 && Math.abs((a.tilt ?? 0) - (b.tilt ?? 0)) <= 1e-6 && Math.abs((a.pitch ?? 0) - (b.pitch ?? 0)) <= 1e-6;

  // Swing sideways around the subject by the orbit, into the room the framing leaves, never past its margin.
  const swingAround = (v: View, box: CameraBounds, side: number): View => {
    if (!swing || v.zoom <= 1 + 1e-9) return v;
    const s = screen(box, v);
    const room = Math.max(0, Math.min(s.x0 - W * (0.5 - MARGIN), W * (0.5 + MARGIN) - s.x1));
    const shift = side * room * 0.6 * (Math.sin((swing * Math.PI) / 180) / Math.sin((35 * Math.PI) / 180));
    if (Math.abs(shift) < 0.5) return v;
    const [dx, dy] = apply(invert(lens(v)), [shift, 0]);
    return { ...v, panX: v.panX - dx, panY: v.panY - dy };
  };

  // Nudge a flat view so a subject sliced by the edge either leaves or comes fully in, keeping the focus framed.
  const nudge = (v: View, focus: CameraBounds, cuts: CameraBounds[], present: CameraBounds[]): View | undefined => {
    if (v.tilt || v.pitch) return undefined;
    const half = [(W * EDGE) / v.zoom, (H * EDGE) / v.zoom], keep = [(W * MARGIN) / v.zoom, (H * MARGIN) / v.zoom];
    const lo = [focus.x1 - keep[0]!, focus.y1 - keep[1]!], hi = [focus.x0 + keep[0]!, focus.y0 + keep[1]!];
    const pan = [v.panX, v.panY];
    for (const b of cuts) {
      const ends = [[b.x0, b.x1], [b.y0, b.y1]] as const;
      // Leaving the frame takes one axis; coming fully in takes both.
      type Bound = { axis: number; lo: number; hi: number };
      const options: Bound[][] = [];
      for (const axis of [0, 1]) {
        const [b0, b1] = ends[axis]!;
        options.push([{ axis, lo: b1 + half[axis]!, hi: Infinity }]); // past it
        options.push([{ axis, lo: -Infinity, hi: b0 - half[axis]! }]); // short of it
      }
      if (ends.every(([b0, b1], axis) => b1 - b0 <= 2 * half[axis]!)) options.push(ends.map(([b0, b1], axis) => ({ axis, lo: b1 - half[axis]!, hi: b0 + half[axis]! })));
      const viable = options
        .map((bounds) => bounds.map((o) => ({ ...o, lo: Math.max(o.lo, lo[o.axis]!), hi: Math.min(o.hi, hi[o.axis]!) })))
        .filter((bounds) => bounds.every((o) => o.lo <= o.hi + 1e-9))
        .map((bounds) => ({ bounds, cost: bounds.reduce((sum, o) => sum + Math.abs(clamp(pan[o.axis]!, o.lo, o.hi) - pan[o.axis]!), 0) }))
        .sort((a, b) => a.cost - b.cost);
      if (!viable.length) return undefined;
      for (const o of viable[0]!.bounds) {
        lo[o.axis] = o.lo;
        hi[o.axis] = o.hi;
        pan[o.axis] = clamp(pan[o.axis]!, o.lo, o.hi);
      }
    }
    const nudged = { ...v, panX: pan[0]!, panY: pan[1]! };
    return present.some((b) => cut(b, nudged)) || !within(focus, nudged, MARGIN) ? undefined : nudged;
  };

  // Writing on screen is read whole: it stays wholly inside the frame, never sliced by an edge nor left beyond one,
  // and a line of it grown wider than the frame is cut too, never a surface behind the subjects.
  const unread = (lettered: CameraBounds[], v: View) => lettered.filter((b) => !within(b, v, EDGE));

  // The paused-frame rule: every subject showing while the view holds is whole, and all the writing showing is in the
  // frame. A sliver is nudged out or in; failing that, what is sliced or left out joins the framing, until nothing is.
  // In a world whose subjects run past the edge, the frame at rest is the composition: a view no closer than rest
  // would only slide it off its layout, so it stays at rest.
  const compose = (v: View, focus: CameraBounds, from: number, to: number): View => {
    const view = composeView(v, focus, from, to);
    return style.bleed && view.zoom <= 1 + 1e-6 ? home() : view;
  };
  const composeView = (v: View, focus: CameraBounds, from: number, to: number): View => {
    const held = [...each(from, to)];
    const present = held.map(([, b]) => b);
    const lettered = held.filter(([id]) => words.has(id)).map(([, b]) => b);
    let box = focus;
    let view = v;
    for (let round = 0; round <= present.length; round++) {
      const cuts = present.filter((b) => cut(b, view));
      const out = unread(lettered, view);
      if (!cuts.length && !out.length) return view;
      const nudged = round === 0 && !out.length ? nudge(view, focus, cuts, present) : undefined;
      if (nudged && !unread(lettered, nudged).length) return nudged;
      box = union([box, ...cuts, ...out])!;
      view = fit(box, view.zoom, { pitch: view.pitch, tilt: view.tilt });
    }
    return fit(union(present) ?? focus, 1);
  };

  // Long trips take longer and short adjustments less, by the feel's pace.
  const paceOf = (from: View, to: View): number => {
    if (!choreo.pace) return 1;
    const z = Math.max(from.zoom, to.zoom);
    const trip = Math.hypot((to.panX - from.panX) * z, (to.panY - from.panY) * z) / Math.hypot(W, H) + Math.abs(Math.log2(to.zoom / from.zoom)) * 0.5;
    return clamp(1 + choreo.pace * (trip - 0.5), 0.75, 1.5);
  };

  type Shot = { at: number; frames: number; view: View };
  const shots: Shot[] = [];
  let view = cameraProps(ctx) as View;
  let available = 0;
  let side = 1;
  const until = pullback ? returnAt : last;
  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i]!;
    const at = Math.max(available, beat.at - Math.round(move * choreo.lead));
    if (at > latest) break;
    const ids = new Set(beat.ids);
    // Arrivals during the reading hold share the next view instead of queuing stale moves.
    while (beats[i + 1] && beats[i + 1]!.at <= Math.max(at, beat.at)) for (const id of beats[++i]!.ids) ids.add(id);
    // Keep a subject whole even if a later beat needs no camera change.
    const box = envelope(ids, at, until);
    if (!box) continue;
    const aim = (pose: { pitch?: number; tilt?: number }): View | undefined => {
      let next = fit(box, maxZoom, pose);
      const closer = next.zoom > view.zoom * ratio + 1e-9;
      if (within(box, view, MARGIN) && !closer) return undefined;
      if (!closer) {
        // Not a push-in: travel to the arrival at the zoom already set, and when it is too big for that, step back to
        // keep what is in view together with it. Framing the arrival alone would crop out the subject that stays.
        const travel: View = { ...next, zoom: view.zoom };
        if (within(box, travel, MARGIN)) next = travel;
        else {
          const shown = new Set([...ids, ...[...samples[at]!.entries()].filter(([, b]) => overlaps(b, view)).map(([id]) => id)]);
          next = fit(envelope(shown, at, until) ?? box, maxZoom, pose);
        }
      }
      return next;
    };
    // The projection belongs to a real push in, by the style's own gain over the frame at rest. A view that stays near
    // rest is shown flat and head-on: tipping a flat board back and leaning it to and fro for a barely changed zoom
    // reads as a wobble, never as a closer look.
    const deep = (v: View) => v.zoom >= ratio - 1e-9;
    let next = aim(choreo.projected ? { pitch, tilt: lean * side } : {});
    if (next && choreo.projected && !deep(next)) next = aim({});
    if (!next) continue;
    if (choreo.projected && deep(next)) next = swingAround(next, box, side);
    const frames = Math.max(1, Math.min(Math.round(move * paceOf(view, next)), latest + move - at));
    next = compose(next, box, at + frames, Math.min(until, at + frames + spacing));
    if (choreo.projected && (next.pitch || next.tilt) && !deep(next)) next = compose(flat(next), box, at + frames, Math.min(until, at + frames + spacing));
    if (same(next, view)) continue;
    shots.push({ at, frames, view: next });
    view = next;
    available = at + frames + spacing;
    // The lean alternates across the shots that tip; a flat shot leaves it where it was.
    if (next.pitch || next.tilt) side = -side;
  }
  if (shots.length && pullback) {
    const box = envelope(undefined, returnAt, last);
    if (box) {
      const whole = flat(fit(box, 1));
      const overview = style.bleed && whole.zoom <= 1 + 1e-6 ? home() : whole;
      if (!same(overview, view)) shots.push({ at: returnAt, frames: move, view: overview });
    }
  }

  const stepsOf = (shots: Shot[]): Step[] => {
  const changes: Step[] = [];
  shots.forEach((shot, k) => {
    const { pitch: p, tilt: t, ...rest } = shot.view;
    const camera = choreo.projected ? { ...rest, pitch: p ?? 0, tilt: t ?? 0 } : rest;
    changes.push({ at: shot.at, move: { frames: shot.frames, ease: choreo.ease }, set: { camera } });
    // A slow push while a long frame holds, stopping short of anything it would carry past the breathing room.
    const land = shot.at + shot.frames;
    const end = shots[k + 1]?.at ?? last;
    const length = end - land;
    if (!drift || length < Math.max(hold, ctx.fps * 2)) return;
    let grow = Math.min(1 + (drift * length) / ctx.fps, maxZoom / shot.view.zoom);
    for (const b of each(land, end).values()) {
      if (!overlaps(b, shot.view) || spans(b, shot.view) || !within(b, shot.view, EDGE)) continue;
      const s = screen(b, shot.view);
      const reach = Math.max(Math.abs(s.x0 - W / 2) / W, Math.abs(s.x1 - W / 2) / W, Math.abs(s.y0 - H / 2) / H, Math.abs(s.y1 - H / 2) / H);
      if (reach > 1e-9) grow = Math.min(grow, BREATH / reach);
    }
    if (grow - 1 < 0.004) return;
    changes.push({ at: land, move: { frames: length, ease: "linear" }, set: { camera: { zoom: Math.round(shot.view.zoom * grow * 1e6) / 1e6 } } });
  });
  return changes;
  };

  // A paused frame anywhere, during a move or a slow push as much as at rest, shows every word on screen whole. The
  // plan is played through once to see; a shot that would leave writing outside the frame at any frame is dropped,
  // first to last, so what is kept is the plan with every word in view.
  const viewAt = (steps: Step[]) => {
    const played = compile({ ...expanded, steps: [...expanded.steps, ...steps] }, ctx);
    return (f: number): View => {
      const find = (list: Resolved[]): Resolved | undefined => {
        for (const r of list) {
          const hit = r.id === CAMERA ? r : find(r.children);
          if (hit) return hit;
        }
        return undefined;
      };
      const cam = find(evaluate(played, f))?.props ?? {};
      return { panX: number(cam.panX, W / 2), panY: number(cam.panY, H / 2), zoom: number(cam.zoom, 1), pitch: number(cam.pitch, 0), tilt: number(cam.tilt, 0) };
    };
  };
  const reads = (steps: Step[]) => {
    if (!words.size || !steps.length) return true;
    const at = viewAt(steps);
    for (let f = 0; f <= last; f++) {
      const lettered = [...samples[f]!].filter(([id]) => words.has(id)).map(([, b]) => b);
      if (lettered.length && unread(lettered, at(f)).length) return false;
    }
    return true;
  };
  let kept = shots;
  if (!reads(stepsOf(kept))) {
    kept = [];
    for (const shot of shots) if (reads(stepsOf([...kept, shot]))) kept = [...kept, shot];
  }
  const changes = stepsOf(kept);
  return changes.length ? { ...doc, steps: [...doc.steps, ...changes] } : doc;
}
