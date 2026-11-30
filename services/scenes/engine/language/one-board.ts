// One board: in a world whose space is one continuous canvas, the whole video is one board. Everything a scene draws
// stays on it, under its own id, exactly where the scene put it, in one board coordinate space: a scene's own
// coordinates, where the frame at rest is the board's first screen. A later scene starts with all of it there and adds
// to it, and the camera, `drop` and every move reach anything on it, whichever scene drew it.
//
// The engine only keeps what is drawn, starts each scene's camera where the last one left it, and at the very end pulls
// back to a view that fits everything on the board, which is a measurement. It never decides where anything goes and
// never moves anything on its own. Engine code here is generic and never names a style.
import { EASES } from "../core/ease.ts";
import { evaluate, sample } from "../core/evaluate.ts";
import type { Primitive, Props, Resolved, Scene, SceneDoc, NodeSpec, Track } from "../core/types.ts";
import { svgPathBounds } from "../motion/auto-camera.ts";
import { CAMERA, cameraMatrix, cameraViewport, frameCameraBounds, type CameraBounds, type CameraView } from "../motion/camera.ts";
import { polyline, type Pt } from "../motion/geometry.ts";
import { apply, decompose, IDENTITY, local, mul, type Mat } from "../motion/matrix.ts";

/** A thing on the board: its id, kind, parent on the board (none: the board itself) and its own properties. */
export type BoardThing = { id: string; kind: Primitive; parent?: string; props: Props };
/** The board as a scene leaves it: every thing drawn so far, and where the camera was looking. */
export type BoardState = { things: BoardThing[]; view: Required<CameraView> };
/** What a built one-board scene knows about its board: what it found there, and when its last pullback starts. */
export type BoardSceneMeta = { kept: string[]; overviewFrom?: number; state: BoardState };

/** Whether a style's world makes the whole video one board: one continuous canvas, joined without a break. */
export const isOneBoard = (world: { space?: string; transition?: { mode?: string } } | undefined): boolean =>
  world?.space === "canvas" && world.transition?.mode === "continuous";

/** Margin around everything on the board in the final view, as a share of the frame. */
export const BOARD_FIT_MARGIN = 0.065;

// Properties that only mean something while a scene is being built, not on a finished drawing.
const TRANSIENT = new Set(["hlW", "hlH", "hlBevel", "hlSeed", "hlOpacity", "truth", "spec", "pointsLocal", "realW", "realH"]);
// Engine-made helpers that are not drawings: a carry's departing copies.
const helper = (id: string) => id === "__continuous_exit" || id.startsWith("__prev.");

const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const round1 = (v: number) => Math.round(v * 10) / 10;
const round4 = (v: number) => Math.round(v * 10000) / 10000;
const corners = (b: CameraBounds): Pt[] => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
const poseOf = (p: Props): Mat => local({ x: num(p.x), y: num(p.y), rotate: num(p.rotate), skew: num(p.skew), scaleX: num(p.scaleX, 1), scaleY: num(p.scaleY, 1) });

const viewOf = (p: Props, width: number, height: number): Required<CameraView> => ({
  panX: num(p.panX, width / 2),
  panY: num(p.panY, height / 2),
  zoom: Math.max(1e-4, num(p.zoom, 1)),
  tilt: num(p.tilt),
  pitch: num(p.pitch),
  yaw: num(p.yaw),
  orbit: num(p.orbit),
});

function clean(raw: Props): Props {
  const out: Props = {};
  for (const [k, v] of Object.entries(raw)) {
    if (TRANSIENT.has(k) || v === undefined) continue;
    if (typeof v === "number") out[k] = round4(v);
    else if (Array.isArray(v)) out[k] = v.map((n) => (typeof n === "number" ? round1(n) : n));
    else out[k] = v;
  }
  return out;
}

/**
 * The board at a frame of a scene (its last by default): every thing shown, in board coordinates (the camera's own
 * transform is not part of it), with its id, parent and properties as they are then. What is hidden, erased, undrawn
 * or fixed to the screen is not on the board.
 */
