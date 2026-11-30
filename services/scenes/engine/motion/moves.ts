// How one thing travels and carries weight: morphs, paths, arcs, physics, squash and stretch.
import { relativeProps } from "./relative.ts";
import { EASES } from "../core/ease.ts";
import type { Behavior, Track, Value } from "../core/types.ts";
import { bounds, closeRing, isLoop, polyline, toFlat, toPts, walker, type Pt } from "./geometry.ts";
import { apply, invert, mul, type Mat } from "./matrix.ts";
import { matchShapes } from "./morph.ts";
import { fallAt, flights, springAt, springSettles, type Spring } from "./physics.ts";
import { noise } from "./random.ts";
import { ease, needPath, num, over, pointsArg, str } from "./util.ts";

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const smooth = EASES.smooth;

// ---------------------------------------------------------------------------------------------------------------------
// Progress curves with weight. Each maps time 0 to 1 onto progress that starts at exactly 0 and ends at exactly 1, may
// pass 1 on the way, and depends on its arguments alone, so any frame can be asked for in any order.

// How far from rest a calibrated spring may still be when its time is up. The last of it is blended away, so it lands.
const REST = 2e-3;
const springs = new Map<number, Spring>();

// The spring for a bounce: its damping gives a first overshoot of exactly `bounce` of the way, and its stiffness brings
// it to within REST of the end by t = 1. A bounce of 0 is critically damped: the quickest arrival with no overshoot.
export function settleSpring(bounce: number): Spring {
  const b = Math.round(Math.max(0, Math.min(0.6, bounce)) * 1e4) / 1e4;
  const hit = springs.get(b);
  if (hit) return hit;
  let w0: number;
  let zeta = 1;
  if (b < 1e-4) {
    // e^-w (1 + w) = REST, solved by bisection: the envelope of a critically damped spring let go from rest.
    let [lo, hi] = [1, 40];
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (Math.exp(-mid) * (1 + mid) > REST) lo = mid;
      else hi = mid;
    }
    w0 = (lo + hi) / 2;
  } else {
    const l = Math.log(b);
    zeta = -l / Math.sqrt(Math.PI * Math.PI + l * l);
    w0 = Math.log(1 / (REST * Math.sqrt(1 - zeta * zeta))) / zeta;
  }
  const s: Spring = { stiffness: w0 * w0, damping: 2 * zeta * w0, mass: 1 };
  springs.set(b, s);
  return s;
}

export type SettleFeel = { bounce?: number; velocity?: number };

// A spring that arrives on time. `bounce` is the share of the way its first overshoot goes past the end (0 to 0.6) and
// `velocity` the speed it starts with, in progress per unit of time, so a move that interrupts another keeps its speed.
export function springSettle(t: number, feel: SettleFeel = {}): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const s = settleSpring(feel.bounce ?? 0.2);
  const v = Math.max(-20, Math.min(20, feel.velocity ?? 0));
  const away = springAt(t, 1, -v, s);
  const left = springAt(1, 1, -v, s);
  return 1 - away + left * t * t * t;
}

export type AnticipateFeel = { back?: number; lead?: number; bounce?: number };

// Wind-up and follow-through: eases back by `back` of the way over the first `lead` of the time, comes to a stop, then
// launches and settles on a calibrated spring (`bounce`). Speed is continuous everywhere, including at the turn.
export function anticipateMove(t: number, feel: AnticipateFeel = {}): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const back = Math.max(0, Math.min(0.5, feel.back ?? 0.1));
  const lead = Math.max(0, Math.min(0.6, feel.lead ?? 0.22));
  const bounce = feel.bounce ?? 0.12;
  if (back <= 0 || lead <= 0) return springSettle(t, { bounce });
  if (t < lead) {
    const u = t / lead;
    return -back * u * u * (3 - 2 * u);
  }
  return -back + (1 + back) * springSettle((t - lead) / (1 - lead), { bounce });
}

