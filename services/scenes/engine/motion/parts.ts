// How many parts relate: attaching, connecting, staggering, splitting one into many and merging many into one.
import { featureEnabled } from "../core/features.ts";
import type { Behavior, Constraint, Key, MotionTools, NodeSpec, Value } from "../core/types.ts";
import { area, centroid, closeRing, isLoop, ring, slice, toFlat, wedges, type Pt } from "./geometry.ts";
import { apply, decompose, invert, mul, type Mat } from "./matrix.ts";
import { matchShapes } from "./morph.ts";
import { seeded } from "./random.ts";
import { anticipateMove, springSettle, toward } from "./moves.ts";
import { ease, lineOf, num, over, str, worldAt, worldOutline } from "./util.ts";

const meta = (f: Behavior, selects = true): Behavior => Object.assign(f, { selects });

// The settings a stagger keeps for itself. The shape of a cascade, wave or radial order is read only for that order, so
// a behavior that has its own angle (a wipe, say) still gets it.
const staggerArgs = (order: string) => new Set(["use", "gap", "order", "seed", "from", ...(order === "cascade" || order === "wave" ? ["angle", "cycles", "amplitude"] : []), ...(order === "radial" ? ["cx", "cy"] : [])]);

export const STAGGER_ORDERS = ["index", "reverse", "center", "edges", "x", "y", "random", "distance", "cascade", "radial", "wave"] as const;
export type StaggerShape = { seed?: number; from?: Pt; angle?: number; cycles?: number; amplitude?: number };

// Spread scores evenly over 0 to n - 1, so parts placed evenly get even delays whatever their spacing.
const spreadOver = (scores: number[]) => {
  const [lo, hi] = [Math.min(...scores), Math.max(...scores)];
  // Rounded, so parts that sit level (on one diagonal, say) share their turn exactly.
  return scores.map((s) => (hi - lo > 1e-9 ? Math.round(((s - lo) / (hi - lo)) * (scores.length - 1) * 1e9) / 1e9 : 0));
};

// The order parts take their turn in, as a delay rank for each, from where they sit alone. Parts may share a rank.
// cascade sweeps across them along `angle` (degrees, 45 runs from the top left), radial spreads out from `from` (or their
// middle), and wave is a cascade whose front ripples `cycles` times across the way it sweeps, by `amplitude`.
export function orderRanks(points: Pt[], order: string, shape: StaggerShape = {}): number[] {
  const n = points.length;
  const by = (scores: number[]) => {
    const sorted = [...scores].sort((a, b) => a - b);
    return scores.map((s) => sorted.indexOf(s));
  };
  const turn = ((shape.angle ?? 45) * Math.PI) / 180;
  const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
  switch (order) {
    case "index": return points.map((_, i) => i);
    case "reverse": return points.map((_, i) => n - 1 - i);
    case "center": return points.map((_, i) => Math.round(Math.abs(i - (n - 1) / 2)));
    case "edges": return points.map((_, i) => Math.round((n - 1) / 2 - Math.abs(i - (n - 1) / 2)));
    case "x": return by(points.map((p) => p[0]));
    case "y": return by(points.map((p) => p[1]));
    case "random": {
      const r = seeded(shape.seed ?? 1);
      return by(points.map(() => r()));
    }
    case "distance": case "radial": {
      if (order === "distance" && !shape.from) throw new Error("stagger by distance needs `from`: a part");
      const o = shape.from ?? centroid(points);
      const far = points.map((p) => Math.hypot(p[0] - o[0], p[1] - o[1]));
      if (order === "radial") return spreadOver(far);
      const most = Math.max(...far) || 1;
      return far.map((d) => (d / most) * (n - 1));
    }
    case "cascade": return spreadOver(points.map((p) => p[0] * ux + p[1] * uy));
    case "wave": {
      const along = points.map((p) => p[0] * ux + p[1] * uy);
      const across = points.map((p) => -p[0] * uy + p[1] * ux);
      const [lo, hi] = [Math.min(...across), Math.max(...across)];
      const span = Math.max(...along) - Math.min(...along) || hi - lo || 1;
      const cycles = shape.cycles ?? 1;
      const amp = shape.amplitude ?? 0.25;
      return spreadOver(along.map((a, i) => a + amp * span * Math.sin(2 * Math.PI * cycles * ((across[i]! - lo) / (hi - lo || 1)))));
    }
    default: throw new Error(`unknown stagger order ${order}; the orders are ${STAGGER_ORDERS.join(", ")}`);
  }
}

