// Technical drawing in 2.5D: plates, blocks and stacks drawn in isometric projection, assemblies whose parts come apart
// along one axis and go back exactly where they were, and dimension lines that measure what is on screen.
//
// Everything here is built from the engine's own paths, words and groups and only writes tracks, so it renders, styles
// and blends like anything else, and every frame is a function of the arguments alone. Colors are theme color names or
// plain values chosen by the caller; nothing here picks a look.
import type { Behavior, MotionTools, NodeSpec, Props, Value } from "../core/types.ts";
import { circle } from "../kits/shapes.ts";
import { bounds, centroid, toFlat, type Pt } from "./geometry.ts";
import { apply, decompose, invert, type Mat } from "./matrix.ts";
import { anticipateMove, drawStroke, springSettle, toward } from "./moves.ts";
import { num, over, str, unique, worldOutline } from "./util.ts";

const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const unit = (v: Pt): Pt => {
  const l = Math.hypot(v[0], v[1]);
  return l > 1e-12 ? [v[0] / l, v[1] / l] : [1, 0];
};

// ---------------------------------------------------------------------------------------------------------------------
// Isometric projection

export type P3 = [number, number, number];
export type Iso = {
  angle?: number; // degrees the ground axes rise from the horizontal; 30 is true isometric
  scale?: number; // screen units per drawing unit
};
export type IsoAxis = "x" | "y" | "z";

// A point of the drawing on screen. x runs down to the right, y down to the left, z straight up; y grows downward on
// screen, as everywhere in the engine, so a point nearer the viewer sits lower.
export function isoPoint([x, y, z]: P3, iso: Iso = {}): Pt {
  const a = ((iso.angle ?? 30) * Math.PI) / 180;
  const k = iso.scale ?? 1;
  return [(x - y) * Math.cos(a) * k, ((x + y) * Math.sin(a) - z) * k];
}

// Which way one of the drawing's axes runs on screen, as a unit vector.
export function isoAxis(axis: IsoAxis, iso: Iso = {}): Pt {
  const a = ((iso.angle ?? 30) * Math.PI) / 180;
  if (axis === "x") return [Math.cos(a), Math.sin(a)];
  if (axis === "y") return [-Math.cos(a), Math.sin(a)];
  return [0, -1];
}

// An axis of the drawing, or the same axis the other way.
export type IsoDirection = IsoAxis | "-x" | "-y" | "-z";
const isoWay = (d: IsoDirection, iso: Iso): Pt => {
  const v = isoAxis(d.replace("-", "") as IsoAxis, iso);
  return d.startsWith("-") ? [-v[0], -v[1]] : v;
};

// The place, turn, slant and size that lay something drawn flat (words, say) onto a plane of the drawing with its middle
// at `at`: its own rightward direction runs along `across` and its own downward direction along `down`. The result is a
// node's own x, y, rotate, skew, scaleX and scaleY, never mirrored when the two run the way a reader expects.
export function isoPlane(across: IsoDirection, down: IsoDirection, at: P3, iso: Iso = {}) {
  const [u, d] = [isoWay(across, iso), isoWay(down, iso)];
  const k = iso.scale ?? 1;
  const p = isoPoint(at, iso);
  return decompose([u[0] * k, u[1] * k, d[0] * k, d[1] * k, p[0], p[1]] as Mat);
}

export type IsoFaces = { top: Pt[]; left: Pt[]; right: Pt[] };

// The three faces a viewer sees of a box `w` along x, `d` along y and `h` tall, standing on the ground with its middle on
// the origin. Each face is a closed outline, and neighbouring faces share their edge exactly.
export function isoFaces(w: number, d: number, h: number, iso: Iso = {}): IsoFaces {
  const [x, y] = [w / 2, d / 2];
  const p = (a: number, b: number, c: number) => isoPoint([a, b, c], iso);
  const close = (pts: Pt[]) => [...pts, pts[0]!];
  return {
    top: close([p(-x, -y, h), p(x, -y, h), p(x, y, h), p(-x, y, h)]),
    left: close([p(-x, y, h), p(x, y, h), p(x, y, 0), p(-x, y, 0)]),
    right: close([p(x, -y, h), p(x, y, h), p(x, y, 0), p(x, -y, 0)]),
  };
}