// How a hand draws one stroke: still at both ends and fastest at `attack` (0.2 to 0.8 of the time; 0.5 is symmetric).
// Its speed is the bell t^a (1 - t)^b with a = 4 attack and b = 4 - a, so the symmetric stroke is minimum-jerk motion,
// whose speed and acceleration both start and end at zero, and a lopsided one moves its peak without losing that.
type StrokeShape = { a: number; b: number; cum: Float64Array; total: number };
const STROKE_STEPS = 512;
const shapes = new Map<number, StrokeShape>();
const clampAttack = (attack: number) => Math.round(Math.max(0.2, Math.min(0.8, attack)) * 1e4) / 1e4;
const bell = (t: number, a: number, b: number) => (t <= 0 || t >= 1 ? 0 : t ** a * (1 - t) ** b);

function strokeShape(attack: number): StrokeShape {
  const key = clampAttack(attack);
  const hit = shapes.get(key);
  if (hit) return hit;
  const a = 4 * key;
  const b = 4 - a;
  // Its distance so far, by Simpson's rule on each step, worked out once for each attack.
  const cum = new Float64Array(STROKE_STEPS + 1);
  const h = 1 / STROKE_STEPS;
  for (let i = 0; i < STROKE_STEPS; i++) cum[i + 1] = cum[i]! + (h / 6) * (bell(i * h, a, b) + 4 * bell((i + 0.5) * h, a, b) + bell((i + 1) * h, a, b));
  const shape = { a, b, cum, total: cum[STROKE_STEPS]! };
  shapes.set(key, shape);
  return shape;
}

export function drawStroke(t: number, attack = 0.5): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (Math.abs(clampAttack(attack) - 0.5) < 1e-9) return t * t * t * (10 - 15 * t + 6 * t * t);
  const { a, b, cum, total } = strokeShape(attack);
  // Between steps, cubic Hermite on the exact speed, so the curve stays smooth and true between the table's points.
  const h = 1 / STROKE_STEPS;
  const i = Math.min(STROKE_STEPS - 1, Math.floor(t / h));
  const u = (t - i * h) / h;
  const [p0, p1] = [cum[i]! / total, cum[i + 1]! / total];
  const [v0, v1] = [bell(i * h, a, b) / total, bell((i + 1) * h, a, b) / total];
  const [u2, u3] = [u * u, u * u * u];
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * v0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * v1;
}

// How fast a stroke is moving, from 0 at rest to 1 at its fastest.
export function strokeSpeed(t: number, attack = 0.5): number {
  if (t <= 0 || t >= 1) return 0;
  const key = clampAttack(attack);
  const [a, b] = [4 * key, 4 - 4 * key];
  return bell(t, a, b) / bell(key, a, b);
}

// From a to b by progress p, landing on b itself when the time is up, so the last frame is the exact value.
export const toward = (a: number, b: number, p: number, t: number) => (t >= 1 ? b : t <= 0 ? a : a + (b - a) * p);

// A place named by another thing's id: where that thing's origin is, in the moving thing's parent's coordinates, so a
// writer says where a thing goes without a pixel position.
const placeOf = (tools: Parameters<Behavior>[0]["tools"], target: string, other: string, at: number): Pt => {
  if (!tools.has(other)) throw new Error(`to=${other} names nothing on screen`);
  const parent = tools.parent(target);
  const m = parent ? mul(invert(tools.matrix(parent, at) as Mat), tools.matrix(other, at) as Mat) : (tools.matrix(other, at) as Mat);
  return [m[4]!, m[5]!];
};