export function boardOf(scene: Scene, frame = scene.frames - 1): BoardState {
  const roots = evaluate(scene, Math.max(0, Math.min(scene.frames - 1, frame)));
  let view = viewOf({}, scene.width, scene.height);
  const things: BoardThing[] = [];
  const visit = (nodes: Resolved[], parent: string | undefined) => {
    for (const node of nodes) {
      if (helper(node.id)) continue;
      if (node.id === CAMERA) {
        view = viewOf(node.props, scene.width, scene.height);
        visit(node.children, undefined);
        continue;
      }
      const p = node.props;
      if (p.screen || num(p.opacity, 1) <= 0.02) continue;
      if ((node.kind === "path" || node.kind === "text") && num(p.drawn, 1) <= 0.01) continue;
      const at = things.length;
      things.push({ id: node.id, kind: node.kind, ...(parent ? { parent } : {}), props: clean(p) });
      visit(node.children, node.id);
      // A group with nothing shown in it is not a drawing.
      if (node.kind === "group" && things.length === at + 1) things.pop();
    }
  };
  visit(roots, undefined);
  return { things, view };
}

// The box one drawn thing covers, in its own coordinates.
function ownBox(kind: Primitive, p: Props): CameraBounds | undefined {
  let pts: Pt[] = [];
  if (kind === "path") {
    if (typeof p.d === "string") {
      const b = svgPathBounds(p.d);
      if (b) pts = corners(b);
    } else if (Array.isArray(p.points) && p.points.length >= 4) pts = polyline(p.points as number[], false);
  } else if (kind === "text") {
    const text = String(p.text ?? "");
    if (!text.trim()) return undefined;
    const size = num(p.size, 60);
    const w = num(p.tw, Math.max(size * 0.5, text.length * size * 0.56));
    const x0 = p.anchor === "start" ? 0 : p.anchor === "end" ? -w : -w / 2;
    pts = corners({ x0, y0: -size * 0.6, x1: x0 + w, y1: size * 0.6 });
  } else if (kind === "image") {
    const [hw, hh] = [num(p.w) / 2, num(p.h) / 2];
    if (hw > 0 && hh > 0) pts = corners({ x0: -hw, y0: -hh, x1: hw, y1: hh });
  }
  if (!pts.length) return undefined;
  const pad = Math.max(num(p.strokeWidth), num(p.borderWidth)) / 2;
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  return { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad };
}

const unite = (a: CameraBounds | undefined, b: CameraBounds): CameraBounds =>
  a ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) } : { ...b };

/** Where each thing on the board is, in board coordinates: a drawn thing's own box, a group's the box of all it holds. */
export function boardBoxes(board: Pick<BoardState, "things">): Map<string, CameraBounds> {
  const world = new Map<string, Mat>();
  const parentOf = new Map<string, string | undefined>();
  const out = new Map<string, CameraBounds>();
  for (const t of board.things) {
    const m = mul(t.parent ? (world.get(t.parent) ?? IDENTITY) : IDENTITY, poseOf(t.props));
    world.set(t.id, m);
    parentOf.set(t.id, t.parent);
    const own = t.kind === "group" ? undefined : ownBox(t.kind, t.props);
    if (!own) continue;
    const seen = corners(own).map((q) => apply(m, q));
    const box: CameraBounds = { x0: Math.min(...seen.map((q) => q[0])), y0: Math.min(...seen.map((q) => q[1])), x1: Math.max(...seen.map((q) => q[0])), y1: Math.max(...seen.map((q) => q[1])) };
    for (let id: string | undefined = t.id; id; id = parentOf.get(id)) out.set(id, unite(out.get(id), box));
  }
  return out;
}

/**
 * Puts the board under a scene: every thing on it is there from the first frame under its own id, behind what the
 * scene draws, and the camera starts where the last scene left it. A thing the scene writes again under the same id is
 * the scene's from then on (the same thing, written anew); what an earlier thing held keeps its place on the board.
 * `kept`: the ids that come from the board.
 */
