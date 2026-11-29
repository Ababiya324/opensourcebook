// How one scene gives way to the next, as plain math. Every solver here takes `t`, the share of the change gone by
// (0 when it starts, 0.5 on the cut, 1 when it ends), and returns numbers, polygons, CSS strings and affine matrices,
// never a React element, so a change is frame-pure and the same on every machine. video/transitions.tsx draws them.
//
// The change sits across the cut: half of it on the last frames of the scene before, half on the first frames of the
// scene after. The frame where `t` reaches 0.5 is the first frame of the scene after.
import { evaluate, mix, resample } from "../core/evaluate.ts";
import type { MotionStyle, Props, Resolved, Scene, Value } from "../core/types.ts";
import { bounds, polyline, toFlat, type Pt } from "./geometry.ts";
import { apply, decompose, IDENTITY, invert, local, mul, type Mat } from "./matrix.ts";
import { matchShapes } from "./morph.ts";

// ── The vocabulary ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Every way a scene can give way to the next.
 * - `cut`: the next frame is the next scene.
 * - `carry`: the next scene takes over the parts the two share, from where they stood (engine/language/continuity.ts).
 * - `continuous`: one canvas across the boundary, the scene after picking up where the scene before left off.
 * - `dip`: through the page, or a color, and out again.
 * - `wipe`: an edge sweeps the frame. With a color, a band of it covers the cut; without, the next scene is uncovered.
 * - `whip-pan`: the picture flies out at speed, smeared by its own motion, and the next scene flies in behind it.
 * - `iris`: a circle closes on the scene before and opens on the one after (with a color), or opens the next scene out
 *   of the one before (without).
 * - `match-cut`: a camera move that lands one scene's part exactly where the other scene's part stands, cut on it.
 * - `morph`: the page covers both scenes while one part's outline becomes the other's.
 */
export const TRANSITION_MODES = ["cut", "carry", "continuous", "dip", "wipe", "whip-pan", "iris", "match-cut", "morph"] as const;
export type TransitionMode = (typeof TRANSITION_MODES)[number];

/** The modes that draw nothing between the scenes: the picture itself carries the change. */
export const SEAMLESS_MODES = ["cut", "carry", "continuous"] as const satisfies readonly TransitionMode[];
export type SeamlessMode = (typeof SEAMLESS_MODES)[number];
export type DrawnMode = Exclude<TransitionMode, SeamlessMode>;

/** The way the picture travels across the frame: `right` sweeps from the left edge to the right one. `diag` is down and to the right. */
export const TRANSITION_DIRECTIONS = ["left", "right", "up", "down", "diag"] as const;
export type TransitionDirection = (typeof TRANSITION_DIRECTIONS)[number];

/** A box in frame pixels. */
export type Rect = { x: number; y: number; w: number; h: number };

/** Where a part stands in the frame on one side of the cut: its box, and how far it is turned, in degrees. */
export type AnchorPose = { box: Rect; rotate?: number };

/** A part's outline in frame pixels, with how it is drawn, for a morph. `id` is the part it was measured from. */
export type MorphOutline = { points: number[]; closed?: boolean; stroke?: string; fill?: string; width?: number; id?: string };

/**
 * How a clip comes in after the clip before it. `{ mode: "cut" | "carry"; frames?: number }`, which the scene
 * language writes, is one of these.
 * - `frames`: how long the change takes, both sides of the cut together (for `carry`, how long the blend runs).
 * - `direction`: which way a wipe or a whip-pan travels, or a continuous canvas moves (engine/language/continuity.ts).
 * - `focus`: where an iris closes and opens, in frame pixels.
 * - `color`: what a dip, a wipe, an iris or a morph passes through: a theme color name or a CSS color. The page by default.
 * - `feather`: how soft a wipe's or an iris's edge is, in pixels.
 * - `anchor`: the part to match or morph, by id: one id both scenes use, or the scene before's and the scene after's.
 * - `anchors`: where that part stands either side of the cut. The timeline measures it from the scenes.
 * - `outlines`: that part's outline either side of the cut, for a morph. The timeline measures it from the scenes.
 */
export type ClipTransition = {
  mode: TransitionMode;
  frames?: number;
  direction?: TransitionDirection;
  focus?: [number, number];
  color?: string;
  feather?: number;
  anchor?: string | [string, string];
  anchors?: { from: AnchorPose; to: AnchorPose };
  outlines?: { from: MorphOutline; to: MorphOutline };
};

/** What each mode reads besides its mode. */
export const TRANSITION_FIELDS: Record<TransitionMode, readonly (keyof ClipTransition)[]> = {
  cut: ["frames"],
  carry: ["frames"],
  continuous: ["frames", "direction"],
  dip: ["frames", "color"],
  wipe: ["frames", "direction", "color", "feather"],
  "whip-pan": ["frames", "direction"],
  iris: ["frames", "focus", "color", "feather", "anchor", "anchors"],
  "match-cut": ["frames", "anchor", "anchors"],
  morph: ["frames", "color", "anchor", "outlines"],
};

/** How long each drawn change takes when it does not say, in seconds. */
export const TRANSITION_SECONDS: Record<DrawnMode, number> = { dip: 0.4, wipe: 0.5, "whip-pan": 0.4, iris: 0.6, "match-cut": 0.5, morph: 0.8 };

/** The longest a change may ask for, in frames: past this it is a scene of its own. */
export const MAX_TRANSITION_FRAMES = 240;

export const isSeamless = (t: Pick<ClipTransition, "mode"> | undefined): boolean => !t || (SEAMLESS_MODES as readonly string[]).includes(t.mode);

// ── Easing ──────────────────────────────────────────────────────────────────────────────────────────────────────

