// Motion that shows something passing through: trails, ripples, waves, wipes, counting, color spreading.
import { EASES } from "../core/ease.ts";
import type { Behavior, Key, MotionTools, NodeSpec, Value } from "../core/types.ts";
import { circle } from "../kits/shapes.ts";
import { bounds, clipLine, clipLoop, closeRing, densify, isLoop, length, ring, toFlat, walker, type Pt } from "./geometry.ts";
import { DRAFTING } from "./drafting.ts";
import { apply, invert, type Mat } from "./matrix.ts";
import { drawStroke, strokeSpeed } from "./moves.ts";
import { staggerRanks } from "./parts.ts";
import { ease, lineOf, num, over, str, unique, worldAt, worldOutline } from "./util.ts";

const clamp = (t: number) => Math.max(0, Math.min(1, t));

function descendants(tools: MotionTools, id: string): string[] {
  return tools.children(id).flatMap((c) => [c, ...descendants(tools, c)]);
}

// A copy of a node and everything inside it, so a trail or echo can be made of anything.
function cloneTree(tools: MotionTools, id: string, as: string, parent: string | undefined, props: Record<string, Value>, before?: string) {
  tools.spawn({ id: as, kind: tools.kind(id), parent, props: { ...tools.props(id), ...props } } as NodeSpec, { before });
  for (const c of tools.children(id)) cloneTree(tools, c, `${as}.${c.split(".").at(-1)}`, as, {});
}

// Colors a line from one end to the other, as a copy of it drawn over the top that hands over when it is done.
function fillLine(tools: MotionTools, edge: string, start: number, frames: number, color: Value, reverse: boolean) {
  const id = unique(tools, `${edge}.spread`);
  const line = lineOf(tools, edge, start);
  const props: Record<string, Value> = { points: toFlat(reverse ? [...line].reverse() : line), stroke: color, strokeWidth: num(tools.value(edge, "strokeWidth", start), 6), opacity: 0, drawn: 0 };
  tools.spawn({ id, kind: "path", parent: edge, props });
  const end = start + Math.max(1, Math.round(frames));
  tools.write({ target: id, prop: "opacity", keys: [{ at: start, value: 1 }, { at: end + 1, value: 0, ease: "step" }] });
  tools.write({ target: id, prop: "drawn", keys: [{ at: start, value: 0 }, { at: end, value: 1, ease: "linear" }] });
  tools.write({ target: edge, prop: "stroke", keys: [{ at: end, value: color }] });
}