export function onBoard(doc: SceneDoc, board: BoardState | undefined): { doc: SceneDoc; kept: string[] } {
  if (!board) return { doc: { ...doc, camera: doc.camera ?? {} }, kept: [] };
  const added = new Set(doc.steps.flatMap((s) => (s.add ?? []).map((n) => n.id)));
  // A thing is the scene's when the scene adds it or a thing it is part of (a kit's parts are named after it).
  const taken = (id: string) => {
    const bits = id.split(".");
    for (let i = 1; i <= bits.length; i++) if (added.has(bits.slice(0, i).join("."))) return true;
    return false;
  };
  const byId = new Map(board.things.map((t) => [t.id, t]));
  const kept: NodeSpec[] = [];
  for (const t of board.things) {
    if (taken(t.id)) continue;
    // A thing whose holder the scene wrote anew stays where it is on the board, held by the nearest holder that stays.
    let parent = t.parent;
    let pose = poseOf(t.props);
    let opacity = num(t.props.opacity, 1);
    while (parent && taken(parent)) {
      const up = byId.get(parent)!;
      pose = mul(poseOf(up.props), pose);
      opacity *= num(up.props.opacity, 1);
      parent = up.parent;
    }
    const props: Props = parent === t.parent ? { ...t.props } : { ...t.props, ...roundPose(decompose(pose)), opacity: round4(opacity) };
    kept.push({ id: t.id, kind: t.kind, ...(parent ? { parent } : {}), props });
  }
  const steps = kept.length ? [{ at: 0, enter: "none" as const, add: kept }, ...doc.steps] : doc.steps;
  return { doc: { ...doc, camera: { ...board.view }, steps }, kept: kept.map((n) => n.id) };
}

const roundPose = (m: ReturnType<typeof decompose>): Props => ({
  x: round4(m.x),
  y: round4(m.y),
  rotate: round4(m.rotate),
  skew: Math.abs(m.skew) < 1e-9 ? 0 : round4(m.skew),
  scaleX: round4(m.scaleX),
  scaleY: round4(m.scaleY),
});

// ---------------------------------------------------------------------------------------------------------------------
// After the scene is compiled.

const VIEW_PROPS = ["panX", "panY", "zoom", "tilt", "pitch", "yaw", "orbit"] as const;
const MATRIX_PROPS = ["x", "y", "rotate", "skew", "scaleX", "scaleY"] as const;

// The camera's view at every frame, read from its tracks alone (cheap: nothing else is evaluated).
function cameraViews(scene: Scene): Required<CameraView>[] {
  const node = scene.nodes.find((n) => n.id === CAMERA);
  const tracks = new Map(scene.tracks.filter((t) => t.target === CAMERA).map((t) => [t.prop, t]));
  return Array.from({ length: scene.frames }, (_, f) => {
    const p: Props = {};
    for (const prop of VIEW_PROPS) {
      const t = tracks.get(prop);
      const v = t ? sample(t.keys, f) : node?.props[prop];
      if (v !== undefined) p[prop] = v;
    }
    return viewOf(p, scene.width, scene.height);
  });
}

function blend(a: Required<CameraView>, b: Required<CameraView>, u: number): Required<CameraView> {
  const lerp = (x: number, y: number) => x + (y - x) * u;
  return { panX: lerp(a.panX, b.panX), panY: lerp(a.panY, b.panY), zoom: a.zoom * Math.pow(b.zoom / a.zoom, u), tilt: lerp(a.tilt, b.tilt), pitch: lerp(a.pitch, b.pitch), yaw: lerp(a.yaw, b.yaw), orbit: lerp(a.orbit, b.orbit) };
}

// One key a frame, without the frames a straight line through their neighbours gives anyway.
function keysOf(values: number[]): Track["keys"] {
  const keys: Track["keys"] = [];
  values.forEach((v, f) => {
    const [a, b] = [keys.at(-2), keys.at(-1)];
    if (a && b && typeof a.value === "number" && typeof b.value === "number" && Math.abs(a.value + ((v - a.value) * (b.at - a.at)) / (f - a.at) - b.value) < 1e-6) keys.pop();
    keys.push({ at: f, value: v, ...(f ? { ease: "linear" as const } : {}) });
  });
  return keys;
}

function writeCamera(scene: Scene, views: Required<CameraView>[]): Scene {
  const series = new Map<string, number[]>([...VIEW_PROPS, ...MATRIX_PROPS].map((p) => [p, []]));
  for (const v of views) {
    const m = decompose(cameraMatrix(v, scene));
    for (const p of VIEW_PROPS) series.get(p)!.push(round4(v[p]));
    for (const p of MATRIX_PROPS) series.get(p)!.push(p === "skew" && Math.abs(m.skew) < 1e-9 ? 0 : round4(m[p]));
  }
  const own = new Set<string>([...VIEW_PROPS, ...MATRIX_PROPS]);
  const tracks = [...scene.tracks.filter((t) => !(t.target === CAMERA && own.has(t.prop))), ...[...series].map(([prop, values]) => ({ target: CAMERA, prop, keys: keysOf(values) }))];
  const nodes = scene.nodes.map((n) => (n.id === CAMERA ? { ...n, props: { ...n.props, ...Object.fromEntries([...series].map(([p, v]) => [p, v[0]!])) } } : n));
  return { ...scene, nodes, tracks };
}