export const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
/** 3x² − 2x³: zero speed at both ends. */
export const smoothstep = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
/** 6x⁵ − 15x⁴ + 10x³: zero speed and zero acceleration at both ends. */
export const smootherstep = (x: number) => {
  const u = clamp01(x);
  return u * u * u * (u * (u * 6 - 15) + 10);
};
export const easeInCubic = (x: number) => clamp01(x) ** 3;
export const easeOutCubic = (x: number) => 1 - (1 - clamp01(x)) ** 3;
export const easeInOutCubic = (x: number) => {
  const u = clamp01(x);
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
};

// ── Reading a transition ────────────────────────────────────────────────────────────────────────────────────────

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function readRect(where: string, v: unknown): Rect {
  if (!record(v) || !finite(v.x) || !finite(v.y) || !finite(v.w) || !finite(v.h) || v.w < 0 || v.h < 0) throw new Error(`${where} needs { x, y, w, h } in pixels, with w and h not below 0`);
  return { x: v.x, y: v.y, w: v.w, h: v.h };
}

function readPose(where: string, v: unknown): AnchorPose {
  if (!record(v)) throw new Error(`${where} needs { box, rotate? }`);
  const pose: AnchorPose = { box: readRect(`${where}.box`, v.box) };
  if (v.rotate !== undefined) {
    if (!finite(v.rotate)) throw new Error(`${where}.rotate must be a number of degrees`);
    pose.rotate = v.rotate;
  }
  return pose;
}

function readOutline(where: string, v: unknown): MorphOutline {
  if (!record(v)) throw new Error(`${where} needs { points, closed?, stroke?, fill?, width? }`);
  const { points } = v;
  if (!Array.isArray(points) || points.length < 4 || points.length % 2 || !points.every(finite)) throw new Error(`${where}.points needs at least two x, y pairs of numbers`);
  const out: MorphOutline = { points: [...points] };
  if (v.closed !== undefined) out.closed = !!v.closed;
  for (const key of ["stroke", "fill", "id"] as const) {
    const value = v[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !value) throw new Error(`${where}.${key} must be a word`);
    out[key] = value;
  }
  if (v.width !== undefined) {
    if (!finite(v.width) || v.width < 0) throw new Error(`${where}.width must be a number of pixels, not below 0`);
    out.width = v.width;
  }
  return out;
}

/**
 * A transition read and checked, or undefined when there is none. Each mode takes only what it reads
 * (TRANSITION_FIELDS), so a field put on the wrong mode is a mistake said out loud rather than one quietly ignored.
 */
export function normalizeTransition(raw: unknown, where = "transition"): ClipTransition | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!record(raw)) throw new Error(`${where} must be { mode, ... }`);
  const mode = raw.mode;
  if (typeof mode !== "string" || !(TRANSITION_MODES as readonly string[]).includes(mode)) throw new Error(`${where}.mode must be one of ${TRANSITION_MODES.join(", ")}, not ${JSON.stringify(mode)}`);
  const m = mode as TransitionMode;
  const allowed = new Set<string>(["mode", ...TRANSITION_FIELDS[m]]);
  for (const key of Object.keys(raw)) {
    if (raw[key] === undefined) continue;
    if (!allowed.has(key)) {
      const takers = TRANSITION_MODES.filter((x) => (TRANSITION_FIELDS[x] as readonly string[]).includes(key));
      throw new Error(`${where}: ${m} takes no ${key}${takers.length ? ` (${key} is for ${takers.join(", ")})` : ""}`);
    }
  }
  const out: ClipTransition = { mode: m };
  if (raw.frames !== undefined) {
    // A carry's frames are how long its blend runs inside the scene after (engine/language/continuity.ts), not a change.
    const most = isSeamless({ mode: m }) ? Infinity : MAX_TRANSITION_FRAMES;
    if (!finite(raw.frames) || raw.frames <= 0 || raw.frames > most) throw new Error(`${where}.frames must be a number above 0${most < Infinity ? ` and at most ${most}` : ""}`);
    out.frames = raw.frames;
  }
  if (raw.direction !== undefined) {
    if (typeof raw.direction !== "string" || !(TRANSITION_DIRECTIONS as readonly string[]).includes(raw.direction)) throw new Error(`${where}.direction must be one of ${TRANSITION_DIRECTIONS.join(", ")}`);
    out.direction = raw.direction as TransitionDirection;
  }
  if (raw.focus !== undefined) {
    const f = raw.focus;
    if (!Array.isArray(f) || f.length !== 2 || !f.every(finite)) throw new Error(`${where}.focus must be [x, y] in pixels`);
    out.focus = [f[0], f[1]];
  }
  if (raw.color !== undefined) {
    if (typeof raw.color !== "string" || !raw.color.trim()) throw new Error(`${where}.color must be a theme color name or a CSS color`);
    out.color = raw.color.trim();
  }
  if (raw.feather !== undefined) {
    if (!finite(raw.feather) || raw.feather < 0) throw new Error(`${where}.feather must be a number of pixels, not below 0`);
    out.feather = raw.feather;
  }
  if (raw.anchor !== undefined) {
    const a = raw.anchor;
    const word = (x: unknown): x is string => typeof x === "string" && x.length > 0;
    if (word(a)) out.anchor = a;
    else if (Array.isArray(a) && a.length === 2 && a.every(word)) out.anchor = [a[0], a[1]];
    else throw new Error(`${where}.anchor must be a part's id, or [the id before, the id after]`);
  }
  if (raw.anchors !== undefined) {
    if (!record(raw.anchors)) throw new Error(`${where}.anchors needs { from, to }`);
    out.anchors = { from: readPose(`${where}.anchors.from`, raw.anchors.from), to: readPose(`${where}.anchors.to`, raw.anchors.to) };
  }
  if (raw.outlines !== undefined) {
    if (!record(raw.outlines)) throw new Error(`${where}.outlines needs { from, to }`);
    out.outlines = { from: readOutline(`${where}.outlines.from`, raw.outlines.from), to: readOutline(`${where}.outlines.to`, raw.outlines.to) };
  }
  if (m === "match-cut" && !out.anchor && !out.anchors) throw new Error(`${where}: a match-cut needs an anchor, the part it cuts on`);
  if (m === "morph" && !out.anchor && !out.outlines) throw new Error(`${where}: a morph needs an anchor, the part whose outline changes`);
  return out;
}