// The same ranks for parts on screen, read from where each one sits at `start`.
export function staggerRanks(tools: MotionTools, ids: string[], start: number, args: Record<string, Value>): number[] {
  const order = str(args.order, "index");
  const from: Pt | undefined = typeof args.from === "string" ? worldAt(tools, args.from, start) : args.cx !== undefined || args.cy !== undefined ? [num(args.cx, 0), num(args.cy, 0)] : undefined;
  if (order === "distance" && typeof args.from !== "string") throw new Error("stagger by distance needs `from`: a part");
  const points = ["index", "reverse", "center", "edges", "random"].includes(order) ? ids.map((): Pt => [0, 0]) : ids.map((id) => worldAt(tools, id, start));
  return orderRanks(points, order, { seed: num(args.seed, 1), from, angle: typeof args.angle === "number" ? args.angle : undefined, cycles: typeof args.cycles === "number" ? args.cycles : undefined, amplitude: typeof args.amplitude === "number" ? args.amplitude : undefined });
}

// Fades one thing out and another in over the last frames of a move.
const swapKeys = (at: number, blendFrames: number, from: number, to: number): Key[] => [{ at: at - blendFrames, value: from }, { at, value: to, ease: "smooth" }];

// Slices of `whole` for each part, in the order they sit around it, sized by how big each part is.
function slicesFor(whole: Pt[], parts: { id: string; line: Pt[] }[]) {
  const edge = ring(whole);
  const c = centroid(edge);
  const wind = area(edge) >= 0 ? 1 : -1;
  const first = Math.atan2(edge[0]![1] - c[1], edge[0]![0] - c[0]);
  const turn = (p: Pt) => {
    const a = (wind * (Math.atan2(p[1] - c[1], p[0] - c[0]) - first)) % (Math.PI * 2);
    return a < 0 ? a + Math.PI * 2 : a;
  };
  const sized = parts.map((p) => ({ ...p, angle: turn(centroid(ring(p.line))), size: Math.max(1, Math.abs(area(ring(p.line)))) })).sort((a, b) => a.angle - b.angle);
  // Start the first slice so that it is centred on the first part.
  const total = sized.reduce((s, p) => s + p.size, 0);
  const phase = ((sized[0]!.angle / (Math.PI * 2) - sized[0]!.size / total / 2) % 1 + 1) % 1;
  const cut = wedges(edge, sized.map((p) => p.size), phase);
  return sized.map((p, i) => ({ id: p.id, wedge: cut[i]! }));
}


export type TreeFeel = {
  bend?: number; // how far the path bows off the straight line, as a share of the distance; the sign picks the side
  back?: number; // wind-up before a departure, as a share of the way
  bounce?: number; // overshoot on arrival, as a share of the way (a departure arrives with none unless asked)
  fade?: number; // share of the time the fade takes: at the start of an arrival, at the end of a departure
};