export type FinishOptions = {
  /** Ids that came from the board (from `onBoard`). */
  kept: string[];
  /** The last scene of the video: the camera ends on a view that fits everything on the board. */
  final?: boolean;
  /** How long the final pullback moves and then holds, in frames. */
  moveFrames?: number;
  holdFrames?: number;
};

/**
 * Finishes a one-board scene: notes the board it leaves (before anything below changes what shows), pulls back at the
 * end of the video to fit everything on the board, and leaves out of the picture what the camera cannot see (a thing
 * from the board that nothing moves and no view of this scene reaches is not drawn, which keeps long videos fast).
 */
export function finishBoard(scene: Scene, o: FinishOptions): Scene & { board: BoardSceneMeta } {
  const last = scene.frames - 1;
  const state = boardOf(scene, last);
  let out: Scene = scene;
  let overviewFrom: number | undefined;
  const views = cameraViews(scene);
  if (o.final && state.things.length) {
    let all: CameraBounds | undefined;
    const boxes = boardBoxes(state);
    for (const t of state.things) if (!t.parent && boxes.get(t.id)) all = unite(all, boxes.get(t.id)!);
    const move = Math.max(6, Math.round(o.moveFrames ?? scene.fps * 0.9));
    const hold = Math.max(4, Math.round(o.holdFrames ?? scene.fps * 0.9));
    if (all && last > move + hold) {
      const fit = frameCameraBounds(all, scene, 1, BOARD_FIT_MARGIN);
      const whole: Required<CameraView> = { panX: fit.panX, panY: fit.panY, zoom: Math.min(1, fit.zoom), tilt: 0, pitch: 0, yaw: 0, orbit: 0 };
      overviewFrom = last - move - hold;
      const from = views[overviewFrom]!;
      for (let f = overviewFrom; f <= last; f++) views[f] = blend(from, whole, EASES.smooth(Math.min(1, (f - overviewFrom) / move)));
      out = writeCamera(scene, views);
    }
  }
  out = cull(out, new Set(o.kept), views);
  return { ...out, board: { kept: o.kept, state, ...(overviewFrom !== undefined ? { overviewFrom } : {}) } };
}

// Things from the board that hold still in this scene, out of every view at a frame, are not drawn at that frame.
function cull(scene: Scene, kept: Set<string>, views: Required<CameraView>[]): Scene {
  if (!kept.size) return scene;
  const moving = new Set<string>();
  const parentOf = new Map(scene.nodes.map((n) => [n.id, n.parent]));
  for (const t of scene.tracks) for (let id: string | undefined = t.target; id; id = parentOf.get(id)) moving.add(id);
  const tops = scene.nodes.filter((n) => kept.has(n.id) && (!n.parent || n.parent === CAMERA) && !moving.has(n.id));
  if (!tops.length) return scene;
  const boxes = boardBoxes({ things: scene.nodes.filter((n) => kept.has(n.id)).map((n) => ({ id: n.id, kind: n.kind, ...(n.parent && n.parent !== CAMERA ? { parent: n.parent } : {}), props: n.props })) });
  const seen = views.map((v) => {
    const pts = cameraViewport(v, scene);
    const pad = 48 / v.zoom;
    return { x0: Math.min(...pts.map((p) => p[0])) - pad, y0: Math.min(...pts.map((p) => p[1])) - pad, x1: Math.max(...pts.map((p) => p[0])) + pad, y1: Math.max(...pts.map((p) => p[1])) + pad };
  });
  const tracks: Track[] = [];
  const nodes = scene.nodes.map((n) => {
    if (!tops.includes(n)) return n;
    const b = boxes.get(n.id);
    if (!b) return n;
    const shown = num(n.props.opacity, 1);
    const values = seen.map((v) => (b.x1 >= v.x0 && b.x0 <= v.x1 && b.y1 >= v.y0 && b.y0 <= v.y1 ? shown : 0));
    if (values.every((v) => v === shown)) return n;
    tracks.push({ target: n.id, prop: "opacity", keys: values.map((value, at) => ({ at, value, ease: "step" as const })).filter((k, i, all) => i === 0 || all[i - 1]!.value !== k.value) });
    return { ...n, props: { ...n.props, opacity: values[0]! } };
  });
  return { ...scene, nodes, tracks: [...scene.tracks, ...tracks] };
}