// How a drawing's time is shared among its strokes, as a hand shares it: a longer stroke takes longer, though not in
// proportion (a hand speeds up on a long line), none takes less than `least` frames, and the pen is lifted for `lift`
// frames between strokes. Whole frames, starting at 0, that add up to `frames` exactly.
export function inkSchedule(lengths: number[], frames: number, lift = 2, least = 3): { start: number; frames: number }[] {
  const n = lengths.length;
  if (!n) return [];
  const total = Math.max(n, Math.round(frames));
  let gap = Math.max(0, Math.round(lift));
  if (n > 1 && total - gap * (n - 1) < Math.max(1, least) * n) gap = Math.max(0, Math.floor((total - Math.max(1, least) * n) / (n - 1)));
  const room = total - gap * (n - 1);
  const floor = Math.max(1, Math.min(Math.round(least), Math.floor(room / n)));
  const weight = lengths.map((l) => Math.max(1e-6, l) ** 0.75);
  const fixed = new Set<number>();
  let share: number[] = [];
  for (let round = 0; round <= n; round++) {
    const free = weight.reduce((sum, w, i) => sum + (fixed.has(i) ? 0 : w), 0);
    const left = room - floor * fixed.size;
    share = weight.map((w, i) => (fixed.has(i) ? floor : free > 0 ? (w / free) * left : floor));
    const short = share.flatMap((f, i) => (!fixed.has(i) && f < floor ? [i] : []));
    if (!short.length) break;
    for (const i of short) fixed.add(i);
  }
  // Whole frames by largest remainder, so the strokes still fill the time exactly.
  const whole = share.map((f) => Math.max(floor, Math.floor(f)));
  let spare = room - whole.reduce((a, b) => a + b, 0);
  const byRest = share.map((f, i) => ({ i, rest: f - Math.floor(f) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; spare > 0; k = (k + 1) % n, spare--) whole[byRest[k]!.i]!++;
  for (let k = n - 1; spare < 0; k = (k + n - 1) % n) {
    const i = byRest[k]!.i;
    if (whole[i]! > floor) { whole[i]!--; spare++; }
    else if (whole.every((w) => w <= floor)) break;
  }
  let at = 0;
  return whole.map((f) => {
    const slot = { start: at, frames: f };
    at += f + gap;
    return slot;
  });
}

// The line a path draws in its own coordinates, closed up when the path is, as the renderer measures it.
function strokeLine(tools: MotionTools, id: string, frame: number): Pt[] {
  const line = lineOf(tools, id, frame);
  return num(tools.value(id, "closed", frame), 0) && !isLoop(line) ? closeRing(line) : line;
}

export const EFFECTS: Record<string, Behavior> = {
  // Leaves a wake behind a moving part: fading copies of it, or a line of where it has been.
  // args: mode ("ghost" or "line"), count, gap (frames between copies), frames, fade; for a line: length (frames), color, width
  trail: ({ target, start, args, ctx, tools }) => {
    const frames = num(args.frames, ctx.frames - start);
    const end = start + frames;
    const parent = tools.parent(target);
    if (str(args.mode, "ghost") === "line") {
      const reach = num(args.length, 30);
      const id = unique(tools, `${target}.trail`);
      const color = args.color ?? tools.value(target, "stroke", start) ?? "accent";
      tools.spawn({ id, kind: "path", parent, props: { points: [0, 0, 0, 0], smooth: 1, stroke: color, strokeWidth: num(args.width, 6), opacity: 0 } }, { before: target });
      tools.write({ target: id, prop: "opacity", keys: [{ at: start, value: num(args.fade, 0.7) }, { at: end + 12, value: 0, ease: "smooth" }] });
      const n = Math.min(24, Math.max(2, reach));
      tools.constrain({
        target: id,
        props: ["points"],
        start,
        end: end + 12,
        solve: (f, read) => {
          const back = parent ? invert(read.matrix(parent, f) as Mat) : ([1, 0, 0, 1, 0, 0] as Mat);
          const list: Pt[] = [];
          for (let i = 0; i <= n; i++) {
            const m = read.matrix(target, Math.min(end, Math.max(start, f - (i / n) * reach))) as Mat;
            list.push(apply(back, [m[4], m[5]]));
          }
          return { points: toFlat(list) };
        },
      });
      return [];
    }
    const count = num(args.count, 5);
    const gap = num(args.gap, 3);
    const fade = num(args.fade, 0.5);
    const isPath = tools.kind(target) === "path";
    for (let i = count; i >= 1; i--) {
      const id = unique(tools, `${target}.ghost.${i}`);
      cloneTree(tools, target, id, parent, { opacity: 0 }, target);
      const delay = i * gap;
      const strength = fade * (1 - (i - 1) / count);
      const props = ["x", "y", "rotate", "scaleX", "scaleY", "opacity", ...(isPath ? ["points"] : [])];
      tools.constrain({
        target: id,
        props,
        start,
        end: end + delay,
        solve: (f, read) => {
          const at = Math.max(start, f - delay);
          const out: Record<string, Value> = {};
          for (const p of props) out[p] = read.value(target, p, at)!;
          out.opacity = f >= end + delay ? 0 : num(out.opacity, 1) * strength;
          return out;
        },
      });
    }
    return [];
  },

  // Short strokes shoot out all round a part and are gone: the spark of an impact, an arrival or a result landing. A
  // stroke that would cross words is left out, so a spark never cuts through a label.
  // args: count, color, reach (how far out, as a share of the part's size), frames, width, radius, seed
  burst: ({ target, start, args, tools }) => {
    const count = Math.max(3, Math.min(24, Math.round(num(args.count, 10))));
    const frames = Math.max(4, Math.round(num(args.frames, 16)));
    // Where the part is and how big, in its parent's space, from everything it draws.
    const leaves = [target, ...descendants(tools, target)].filter((id) => tools.kind(id) !== "group");
    const parent = tools.parent(target);
    const toParent = parent ? invert(tools.matrix(parent, start) as Mat) : ([1, 0, 0, 1, 0, 0] as Mat);
    const pts = (leaves.length ? leaves : [target]).flatMap((id) => worldOutline(tools, id, start)).map((p) => apply(toParent, p));
    const b = bounds(pts);
    const radius = num(args.radius, Math.max(b.w, b.h) / 2);
    const reach = num(args.reach, 0.45) * radius;
    const width = num(args.width, Math.max(5, radius * 0.045));
    const color = args.color ?? "accent";
    let seed = Math.round(num(args.seed, 7)) || 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const turn = random() * 360;
    // Words anywhere in the scene, as boxes on the frame, that a stroke must stay clear of.
    const toWorld = parent ? (tools.matrix(parent, start) as Mat) : ([1, 0, 0, 1, 0, 0] as Mat);
    // (Padded: the box of words is an estimate, and a stroke has width.)
    const words = tools.select("**").filter((w) => tools.kind(w) === "text").map((w) => {
      const b = bounds(worldOutline(tools, w, start)), pad = Math.max(width, b.w * 0.15);
      return { x0: b.x0 - pad, x1: b.x1 + pad, y0: b.y0 - pad, y1: b.y1 + pad };
    });
    const clear = (a: Pt, b: Pt) => {
      const [p, q] = [apply(toWorld, a), apply(toWorld, b)];
      return words.every((w) => Array.from({ length: 9 }, (_, k) => k / 8).every((t) => {
        const [x, y] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        return x < w.x0 || x > w.x1 || y < w.y0 || y > w.y1;
      }));
    };
    const id = unique(tools, `${target}.burst`);
    tools.spawn({ id, kind: "group", parent, props: { x: b.cx, y: b.cy, opacity: 0 } });
    tools.write({ target: id, prop: "opacity", keys: [{ at: start, value: 1, ease: "step" }, { at: start + frames, value: 1 }, { at: start + frames + 1, value: 0, ease: "step" }] });
    for (let i = 0; i < count; i++) {
      const a = ((turn + (i * 360) / count + (random() - 0.5) * 12) * Math.PI) / 180;
      const [ux, uy] = [Math.cos(a), Math.sin(a)];
      const r0 = radius * 1.08, len = reach * (0.7 + random() * 0.5);
      if (!clear([b.cx + ux * r0, b.cy + uy * r0], [b.cx + ux * (r0 + len), b.cy + uy * (r0 + len)])) continue;
      const ray = `${id}.${i}`;
      tools.spawn({ id: ray, kind: "path", parent: id, props: { points: [ux * r0, uy * r0, ux * (r0 + len), uy * (r0 + len)], stroke: color, strokeWidth: i % 2 ? width * 0.7 : width, fill: "none", trimStart: 0, trimEnd: 0 } });
      // The stroke shoots out by its far end, then its near end catches up and it is gone.
      tools.write({ target: ray, prop: "trimEnd", keys: [{ at: start, value: 0 }, { at: start + Math.round(frames * 0.45), value: 1, ease: "out" }] });
      tools.write({ target: ray, prop: "trimStart", keys: [{ at: start + Math.round(frames * 0.3), value: 0 }, { at: start + frames, value: 1, ease: "in" }] });
    }
    return [];
  },

  // Rings spreading out from a part and fading, like a drop in water.
  // args: count, gap, frames, size (final radius), color, width
  ripple: ({ target, start, args, now, tools }) => {
    const count = num(args.count, 3);
    const gap = num(args.gap, 9);
    const frames = num(args.frames, 40);
    const line = tools.kind(target) === "path" ? bounds(lineOf(tools, target, start)) : undefined;
    const r0 = Math.max(4, line ? Math.max(line.w, line.h) / 2 : 20);
    const size = num(args.size, r0 * 3);
    const width = num(args.width, 6);
    const parent = tools.parent(target);
    for (let i = 0; i < count; i++) {
      const id = unique(tools, `${target}.ripple.${i}`);
      const at = start + i * gap;
      tools.spawn({ id, kind: "path", parent, props: { x: now("x")!, y: now("y")!, points: circle(0, 0, r0), closed: 1, stroke: args.color ?? "accent", strokeWidth: width, opacity: 0 } }, { before: target });
      const grow = size / r0;
      tools.write({ target: id, prop: "opacity", keys: [{ at, value: 0.9 }, { at: at + frames, value: 0, ease: "in" }] });
      for (const prop of ["scaleX", "scaleY"]) tools.write({ target: id, prop, keys: [{ at, value: 1 }, { at: at + frames, value: grow, ease: "out" }] });
      // Scaling a ring scales its stroke too, so this undoes that frame by frame and the line stays one width on screen.
      tools.write({ target: id, prop: "strokeWidth", keys: over(at, frames, (t) => width / (1 + (grow - 1) * EASES.out(t))) });
    }
    return [];
  },

  // A wave. Across many parts it travels outward from a source, each part moved in turn. On one path, a bump runs along the line itself.
  // args: from (a part) or x, y; prop (a number, or "scale"), size, speed (units a frame), cycles, period (frames)
  wave: Object.assign(
    (({ target, start, args, ctx, tools }) => {
      const size = num(args.size, 30);
      if (!target.includes("*")) {
        const original = tools.value(target, "points", start);
        const frames = num(args.frames, 45);
        const drawn = lineOf(tools, target, start);
        const line = densify(drawn, length(drawn) / 120, false);
        const walk = walker(line);
        const total = line.length - 1;
        const width = num(args.width, 0.14);
        const curve = EASES[ease(args.ease, "linear")];
        const normals = line.map((_, i): Pt => {
          const r = (walk(i / total).angle * Math.PI) / 180;
          return [-Math.sin(r), Math.cos(r)];
        });
        const keys: Key[] = over(start, frames, (t) => {
          const head = -width * 3 + curve(t) * (1 + width * 6);
          return toFlat(line.map((p, i): Pt => {
            const d = (i / total - head) / width;
            const bump = size * Math.exp(-d * d);
            return [p[0] + normals[i]![0] * bump, p[1] + normals[i]![1] * bump];
          }));
        });
        keys.push({ at: start + frames + 1, value: original!, ease: "step" });
        return [{ target, prop: "points", keys }];
      }
      const ids = tools.select(target);
      const origin: Pt = typeof args.from === "string" ? worldAt(tools, args.from, start) : [num(args.x, ctx.width / 2), num(args.y, ctx.height / 2)];
      const speed = num(args.speed, 12);
      const cycles = num(args.cycles, 1.5);
      const period = num(args.period, 24);
      const prop = str(args.prop, "y");
      const frames = Math.round(cycles * period);
      for (const id of ids) {
        const p = worldAt(tools, id, start);
        const at = start + Math.round(Math.hypot(p[0] - origin[0], p[1] - origin[1]) / speed);
        const swing = (t: number) => Math.exp(-2 * t) * Math.sin(2 * Math.PI * cycles * t);
        if (prop === "scale") {
          for (const q of ["scaleX", "scaleY"]) tools.write({ target: id, prop: q, blend: "multiply", keys: over(at, frames, (t) => (t === 1 ? 1 : 1 + size * swing(t))) });
        } else tools.write({ target: id, prop, blend: "add", keys: over(at, frames, (t) => (t === 1 ? 0 : size * swing(t))) });
      }
      return [];
    }) as Behavior,
    { selects: true },
  ),

  // A hard edge sweeps across and reveals (or, with out, removes) a shape, or everything in a group. Paths are truly cut.
  // Text and images have no cut yet, so they fade in as the edge crosses them. args: angle (the way it sweeps), frames, ease, out
  wipe: ({ target, start, args, ctx, tools }) => {
    const frames = num(args.frames, ctx.theme.moveFrames * 2);
    const curve = EASES[ease(args.ease, "smooth")];
    const out = !!args.out;
    const angle = (num(args.angle, 0) * Math.PI) / 180;
    const [nx, ny] = [Math.cos(angle), Math.sin(angle)];
    const leaves = [target, ...descendants(tools, target)].filter((id) => tools.kind(id) !== "group");
    if (!leaves.length) throw new Error(`nothing to wipe in ${target}`);
    const spans = new Map(leaves.map((id) => {
      const along = worldOutline(tools, id, start).map((p) => p[0] * nx + p[1] * ny);
      return [id, [Math.min(...along), Math.max(...along)] as const];
    }));
    const lo = Math.min(...[...spans.values()].map((s) => s[0]));
    const hi = Math.max(...[...spans.values()].map((s) => s[1]));
    const edge = (t: number) => lo - 1 + (hi - lo + 2) * curve(t);
    const hideEarly: Key[] = out ? [] : [{ at: 0, value: 0 }];
    for (const id of leaves) {
      if (tools.kind(id) !== "path") {
        const [a, b] = spans.get(id)!;
        const shown = (t: number) => {
          const seen = clamp((edge(t) - a) / (b - a || 1));
          return out ? 1 - seen : seen;
        };
        tools.write({ target: id, prop: "opacity", blend: "multiply", keys: [...hideEarly, ...over(start, frames, (t) => (t === 1 ? (out ? 0 : 1) : shown(t)))] });
        continue;
      }
      const m = tools.matrix(id, start) as Mat;
      const back = invert(m);
      const line = lineOf(tools, id, start);
      const loop = isLoop(line) || !!tools.value(id, "closed", start);
      const world = (loop ? ring(line) : line).map((p) => apply(m, p));
      const n = Math.max(1, Math.round(frames));
      const cuts: Pt[][] = [];
      for (let i = 0; i <= n; i++) {
        const d = edge(i / n);
        const part = out ? (loop ? clipLoop(world, -nx, -ny, -d) : clipLine(world, -nx, -ny, -d)) : loop ? clipLoop(world, nx, ny, d) : clipLine(world, nx, ny, d);
        const local = part.map((p) => apply(back, p));
        cuts.push(loop && local.length ? closeRing(local) : local);
      }
      // Every frame gets the same number of points, as blending lists of different lengths would disturb the corners.
      const most = Math.max(2, ...cuts.map((c) => c.length));
      const rest = line[0]!;
      const even = cuts.map((c) => toFlat([...c, ...Array.from({ length: most - c.length }, () => c.at(-1) ?? rest)]));
      const keys: Key[] = even.map((value, i) => ({ at: start + i, value, ease: "linear" as const }));
      if (!out) keys.push({ at: start + n + 1, value: tools.value(id, "points", start)!, ease: "step" });
      tools.write({ target: id, prop: "points", keys });
      tools.write({ target: id, prop: "smooth", keys: [{ at: start, value: 0 }] });
      if (!out) tools.write({ target: id, prop: "smooth", keys: [{ at: start + n + 1, value: tools.value(id, "smooth", start) ?? 0 }] });
      tools.write({ target: id, prop: "opacity", blend: "multiply", keys: [...hideEarly, ...cuts.map((c, i) => ({ at: start + i, value: c.length ? 1 : 0, ease: "step" as const }))] });
    }
    return [];
  },

  // Draws a path, or every path in a group one stroke after another, the way a hand does: each stroke speeds up and
  // slows down, a longer stroke takes longer, and the pen lifts between strokes. Words in a group are written in their
  // turn. Everything is hidden until its stroke. args: frames, gap (frames the pen is lifted), attack (where a stroke is
  // fastest, 0.2 to 0.8 of it), order (index, reverse, x, y, cascade, radial, wave, ...), pen (1: a nib rides each
  // stroke and travels between them), penSize, penColor, pulse (how much the nib swells with speed)
  inkDraw: ({ target, start, args, ctx, tools }) => {
    const leaves = [target, ...descendants(tools, target)].filter((id) => tools.kind(id) !== "group");
    if (!leaves.length) throw new Error(`nothing to draw in ${target}`);
    const ranks = str(args.order, "index") === "index" ? leaves.map((_, i) => i) : staggerRanks(tools, leaves, start, args);
    const sorted = leaves.map((id, i) => ({ id, r: ranks[i]!, i })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.id);
    const sizes = sorted.map((id) => {
      if (tools.kind(id) === "path") return length(strokeLine(tools, id, start).map((p) => apply(tools.matrix(id, start) as Mat, p)));
      return bounds(worldOutline(tools, id, start)).w;
    });
    const frames = Math.max(sorted.length, Math.round(num(args.frames, Math.max(ctx.theme.moveFrames * 2, sorted.length * 8))));
    const slots = inkSchedule(sizes, frames, num(args.gap, 2), 3);
    const attack = num(args.attack, 0.45);
    sorted.forEach((id, k) => {
      const at = start + slots[k]!.start;
      const span = slots[k]!.frames;
      const kind = tools.kind(id);
      if (kind === "path") {
        tools.write({ target: id, prop: "drawn", keys: [{ at: 0, value: 0 }, ...over(at, span, (t) => drawStroke(t, attack))] });
      } else if (kind === "text" && String(tools.value(id, "text", start) ?? "").length) {
        tools.run("type", id, at, { frames: span });
      } else {
        tools.write({ target: id, prop: "opacity", blend: "multiply", keys: [{ at: 0, value: 0 }, { at, value: 0 }, { at: at + span, value: 1, ease: "smooth" }] });
      }
    });
    const strokes = sorted.flatMap((id, k) => (tools.kind(id) === "path" ? [{ id, from: start + slots[k]!.start, frames: slots[k]!.frames }] : []));
    if (!args.pen || !strokes.length) return [];
    // One nib for the whole drawing, worked out from where every stroke is on each frame, so it stays on the line even
    // when the drawing itself is moving.
    const host = tools.kind(target) === "group" ? target : tools.parent(target);
    const pen = unique(tools, `${target}.pen`);
    const width = num(tools.value(strokes[0]!.id, "strokeWidth", start), 6);
    const r = num(args.penSize, Math.max(6, width * 1.6)) / 2;
    tools.spawn({ id: pen, kind: "path", parent: host, props: { points: circle(0, 0, r, 24), closed: 1, fill: args.penColor ?? tools.value(strokes[0]!.id, "stroke", start) ?? "ink", opacity: 0 } });
    const under = tools.parent(pen);
    const walks = strokes.map((s) => walker(strokeLine(tools, s.id, start)));
    const pulse = num(args.pulse, 0.35);
    const tail = 6;
    const first = strokes[0]!.from;
    const last = strokes.at(-1)!.from + strokes.at(-1)!.frames;
    tools.constrain({
      target: pen,
      props: ["x", "y", "scaleX", "scaleY", "opacity"],
      start: Math.max(0, first - 3),
      end: last + tail,
      solve: (f, read) => {
        const head = (k: number, u: number): Pt => {
          const w = walks[k]!(drawStroke(u, attack));
          return apply(read.matrix(strokes[k]!.id, f) as Mat, [w.x, w.y]);
        };
        let at: Pt = head(0, 0);
        let [size, shown] = [1, 1];
        if (f < first) {
          shown = clamp((f - (first - 3)) / 3);
          size = 0.7;
        } else if (f >= last) {
          const v = clamp((f - last) / tail);
          at = head(strokes.length - 1, 1);
          shown = 1 - EASES.smooth(v);
          size = 1 - 0.4 * v;
        } else {
          for (let k = 0; k < strokes.length; k++) {
            const s = strokes[k]!;
            const end = s.from + s.frames;
            if (f >= s.from && f <= end) {
              const u = (f - s.from) / s.frames;
              at = head(k, u);
              // Fuller with speed, and a small blot where the nib touches down.
              size = 1 + pulse * (0.7 * strokeSpeed(u, attack) + 0.6 * Math.exp(-14 * u));
              break;
            }
            const next = strokes[k + 1];
            if (next && f > end && f < next.from) {
              const v = (f - end) / (next.from - end);
              const [a, b] = [head(k, 1), head(k + 1, 0)];
              const p = drawStroke(v);
              at = [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p];
              // Lifted off the page between strokes: smaller and fainter.
              size = 1 - 0.4 * Math.sin(Math.PI * v);
              shown = 1 - 0.45 * Math.sin(Math.PI * v);
              break;
            }
          }
        }
        const local = under ? apply(invert(read.matrix(under, f) as Mat), at) : at;
        return { x: local[0], y: local[1], scaleX: size, scaleY: size, opacity: shown };
      },
    });
    return [];
  },

  // Measures a thing on screen with a drafter's dimension: witness lines grow out from it, the dimension line runs out
  // from its middle to both ends, the ends arrive, and the words say the length (counting up when they are the number).
  // args: side (bottom, top, left, right) or to (a second part, measured origin to origin along axis: x, y or along),
  // offset, label, unit, per (units a pixel, for a label read from the drawing), decimals, ends (arrow, tick, dot),
  // labelAt (above or inline), size, stroke, color, strokeWidth, gap, extend, frames
  dimension: DRAFTING.dimension!,

  // Text appearing letter by letter. It is hidden until `start`. args: frames, ease
  type: ({ target, start, args, now }) => {
    const letters = Array.from(String(now("text") ?? ""));
    const frames = num(args.frames, Math.max(1, letters.length * 2));
    const curve = EASES[ease(args.ease, "linear")];
    const keys: Key[] = [{ at: 0, value: "" }];
    for (let i = 0; i <= frames; i++) {
      const shown = letters.slice(0, Math.round(clamp(curve(i / frames)) * letters.length)).join("");
      if (shown !== keys.at(-1)!.value) keys.push({ at: start + i, value: shown, ease: "step" });
    }
    return [{ target, prop: "text", keys }];
  },

  // A number counting to a value. The numbers come from the caller; this only animates them.
  // args: to, from (otherwise the number showing now), frames, ease, decimals, prefix, suffix, sep (group thousands)
  count: ({ target, start, args, ctx, now }) => {
    if (typeof args.to !== "number") throw new Error("count needs `to`: a number");
    const showing = parseFloat(String(now("text") ?? "").replace(/[^0-9.-]/g, ""));
    const from = num(args.from, Number.isFinite(showing) ? showing : 0);
    const frames = num(args.frames, ctx.theme.moveFrames * 3);
    const curve = EASES[ease(args.ease, "out")];
    const decimals = num(args.decimals, 0);
    const [prefix, suffix] = [str(args.prefix, ""), str(args.suffix, "")];
    const show = (v: number) => {
      const fixed = v.toFixed(decimals);
      const [whole, part] = fixed.split(".") as [string, string | undefined];
      const grouped = args.sep ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : whole;
      return `${prefix}${grouped}${part ? `.${part}` : ""}${suffix}`;
    };
    const keys: Key[] = [{ at: start, value: show(from) }];
    for (let i = 1; i <= frames; i++) {
      const text = show(i === frames ? args.to : from + (args.to - from) * curve(i / frames));
      if (text !== keys.at(-1)!.value) keys.push({ at: start + i, value: text, ease: "step" });
    }
    return [{ target, prop: "text", keys }];
  },

  // Color spreads along a line, or from one part through a whole network at a steady speed. A network is read from the
  // drawing itself: closed paths are places and open paths joining them are routes, whichever kit made them. Each
  // arrival emits an "arrive" event. args: color, speed (units a frame) or frames; through (a pattern of parts), reverse
  spread: ({ target, start, args, ctx, tools }) => {
    const color = args.color ?? "accent";
    if (typeof args.through !== "string") {
      const len = length(lineOf(tools, target, start));
      fillLine(tools, target, start, num(args.frames, len / num(args.speed, 18)), color, !!args.reverse);
      return [];
    }
    const ids = tools.select(args.through);
    const isPlace = (id: string) => {
      if (tools.kind(id) !== "path") return false;
      return isLoop(lineOf(tools, id, start)) || !!tools.value(id, "closed", start);
    };
    const places = ids.filter(isPlace);
    if (!places.includes(target)) throw new Error(`spread starts from a closed shape in the network, and ${target} is not one`);
    const routes = ids.filter((id) => tools.kind(id) === "path" && !isPlace(id));
    const spots = new Map(places.map((id) => {
      const b = bounds(worldOutline(tools, id, start));
      return [id, { x: b.cx, y: b.cy, r: Math.max(b.w, b.h) / 2 }];
    }));
    const closest = (p: Pt) => {
      let best: string | undefined;
      let far = Infinity;
      for (const [id, s] of spots) {
        const d = Math.hypot(p[0] - s.x, p[1] - s.y);
        if (d < s.r * 1.5 + 8 && d < far) [best, far] = [id, d];
      }
      return best;
    };
    const links = routes.flatMap((id) => {
      const line = worldOutline(tools, id, start);
      const [a, b] = [closest(line[0]!), closest(line.at(-1)!)];
      return a && b && a !== b ? [{ id, a, b, len: length(line) }] : [];
    });
    // Arrival distances, by the real length of each route.
    const reach = new Map<string, number>([[target, 0]]);
    const left = new Set(places);
    while (left.size) {
      let next: string | undefined;
      for (const id of left) if (reach.has(id) && (next === undefined || reach.get(id)! < reach.get(next)!)) next = id;
      if (next === undefined) break;
      left.delete(next);
      for (const l of links) {
        const other = l.a === next ? l.b : l.b === next ? l.a : undefined;
        if (other && reach.get(next)! + l.len < (reach.get(other) ?? Infinity)) reach.set(other, reach.get(next)! + l.len);
      }
    }
    const furthest = Math.max(...reach.values(), 1);
    const speed = args.frames !== undefined ? furthest / num(args.frames, 1) : num(args.speed, 18);
    const arrive = (d: number) => start + Math.round(d / speed);
    const fade = Math.max(2, ctx.theme.moveFrames / 2);
    for (const [id, d] of reach) {
      const at = arrive(d);
      const fill = tools.value(id, "fill", at) ?? color;
      tools.write({ target: id, prop: "fill", keys: [{ at, value: fill }, { at: at + fade, value: color, ease: "smooth" }] });
      tools.emit({ name: "arrive", at, data: { target: id } });
    }
    for (const l of links) {
      const [da, db] = [reach.get(l.a), reach.get(l.b)];
      if (da === undefined && db === undefined) continue;
      const fromA = db === undefined || (da !== undefined && da <= db);
      fillLine(tools, l.id, arrive(fromA ? da! : db!), l.len / speed, color, !fromA);
    }
    return [];
  },
};
