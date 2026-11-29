// Transform subjects while retaining their editable parts.
//
// Every transform here moves with weight: it winds up before it goes, travels on arcs rather than straight slides, passes
// its mark and settles on a calibrated spring, and its parts follow through a beat behind. However it gets there, each
// one lands on its exact goal on its last frame, so what comes after it starts from a known place.
import { featureEnabled } from "../core/features.ts";
import type { Behavior, MotionTools, Track, Value } from "../core/types.ts";
import { DRAFTING } from "./drafting.ts";
import { anticipateMove, springSettle, toward } from "./moves.ts";
import { PARTS, staggerRanks, transferTree } from "./parts.ts";
import { seeded } from "./random.ts";
import { num, over } from "./util.ts";

const guard = (name: string, run: Behavior): Behavior => Object.assign(((a) => {
  if (!featureEnabled("transforms", a.ctx.features)) throw new Error(name + " needs the transforms feature");
  return run(a);
}) as Behavior, { selects: run.selects });

// A follow-through on one number, added on top: it swings out to `size` and dies away to nothing by the end.
const swing = (size: number) => (t: number) => (t <= 0 || t >= 1 ? 0 : size * Math.sin(Math.PI * t) * Math.exp(-2.5 * t));

// The turn each child of a group takes, by the stagger orders, a `gap` apart.
const turns = (tools: MotionTools, ids: string[], start: number, args: Record<string, Value>, gap: number) =>
  staggerRanks(tools, ids, start, args).map((rank) => start + Math.round(rank * gap));

const assemble = (apart: boolean): Behavior => ({ target, start, args, ctx, tools }) => {
  const ids = tools.children(target);
  if (!ids.length) throw new Error("buildUp/takeApart needs a group with children");
  const frames = Math.max(1, num(args.frames, ctx.theme.moveFrames * 2));
  const n = Math.max(1, Math.round(frames));
  const gap = Math.max(0, num(args.gap, 4));
  const spread = num(args.spread, 60);
  const bounce = num(args.bounce, apart ? 0 : 0.18);
  const random = seeded(num(args.seed, 1));
  const tumble = num(args.turn, apart ? 24 : 0);
  // Where the parts gather, in the group's own coordinates, so a part taken apart flies away from the others.
  const place = ids.map((id) => [num(tools.value(id, "x", start), 0), num(tools.value(id, "y", start), 0)] as const);
  const middle = place.reduce((s, p) => [s[0] + p[0] / ids.length, s[1] + p[1] / ids.length], [0, 0]);
  const at = turns(tools, ids, start, args, gap);
  for (const [i, id] of ids.entries()) {
    const begin = at[i]!;
    const y = num(tools.value(id, "y", start), 0);
    const opacity = num(tools.value(id, "opacity", start), 1);
    if (!apart) {
      // Rises in from `spread` below, lands past its place, settles, and squashes a little as it lands.
      const land = (t: number) => springSettle(t, { bounce });
      tools.write({ target: id, prop: "y", keys: over(begin, n, (t) => toward(y + spread, y, land(t), t)) });
      const sway = (i % 2 ? -1 : 1) * num(args.sway, spread * 0.12);
      if (sway) tools.write({ target: id, prop: "x", blend: "add", keys: over(begin, n, swing(sway)) });
      const squash = num(args.squash, 0.08);
      if (squash) {
        const flat = (t: number) => (t <= 0.25 || t >= 1 ? 1 : 1 - squash * Math.sin((Math.PI * (t - 0.25)) / 0.75) * Math.exp(-3 * (t - 0.25)));
        tools.write({ target: id, prop: "scaleY", blend: "multiply", keys: over(begin, n, flat) });
        tools.write({ target: id, prop: "scaleX", blend: "multiply", keys: over(begin, n, (t) => 1 / flat(t)) });
      }
      tools.write({ target: id, prop: "opacity", keys: [{ at: 0, value: 0 }, { at: begin, value: 0 }, { at: begin + Math.max(1, Math.round(n * 0.35)), value: opacity, ease: "smooth" }] });
      continue;
    }
    // Draws in toward the others for a beat, then flies off and away from them, tumbling, fading as it goes.
    const [dx, dy] = [place[i]![0] - middle[0], place[i]![1] - middle[1]];
    const far = Math.hypot(dx, dy);
    const side = i % 2 ? -1 : 1;
    const [ux, uy] = far > 1e-6 ? [dx / far, dy / far] : [0, side];
    const x = num(tools.value(id, "x", start), 0);
    const fly = (t: number) => anticipateMove(t, { back: num(args.back, 0.08), lead: 0.2, bounce });
    if (Math.abs(ux) > 1e-9) tools.write({ target: id, prop: "x", keys: over(begin, n, (t) => toward(x, x + ux * spread, fly(t), t)) });
    if (Math.abs(uy) > 1e-9) tools.write({ target: id, prop: "y", keys: over(begin, n, (t) => toward(y, y + uy * spread, fly(t), t)) });
    if (tumble) {
      const spin = (random() * 2 - 1) * tumble;
      tools.write({ target: id, prop: "rotate", blend: "add", keys: over(begin, n, (t) => (t <= 0 ? 0 : spin * Math.max(0, fly(t)))) });
    }
    tools.write({ target: id, prop: "opacity", keys: [{ at: begin, value: opacity }, { at: begin + Math.round(n * 0.3), value: opacity }, { at: begin + n, value: 0, ease: "smooth" }] });
  }
  return [];
};