/** The ids an anchor names on each side of the cut. */
export function anchorIds(anchor: ClipTransition["anchor"]): { from: string; to: string } | undefined {
  if (anchor === undefined) return undefined;
  return typeof anchor === "string" ? { from: anchor, to: anchor } : { from: anchor[0], to: anchor[1] };
}

// ── Measuring parts in a scene ──────────────────────────────────────────────────────────────────────────────────

/** A part as it is seen on one frame: its box, turn and outline in frame pixels, and how its line is drawn. */
export type AnchorShape = { id: string; kind: Resolved["kind"]; box: Rect; rotate: number; outline: number[]; closed: boolean; stroke?: string; fill?: string; width: number };

const num = (p: Props, key: string, fallback = 0) => (typeof p[key] === "number" ? (p[key] as number) : fallback);
const word = (v: Value | undefined) => (typeof v === "string" && v && v !== "none" ? v : undefined);
const rectOutline = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];

// A part's own outline, in its own coordinates, before any transform.
function ownOutline(node: Resolved): { pts: Pt[]; closed: boolean } | undefined {
  const p = node.props;
  if (node.kind === "path") {
    const points = p.points;
    if (!Array.isArray(points) || points.length < 4) return undefined;
    const closed = !!num(p, "closed");
    const pts = polyline(points, !!num(p, "smooth"));
    return { pts: closed ? [...pts, pts[0]!] : pts, closed };
  }
  if (node.kind === "image") {
    const [w, h] = [num(p, "w"), num(p, "h")];
    if (!(w > 0 && h > 0)) return undefined;
    return { pts: rectOutline(-w / 2, -h / 2, w / 2, h / 2), closed: true };
  }
  if (node.kind === "text") {
    const size = num(p, "size", 60);
    const text = String(p.text ?? "");
    // Text is not measured here: its width is the share of an em an average letter takes, unless the part says its own.
    const w = num(p, "w", text.length * size * (0.56 + num(p, "tracking")));
    const h = num(p, "h", size * 1.2);
    if (!(w > 0 && h > 0)) return undefined;
    const left = p.anchor === "start" ? 0 : p.anchor === "end" ? -w : -w / 2;
    return { pts: rectOutline(left, -h / 2, left + w, h / 2), closed: true };
  }
  return undefined;
}

/**
 * The part called `id` as it is seen on `frame` of `scene`, in frame pixels: the box around it and its children, how
 * far it is turned, and its outline (a group's is the box around its children). Undefined when the scene has no such
 * part or nothing to measure in it.
 */
export function anchorShape(scene: Scene, id: string, frame: number): AnchorShape | undefined {
  let found: AnchorShape | undefined;
  // Every outline under a node, in frame pixels.
  const under = (node: Resolved, world: Mat): Pt[][] => {
    const own = ownOutline(node);
    const out: Pt[][] = own ? [own.pts.map((q) => apply(world, q))] : [];
    for (const c of node.children) out.push(...under(c, mul(world, matrixOf(c.props))));
    return out;
  };
  const visit = (nodes: Resolved[], parent: Mat) => {
    for (const node of nodes) {
      if (found) return;
      const world = mul(parent, matrixOf(node.props));
      if (node.id === id) {
        const lines = under(node, world);
        if (!lines.length) return;
        const all = lines.flat();
        const b = bounds(all);
        const own = ownOutline(node);
        const outline = own ? own.pts.map((q) => apply(world, q)) : rectOutline(b.x0, b.y0, b.x1, b.y1);
        const scale = Math.sqrt(Math.abs(world[0] * world[3] - world[1] * world[2]));
        const p = node.props;
        found = {
          id,
          kind: node.kind,
          box: { x: b.x0, y: b.y0, w: b.w, h: b.h },
          rotate: decompose(world).rotate,
          outline: toFlat(outline),
          closed: own ? own.closed : true,
          ...(word(p.stroke) ? { stroke: word(p.stroke) } : {}),
          ...(word(node.kind === "text" ? p.color : p.fill) ? { fill: word(node.kind === "text" ? p.color : p.fill) } : {}),
          width: num(p, "strokeWidth", node.kind === "path" ? 6 : 0) * scale,
        };
        return;
      }
      visit(node.children, world);
    }
  };
  visit(evaluate(scene, Math.max(0, Math.min(scene.frames - 1, frame))), IDENTITY);
  return found;
}

const matrixOf = (p: Props): Mat => local({ x: num(p, "x"), y: num(p, "y"), rotate: num(p, "rotate"), skew: num(p, "skew"), scaleX: num(p, "scaleX", 1), scaleY: num(p, "scaleY", 1) });

/**
 * A transition with what it needs measured from its two scenes: a match-cut's and an iris's anchors, a morph's
 * outlines, each as the part stands on the last frame of the scene before and the first frame of the scene after,
 * which are the two frames either side of the cut. What the transition already gives is kept.
 */
export function measureTransition(t: ClipTransition, before: Scene, after: Scene, where = "transition"): ClipTransition {
  const ids = anchorIds(t.anchor);
  if (!ids) return t;
  const wantsAnchors = (t.mode === "match-cut" || t.mode === "iris") && !t.anchors;
  const wantsOutlines = t.mode === "morph" && !t.outlines;
  if (!wantsAnchors && !wantsOutlines) return t;
  const from = anchorShape(before, ids.from, before.frames - 1);
  if (!from) throw new Error(`${where}: the scene before has no part called "${ids.from}" with a shape to ${t.mode === "morph" ? "morph" : "match"}`);
  const to = anchorShape(after, ids.to, 0);
  if (!to) throw new Error(`${where}: the scene after has no part called "${ids.to}" with a shape to ${t.mode === "morph" ? "morph" : "match"}`);
  if (wantsAnchors) return { ...t, anchors: { from: { box: from.box, rotate: from.rotate }, to: { box: to.box, rotate: to.rotate } } };
  const outline = (s: AnchorShape): MorphOutline => ({ points: s.outline, closed: s.closed, id: s.id, width: s.width, ...(s.stroke ? { stroke: s.stroke } : {}), ...(s.fill ? { fill: s.fill } : {}) });
  return { ...t, outlines: { from: outline(from), to: outline(to) } };
}