export type IsoLayerOptions = Iso & {
  w?: number; // along the drawing's x axis
  d?: number; // along its y axis
  h?: number; // thickness, straight up
  x?: number; // where the layer's middle sits, in its parent's coordinates
  y?: number;
  elevation?: number; // how far it is lifted off the ground, in drawing units
  parent?: string;
  z?: number; // order among its siblings
  fill?: Value; // faces are only outlined without one
  stroke?: Value;
  strokeWidth?: number;
  shade?: [number, number, number]; // brightness of the top, left and right faces, so one color reads as a solid
  label?: string;
  labelOn?: "top" | "front" | "side" | "screen"; // laid on the top face, on a side face, or upright over the top
  labelSize?: number;
  labelColor?: Value;
  props?: Props; // anything else for the layer's group
};

// One plate or block of a 2.5D drawing: a group `id` at its place, holding its faces `id.left`, `id.right` and `id.top`
// (in that order, so the top is drawn last) and, given a label, its words `id.label`. Only engine primitives, so a
// layer can be moved, exploded, styled and drawn on like anything else.
export function isoLayer(id: string, o: IsoLayerOptions = {}): NodeSpec[] {
  const iso: Iso = { angle: o.angle, scale: o.scale };
  const [w, d, h] = [o.w ?? 200, o.d ?? 200, o.h ?? 24];
  const faces = isoFaces(w, d, h, iso);
  const lift = (o.elevation ?? 0) * (iso.scale ?? 1);
  const [top, left, right] = o.shade ?? [1, 0.84, 0.68];
  const line: Props = { stroke: o.stroke ?? "ink", strokeWidth: o.strokeWidth ?? 3, lineJoin: "round" };
  const face = (name: keyof IsoFaces, brightness: number): NodeSpec => ({
    id: `${id}.${name}`,
    kind: "path",
    parent: id,
    props: { points: toFlat(faces[name]), closed: 1, ...line, ...(o.fill !== undefined ? { fill: o.fill, brightness } : {}) },
  });
  const out: NodeSpec[] = [
    { id, kind: "group", parent: o.parent, props: { x: o.x ?? 0, y: (o.y ?? 0) - lift, ...(o.z !== undefined ? { z: o.z } : {}), ...o.props } },
    face("left", left),
    face("right", right),
    face("top", top),
  ];
  if (o.label !== undefined) {
    const size = o.labelSize ?? Math.max(12, Math.min(w, d) * 0.18 * (iso.scale ?? 1));
    const on = o.labelOn ?? "top";
    // Words on a face read left to right: along x on the top and the front, and back along y on the right-hand side.
    const place = on === "top" ? isoPlane("x", "y", [0, 0, h], iso)
      : on === "front" ? isoPlane("x", "-z", [0, d / 2, h / 2], iso)
      : on === "side" ? isoPlane("-y", "-z", [w / 2, 0, h / 2], iso)
      : { ...isoPlane("x", "y", [0, 0, h], iso), rotate: 0, skew: 0, scaleX: 1, scaleY: 1 };
    out.push({ id: `${id}.label`, kind: "text", parent: id, props: { text: o.label, size, color: o.labelColor ?? o.stroke ?? "ink", ...place } });
  }
  return out;
}

export type IsoStackLayer = Omit<IsoLayerOptions, "x" | "y" | "elevation" | "parent" | "z" | "angle" | "scale"> & { name?: string };
export type IsoStackOptions = Iso & Omit<IsoLayerOptions, "elevation" | "label" | "labelOn" | "props"> & {
  gap?: number; // drawing units between one layer's top and the next one's bottom
  props?: Props;
};