// Moves a whole tree through its root, retaining the children's own geometry and hierarchy. With `reveal` the tree comes
// out of `to` and springs into its own place; otherwise it winds up, travels to `to` and fades into it. Either way it
// lands on its exact pose on the last frame.
export function transferTree(tools: MotionTools, id: string, to: string, start: number, frames: number, reveal = false, feel: TreeFeel = {}) {
  const parent = tools.parent(id);
  const origin = tools.matrix(to, start) as Mat;
  const pose = decompose(parent ? mul(invert(tools.matrix(parent, start) as Mat), origin) : origin);
  const n = Math.max(1, Math.round(frames));
  const end = start + n;
  const curve = reveal ? (t: number) => springSettle(t, { bounce: feel.bounce ?? 0.14 }) : (t: number) => anticipateMove(t, { back: feel.back ?? 0.06, lead: 0.2, bounce: feel.bounce ?? 0 });
  const span: Record<string, [number, number]> = {};
  for (const prop of ["x", "y", "rotate", "skew", "scaleX", "scaleY"] as const) {
    const own = num(tools.value(id, prop, start), prop.startsWith("scale") ? 1 : 0);
    let [a, b] = reveal ? [pose[prop], own] : [own, pose[prop]];
    // A turn takes the short way round. Only the end that is not the tree's own pose is moved by whole turns.
    if (prop === "rotate" || prop === "skew") {
      const near = (v: number, ref: number) => v - 360 * Math.round((v - ref) / 360);
      if (reveal) a = near(a, b);
      else b = near(b, a);
    }
    span[prop] = [a, b];
  }
  const [x0, x1] = span.x!;
  const [y0, y1] = span.y!;
  const chord = Math.hypot(x1 - x0, y1 - y0);
  const sag = num(feel.bend, 0) * chord;
  const [nx, ny] = chord > 1e-9 ? [-(y1 - y0) / chord, (x1 - x0) / chord] : [0, 0];
  // A bow that follows the travel: widest halfway along, gone on arrival, and swinging a touch the other way while the
  // tree passes its mark and comes back.
  const bow = (t: number) => {
    if (t <= 0 || t >= 1) return 0;
    const p = curve(t);
    return 4 * sag * p * (1 - p);
  };
  for (const [prop, [a, b]] of Object.entries(span)) {
    const arcs = (prop === "x" || prop === "y") && Math.abs(sag) > 1e-9;
    if (Math.abs(a - b) < 1e-12 && !arcs) {
      tools.write({ target: id, prop, keys: [{ at: start, value: a }, { at: end, value: b, ease: "linear" }] });
      continue;
    }
    const lean = prop === "x" ? nx : prop === "y" ? ny : 0;
    tools.write({ target: id, prop, keys: over(start, n, (t) => toward(a, b, curve(t), t) + (arcs ? lean * bow(t) : 0)) });
  }
  const shown = num(tools.value(id, "opacity", start), 1);
  const fade = Math.max(1, Math.round(n * Math.max(0.05, Math.min(1, num(feel.fade, 0.4)))));
  tools.write({ target: id, prop: "opacity", keys: reveal
    ? [{ at: 0, value: 0 }, { at: start, value: 0 }, { at: start + fade, value: shown, ease: "smooth" }]
    : [{ at: start, value: shown }, { at: end - fade, value: shown }, { at: end, value: 0, ease: "smooth" }] });
}

function splitGroup(tools: MotionTools, target: string, start: number, frames: number, args: Record<string, Value>) {
  if (typeof args.into === "string") {
    const ids = args.into.split(",").flatMap((pattern) => tools.select(pattern.trim()));
    if (ids.includes(target)) throw new Error("split destinations must differ from the source");
    // The pieces fan out on alternate sides of their straight paths, a beat apart, and spring into place.
    const gap = Math.max(0, num(args.gap, 2));
    const bend = num(args.bend, 0.16);
    ids.forEach((id, i) => transferTree(tools, id, target, start + i * gap, Math.max(1, frames - i * gap), true, { bend: (i % 2 ? -1 : 1) * bend, bounce: num(args.bounce, 0.14) }));
    tools.write({ target, prop: "opacity", keys: [{ at: start, value: num(tools.value(target, "opacity", start), 1) }, { at: start + frames, value: 0, ease: "smooth" }] });
    return;
  }
  const children = tools.children(target);
  if (children.length < 2) throw new Error("group split needs at least two children or into= destinations");
  const clone = (id: string, as: string, parent: string) => {
    tools.spawn({ id: as, kind: tools.kind(id), parent, props: Object.fromEntries(Object.entries(tools.props(id)).map(([p, v]) => [p, tools.value(id, p, start) ?? v])) });
    for (const child of tools.children(id)) clone(child, as + "." + child.split(".").at(-1), as);
  };
  for (let i = 0; i < 2; i++) {
    const id = target + ".part." + i;
    tools.spawn({ id, kind: "group", parent: tools.parent(target), props: { ...tools.props(target), opacity: 0 } });
    for (const [j, child] of children.entries()) if (j % 2 === i) clone(child, id + "." + j, id);
    for (const p of ["x", "y", "rotate", "skew", "scaleX", "scaleY"]) tools.write({ target: id, prop: p, keys: [{ at: start, value: tools.value(target, p, start) ?? (p.startsWith("scale") ? 1 : 0) }] });
    // The halves press together for a beat, part, pass their marks and settle; each tips away from the other and rights
    // itself as it lands, so the break reads as a force rather than a slide.
    const x = num(tools.value(target, "x", start), 0);
    const side = i ? 1 : -1;
    const goal = x + side * num(args.spread, 120);
    const feel = { back: num(args.back, 0.08), lead: 0.2, bounce: num(args.bounce, 0.12) };
    tools.write({ target: id, prop: "x", keys: over(start, frames, (t) => toward(x, goal, anticipateMove(t, feel), t)) });
    const tilt = num(args.tilt, 4);
    if (tilt) tools.write({ target: id, prop: "rotate", blend: "add", keys: over(start, frames, (t) => (t <= 0 || t >= 1 ? 0 : side * tilt * Math.sin(Math.PI * t) * Math.exp(-2.5 * t))) });
    tools.write({ target: id, prop: "opacity", keys: [{ at: start, value: num(tools.value(target, "opacity", start), 1) }] });
  }
  tools.write({ target, prop: "opacity", keys: [{ at: start, value: 0 }] });
}