// ── Where a change sits on the timeline ─────────────────────────────────────────────────────────────────────────

/** The style's own way between scenes (render.motion.cut and cutFrames), used where a clip names no transition. */
export type StyleCut = Pick<MotionStyle, "cut" | "cutFrames">;

/**
 * The change to draw before a clip, or undefined when nothing is drawn. A clip's own transition wins; the seamless
 * modes draw nothing. A clip with none takes its style's: a dip through the page, or the page wiped across the frame.
 */
export function drawnTransition(own: ClipTransition | undefined, style?: StyleCut): ClipTransition | undefined {
  if (own) return isSeamless(own) ? undefined : own;
  if (!style || style.cut === "cut") return undefined;
  if (style.cut === "dip") return { mode: "dip", frames: style.cutFrames };
  return { mode: "wipe", direction: "right", color: "paper", frames: style.cutFrames };
}

/** How many frames a change runs either side of its cut: what it asks for, never more than a third of either scene. */
export function transitionHalf(t: ClipTransition, o: { fps: number; before: number; after: number }): number {
  const frames = t.frames ?? (isSeamless(t) ? 0 : Math.round(TRANSITION_SECONDS[t.mode as DrawnMode] * o.fps));
  return Math.max(1, Math.min(Math.round(frames / 2), Math.floor(o.before / 3), Math.floor(o.after / 3)));
}

/** A clip as the change between clips sees it. `scene`: whether it is a drawn scene a change can leave from. */
export type BoundaryClip = { from: number; frames: number; transition?: ClipTransition; scene?: boolean };
/** One change on the timeline: before clip `index`, from frame `start` for `frames` frames, the cut at `start + frames / 2`. */
export type Boundary = { index: number; start: number; frames: number; transition: ClipTransition };

/**
 * Every change to draw on a timeline. A change leaves only from a drawn scene. A match-cut or a morph must have been
 * measured (measureTransition), because the renderer cannot open the scenes to find their parts.
 */
export function planBoundaries(clips: BoundaryClip[], o: { fps: number; style?: StyleCut }): Boundary[] {
  const out: Boundary[] = [];
  for (let i = 1; i < clips.length; i++) {
    const [before, clip] = [clips[i - 1]!, clips[i]!];
    if (!before.scene) continue;
    const t = drawnTransition(clip.transition, o.style);
    if (!t) continue;
    if (t.mode === "match-cut" && !t.anchors) throw new Error(`clip ${i}: a match-cut needs its anchors measured from the scenes (measureTransition)`);
    if (t.mode === "morph" && !t.outlines) throw new Error(`clip ${i}: a morph needs its outlines measured from the scenes (measureTransition)`);
    const half = transitionHalf(t, { fps: o.fps, before: before.frames, after: clip.frames });
    out.push({ index: i, start: clip.from - half, frames: half * 2, transition: t });
  }
  return out;
}

/** The share of a change gone by on its `frame`th frame: 0.5 on the first frame of the scene after. */
export const progressAt = (frame: number, frames: number) => clamp01(frame / Math.max(1, frames));

/**
 * Which frame of each scene shows on the change's `frame`th frame. The scene before plays to its last frame and holds
 * it; the scene after holds its first frame until its time comes. So both are always exactly what their scene draws.
 */
export function sideFrames(frame: number, frames: number, beforeFrames: number): { outgoing: number; incoming: number } {
  const half = frames / 2;
  return { outgoing: Math.max(0, Math.min(beforeFrames - 1, Math.round(beforeFrames - half + frame))), incoming: Math.max(0, Math.round(frame - half)) };
}

// ── Dip ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** How much of the frame the page covers in a dip: nothing at either end, all of it on the cut, easing in and out. */
export const dipCover = (t: number) => smootherstep(1 - Math.abs(2 * clamp01(t) - 1));

// ── Wipe ────────────────────────────────────────────────────────────────────────────────────────────────────────

const UNIT: Record<TransitionDirection, Pt> = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1], diag: [Math.SQRT1_2, Math.SQRT1_2] };
/** The unit vector a direction travels along, in frame pixels (y down). */
export const directionVector = (d: TransitionDirection): Pt => UNIT[d];

export type WipeFrame = {
  /** Whether a band of color crosses the cut (true) or the next scene is uncovered (false). */
  through: boolean;
  /** The edges of what is shown, as shares of the frame along the direction: from the trailing edge to the leading. */
  from: number;
  to: number;
  /** What is shown, as a polygon in frame pixels (flat x, y pairs). Empty when nothing is. */
  polygon: number[];
  /** The same as a CSS clip-path: inset() along an edge of the frame, polygon() on the diagonal. */
  clipPath: string;
  /** With a feather: a CSS mask that softens the edges instead, sized in pixels along the direction. */
  mask?: string;
};

const pct = (x: number) => `${+(x * 100).toFixed(4)}%`;
const px = (x: number) => `${+x.toFixed(3)}px`;

/**
 * A wipe on frame `t`. Through a color, the band comes in until it covers the frame on the cut and then leaves the
 * same way, uncovering the next scene; without one, the leading edge uncovers the next scene as it crosses.
 */