// Layers stacked on one footprint, bottom first: a group `id` holding layers `id.<name or n>`, each lifted by the ones
// beneath it and drawn over them. Each layer takes the stack's settings unless it gives its own.
export function isoStack(id: string, layers: IsoStackLayer[], o: IsoStackOptions = {}): NodeSpec[] {
  if (!layers.length) throw new Error("isoStack needs at least one layer");
  const { gap = 0, x = 0, y = 0, parent, z, props, ...shared } = o;
  const out: NodeSpec[] = [{ id, kind: "group", parent, props: { x, y, ...(z !== undefined ? { z } : {}), ...props } }];
  let elevation = 0;
  const names = new Set<string>();
  layers.forEach((layer, i) => {
    const name = layer.name ?? String(i);
    if (names.has(name)) throw new Error(`isoStack ${id} has two layers called ${name}`);
    names.add(name);
    const { name: _, ...own } = layer;
    out.push(...isoLayer(`${id}.${name}`, { ...shared, ...own, angle: o.angle, scale: o.scale, parent: id, elevation, z: i }));
    elevation += (own.h ?? shared.h ?? 24) + gap;
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Dimension lines

export type DimensionEnds = "arrow" | "tick" | "dot";
export type DimensionOptions = {
  from: Pt; // the two measured points, in the coordinates the dimension is drawn in
  to: Pt;
  along?: Pt; // the direction measured; the points themselves by default. The line sits on its left (with y down)
  offset?: number; // from the outermost measured point to the dimension line
  gap?: number; // left open between a measured point and its witness line
  extend?: number; // how far witness lines run past the dimension line
  label?: string; // otherwise the measured length times `per`
  unit?: string;
  per?: number;
  decimals?: number;
  ends?: DimensionEnds;
  arrow?: number; // length of an arrowhead or tick
  labelAt?: "above" | "inline"; // beside the line, or in a break in it
  size?: number; // of the words
  stroke?: Value;
  color?: Value; // of the words; the stroke otherwise
  strokeWidth?: number;
  parent?: string;
  z?: number;
};
export type DimensionGeometry = {
  length: number; // measured, in drawing units
  text: string;
  u: Pt; // along the line, from `from` to `to`
  n: Pt; // away from what is measured
  a: Pt; // where the dimension line meets each witness line
  b: Pt;
  center: Pt;
  witness: [Pt[], Pt[]];
  halves: [Pt[], Pt[]]; // each from the middle outward
  heads: [Pt[], Pt[]]; // each in its own coordinates, its tip on the origin
  tips: [Pt, Pt];
  inside: boolean; // whether the arrowheads fit between the witness lines
  label: { at: Pt; rotate: number; size: number };
};

// A measured length as words: the label if there is one, otherwise the number; and a unit, spaced if it is a word.
export function dimensionText(length: number, o: Pick<DimensionOptions, "label" | "unit" | "per" | "decimals"> = {}): string {
  const shown = o.label ?? (length * (o.per ?? 1)).toFixed(Math.max(0, Math.min(6, Math.round(o.decimals ?? 0))));
  if (!o.unit) return shown;
  return /^[\p{L}]/u.test(o.unit) ? `${shown} ${o.unit}` : `${shown}${o.unit}`;
}

// Where every part of a dimension goes, worked out once from the measured points.
export function dimensionGeometry(o: DimensionOptions): DimensionGeometry {
  const u = unit(o.along ?? [o.to[0] - o.from[0], o.to[1] - o.from[1]]);
  const n: Pt = [u[1], -u[0]];
  const offset = o.offset ?? 40;
  const gap = o.gap ?? 6;
  const extend = o.extend ?? 10;
  const width = o.strokeWidth ?? 3;
  const arrow = o.arrow ?? Math.max(10, width * 5);
  const size = o.size ?? 28;
  const length = Math.abs(dot([o.to[0] - o.from[0], o.to[1] - o.from[1]], u));
  const text = dimensionText(length, o);
  const out = Math.max(dot(o.from, n), dot(o.to, n)) + offset;
  const a = add(o.from, n, out - dot(o.from, n));
  const b = add(o.to, n, out - dot(o.to, n));
  const center: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const witness: [Pt[], Pt[]] = [[add(o.from, n, gap), add(a, n, extend)], [add(o.to, n, gap), add(b, n, extend)]];
  const ends = o.ends ?? "arrow";
  // Arrowheads go outside the witness lines when there is no room for both between them, as a drafter would draw it.
  const inside = ends !== "arrow" || length >= arrow * 2.6;
  const ab = Math.sign(dot([b[0] - a[0], b[1] - a[1]], u)) || 1;
  const toA: Pt = [-u[0] * ab, -u[1] * ab];
  const toB: Pt = [u[0] * ab, u[1] * ab];
  const inline = (o.labelAt ?? "above") === "inline";
  const room = inline ? Math.min(length / 2 - arrow, text.length * size * 0.3 + size * 0.4) : 0;
  const reach = inside ? 0 : arrow * 1.8;
  const halves: [Pt[], Pt[]] = [
    [add(center, toA, Math.max(0, room)), add(a, toA, reach)],
    [add(center, toB, Math.max(0, room)), add(b, toB, reach)],
  ];
  const head = (way: Pt): Pt[] => {
    if (ends === "tick") {
      const s: Pt = unit([way[0] + n[0], way[1] + n[1]]);
      return [[-s[0] * arrow * 0.5, -s[1] * arrow * 0.5], [s[0] * arrow * 0.5, s[1] * arrow * 0.5]];
    }
    if (ends === "dot") return toPtsOf(circle(0, 0, Math.max(width * 1.4, arrow * 0.22), 24));
    // The tip on the origin, pointing `way` (or back inward, when it sits outside).
    const point: Pt = inside ? way : [-way[0], -way[1]];
    const base = add([0, 0], point, -arrow);
    return [[0, 0], add(base, n, arrow * 0.34), add(base, n, -arrow * 0.34), [0, 0]];
  };
  let rotate = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
  if (rotate > 90 + 1e-9) rotate -= 180;
  else if (rotate <= -90 + 1e-9) rotate += 180;
  const at = inline ? center : add(center, n, size * 0.75 + width);
  return { length, text, u, n, a, b, center, witness, halves, heads: [head(toA), head(toB)], tips: [a, b], inside, label: { at, rotate, size } };
}

const toPtsOf = (flat: number[]): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!]);
  return out;
};