const moves: Record<string, Behavior> = {
  split: PARTS.split!,
  merge: PARTS.merge!,
  // A part lifts away from its figure: it dips first, rises past its mark and settles, growing as it comes up, and tips
  // a little as it goes. args: frames, rise, scale, x, y, back (share of the rise it dips by), bounce, tilt (degrees),
  // shadow (how far a shadow falls beneath it once it is up; none by default)
  liftOut: ({ target, start, args, ctx, tools }) => {
    const frames = Math.max(1, num(args.frames, ctx.theme.moveFrames * 2));
    const n = Math.max(1, Math.round(frames));
    const here = (prop: string, d: number) => num(tools.value(target, prop, start), d);
    const goal: Record<string, number> = {
      x: num(args.x, here("x", 0)),
      y: num(args.y, here("y", 0) - num(args.rise, 100)),
      scaleX: here("scaleX", 1) * num(args.scale, 1.3),
      scaleY: here("scaleY", 1) * num(args.scale, 1.3),
    };
    const curve = (t: number) => anticipateMove(t, { back: num(args.back, 0.12), lead: 0.2, bounce: num(args.bounce, 0.16) });
    const tracks: Track[] = Object.entries(goal).map(([prop, value]) => {
      const from = here(prop, prop.startsWith("scale") ? 1 : 0);
      return { target, prop, keys: Math.abs(value - from) < 1e-12 ? [{ at: start, value: from }, { at: start + n, value, ease: "linear" as const }] : over(start, n, (t) => toward(from, value, curve(t), t)) };
    });
    const lean = Math.sign(goal.x! - here("x", 0)) || 1;
    const tilt = num(args.tilt, 3);
    const extra: Track[] = [
      { target, prop: "layer", keys: [{ at: start, value: 1, ease: "step" as const }] },
      ...(tilt ? [{ target, prop: "rotate", blend: "add" as const, keys: over(start, n, swing(lean * tilt)) }] : []),
    ];
    const shadow = num(args.shadow, 0);
    if (shadow > 0) {
      for (const [prop, value] of [["shadowY", shadow], ["shadowBlur", shadow * 1.5], ["shadowOpacity", 0.35]] as const) {
        extra.push({ target, prop, keys: [{ at: start, value: num(tools.value(target, prop, start), 0) }, { at: start + n, value, ease: "smooth" }] });
      }
    }
    return [...tracks, ...extra];
  },
  // A compact group opens its children outward, each on an arc that fans to alternate sides, a beat after the last,
  // springing into place. args: frames, gap, bend (how far each path bows), bounce, order (as stagger)
  unfold: (a) => {
    const ids = a.tools.children(a.target);
    if (!ids.length) throw new Error("unfold needs children");
    const frames = Math.max(1, num(a.args.frames, a.ctx.theme.moveFrames * 2));
    const bend = num(a.args.bend, 0.18);
    const at = turns(a.tools, ids, a.start, a.args, num(a.args.gap, 3));
    for (const [i, id] of ids.entries()) transferTree(a.tools, id, a.target, at[i]!, frames, true, { bend: (i % 2 ? -1 : 1) * bend, bounce: num(a.args.bounce, 0.16) });
    return [];
  },
  // A new subject grows from an existing anchor, travelling out on an arc and popping to its full size past it before
  // it settles. args: from, frames, bend, bounce
  growFrom: ({ target, start, args, ctx, tools }) => {
    if (typeof args.from !== "string" || !tools.has(args.from)) throw new Error("growFrom needs from= an existing anchor");
    const frames = Math.max(1, num(args.frames, ctx.theme.moveFrames * 2));
    const n = Math.max(1, Math.round(frames));
    transferTree(tools, target, args.from, start, frames, true, { bend: num(args.bend, 0.15), bounce: 0.1 });
    const bounce = num(args.bounce, 0.22);
    for (const prop of ["scaleX", "scaleY"]) {
      const goal = num(tools.value(target, prop, start + n), 1);
      tools.write({ target, prop, keys: over(start, n, (t) => toward(0.01, goal, springSettle(t, { bounce }), t)) });
    }
    return [];
  },
  // Swap words or a number without moving their anchor: the old words lift up and away, the new ones rise in from
  // beneath and settle with a small swell. args: text (or to), frames, lift (how far the words travel)
  replaceInPlace: ({ target, start, args, ctx, tools }) => {
    const text = args.text ?? args.to;
    if (text === undefined || Array.isArray(text)) throw new Error("replaceInPlace needs text= or to=");
    const frames = Math.max(2, num(args.frames, ctx.theme.moveFrames * 2));
    const half = frames / 2;
    const opacity = num(tools.value(target, "opacity", start), 1);
    const lift = num(args.lift, num(tools.value(target, "size", start), 60) * 0.3);
    // Whole frames on each side of the turn, so neither half crosses it.
    const out = Math.max(1, Math.floor(half));
    const into = Math.max(1, Math.floor(frames - half));
    const swell = (t: number) => (t <= 0 || t >= 1 ? 1 : 1 + 0.06 * Math.sin(Math.PI * t) * Math.exp(-2 * t));
    return [
      { target, prop: "text", keys: [{ at: start, value: tools.value(target, "text", start) ?? "" }, { at: start + half, value: String(text), ease: "step" }] },
      { target, prop: "opacity", keys: [{ at: start, value: opacity }, { at: start + half, value: 0, ease: "smooth" }, { at: start + frames, value: opacity, ease: "smooth" }] },
      {
        target,
        prop: "y",
        blend: "add",
        keys: [
          ...over(start, out, (t) => -lift * t * t),
          // Out of sight at the turn, the new words start beneath and rise to their place.
          { at: start + half, value: lift, ease: "step" },
          ...over(start + frames - into, into, (t) => (t >= 1 ? 0 : lift * (1 - springSettle(t, { bounce: 0.12 })))).slice(1),
        ],
      },
      ...["scaleX", "scaleY"].map((prop) => ({ target, prop, blend: "multiply" as const, keys: over(start + frames - into, into, swell) })),
    ];
  },
  // Assemble a group's parts in order: each rises in from beneath, lands past its place, settles and squashes a little
  // as it lands. args: frames, gap, spread, bounce, sway, squash, order (as stagger)
  buildUp: assemble(false),
  // Separate a group's parts in order: each draws in toward the others, then flies off away from them, tumbling as it
  // fades. args: frames, gap, spread, back, turn (degrees of tumble), seed, order (as stagger)
  takeApart: assemble(true),
  // Erase a figure then draw its replacement, stroke by stroke. args: into, frames, pen (1: a nib draws it)
  eraseAndRedraw: ({ target, start, args, ctx, tools }) => {
    if (typeof args.into !== "string" || args.into === target || !tools.has(args.into)) throw new Error("eraseAndRedraw needs into= a different existing subject");
    const frames = Math.max(2, num(args.frames, ctx.theme.moveFrames * 2));
    tools.write({ target: args.into, prop: "opacity", keys: [{ at: 0, value: 0 }, { at: start + frames / 2, value: 1, ease: "step" }] });
    tools.run("wipe", target, start, { frames: frames / 2, out: 1 });
    tools.run("inkDraw", args.into, start + frames / 2, { frames: frames / 2, pen: args.pen ?? 0 });
    return [];
  },
  // An exploded view: a group's parts come apart along one line, keeping their order, each a `spread` from the next, and
  // settle there. The part furthest along is drawn in front. args: angle (degrees on screen; -90 is up), axis (x, y or z
  // of an isometric drawing, or radial), spread, anchor (first, center or last), stagger, frames, back, bounce, front,
  // trace (1: dashed lines show the way each part went), color, iso
  explode: DRAFTING.explode!,
  // Puts an exploded group's parts back exactly where they sat, the last to leave first, each seating with a small
  // settle and a "snap" event. args: frames, stagger, back, bounce
  reassemble: DRAFTING.reassemble!,
};

export const TRANSFORM_NAMES = Object.keys(moves);
export const TRANSFORMS: Record<string, Behavior> = Object.fromEntries(Object.entries(moves).map(([name, run]) => [
  name, name === "split" || name === "merge" ? run : guard(name, run),
]));
export function transformName(name: string): string {
  return TRANSFORM_NAMES.find((n) => n.toLowerCase() === name.replace(/[-_]/g, "").toLowerCase()) ?? name;
}
for (const name of TRANSFORM_NAMES) {
  const alias = name.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
  TRANSFORMS[alias] = TRANSFORMS[name]!;
  TRANSFORMS[alias.replace(/-/g, "_")] = TRANSFORMS[name]!;
}