export function wipe(t: number, o: { width: number; height: number; direction?: TransitionDirection; feather?: number; through: boolean }): WipeFrame {
  const u = clamp01(t);
  const direction = o.direction ?? "right";
  const [from, to] = o.through ? (u < 0.5 ? [0, smoothstep(u * 2)] : [smoothstep((u - 0.5) * 2), 1]) : [0, easeInOutCubic(u)];
  const [nx, ny] = UNIT[direction];
  const corners: Pt[] = [[0, 0], [o.width, 0], [o.width, o.height], [0, o.height]];
  const dots = corners.map((c) => c[0] * nx + c[1] * ny);
  const [lo, hi] = [Math.min(...dots), Math.max(...dots)];
  const span = hi - lo;
  const f = Math.max(0, o.feather ?? 0);
  // With a feather the edges travel a little further, so the frame is still wholly one scene at the ends.
  const lead = to * (span + f) - f / 2;
  const trail = from * (span + f) - f / 2;
  const shown = to > from;
  let poly: Pt[] = shown ? halfPlane(halfPlane(corners, nx, ny, lo + lead), -nx, -ny, -(lo + trail)) : [];
  if (poly.length < 3) poly = [];
  const clipPath = direction === "diag" ? (poly.length ? `polygon(${poly.map((p) => `${px(p[0])} ${px(p[1])}`).join(", ")})` : "inset(50%)") : insetOf(direction, from, to);
  const frame: WipeFrame = { through: o.through, from, to, polygon: toFlat(poly), clipPath };
  if (f > 0) {
    const angle = (Math.atan2(nx, -ny) * 180) / Math.PI;
    const stops = o.through || from > 0 ? `transparent ${px(trail - f / 2)}, #000 ${px(trail + f / 2)}, ` : "#000 0px, ";
    frame.mask = `linear-gradient(${+angle.toFixed(4)}deg, ${stops}#000 ${px(lead - f / 2)}, transparent ${px(lead + f / 2)})`;
  }
  return frame;
}

// Points of a convex outline where nx*x + ny*y <= d.
function halfPlane(pts: Pt[], nx: number, ny: number, d: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i]!, pts[(i + 1) % pts.length]!];
    const [da, db] = [nx * a[0] + ny * a[1] - d, nx * b[0] + ny * b[1] - d];
    if (da <= 0) out.push(a);
    if (da < 0 !== db < 0 && da !== db) {
      const k = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
    }
  }
  return out;
}

// The band along an edge of the frame as CSS inset(top right bottom left).
function insetOf(d: Exclude<TransitionDirection, "diag">, from: number, to: number): string {
  const [near, far] = [pct(from), pct(1 - to)];
  if (d === "right") return `inset(0 ${far} 0 ${near})`;
  if (d === "left") return `inset(0 ${near} 0 ${far})`;
  if (d === "down") return `inset(${near} 0 ${far} 0)`;
  return `inset(${far} 0 ${near} 0)`;
}

// ── Whip-pan ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The whip's travel curve. Its speed peaks a little before the cut (a sharp start, a longer settle), and it starts
 * and ends at rest, so the first and last frames are sharp and still.
 */
export const WHIP = { peak: 0.42, attack: 2.6, settle: 3.4, shutter: 0.5, stretch: 0.12, blur: 0.06 } as const;
const whipHeight = (b: typeof WHIP) => b.settle / (1 - b.peak) / (b.attack / b.peak + b.settle / (1 - b.peak));

/** How far the whip has travelled at `t`, from 0 to 1. Its speed is continuous through the peak. */
export function whipProgress(t: number): number {
  const u = clamp01(t);
  const { peak: m, attack: a, settle: b } = WHIP;
  const h = whipHeight(WHIP);
  return u <= m ? h * (u / m) ** a : 1 - (1 - h) * ((1 - u) / (1 - m)) ** b;
}

/** The whip's speed at `t`, in frames-widths per change (its derivative). */
export function whipVelocity(t: number): number {
  const u = clamp01(t);
  const { peak: m, attack: a, settle: b } = WHIP;
  const h = whipHeight(WHIP);
  return u <= m ? ((h * a) / m) * (u / m) ** (a - 1) : (((1 - h) * b) / (1 - m)) * ((1 - u) / (1 - m)) ** (b - 1);
}

export type WhipFrame = {
  progress: number;
  /** Speed as a share of the fastest the whip goes. */
  speed: number;
  /** One frame's full travel: the scene after sits this far behind the scene before. */
  span: Pt;
  /** Where the scene before is moved to, in pixels. The scene after is at offset − span. */
  outgoing: Pt;
  incoming: Pt;
  /** A stretch along the travel, about the frame's center, as if smeared by speed. Never below 1, so no edge shows. */
  stretch: Pt;
  /** Motion blur along the travel, as Gaussian standard deviations in pixels across and down. */
  blur: Pt;
};

/** A whip-pan on frame `t` of a change `frames` long. The two scenes travel as one strip, so no gap opens between them. */
export function whipPan(t: number, o: { width: number; height: number; frames: number; direction?: TransitionDirection }): WhipFrame {
  const [nx, ny] = UNIT[o.direction ?? "left"];
  const span: Pt = [Math.sign(nx) * o.width, Math.sign(ny) * o.height];
  const p = whipProgress(t);
  const v = whipVelocity(t);
  const peak = whipVelocity(WHIP.peak);
  const speed = peak > 0 ? v / peak : 0;
  const travel = Math.hypot(span[0], span[1]);
  // A camera shutter open for half a frame smears a point over half the distance it moves in that frame.
  const smear = (v * travel * WHIP.shutter) / Math.max(1, o.frames);
  const sigma = Math.min(WHIP.blur * Math.max(o.width, o.height), smear / 2);
  const axis: Pt = [Math.abs(span[0]) / (travel || 1), Math.abs(span[1]) / (travel || 1)];
  return {
    progress: p,
    speed,
    span,
    outgoing: [p * span[0] + 0, p * span[1] + 0],
    incoming: [(p - 1) * span[0] + 0, (p - 1) * span[1] + 0],
    stretch: [1 + WHIP.stretch * speed * axis[0], 1 + WHIP.stretch * speed * axis[1]],
    blur: [sigma * axis[0], sigma * axis[1]],
  };
}