// A finished dimension: a group `id` holding `id.witness.a` and `.b`, the two halves of the line `id.line.a` and `.b`
// (each drawn from the middle outward), the ends `id.end.a` and `.b` (each placed on its tip), and the words `id.label`.
export function dimensionSpec(id: string, o: DimensionOptions): NodeSpec[] {
  const g = dimensionGeometry(o);
  const stroke = o.stroke ?? "ink";
  const width = o.strokeWidth ?? 3;
  const line = (name: string, pts: Pt[], more: Props = {}): NodeSpec => ({ id: `${id}.${name}`, kind: "path", parent: id, props: { points: toFlat(pts), stroke, strokeWidth: width, lineCap: "butt", ...more } });
  const ends = o.ends ?? "arrow";
  const end = (name: string, i: 0 | 1): NodeSpec => ({
    id: `${id}.end.${name}`,
    kind: "path",
    parent: id,
    props: { x: g.tips[i][0], y: g.tips[i][1], points: toFlat(g.heads[i]), stroke, strokeWidth: ends === "tick" ? width * 1.2 : width * 0.6, ...(ends === "tick" ? { lineCap: "round" } : { closed: 1, fill: stroke }) },
  });
  return [
    { id, kind: "group", parent: o.parent, props: o.z !== undefined ? { z: o.z } : {} },
    line("witness.a", g.witness[0], { strokeWidth: width * 0.7, strokeOpacity: 0.85 }),
    line("witness.b", g.witness[1], { strokeWidth: width * 0.7, strokeOpacity: 0.85 }),
    line("line.a", g.halves[0]),
    line("line.b", g.halves[1]),
    end("a", 0),
    end("b", 1),
    { id: `${id}.label`, kind: "text", parent: id, props: { text: g.text, x: g.label.at[0], y: g.label.at[1], rotate: g.label.rotate, size: g.label.size, color: o.color ?? stroke } },
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// Behaviors

// Everything a thing covers on screen: its own outline, or for a group, all that its parts cover.
function extentOf(tools: MotionTools, id: string, frame: number): Pt[] {
  if (tools.kind(id) !== "group") return worldOutline(tools, id, frame);
  const all = tools.children(id).flatMap((c) => extentOf(tools, c, frame));
  return all.length ? all : worldOutline(tools, id, frame);
}

const SIDES = ["bottom", "top", "left", "right"] as const;

// Where each part of an assembly sat before it came apart, kept for the compile that exploded it, so `reassemble` can
// put every part back exactly. Keyed by the compile's own tools, so nothing outlives the scene being made.
type Home = { x: number; y: number; z: number; delay: number };
const exploded = new WeakMap<MotionTools, Map<string, { homes: Map<string, Home>; traces: Map<string, string> }>>();

// Lines a drafting move draws for itself (the traces of an explode), which are never parts of the assembly.
const helpers = new WeakMap<MotionTools, Set<string>>();
const partsOf = (tools: MotionTools, id: string) => tools.children(id).filter((c) => !helpers.get(tools)?.has(c));

const zKeys = (from: number, to: number, at: number) => [{ at: Math.max(0, at - 1), value: from }, { at, value: to, ease: "step" as const }];

export const DRAFTING: Record<string, Behavior> = {
  // An exploded view: a group's parts come apart along one line, keeping their order, each a `spread` from the next, and
  // settle there. The part furthest along is drawn in front. args: angle (degrees on screen; -90 is up), axis (x, y or z
  // of an isometric drawing, or radial: out from the middle), spread, anchor (first, center or last: which part stays),
  // stagger (frames, outermost first), frames, back, bounce, front (last or first), trace (1: dashed lines show the way
  // each part went), color, iso (the drawing's angle)
  explode: ({ target, start, args, ctx, tools }) => {
    const ids = partsOf(tools, target);
    if (!ids.length) throw new Error("explode needs a group with parts");
    const frames = Math.max(2, Math.round(num(args.frames, ctx.theme.moveFrames * 3)));
    const spread = num(args.spread, 60);
    const stagger = Math.max(0, num(args.stagger, 3));
    const axis = str(args.axis, "");
    if (axis && !["x", "y", "z", "radial"].includes(axis)) throw new Error(`explode axis is x, y, z or radial, not ${axis}`);
    const anchor = str(args.anchor, "first");
    if (!["first", "center", "last"].includes(anchor)) throw new Error(`explode anchor is first, center or last, not ${anchor}`);
    const iso: Iso = { angle: num(args.iso, 30) };
    const feel = { back: num(args.back, 0.04), lead: 0.18, bounce: num(args.bounce, 0.1) };
    const homes = ids.map((id): Home => ({ x: num(tools.value(id, "x", start), 0), y: num(tools.value(id, "y", start), 0), z: num(tools.value(id, "z", start), 0), delay: 0 }));
    const at = homes.map((h): Pt => [h.x, h.y]);
    const n = ids.length;
    let offsets: Pt[];
    let depth: number[];
    let reach: number[];
    if (axis === "radial") {
      const middle = centroid(at);
      const far = Math.max(1e-9, ...at.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1])));
      offsets = at.map((p) => [((p[0] - middle[0]) / far) * spread, ((p[1] - middle[1]) / far) * spread]);
      reach = offsets.map((o) => Math.hypot(o[0], o[1]));
      depth = homes.map((h) => h.z);
    } else {
      const way = axis ? isoAxis(axis as IsoAxis, iso) : (() => {
        const a = (num(args.angle, -90) * Math.PI) / 180;
        return [Math.cos(a), Math.sin(a)] as Pt;
      })();
      // Order along the line, the way the parts already sit, ties kept in the order they were made.
      const order = ids.map((_, i) => i).sort((i, j) => dot(at[i]!, way) - dot(at[j]!, way) || i - j);
      const rank = new Array<number>(n);
      order.forEach((i, r) => (rank[i] = r));
      const k = anchor === "first" ? 0 : anchor === "last" ? n - 1 : (n - 1) / 2;
      offsets = rank.map((r) => [way[0] * (r - k) * spread, way[1] * (r - k) * spread]);
      reach = rank.map((r) => Math.abs(r - k));
      const front = str(args.front, "last");
      depth = rank.map((r) => (front === "first" ? n - 1 - r : r));
    }
    const most = Math.max(...reach);
    const spots = new Map<number, number>();
    [...new Set(reach.map((r) => Math.round(r * 1e6) / 1e6))].sort((a, b) => b - a).forEach((r, i) => spots.set(r, i));
    const traces = new Map<string, string>();
    ids.forEach((id, i) => {
      const home = homes[i]!;
      const [ox, oy] = offsets[i]!;
      // Outermost first, so no part has to pass through another; with radial, by how far each goes.
      const turn = axis === "radial" ? (most > 0 ? ((most - reach[i]!) / most) * (n - 1) : 0) : spots.get(Math.round(reach[i]! * 1e6) / 1e6)!;
      const begin = start + Math.round(turn * stagger);
      home.delay = begin - start;
      const p = (t: number) => anticipateMove(t, feel);
      if (depth[i] !== home.z) tools.write({ target: id, prop: "z", keys: zKeys(home.z, depth[i]!, start) });
      if (Math.hypot(ox, oy) <= 1e-9) return;
      if (Math.abs(ox) > 1e-12) tools.write({ target: id, prop: "x", keys: over(begin, frames, (t) => toward(home.x, home.x + ox, p(t), t)) });
      if (Math.abs(oy) > 1e-12) tools.write({ target: id, prop: "y", keys: over(begin, frames, (t) => toward(home.y, home.y + oy, p(t), t)) });
      tools.emit({ name: "separate", at: begin, data: { target: id } });
      if (args.trace) {
        const line = unique(tools, `${target}.trace.${id.split(".").at(-1)}`);
        tools.spawn({ id: line, kind: "path", parent: target, props: { points: [home.x, home.y, home.x + ox, home.y + oy], stroke: args.color ?? "ink", strokeWidth: num(args.width, 2), strokeOpacity: 0.6, dash: [8, 7], lineCap: "butt", drawn: 0, z: Math.min(...depth) - 1 } }, { before: ids[0] });
        tools.write({ target: line, prop: "drawn", keys: over(begin, frames, (t) => (t >= 1 ? 1 : clamp01(p(t)))) });
        traces.set(id, line);
        (helpers.get(tools) ?? helpers.set(tools, new Set()).get(tools)!).add(line);
      }
    });
    const book = exploded.get(tools) ?? exploded.set(tools, new Map()).get(tools)!;
    book.set(target, { homes: new Map(ids.map((id, i) => [id, homes[i]!])), traces });
    return [];
  },

  // Puts an exploded group's parts back exactly where they sat before it came apart, the last to leave first, each
  // easing off, travelling home and seating with a small settle. Each arrival emits a "snap" event for sound. Without an
  // explode before it, parts go back to where they were made. args: frames, stagger, back, bounce
  reassemble: ({ target, start, args, ctx, tools }) => {
    const record = exploded.get(tools)?.get(target);
    const ids = record ? [...record.homes.keys()] : partsOf(tools, target);
    if (!ids.length) throw new Error("reassemble needs a group with parts");
    const frames = Math.max(2, Math.round(num(args.frames, ctx.theme.moveFrames * 3)));
    const stagger = Math.max(0, num(args.stagger, 3));
    const feel = { back: num(args.back, 0.05), lead: 0.16, bounce: num(args.bounce, 0.06) };
    const p = (t: number) => anticipateMove(t, feel);
    const homes = ids.map((id): Home => record?.homes.get(id) ?? { x: num(tools.props(id).x, 0), y: num(tools.props(id).y, 0), z: num(tools.props(id).z, 0), delay: 0 });
    const now = ids.map((id): Pt => [num(tools.value(id, "x", start), 0), num(tools.value(id, "y", start), 0)]);
    // The last out comes back first; without a record, the nearest to home first. Parts already home take no turn.
    const away = ids.map((_, i) => Math.hypot(now[i]![0] - homes[i]!.x, now[i]![1] - homes[i]!.y));
    const key = (i: number) => Math.round((record ? -homes[i]!.delay : away[i]!) * 1e6) / 1e6;
    const keys = [...new Set(ids.flatMap((_, i) => (away[i]! > 1e-9 ? [key(i)] : [])))].sort((a, b) => a - b);
    const turns = ids.map((_, i) => (away[i]! > 1e-9 ? keys.indexOf(key(i)) * stagger : 0));
    ids.forEach((id, i) => {
      const home = homes[i]!;
      const begin = start + Math.round(turns[i]!);
      const end = begin + frames;
      const [x0, y0] = now[i]!;
      if (Math.abs(x0 - home.x) > 1e-12) tools.write({ target: id, prop: "x", keys: over(begin, frames, (t) => toward(x0, home.x, p(t), t)) });
      if (Math.abs(y0 - home.y) > 1e-12) tools.write({ target: id, prop: "y", keys: over(begin, frames, (t) => toward(y0, home.y, p(t), t)) });
      const z = num(tools.value(id, "z", start), 0);
      if (z !== home.z) tools.write({ target: id, prop: "z", keys: zKeys(z, home.z, end) });
      if (away[i]! > 1e-9) tools.emit({ name: "snap", at: end, data: { target: id } });
      // Its trace is taken back up with it, its far end staying with the part all the way home.
      const line = record?.traces.get(id);
      if (line) {
        const shown = num(tools.value(line, "drawn", start), 1);
        tools.write({ target: line, prop: "drawn", keys: over(begin, frames, (t) => (t >= 1 ? 0 : shown * clamp01(1 - p(t)))) });
      }
    });
    exploded.get(tools)?.delete(target);
    return [];
  },

  // Measures a thing on screen with a drafter's dimension: witness lines grow out from it, the dimension line runs out
  // from its middle to both ends, the ends arrive, and the words say the length (counting up when they are the number).
  // args: side (bottom, top, left, right) or to (a second part, measured origin to origin along axis: x, y or along),
  // offset, label, unit, per (units a pixel, for a label read from the drawing), decimals, ends (arrow, tick, dot),
  // labelAt (above or inline), size, stroke, color, strokeWidth, gap, extend, frames
  dimension: ({ target, start, args, ctx, tools }) => {
    const parent = tools.parent(target);
    const back = parent ? invert(tools.matrix(parent, start) as Mat) : ([1, 0, 0, 1, 0, 0] as Mat);
    const local = (p: Pt) => apply(back, p);
    let from: Pt;
    let to: Pt;
    let along: Pt;
    if (typeof args.to === "string") {
      if (!tools.has(args.to)) throw new Error(`dimension to=${args.to} names nothing on screen`);
      const centre = (id: string) => local(apply(tools.matrix(id, start) as Mat, [0, 0]));
      const [p, q] = [centre(target), centre(args.to)];
      const axis = str(args.axis, "along");
      const side = str(args.side, axis === "y" ? "left" : "top");
      if (axis === "x") [from, to, along] = side === "bottom" ? [p[0] >= q[0] ? p : q, p[0] >= q[0] ? q : p, [-1, 0]] : [p[0] <= q[0] ? p : q, p[0] <= q[0] ? q : p, [1, 0]];
      else if (axis === "y") [from, to, along] = side === "right" ? [p[1] <= q[1] ? p : q, p[1] <= q[1] ? q : p, [0, 1]] : [p[1] >= q[1] ? p : q, p[1] >= q[1] ? q : p, [0, -1]];
      else if (axis === "along") [from, to, along] = side === "bottom" || side === "right" ? [q, p, [p[0] - q[0], p[1] - q[1]]] : [p, q, [q[0] - p[0], q[1] - p[1]]];
      else throw new Error(`dimension axis is x, y or along, not ${axis}`);
    } else {
      const side = str(args.side, "bottom");
      if (!(SIDES as readonly string[]).includes(side)) throw new Error(`dimension side is ${SIDES.join(", ")}, not ${side}`);
      const b = bounds(extentOf(tools, target, start).map(local));
      [from, to, along] = side === "bottom" ? [[b.x1, b.y1], [b.x0, b.y1], [-1, 0]]
        : side === "top" ? [[b.x0, b.y0], [b.x1, b.y0], [1, 0]]
        : side === "left" ? [[b.x0, b.y1], [b.x0, b.y0], [0, -1]]
        : [[b.x1, b.y0], [b.x1, b.y1], [0, 1]];
    }
    const size = num(args.size, Math.max(14, Math.round(Math.min(ctx.width, ctx.height) * 0.03)));
    const ends = str(args.ends, "arrow");
    if (!["arrow", "tick", "dot"].includes(ends)) throw new Error(`dimension ends are arrow, tick or dot, not ${ends}`);
    const labelAt = str(args.labelAt, "above");
    if (labelAt !== "above" && labelAt !== "inline") throw new Error(`dimension labelAt is above or inline, not ${labelAt}`);
    const o: DimensionOptions = {
      from, to, along,
      offset: num(args.offset, 40), gap: num(args.gap, 6), extend: num(args.extend, 10),
      label: args.label === undefined ? undefined : String(args.label),
      unit: typeof args.unit === "string" ? args.unit : undefined,
      per: num(args.per, 1), decimals: num(args.decimals, 0),
      ends: ends as DimensionEnds, labelAt, size,
      stroke: args.stroke ?? "ink", color: args.color, strokeWidth: num(args.strokeWidth, 3),
      arrow: typeof args.arrow === "number" ? args.arrow : undefined,
      parent,
    };
    const g = dimensionGeometry(o);
    const id = unique(tools, `${target}.dimension`);
    const specs = dimensionSpec(id, o);
    // Everything starts hidden and arrives in turn.
    for (const spec of specs) {
      const hidden: Props = spec.kind === "path" ? (spec.id.includes(".end.") ? { opacity: 0, scaleX: 0.01, scaleY: 0.01 } : { drawn: 0 }) : spec.kind === "text" ? { opacity: 0 } : {};
      tools.spawn({ ...spec, props: { ...spec.props, ...hidden } });
    }
    const frames = Math.max(8, Math.round(num(args.frames, ctx.theme.moveFrames * 3)));
    const span = (a: number, b: number) => [start + Math.round(frames * a), Math.max(1, Math.round(frames * (b - a)))] as const;
    const [w0, wn] = span(0, 0.34);
    const [l0, ln] = span(0.22, 0.74);
    const [e0, en] = span(0.68, 1);
    const [t0, tn] = span(0.3, 0.8);
    for (const w of ["witness.a", "witness.b"]) tools.write({ target: `${id}.${w}`, prop: "drawn", keys: over(w0, wn, (t) => drawStroke(t, 0.4)) });
    for (const h of ["line.a", "line.b"]) tools.write({ target: `${id}.${h}`, prop: "drawn", keys: over(l0, ln, (t) => drawStroke(t, 0.42)) });
    for (const e of ["end.a", "end.b"]) {
      for (const prop of ["scaleX", "scaleY"]) tools.write({ target: `${id}.${e}`, prop, keys: over(e0, en, (t) => toward(0.01, 1, springSettle(t, { bounce: 0.3 }), t)) });
      tools.write({ target: `${id}.${e}`, prop: "opacity", keys: [{ at: e0, value: 0 }, { at: e0 + Math.max(1, Math.round(en / 3)), value: 1, ease: "smooth" }] });
    }
    const words = `${id}.label`;
    const rise = g.label.size * 0.35;
    const [lx, ly] = g.label.at;
    tools.write({ target: words, prop: "opacity", keys: [{ at: t0, value: 0 }, { at: t0 + Math.max(1, Math.round(tn * 0.45)), value: 1, ease: "smooth" }] });
    tools.write({ target: words, prop: "x", keys: over(t0, tn, (t) => toward(lx - g.n[0] * rise, lx, springSettle(t, { bounce: 0.1 }), t)) });
    tools.write({ target: words, prop: "y", keys: over(t0, tn, (t) => toward(ly - g.n[1] * rise, ly, springSettle(t, { bounce: 0.1 }), t)) });
    if (args.label === undefined) {
      // The number counts up as the line runs out, and reads the full length when the line arrives.
      const keys = [{ at: 0, value: dimensionText(0, o) }];
      for (let i = 0; i <= ln; i++) {
        const text = i === ln ? g.text : dimensionText(g.length * drawStroke(i / ln, 0.42), o);
        if (text !== keys.at(-1)!.value) keys.push({ at: l0 + i, value: text });
      }
      tools.write({ target: words, prop: "text", keys: keys.map((k) => ({ ...k, ease: "step" as const })) });
    }
    return [];
  },
};