export const MOVES: Record<string, Behavior> = {
  // Reshapes a path into another path or point list. Matches like with like, so it never needs equal point counts.
  // args: to (a path id or points), frames, ease
  morph: ({ target, start, args, ctx, now, tools }) => {
    needPath(tools, target, "morph");
    const frames = num(args.frames, ctx.theme.moveFrames * 2);
    let goal = args.to;
    if (typeof goal === "string") {
      const other = goal;
      const m = mul(invert(tools.matrix(target, start) as Mat), tools.matrix(other, start) as Mat);
      goal = toFlat(polyline(needPath(tools, other, "morph"), !!tools.value(other, "smooth", start)).map((p) => apply(m, p)));
    }
    if (!Array.isArray(goal)) throw new Error("morph needs `to`: a path id or a list of points");
    const m = matchShapes(now("points") as number[], goal, { smoothA: !!now("smooth") });
    return [
      { target, prop: "points", keys: [{ at: start, value: m.a }, { at: start + frames, value: m.b, ease: ease(args.ease, ctx.theme.ease) }] },
      { target, prop: "smooth", keys: [{ at: start, value: 0 }] },
      { target, prop: "closed", keys: [{ at: start + frames, value: m.closed || isLoop(toPts(goal)) ? 1 : 0 }] },
    ];
  },

  // Travels along a line, by distance. The line can be a path that is itself moving.
  // args: path (id) or points, smooth, frames, ease, from, to (fractions of the line), orient (face along it), turn
  // (degrees added to that), relative (start from where it is), drawn=yes (track the path draw-on exactly)
  follow: ({ target, start, args, ctx, now, tools }) => {
    const frames = num(args.frames, ctx.theme.moveFrames * 3);
    const path = args.path;
    const owner = typeof path === "string" ? path : undefined;
    let line: Pt[];
    if (owner) {
      line = polyline(needPath(tools, owner, "follow"), !!tools.value(owner, "smooth", start));
      if (num(tools.value(owner, "closed", start), 0) && !isLoop(line)) line = closeRing(line);
    } else {
      line = polyline(toFlat(pointsArg(args.points, "follow")), !!args.smooth);
    }
    const walk = walker(line);
    const curve = EASES[ease(args.ease, "smooth")];
    const [a, b] = [num(args.from, 0), num(args.to, 1)];
    const orient = !!args.orient;
    const turn = num(args.turn, 0);
    const parent = tools.parent(target);
    const [x0, y0] = [num(now("x"), 0), num(now("y"), 0)];
    const first = walk(a);
    const shift: Pt = args.relative ? [x0 - first.x, y0 - first.y] : [0, 0];
    tools.constrain({
      target,
      props: orient ? ["x", "y", "rotate"] : ["x", "y"],
      start,
      end: start + frames,
      solve: (f, read, own) => {
        const progress = args.drawn && owner ? num(read.value(owner, "drawn", f), 1) : lerp(a, b, curve(clamp((f - start) / frames)));
        const current = owner ? polyline(needPath({ ...tools, value: (id, prop) => read.value(id, prop, f) }, owner, "follow"), !!read.value(owner, "smooth", f)) : line;
        if (owner && read.value(owner, "closed", f) && !isLoop(current)) current.push(current[0]!);
        const w = (owner ? walker(current) : walk)(progress);
        const toLocal = owner ? mul(parent ? invert(read.matrix(parent, f) as Mat) : [1, 0, 0, 1, 0, 0], read.matrix(owner, f) as Mat) : ([1, 0, 0, 1, 0, 0] as Mat);
        const p = apply(toLocal, [w.x, w.y]);
        const out: Record<string, Value> = { x: p[0] + shift[0] + num(own("x"), x0) - x0, y: p[1] + shift[1] + num(own("y"), y0) - y0 };
        if (orient) {
          const r = (w.angle * Math.PI) / 180;
          out.rotate = (Math.atan2(toLocal[1] * Math.cos(r) + toLocal[3] * Math.sin(r), toLocal[0] * Math.cos(r) + toLocal[2] * Math.sin(r)) * 180) / Math.PI + turn;
        }
        return out;
      },
    });
    return [];
  },

  // Moves to a place along a true circular arc. bend is how far the arc bows, as a share of the distance; its sign picks the side.
  // args: x, y, bend, frames, ease, orient
  arc: ({ target, start, args, ctx, now, tools }) => {
    // `to`: another thing's id instead of x and y, to land where it is.
    const frames = num(args.frames, ctx.theme.moveFrames * 2);
    const [x0, y0] = [num(now("x"), 0), num(now("y"), 0)];
    const [x1, y1] = typeof args.to === "string" ? placeOf(tools, target, args.to, start) : [num(args.x, x0), num(args.y, y0)];
    const chord = Math.hypot(x1 - x0, y1 - y0);
    const bend = num(args.bend, 0.3);
    const sag = bend * chord;
    const curve = EASES[ease(args.ease, ctx.theme.ease)];
    const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
    const [nx, ny] = chord ? [-(y1 - y0) / chord, (x1 - x0) / chord] : [0, 0];
    let at = (u: number): Pt => [lerp(x0, x1, u), lerp(y0, y1, u)];
    if (Math.abs(sag) > 1e-6 && chord > 0) {
      const R = (chord * chord) / 4 / (2 * Math.abs(sag)) + Math.abs(sag) / 2;
      const side = Math.sign(sag);
      const [cx, cy] = [mx + nx * side * (Math.abs(sag) - R), my + ny * side * (Math.abs(sag) - R)];
      const a0 = Math.atan2(y0 - cy, x0 - cx);
      const half = 2 * Math.atan2(2 * Math.abs(sag), chord);
      const mid = Math.atan2(ny * side, nx * side);
      const dir = Math.sin(mid - a0) >= 0 ? 1 : -1;
      at = (u) => {
        const a = a0 + dir * 2 * half * u;
        return [cx + R * Math.cos(a), cy + R * Math.sin(a)];
      };
    }
    const pos = (t: number) => at(curve(t));
    const tracks = [
      { target, prop: "x", keys: over(start, frames, (t) => (t === 1 ? x1 : pos(t)[0])) },
      { target, prop: "y", keys: over(start, frames, (t) => (t === 1 ? y1 : pos(t)[1])) },
    ];
    if (args.orient) {
      tracks.push({
        target,
        prop: "rotate",
        keys: over(start, frames, (t) => {
          const [p, q] = [at(Math.max(0, t - 0.01)), at(Math.min(1, t + 0.01))];
          return (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
        }),
      });
    }
    return tracks;
  },

  // Circles a point or another part, which may be moving.
  // args: around (id) or cx, cy; radius, turns, frames, ease
  orbit: ({ target, start, args, ctx, now, tools }) => {
    const frames = num(args.frames, ctx.frames - start);
    const curve = EASES[ease(args.ease, "linear")];
    const parent = tools.parent(target);
    const around = typeof args.around === "string" ? args.around : undefined;
    const centre = (read: (id: string) => number[]): Pt => {
      if (!around) return [num(args.cx, 0), num(args.cy, 0)];
      const m = parent ? mul(invert(read(parent) as Mat), read(around) as Mat) : (read(around) as Mat);
      return [m[4], m[5]];
    };
    const c0 = centre((id) => tools.matrix(id, start));
    const [dx, dy] = [num(now("x"), 0) - c0[0], num(now("y"), 0) - c0[1]];
    const radius = num(args.radius, Math.hypot(dx, dy));
    const phase = Math.atan2(dy, dx);
    const turns = num(args.turns, 1);
    tools.constrain({
      target,
      props: ["x", "y"],
      start,
      end: start + frames,
      solve: (f, read) => {
        const c = centre((id) => read.matrix(id, f));
        const a = phase + curve(clamp((f - start) / frames)) * turns * Math.PI * 2;
        return { x: c[0] + radius * Math.cos(a), y: c[1] + radius * Math.sin(a) };
      },
    });
    return [];
  },

  // Real spring physics to one or more values. Keeps whatever speed the property already has, so interrupting a move stays smooth.
  // args: any numeric props to reach, stiffness, damping, mass, velocity, frames (otherwise it runs until it settles)
  spring: ({ target, start, args, ctx, tools }) => {
    const s: Spring = { stiffness: num(args.stiffness, 170), damping: num(args.damping, 18), mass: num(args.mass, 1) };
    const reserved = new Set(["stiffness", "damping", "mass", "velocity", "frames"]);
    const props = Object.keys(args).filter((k) => !reserved.has(k));
    if (!props.length) throw new Error("spring needs at least one value to reach, such as x");
    return props.map((prop) => {
      const to = args[prop];
      const from = tools.value(target, prop, start);
      if (typeof to !== "number") throw new Error(`spring can only reach numbers, and ${prop} is not one`);
      const here = num(from, to);
      const velocity = (here - num(tools.value(target, prop, start - 1), here)) * ctx.fps + num(args.velocity, 0);
      const delta = here - to;
      const tolerance = Math.max(Math.abs(delta), Math.abs(velocity) / 10, 1e-3) * 0.002;
      const frames = num(args.frames, Math.max(2, Math.ceil(springSettles(delta, velocity, s, tolerance) * ctx.fps)));
      return { target, prop, keys: over(start, frames, (t, i) => (t === 1 ? to : to + springAt(i / ctx.fps, delta, velocity, s))) };
    });
  },

  // Reaches one or more values in exactly `frames`, on a spring tuned so its first overshoot goes `bounce` of the way past
  // and it is at rest when the time is up. Keeps the speed the property already has. args: any numeric props to reach,
  // frames, bounce (0 to 0.6; 0 arrives as fast as it can without passing)
  settle: ({ target, start, args, ctx, tools }) => {
    args = relativeProps(args, (prop) => tools.value(target, prop, start));
    const reserved = new Set(["frames", "bounce"]);
    const props = Object.keys(args).filter((k) => !reserved.has(k));
    if (!props.length) throw new Error("settle needs at least one value to reach, such as x");
    const frames = Math.max(2, Math.round(num(args.frames, ctx.theme.moveFrames * 2)));
    const bounce = num(args.bounce, 0.2);
    return props.map((prop) => {
      const to = args[prop];
      if (typeof to !== "number") throw new Error(`settle can only reach numbers, and ${prop} is not one`);
      const here = num(tools.value(target, prop, start), to);
      const step = here - num(tools.value(target, prop, start - 1), here);
      const velocity = Math.abs(to - here) > 1e-9 ? (step * frames) / (to - here) : 0;
      return { target, prop, keys: over(start, frames, (t) => toward(here, to, springSettle(t, { bounce, velocity }), t)) };
    });
  },

  // Any move with wind-up and follow-through: it eases back against the way it is going, launches, passes the mark and
  // settles exactly on time. A move in x or y can also stretch along the way it travels. args: any numeric props to
  // reach, frames, back (share of the move it winds up by), lead (share of the time it winds up for), bounce, squash
  anticipate: ({ target, start, args, ctx, tools }) => {
    args = relativeProps(args, (prop) => tools.value(target, prop, start));
    const reserved = new Set(["frames", "back", "lead", "bounce", "squash"]);
    const props = Object.keys(args).filter((k) => !reserved.has(k));
    if (!props.length) throw new Error("anticipate needs at least one value to reach, such as x");
    const frames = Math.max(4, Math.round(num(args.frames, ctx.theme.moveFrames * 3)));
    const feel: AnticipateFeel = { back: num(args.back, 0.1), lead: num(args.lead, 0.22), bounce: num(args.bounce, 0.12) };
    const curve = (t: number) => anticipateMove(t, feel);
    const travel: Record<string, number> = {};
    const tracks: Track[] = props.map((prop) => {
      const to = args[prop];
      if (typeof to !== "number") throw new Error(`anticipate can only reach numbers, and ${prop} is not one`);
      const here = num(tools.value(target, prop, start), to);
      travel[prop] = to - here;
      return { target, prop, keys: over(start, frames, (t) => toward(here, to, curve(t), t)) };
    });
    const squash = num(args.squash, 0);
    const [dx, dy] = [Math.abs(travel.x ?? 0), Math.abs(travel.y ?? 0)];
    if (squash > 0 && dx + dy > 0) {
      // Squashed against the wind-up, stretched with speed, and back to its own shape as it settles. Area stays the same.
      const lead = feel.lead!;
      const along = dx >= dy ? "scaleX" : "scaleY";
      const across = along === "scaleX" ? "scaleY" : "scaleX";
      const h = 1 / (4 * frames);
      const speed = (t: number) => Math.abs(curve(Math.min(1, t + h)) - curve(Math.max(0, t - h))) / (2 * h);
      const fastest = Math.max(1e-9, ...Array.from({ length: 64 }, (_, i) => speed(i / 63)));
      const stretch = (t: number) => {
        if (t >= 1 || t <= 0) return 1;
        if (t < lead) return 1 - squash * 0.6 * Math.sin((Math.PI * t) / lead);
        return 1 + squash * (speed(t) / fastest);
      };
      tracks.push({ target, prop: along, blend: "multiply", keys: over(start, frames, stretch) });
      tracks.push({ target, prop: across, blend: "multiply", keys: over(start, frames, (t) => 1 / stretch(t)) });
    }
    return tracks;
  },

  // Falls under gravity and bounces, worked out exactly. Each bounce emits a "bounce" event for sound.
  // args: floor (in the parent's coordinates, for the node's own origin), gravity, vx, vy, bounce, minHop, squash
  fall: ({ target, start, args, ctx, now, tools }) => {
    const y0 = num(now("y"), 0);
    const f = { y: y0, vy: num(args.vy, 0), floor: num(args.floor, ctx.height), gravity: num(args.gravity, 2400), bounce: num(args.bounce, 0.6), minHop: num(args.minHop, 3) };
    const path = flights(f);
    const frames = Math.max(1, Math.ceil(path.rest * ctx.fps));
    const x0 = num(now("x"), 0);
    const vx = num(args.vx, 0);
    const squash = num(args.squash, 0);
    path.list.slice(1).forEach((leg, i) => {
      const at = start + Math.round(leg.start * ctx.fps);
      tools.emit({ name: "bounce", at, data: { target, speed: Math.abs(leg.vy) } });
      if (squash) tools.run("squash", target, at, { amount: squash * f.bounce ** i, frames: 14 });
    });
    const keys = over(start, frames, (_, i) => fallAt(i / ctx.fps, f, path));
    return vx ? [{ target, prop: "y", keys }, { target, prop: "x", keys: over(start, frames, (_, i) => x0 + (vx * i) / ctx.fps) }] : [{ target, prop: "y", keys }];
  },

  // An impact or a beat: flattens, rebounds past normal, settles. Width and height trade off, so the volume looks constant.
  // args: amount, frames, axis ("y" flattens height, "x" flattens width)
  squash: ({ target, start, args, ctx }) => {
    const frames = num(args.frames, ctx.theme.moveFrames + 4);
    const amount = num(args.amount, 0.3);
    const main = str(args.axis, "y") === "x" ? "scaleX" : "scaleY";
    const cross = main === "scaleX" ? "scaleY" : "scaleX";
    const flat = (t: number) => 1 - amount * Math.exp(-3.5 * t) * Math.sin(3 * Math.PI * t);
    return [
      { target, prop: main, blend: "multiply", keys: over(start, frames, (t) => (t === 1 ? 1 : flat(t))) },
      { target, prop: cross, blend: "multiply", keys: over(start, frames, (t) => (t === 1 ? 1 : 1 / flat(t))) },
    ];
  },

  // A whole jump with weight: crouch (anticipation), stretch in flight, squash on landing, then settle (follow-through).
  // The base stays planted while on the ground. args: x, y, height, frames, crouch, land (shares of the time), squash, stretch
  hop: ({ target, start, args, ctx, now, tools }) => {
    // `to`: another thing's id instead of x and y, to land where it is; neither is a hop in place.
    const frames = num(args.frames, 40);
    const [x0, y0] = [num(now("x"), 0), num(now("y"), 0)];
    const [x1, y1] = typeof args.to === "string" ? placeOf(tools, target, args.to, start) : [num(args.x, x0), num(args.y, y0)];
    const height = num(args.height, 160);
    const [crouch, land] = [num(args.crouch, 0.22), num(args.land, 0.28)];
    const [amount, stretch] = [num(args.squash, 0.3), num(args.stretch, 0.22)];
    const air = 1 - crouch - land;
    const points = tools.kind(target) === "path" ? (now("points") as number[]) : undefined;
    const foot = (points ? bounds(toPts(points)).h / 2 : 0) * num(now("scaleY"), 1);
    const tall = (t: number) => {
      if (t < crouch) return 1 - amount * smooth(t / crouch);
      if (t < crouch + air) {
        const p = (t - crouch) / air;
        const shape = 1 + stretch * Math.abs(2 * p - 1) ** 1.5;
        if (p < 0.14) return lerp(1 - amount, shape, smooth(p / 0.14));
        return p > 0.9 ? lerp(shape, 1, (p - 0.9) / 0.1) : shape;
      }
      const u = (t - crouch - air) / land;
      return 1 - amount * Math.exp(-3 * u) * Math.sin(3 * Math.PI * u);
    };
    const flight = (t: number) => clamp((t - crouch) / air);
    const planted = (t: number) => (t < crouch || t >= crouch + air ? 1 : 0);
    return [
      { target, prop: "x", keys: over(start, frames, (t) => (t === 1 ? x1 : lerp(x0, x1, flight(t)))) },
      {
        target,
        prop: "y",
        keys: over(start, frames, (t) => {
          if (t === 1) return y1;
          const p = flight(t);
          return lerp(y0, y1, p) - 4 * height * p * (1 - p) + planted(t) * foot * (1 - tall(t));
        }),
      },
      { target, prop: "scaleY", blend: "multiply", keys: over(start, frames, (t) => (t === 1 ? 1 : tall(t))) },
      { target, prop: "scaleX", blend: "multiply", keys: over(start, frames, (t) => (t === 1 ? 1 : 1 / tall(t))) },
    ];
  },

  // Follow-through on any number: a dying wobble added on top of whatever else it is doing.
  // args: prop, size, cycles, frames
  jiggle: ({ target, start, args, ctx }) => {
    const frames = num(args.frames, ctx.theme.moveFrames * 2);
    const [size, cycles] = [num(args.size, 10), num(args.cycles, 3)];
    return [{ target, prop: str(args.prop, "rotate"), blend: "add", keys: over(start, frames, (t) => (t === 1 ? 0 : size * Math.exp(-4 * t) * Math.sin(2 * Math.PI * cycles * t))) }];
  },

  // Restless motion on any number, added on top, from seeded noise.
  // args: prop, size, speed (wobbles a second), frames, seed
  wiggle: ({ target, start, args, ctx }) => {
    const frames = num(args.frames, ctx.frames - start);
    const [size, speed, seed] = [num(args.size, 8), num(args.speed, 2), num(args.seed, 1)];
    return [{ target, prop: str(args.prop, "y"), blend: "add", keys: over(start, frames, (t, i) => (t === 1 ? 0 : size * Math.min(1, 6 * t, 6 * (1 - t)) * noise((i / ctx.fps) * speed, seed))) }];
  },
};