// ── Iris ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The radius a circle around `center` needs to cover the whole frame: the distance to its farthest corner. */
export const coverRadius = (center: Pt, width: number, height: number) =>
  Math.max(...([[0, 0], [width, 0], [0, height], [width, height]] as Pt[]).map((c) => Math.hypot(c[0] - center[0], c[1] - center[1])));

export type IrisFrame = {
  through: boolean;
  /** Which scene is inside the circle. */
  showing: "outgoing" | "incoming";
  center: Pt;
  radius: number;
  /** The radius that covers the whole frame from this center. */
  reach: number;
  /** The circle as a CSS clip-path, for the scene inside it. */
  clipPath: string;
  /** A CSS mask for the color around the circle (through a color), or for a soft-edged circle (with a feather). */
  mask?: string;
};

const rectCenter = (r: Rect): Pt => [r.x + r.w / 2, r.y + r.h / 2];

/** Where an iris closes (`from`) and opens (`to`): its focus, else its anchors' middles, else the frame's middle. */
export function irisCenters(t: Pick<ClipTransition, "focus" | "anchors">, width: number, height: number): { from: Pt; to: Pt } {
  const middle: Pt = [width / 2, height / 2];
  if (t.focus) return { from: t.focus, to: t.focus };
  if (t.anchors) return { from: rectCenter(t.anchors.from.box), to: rectCenter(t.anchors.to.box) };
  return { from: middle, to: middle };
}

/**
 * An iris on frame `t`. Through a color, the circle closes on the scene before to nothing on the cut, then opens on
 * the scene after. Without one, the scene after opens out of the scene before from a point to the whole frame.
 */
export function iris(t: number, o: { width: number; height: number; from: Pt; to: Pt; feather?: number; through: boolean }): IrisFrame {
  const u = clamp01(t);
  const f = Math.max(0, o.feather ?? 0);
  const closing = o.through && u < 0.5;
  const center = closing ? o.from : o.to;
  const reach = coverRadius(center, o.width, o.height) + f / 2;
  const share = o.through ? (closing ? 1 - easeInCubic(u * 2) : easeOutCubic((u - 0.5) * 2)) : easeInOutCubic(u);
  const radius = reach * share;
  const at = `${px(center[0])} ${px(center[1])}`;
  const frame: IrisFrame = { through: o.through, showing: closing ? "outgoing" : "incoming", center, radius, reach, clipPath: `circle(${px(radius)} at ${at})` };
  // A crisp edge still gets a pixel of softness, so the circle is not stair-stepped.
  const soft = Math.max(f, 1.5) / 2;
  if (o.through) frame.mask = `radial-gradient(circle at ${at}, transparent ${px(Math.max(0, radius - soft))}, #000 ${px(radius + soft)})`;
  else if (f > 0) frame.mask = `radial-gradient(circle at ${at}, #000 ${px(Math.max(0, radius - soft))}, transparent ${px(radius + soft)})`;
  return frame;
}

// ── Match-cut ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A similarity of the plane as complex numbers: z ↦ a·z + b, where a = scale·e^(i·turn). One part's box goes to
 * another's by one of these: their middles meet, their areas match, their turns line up.
 */
export type Similarity = { a: Pt; b: Pt };

const cmul = (p: Pt, q: Pt): Pt => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
const cdiv = (p: Pt, q: Pt): Pt => {
  const d = q[0] * q[0] + q[1] * q[1];
  return [(p[0] * q[0] + p[1] * q[1]) / d, (p[1] * q[0] - p[0] * q[1]) / d];
};

/** How much bigger the part after is than the part before: by area, or by its longer side when one is a line. */
export function anchorScale(from: Rect, to: Rect): number {
  const [aa, ab] = [from.w * from.h, to.w * to.h];
  const s = aa > 1e-6 && ab > 1e-6 ? Math.sqrt(ab / aa) : Math.max(from.w, from.h) > 1e-6 ? Math.max(to.w, to.h) / Math.max(from.w, from.h) : 1;
  return Math.max(1 / 16, Math.min(16, s > 0 ? s : 1));
}

/** The similarity that takes the part before onto the part after. */
export function similarityBetween(from: AnchorPose, to: AnchorPose): Similarity {
  const s = anchorScale(from.box, to.box);
  let turn = ((to.rotate ?? 0) - (from.rotate ?? 0)) % 360;
  if (turn > 180) turn -= 360;
  if (turn <= -180) turn += 360;
  const r = (turn * Math.PI) / 180;
  const a: Pt = [s * Math.cos(r), s * Math.sin(r)];
  const [ca, cb] = [rectCenter(from.box), rectCenter(to.box)];
  const moved = cmul(a, ca);
  return { a, b: [cb[0] - moved[0], cb[1] - moved[1]] };
}

/**
 * The similarity taken `u` of the way, as a matrix: the exact path that zooms and turns about the one point it keeps
 * still, so `u` of 0 is the identity, 1 is the whole move, and −1 is its undoing.
 */
export function similarityPower(S: Similarity, u: number): Mat {
  const s = Math.hypot(S.a[0], S.a[1]);
  const turn = Math.atan2(S.a[1], S.a[0]);
  const au: Pt = [s ** u * Math.cos(turn * u), s ** u * Math.sin(turn * u)];
  const one: Pt = [S.a[0] - 1, S.a[1]]; // a − 1
  const bu: Pt = Math.hypot(one[0], one[1]) < 1e-9 ? [S.b[0] * u, S.b[1] * u] : cmul(S.b, cdiv([au[0] - 1, au[1]], one));
  return [au[0], au[1], -au[1], au[0], bu[0], bu[1]];
}

/** A side of a line: the points p with n·p <= d, n of unit length. A convex region is a list of them. */
export type Plane = { n: Pt; d: number };