export const PARTS: Record<string, Behavior> = {
  // Follows another part wherever it goes, across the tree, without changing the tree. Its own moves still apply on top.
  // args: to, frames (until release; otherwise for the rest of the scene), lag (frames behind, for follow-through),
  // x, y (offset from `to`; otherwise it keeps the gap it had), rotate (turn with it), scale (grow with it)
  attach: ({ target, start, args, ctx, now, tools }) => {
    if (typeof args.to !== "string") throw new Error("attach needs `to`: a part");
    const to = args.to;
    if (!tools.has(to)) throw new Error(`nothing called ${to}`);
    const lag = num(args.lag, 0);
    const end = args.frames === undefined ? ctx.frames : start + num(args.frames, 0);
    const parent = tools.parent(target);
    const [rotates, scales] = [!!args.rotate, !!args.scale];
    const [x0, y0] = [num(now("x"), 0), num(now("y"), 0)];
    const props = ["x", "y", ...(rotates ? ["rotate"] : []), ...(scales ? ["scaleX", "scaleY"] : [])];
    const source0 = tools.matrix(to, start) as Mat;
    const self0 = tools.matrix(target, start) as Mat;
    // The gap at the moment of attaching, held in the source's own space if it turns or scales with it, otherwise in the world.
    const fixed: Pt | undefined = args.x !== undefined || args.y !== undefined ? [num(args.x, 0), num(args.y, 0)] : undefined;
    const carried = rotates || scales;
    const hold: Mat = fixed ? [1, 0, 0, 1, fixed[0], fixed[1]] : carried ? mul(invert(source0), self0) : [1, 0, 0, 1, self0[4] - source0[4], self0[5] - source0[5]];
    const pose0 = decompose(mul(parent ? invert(tools.matrix(parent, start) as Mat) : ([1, 0, 0, 1, 0, 0] as Mat), self0));
    tools.constrain({
      target,
      props,
      start,
      end,
      solve: (f, read, own) => {
        const source = read.matrix(to, Math.max(start, f - lag)) as Mat;
        const world: Mat = carried ? mul(source, hold) : [1, 0, 0, 1, source[4] + hold[4], source[5] + hold[5]];
        const pose = decompose(parent ? mul(invert(read.matrix(parent, f) as Mat), world) : world);
        const out: Record<string, Value> = { x: pose.x + num(own("x"), x0) - x0, y: pose.y + num(own("y"), y0) - y0 };
        if (rotates) out.rotate = pose.rotate;
        if (scales) {
          out.scaleX = pose.scaleX * (fixed ? pose0.scaleX : 1);
          out.scaleY = pose.scaleY * (fixed ? pose0.scaleY : 1);
        }
        return out;
      },
    });
    return [];
  },

  // Keeps a line stretched between two parts as they move, like a graph edge between nodes.
  // args: from, to, gap (space left at each end), frames
  tether: ({ target, start, args, ctx, tools }) => {
    const [a, b] = [args.from, args.to];
    if (typeof a !== "string" || typeof b !== "string") throw new Error("tether needs `from` and `to`: two parts");
    const gap = num(args.gap, 0);
    const self = target;
    const constraint: Constraint = {
      target,
      props: ["points"],
      start,
      end: args.frames === undefined ? ctx.frames : start + num(args.frames, 0),
      solve: (f, read) => {
        const toSelf = invert(read.matrix(self, f) as Mat);
        const [ma, mb] = [read.matrix(a, f) as Mat, read.matrix(b, f) as Mat];
        const [p, q]: Pt[] = [[ma[4], ma[5]], [mb[4], mb[5]]];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const [ux, uy] = [((q[0] - p[0]) / len) * Math.min(gap, len / 2), ((q[1] - p[1]) / len) * Math.min(gap, len / 2)];
        return { points: toFlat([apply(toSelf, [p[0] + ux, p[1] + uy]), apply(toSelf, [q[0] - ux, q[1] - uy])]) };
      },
    };
    tools.constrain(constraint);
    return [];
  },

  // Runs any behavior across many parts, each a beat after the last.
  // args: use, gap, order (index, reverse, center, edges, x, y, distance, random, cascade, radial, wave), from, seed;
  // angle, cycles, amplitude (for cascade and wave), cx, cy (a centre for radial), then anything for `use`
  stagger: meta(({ target, start, args, tools }) => {
    if (typeof args.use !== "string") throw new Error("stagger needs `use`: a behavior");
    const ids = tools.select(target);
    const gap = num(args.gap, 4);
    const own = staggerArgs(str(args.order, "index"));
    const rest = Object.fromEntries(Object.entries(args).filter(([k]) => !own.has(k)));
    staggerRanks(tools, ids, start, args).forEach((rank, i) => tools.run(args.use as string, ids[i]!, start + Math.round(rank * gap), rest));
    return [];
  }),

  // Many parts arrive one after another in a shaped order: each comes in from an offset, grows, turns upright and
  // settles on a spring, and is hidden until its turn. It works on top of any other motion the parts have.
  // args: order (as stagger: index, reverse, center, edges, x, y, distance, random, cascade, radial, wave), gap, frames,
  // dx, dy (where each comes from, relative to its place), scale (the size it starts at), turn (degrees it starts
  // turned by), bounce, fade (share of the time it takes to appear), from, seed, angle, cycles, amplitude, cx, cy
  staggeredEnter: meta(({ target, start, args, ctx, tools }) => {
    const ids = tools.select(target);
    const gap = Math.max(0, num(args.gap, 3));
    const frames = Math.max(2, Math.round(num(args.frames, ctx.theme.moveFrames * 2)));
    const [dx, dy] = [num(args.dx, 0), num(args.dy, 40)];
    const [scale, turn] = [num(args.scale, 0.6), num(args.turn, 0)];
    const bounce = num(args.bounce, 0.22);
    const fade = Math.max(1, Math.round(frames * Math.max(0.05, Math.min(1, num(args.fade, 0.35)))));
    staggerRanks(tools, ids, start, args).forEach((rank, i) => {
      const id = ids[i]!;
      const at = start + Math.round(rank * gap);
      const p = (t: number) => springSettle(t, { bounce });
      const offset = (size: number) => over(at, frames, (t) => (t <= 0 ? size : t >= 1 ? 0 : size * (1 - p(t))));
      if (dx) tools.write({ target: id, prop: "x", blend: "add", keys: offset(dx) });
      if (dy) tools.write({ target: id, prop: "y", blend: "add", keys: offset(dy) });
      if (turn) tools.write({ target: id, prop: "rotate", blend: "add", keys: offset(turn) });
      if (scale !== 1) for (const prop of ["scaleX", "scaleY"]) tools.write({ target: id, prop, blend: "multiply", keys: over(at, frames, (t) => toward(scale, 1, p(t), t)) });
      tools.write({ target: id, prop: "opacity", blend: "multiply", keys: [{ at: 0, value: 0 }, { at, value: 0 }, { at: at + fade, value: 1, ease: "smooth" }] });
    });
    return [];
  }),

  // Breaks a path into new parts called `<target>.part.<n>`, or reshapes it into parts that already exist.
  // args: parts (how many) and spread (how far they fly), turn (seeded tumble in degrees), seed; or into (a pattern of
  // existing parts, hidden until they arrive). Also frames, ease. A filled shape cuts into slices, a line into lengths.
  split: ({ target, start, args, ctx, tools }) => {
    const frames = num(args.frames, ctx.theme.moveFrames * 2);
    const curve = ease(args.ease, typeof args.into === "string" ? "smooth" : "overshoot");
    const end = start + frames;
    if (tools.kind(target) === "group" && featureEnabled("transforms", ctx.features)) {
      splitGroup(tools, target, start, frames, args);
      return [];
    }
    const line = lineOf(tools, target, start);
    const loop = isLoop(line) || !!tools.value(target, "closed", start);
    const random = seeded(num(args.seed, 1));
    const base = { ...tools.props(target) };
    const shown = num(tools.value(target, "opacity", start), 1);
    const name = (i: number) => `${target}.part.${i}`;
    const make = (pts: Pt[], i: number) => {
      const spec: NodeSpec = { id: name(i), kind: "path", parent: tools.parent(target), props: { ...base, x: tools.value(target, "x", start)!, y: tools.value(target, "y", start)!, rotate: tools.value(target, "rotate", start)!, scaleX: tools.value(target, "scaleX", start)!, scaleY: tools.value(target, "scaleY", start)!, points: toFlat(pts), closed: loop ? 1 : 0, smooth: 0, opacity: 0, drawn: 1 } };
      tools.spawn(spec, { before: target });
      tools.write({ target: name(i), prop: "opacity", keys: [{ at: start, value: shown }] });
    };
    tools.write({ target, prop: "opacity", keys: [{ at: start, value: 0 }] });

    if (typeof args.into === "string") {
      const ids = args.into.split(",").flatMap((pattern) => tools.select(pattern.trim()));
      const self = tools.matrix(target, start) as Mat;
      const toSelf = invert(self);
      const goals = ids.map((id) => ({ id, line: worldOutline(tools, id, start).map((p) => apply(toSelf, p)) }));
      const cut = loop ? slicesFor(line, goals) : goals.map((g, i) => ({ id: g.id, wedge: slice(line, i / goals.length, (i + 1) / goals.length) }));
      const blend = Math.min(8, Math.max(1, Math.round(frames / 3)));
      cut.forEach(({ id, wedge }, i) => {
        const goal = goals.find((g) => g.id === id)!.line;
        make(wedge, i);
        const m = matchShapes(toFlat(wedge), toFlat(goal));
        tools.write({ target: name(i), prop: "points", keys: [{ at: start, value: m.a }, { at: end, value: m.b, ease: curve }] });
        tools.write({ target: name(i), prop: "opacity", keys: swapKeys(end + blend, blend, shown, 0) });
        tools.write({ target: id, prop: "opacity", keys: [{ at: 0, value: 0 }, ...swapKeys(end + blend, blend, 0, 1)] });
      });
      return [];
    }

    const n = Math.max(2, num(args.parts, 4));
    const sizes = Array.from({ length: n }, () => 0.75 + random() * 0.5);
    const sum = sizes.reduce((s, v) => s + v, 0);
    let at = 0;
    const pieces = loop
      ? wedges(line, sizes)
      : sizes.map((size) => {
          const piece = slice(line, at, Math.min(1, at + size / sum));
          at += size / sum;
          return piece;
        });
    const spread = num(args.spread, 120);
    const tumble = num(args.turn, 0);
    const middle = loop ? centroid(ring(line)) : centroid(line);
    const worldTurn = tools.matrix(target, start) as Mat;
    const parent = tools.parent(target);
    const inParent = (parent ? mul(invert(tools.matrix(parent, start) as Mat), worldTurn) : worldTurn) as Mat;
    pieces.forEach((piece, i) => {
      make(piece, i);
      const c = centroid(ring(piece.length > 2 ? piece : closeRing(piece)));
      const [dx, dy] = [c[0] - middle[0], c[1] - middle[1]];
      const away: Pt = [inParent[0] * dx + inParent[2] * dy, inParent[1] * dx + inParent[3] * dy];
      const size = Math.hypot(away[0], away[1]) || 1;
      const [x, y] = [num(tools.value(target, "x", start), 0), num(tools.value(target, "y", start), 0)];
      tools.write({ target: name(i), prop: "x", keys: [{ at: start, value: x }, { at: end, value: x + (away[0] / size) * spread, ease: curve }] });
      tools.write({ target: name(i), prop: "y", keys: [{ at: start, value: y }, { at: end, value: y + (away[1] / size) * spread, ease: curve }] });
      const rotate = num(tools.value(target, "rotate", start), 0);
      if (tumble) tools.write({ target: name(i), prop: "rotate", keys: [{ at: start, value: rotate }, { at: end, value: rotate + (random() * 2 - 1) * tumble, ease: curve }] });
    });
    return [];
  },

  // Many parts become one. Each path reshapes into its slice of the whole; anything else travels there and shrinks away.
  // The whole stays hidden until they arrive. args: into (a part), frames, ease
  merge: meta(({ target, start, args, ctx, tools }) => {
    if (typeof args.into !== "string") throw new Error("merge needs `into`: the part they become");
    const whole = args.into;
    const ids = tools.select(target);
    const frames = num(args.frames, ctx.theme.moveFrames * 2);
    const curve = ease(args.ease, "smooth");
    const end = start + frames;
    const blend = Math.min(8, Math.max(1, Math.round(frames / 3)));
    if (featureEnabled("transforms", ctx.features) && (tools.kind(whole) === "group" || ids.some((id) => tools.kind(id) === "group"))) {
      if (ids.includes(whole)) throw new Error("merge destination must differ from its sources");
      for (const id of ids) transferTree(tools, id, whole, start, frames);
      tools.write({ target: whole, prop: "opacity", keys: [{ at: 0, value: 0 }, { at: start, value: 0 }, { at: end, value: 1, ease: curve }] });
      return [];
    }
    const shape = lineOf(tools, whole, start);
    const self = tools.matrix(whole, start) as Mat;
    const toWhole = invert(self);
    const cut = slicesFor(shape, ids.map((id) => ({ id, line: worldOutline(tools, id, start).map((p) => apply(toWhole, p)) })));
    for (const { id, wedge } of cut) {
      const toPart = mul(invert(tools.matrix(id, start) as Mat), self);
      const goal = wedge.map((p) => apply(toPart, p));
      if (tools.kind(id) === "path") {
        const m = matchShapes(tools.value(id, "points", start) as number[], toFlat(goal), { smoothA: !!tools.value(id, "smooth", start) });
        tools.write({ target: id, prop: "points", keys: [{ at: start, value: m.a }, { at: end, value: m.b, ease: curve }] });
        tools.write({ target: id, prop: "smooth", keys: [{ at: start, value: 0 }] });
      } else {
        const middle = apply(self, centroid(ring(wedge)));
        const parent = tools.parent(id);
        const there = parent ? apply(invert(tools.matrix(parent, start) as Mat), middle) : middle;
        for (const [prop, value] of [["x", there[0]], ["y", there[1]], ["scaleX", 0.2], ["scaleY", 0.2]] as const) {
          tools.write({ target: id, prop, keys: [{ at: start, value: tools.value(id, prop, start)! }, { at: end, value, ease: curve }] });
        }
      }
      tools.write({ target: id, prop: "opacity", keys: swapKeys(end + blend, blend, num(tools.value(id, "opacity", start), 1), 0) });
    }
    tools.write({ target: whole, prop: "opacity", keys: [{ at: 0, value: 0 }, ...swapKeys(end + blend, blend, 0, 1)] });
    return [];
  }),
};