/** The frame's picture under `m` (where a scene moved by `m` lands), as the half-planes that bound it. */
export function pictureBounds(m: Mat, width: number, height: number): Plane[] {
  const pts = ([[0, 0], [width, 0], [width, height], [0, height]] as Pt[]).map((p) => apply(m, p));
  const mid: Pt = [(pts[0]![0] + pts[2]![0]) / 2, (pts[0]![1] + pts[2]![1]) / 2];
  return pts.map((a, i) => {
    const b = pts[(i + 1) % 4]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let n: Pt = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
    let d = n[0] * a[0] + n[1] * a[1];
    if (n[0] * mid[0] + n[1] * mid[1] > d) [n, d] = [[-n[0], -n[1]], -d];
    return { n, d };
  });
}

// Where a box `w` by `h` can have its middle and stay inside every plane: each plane pulled in by the box's reach.
function centers(planes: Plane[], w: number, h: number, room: Rect): Pt[] {
  let poly: Pt[] = [[room.x, room.y], [room.x + room.w, room.y], [room.x + room.w, room.y + room.h], [room.x, room.y + room.h]];
  for (const { n, d } of planes) {
    poly = halfPlane(poly, n[0], n[1], d - Math.abs(n[0]) * (w / 2) - Math.abs(n[1]) * (h / 2) + 1e-7);
    if (poly.length < 3) return poly;
  }
  return poly;
}

// The point of a convex polygon nearest to p.
function nearestIn(poly: Pt[], p: Pt): Pt {
  if (poly.length === 0) return p;
  if (poly.length === 1) return poly[0]!;
  let inside = poly.length >= 3;
  let turn = 0;
  for (let i = 0; i < poly.length && inside; i++) {
    const [a, b] = [poly[i]!, poly[(i + 1) % poly.length]!];
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (Math.abs(cross) < 1e-9) continue;
    if (turn === 0) turn = Math.sign(cross);
    else if (Math.sign(cross) !== turn) inside = false;
  }
  if (inside) return p;
  let best = poly[0]!;
  let gap = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [a, b] = [poly[i]!, poly[(i + 1) % poly.length]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len = dx * dx + dy * dy;
    const k = len > 0 ? clamp01(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len) : 0;
    const q: Pt = [a[0] + dx * k, a[1] + dy * k];
    const g = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (g < gap) [best, gap] = [q, g];
  }
  return best;
}

/** The most a match-cut zooms in to keep a scene's edges out of the frame. */
export const MAX_COVER_ZOOM = 4;

/**
 * The window of the frame to show so that it lies wholly inside every scene picture given: `target` itself when it
 * does, else the largest box of the frame's shape no bigger than it that does, as near its middle as it can be. Never
 * smaller than a quarter of the frame across (MAX_COVER_ZOOM); past that, the edge shows.
 */
export function fitWindow(planes: Plane[], target: Rect, width: number, height: number): Rect {
  const aspect = target.h / Math.max(1e-9, target.w);
  const room: Rect = { x: -width * 4, y: -height * 4, w: width * 9, h: height * 9 };
  const fits = (w: number) => centers(planes, w, w * aspect, room).length >= 3;
  let w = target.w;
  if (!fits(w)) {
    let [lo, hi] = [0, w];
    for (let i = 0; i < 48; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    w = Math.max(lo, width / MAX_COVER_ZOOM);
  }
  const want = rectCenter(target);
  const c = nearestIn(centers(planes, w, w * aspect, room), want);
  return { x: c[0] - w / 2, y: c[1] - w * aspect / 2, w, h: w * aspect };
}

/** The zoom and shift that fills the frame with `window`, as a matrix. */
export const showWindow = (window: Rect, width: number, height: number): Mat => {
  const z = width / window.w;
  const c = rectCenter(window);
  return [z, 0, 0, z, width / 2 - z * c[0], height / 2 - z * c[1]];
};

/** Whether the frame's picture under `m` covers the whole frame, so no edge of the scene shows. */
export function coversFrame(m: Mat, width: number, height: number, eps = 1e-6): boolean {
  let inv: Mat;
  try {
    inv = invert(m);
  } catch {
    return false;
  }
  return ([[0, 0], [width, 0], [width, height], [0, height]] as Pt[]).every((v) => {
    const q = apply(inv, v);
    const tol = eps * Math.max(width, height);
    return q[0] >= -tol && q[1] >= -tol && q[0] <= width + tol && q[1] <= height + tol;
  });
}

const lerpRect = (a: Rect, b: Rect, k: number): Rect => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k });

export type MatchCutFrame = {
  showing: "outgoing" | "incoming";
  /** The scene before's transform at `t` (held at its pose on the cut afterwards), as an SVG/CSS matrix. */
  outgoing: Mat;
  /** The scene after's transform at `t` (held at its pose on the cut before it). */
  incoming: Mat;
  /** How much of the move the scene before makes, from 0 (all on the scene after) to 1 (all on the scene before). */
  split: number;
  /** The zoom added on the scene showing so that no edge of it shows; the same on both sides of the cut. */
  zoom: number;
  /** The window of the moved scene that fills the frame, in frame pixels. */
  window: Rect;
};

/**
 * Within this much growth or shrinking the move is shared by both scenes; beyond it, it is all on one. A zoom cannot
 * run on through the cut: the scene after ends at its own size and may never be smaller than the frame, so a
 * growing part is pushed into before the cut and a shrinking one pulled out of after it. A part that only travels or
 * turns can be followed by both scenes at one speed.
 */
const SHARED_SCALE = 1.05;

/**
 * A match-cut on frame `t`: one camera move across the cut that carries the part before onto the part after, so on the
 * cut they stand in the same place at the same size and turn. A part bigger after is pushed into on the scene before,
 * picking up speed into the cut; one bigger before is pulled out of on the scene after, losing speed from it; a part
 * about the same size is followed by both scenes, as fast just before the cut as just after it. Wherever a move would
 * show a scene's edge, the frame zooms in just enough to keep it out, by the same amount on both sides of the cut.
 */
export function matchCut(t: number, o: { width: number; height: number; anchors: { from: AnchorPose; to: AnchorPose } }): MatchCutFrame {
  const u = clamp01(t);
  const { width, height } = o;
  const S = similarityBetween(o.anchors.from, o.anchors.to);
  const s = Math.hypot(S.a[0], S.a[1]);
  const split = clamp01(0.5 + Math.log(s) / (2 * Math.log(SHARED_SCALE)));
  // Powers that make the move as fast just before the cut as just after it: σ·p_out = (1 − σ)·p_in.
  const CAP = 12;
  const [pOut, pIn] = split >= 0.5 ? [2, Math.min(CAP, (2 * split) / Math.max(1e-6, 1 - split))] : [Math.min(CAP, (2 * (1 - split)) / Math.max(1e-6, split)), 2];
  const outPose = (x: number) => similarityPower(S, split * clamp01(x) ** pOut); // x: 0 → 1 over the first half
  const inPose = (x: number) => similarityPower(S, (split - 1) * (1 - clamp01(x)) ** pIn); // x: 0 → 1 over the second half
  const frame: Rect = { x: 0, y: 0, w: width, h: height };
  // On the cut the window must sit inside both scenes' pictures, so neither shows an edge either side of it.
  const cut = fitWindow([...pictureBounds(outPose(1), width, height), ...pictureBounds(inPose(0), width, height)], frame, width, height);
  const side = (pose: Mat, toCut: number) => {
    const window = fitWindow(pictureBounds(pose, width, height), lerpRect(frame, cut, smoothstep(toCut)), width, height);
    return { m: mul(showWindow(window, width, height), pose), window };
  };
  const xo = u < 0.5 ? u * 2 : 1;
  const xi = u < 0.5 ? 0 : (u - 0.5) * 2;
  const out = side(outPose(xo), xo);
  const inn = side(inPose(xi), 1 - xi);
  const showing = u < 0.5 ? "outgoing" : "incoming";
  const now = showing === "outgoing" ? out : inn;
  return { showing, outgoing: out.m, incoming: inn.m, split, zoom: width / now.window.w, window: now.window };
}

/** Where a box lands under a transform, as the box around its corners. */
export function transformRect(m: Mat, r: Rect): Rect {
  const pts = ([[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]] as Pt[]).map((p) => apply(m, p));
  const b = bounds(pts);
  return { x: b.x0, y: b.y0, w: b.w, h: b.h };
}

/** A matrix as CSS transform text, applied about the frame's top left corner. */
export const cssMatrix = (m: Mat) => `matrix(${m.map((v) => +v.toFixed(6)).join(", ")})`;

// ── Morph ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Points every morph frame has, so its outline is as smooth on every frame and the same size in the props. */
export const MORPH_POINTS = 96;

export type MorphPlan = { from: number[]; to: number[]; closed: boolean };

/**
 * The two outlines paired point for point: like parts with like (engine/motion/morph.ts), then resampled
 * (engine/core/evaluate.ts) to the same number of points, so every frame between is one lerp.
 */
export function planMorph(outlines: { from: MorphOutline; to: MorphOutline }, count = MORPH_POINTS): MorphPlan {
  // A closed outline is a ring: its last point back on its first, which is how the shape matcher knows a loop.
  const ringed = (o: MorphOutline) => {
    const p = o.points;
    const shut = p.length >= 6 && Math.hypot(p[0]! - p.at(-2)!, p[1]! - p.at(-1)!) < 1e-6;
    return o.closed && !shut && p.length >= 6 ? [...p, p[0]!, p[1]!] : p;
  };
  const [a, b] = [ringed(outlines.from), ringed(outlines.to)];
  let matched: { a: number[]; b: number[]; closed: boolean };
  try {
    matched = matchShapes(a, b);
  } catch {
    // Two outlines with no length (points on one spot) still travel: each point to its share of the other.
    const closed = !!outlines.from.closed && !!outlines.to.closed;
    matched = { a, b, closed };
  }
  const n = Math.max(2, Math.round(count));
  return { from: resample(matched.a, n), to: resample(matched.b, n), closed: matched.closed };
}

/** How much of the frame the page covers in a morph: it rises over the first quarter, holds, and falls over the last. */
export const morphCover = (t: number) => smootherstep(Math.min(clamp01(t), 1 - clamp01(t)) / 0.25);
/** How far the outline has changed: not at all while the page rises, wholly once it starts to fall. */
export const morphProgress = (t: number) => easeInOutCubic((clamp01(t) - 0.25) / 0.5);

export type MorphFrame = { cover: number; progress: number; points: number[]; closed: boolean; stroke?: string; fill?: string; width: number; id?: string };

/**
 * A morph on frame `t`. Colors mix only when both are real colors (name theme colors with their values first); the
 * id is the part before's until the cut and the part after's from it, so the style draws its line the same way as
 * the part beneath at both ends.
 */
export function morph(t: number, plan: MorphPlan, outlines: { from: MorphOutline; to: MorphOutline }): MorphFrame {
  const p = morphProgress(t);
  const [f, g] = [outlines.from, outlines.to];
  // Exactly the outline before until it moves, exactly the outline after once it has arrived.
  const points = p <= 0 ? [...plan.from] : p >= 1 ? [...plan.to] : plan.from.map((v, i) => v + (plan.to[i]! - v) * p);
  const paint = (x: string | undefined, y: string | undefined) => (x && y ? String(mix(x, y, p)) : p < 0.5 ? x : y);
  const stroke = paint(f.stroke, g.stroke);
  const fill = paint(f.fill, g.fill);
  const id = clamp01(t) < 0.5 ? f.id : g.id;
  return {
    cover: morphCover(t),
    progress: p,
    points,
    closed: plan.closed,
    ...(stroke ? { stroke } : {}),
    ...(fill ? { fill } : {}),
    width: (f.width ?? 6) + ((g.width ?? 6) - (f.width ?? 6)) * p,
    ...(id ? { id } : {}),
  };
}
