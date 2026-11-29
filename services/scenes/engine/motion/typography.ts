/** Typography uses ordinary text primitives and integer frame keys. */
import { featureEnabled } from "../core/features.ts";
import { EASES } from "../core/ease.ts";
import type { Behavior, Key, Track, Value } from "../core/types.ts";
import { EFFECTS } from "./effects.ts";
import { seeded } from "./random.ts";
import { ease, num, str, unique } from "./util.ts";

type Args = Parameters<Behavior>[0];
const enabled = (a: Args) => featureEnabled("movingType", a.ctx.features);

/** The order pieces arrive in: `forward` reads left to right, `reverse` the other way, `center` outward from the middle, `edges` inward. */
export const ORDERS = ["forward", "reverse", "center", "edges", "shuffle"] as const;
/** Most letters one split may break a text into; a longer text splits by word instead, so a sentence never becomes a hundred nodes. */
export const MOST_LETTERS = 48;

/** The turn (0, 1, 2, ...) each of `n` pieces takes, in the given order. Pieces that share a turn arrive together. */
export function turns(order: string, n: number, seed = "type"): number[] {
  const middle = (i: number) => Math.floor(Math.abs(i - (n - 1) / 2));
  const out = Array.from({ length: n }, (_, i) => i);
  if (order === "reverse") return out.map((i) => n - 1 - i);
  if (order === "center") return out.map(middle);
  if (order === "edges") {
    const most = Math.floor((n - 1) / 2);
    return out.map((i) => most - middle(i));
  }
  if (order === "shuffle") {
    const next = seeded(`${seed}:${n}`);
    const bag = [...out];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [bag[i], bag[j]] = [bag[j]!, bag[i]!];
    }
    return bag;
  }
  return out;
}

type Piece = { text: string; x: number; y: number; w: number };
type Pieces = { list: Piece[]; text: string; size: number; anchor: string; lines: boolean; by: "word" | "line" | "char" };

/** Cuts the target's words into pieces placed where they already stand, measured in the target's own font. */
function piecesOf(a: Args): Pieces {
  const { target, args, ctx, tools, now } = a;
  if (tools.kind(target) !== "text") throw new Error("moving typography needs a text target");
  const text = String(now("text") ?? "");
  const wanted = str(args.by, "word");
  const letters = [...text.matchAll(/\S/gu)].map((m) => m[0]);
  const by = wanted === "line" ? "line" : wanted === "char" && letters.length <= MOST_LETTERS ? "char" : "word";
  const lines = by === "line";
  const parts = lines ? text.split("\n") : (by === "char" ? [...text.matchAll(/\S/gu)] : [...text.matchAll(/\S+/gu)]).map((m) => m[0]);
  const size = num(now("size"), 60);
  const font = str(now("font"), ctx.theme.fonts.body);
  const weight = num(now("weight"), 400);
  const width = (s: string) => {
    const clusters = Array.from(s);
    return (ctx.measure?.({ clusters, font, weight }).edges.at(-1) ?? clusters.length * 0.55) * size;
  };
  const anchor = str(now("anchor"), "middle");
  const total = width(text);
  let cursor = anchor === "start" ? 0 : anchor === "end" ? -total : -total / 2;
  let offset = 0;
  const list = parts.map((part, i): Piece => {
    if (lines) return { text: part, x: 0, y: i * size * 1.2, w: width(part) };
    const index = text.indexOf(part, offset);
    cursor += width(text.slice(offset, index));
    offset = index + part.length;
    const at = cursor;
    cursor += width(part);
    return { text: part, x: at, y: 0, w: width(part) };
  });
  return { list, text, size, anchor, lines, by };
}

/** What a piece inherits from the target, laid where the piece stands. */
const own = (a: Args, p: Pieces, piece: Piece, x: number, y: number, extra: Record<string, Value> = {}) => ({
  ...a.tools.props(a.target),
  x, y, rotate: 0, skew: 0, scaleX: 1, scaleY: 1, text: piece.text, tw: piece.w, anchor: p.lines ? p.anchor : "start", opacity: 0, drawn: 1, ...extra,
});

/** Hides the target's own glyphs from `start`, keeping every transform it carries for the pieces that stand on it. */
const hideSource = (a: Args): Track => ({ target: a.target, prop: "text", keys: [{ at: a.start, value: "", ease: "step" }] });

/** Opacity 0 until `at`, then eased to 1 over `frames`. */
const fadeIn = (id: string, at: number, frames: number, curve: Key["ease"] = "out"): Track => ({ target: id, prop: "opacity", keys: [{ at: 0, value: 0 }, { at, value: 0 }, { at: at + frames, value: 1, ease: curve }] });

function revealParts(a: Args, slide: boolean): Track[] {
  if (!enabled(a)) return [];
  const { target, start, args, ctx, tools } = a;
  const p = piecesOf(a);
  const frames = Math.max(1, Math.round(num(args.frames, ctx.theme.moveFrames)));
  const gap = Math.max(0, Math.round(num(args.stagger, 4)));
  const curve = ease(args.ease, "out");
  const order = turns(str(args.order, "forward"), p.list.length, target);
  const root = unique(tools, `${target}.type`);
  const tracks: Track[] = [hideSource(a)];
  p.list.forEach((piece, i) => {
    const id = `${root}.${i}`;
    tools.spawn({ id, kind: "text", parent: target, props: own(a, p, piece, piece.x, piece.y) });
    const at = start + order[i]! * gap;
    tracks.push(fadeIn(id, at, frames, curve));
    if (slide) {
      const dir = str(args.direction, "up");
      const prop = dir === "left" || dir === "right" ? "x" : "y";
      const delta = num(args.distance, p.size * 0.6) * (dir === "left" || dir === "up" ? 1 : -1);
      tracks.push({ target: id, prop, blend: "add", keys: [{ at, value: delta }, { at: at + frames, value: 0, ease: curve }] });
    } else tracks.push({ target: id, prop: "drawn", keys: [{ at: 0, value: 0 }, { at, value: 0 }, { at: at + frames, value: 1, ease: "linear" }] });
  });
  return tracks;
}

const DIRECTIONS: Record<string, [number, number]> = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] };

/** A masked reveal: each piece sits in a wrapper whose clip opens (or stays, while the writing slides through it). */
function maskedParts(a: Args): Track[] {
  if (!enabled(a)) return [];
  const { target, start, args, ctx, tools } = a;
  const p = piecesOf(a);
  const frames = Math.max(1, Math.round(num(args.frames, ctx.theme.moveFrames)));
  const gap = Math.max(0, Math.round(num(args.stagger, p.lines ? 5 : 3)));
  const curve = ease(args.ease, "out");
  const direction = str(args.direction, "right");
  const [dx, dy] = DIRECTIONS[direction] ?? DIRECTIONS.right!;
  const rise = str(args.mode, "wipe") === "rise";
  const order = turns(str(args.order, "forward"), p.list.length, target);
  const soft = Math.max(0, num(args.soft, 0));
  const height = p.size * 1.5;
  const pad = p.size * 0.15;
  const root = unique(tools, `${target}.type`);
  const tracks: Track[] = [hideSource(a)];
  p.list.forEach((piece, i) => {
    const id = `${root}.${i}`;
    // The mask box in the piece's own coordinates, as drawn from its anchor.
    const left = (p.lines ? (p.anchor === "start" ? 0 : p.anchor === "end" ? -piece.w : -piece.w / 2) : 0) - pad;
    const [x0, x1, y0, y1] = [left, left + piece.w + pad * 2, -height / 2, height / 2];
    const box = (l: number, t: number, r: number, b: number) => [l, t, r, t, r, b, l, b];
    const open = box(x0, y0, x1, y1);
    const shut = dx > 0 ? box(x0, y0, x0, y1) : dx < 0 ? box(x1, y0, x1, y1) : dy > 0 ? box(x0, y0, x1, y0) : box(x0, y1, x1, y1);
    const at = start + order[i]! * gap;
    tools.spawn({ id, kind: "group", parent: target, props: { x: piece.x, y: piece.y, opacity: 1, clip: rise ? open : shut, feather: soft } });
    tools.spawn({ id: `${id}.t`, kind: "text", parent: id, props: own(a, p, piece, 0, 0, { opacity: 0 }) });
    tracks.push(fadeIn(`${id}.t`, at, 1, "step"));
    const travel = rise ? [(x1 - x0) * dx, height * dy] : [p.size * num(args.travel, 0.2) * dx, p.size * num(args.travel, 0.2) * dy];
    if (!rise) tracks.push({ target: id, prop: "clip", keys: [{ at: 0, value: shut }, { at, value: shut }, { at: at + frames, value: open, ease: curve }] });
    for (const [prop, from] of [["x", -travel[0]!], ["y", -travel[1]!]] as const) {
      if (from) tracks.push({ target: `${id}.t`, prop, blend: "add", keys: [{ at, value: from }, { at: at + frames, value: 0, ease: curve }] });
    }
  });
  return tracks;
}

/** How a count's number is grouped: nothing, the default comma, or the caller's own mark. */
export function groupMark(v: Value | undefined): string {
  if ((v as unknown) === true) return ",";
  if (typeof v === "number") return v ? "," : "";
  if (typeof v !== "string") return "";
  if (v === "") return "";
  const word = v.trim().toLowerCase();
  if (word === "") return v;
  if (["0", "false", "no", "off", "none"].includes(word)) return "";
  if (["1", "true", "yes", "on"].includes(word)) return ",";
  return word === "space" ? " " : v;
}

/** A number written for reading: sign, prefix, grouped whole part, decimals, suffix. Never `-0`. */
export function formatCount(value: number, o: { decimals?: number; prefix?: string; suffix?: string; sep?: string; point?: string } = {}): string {
  const decimals = Math.max(0, Math.min(20, Math.round(o.decimals ?? 0)));
  const fixed = Math.abs(value).toFixed(decimals);
  const [whole, part] = fixed.split(".") as [string, string | undefined];
  const grouped = o.sep ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, o.sep) : whole;
  const negative = value < 0 && Number(fixed) !== 0;
  return `${negative ? "-" : ""}${o.prefix ?? ""}${grouped}${part ? `${o.point ?? "."}${part}` : ""}${o.suffix ?? ""}`;
}

export const TYPOGRAPHY: Record<string, Behavior> = {
  // Word, line or letter splitting reveals: each piece fades and writes on in turn. args: by=word|line|char, stagger, frames, ease, order=forward|reverse|center|edges|shuffle
  split: (a) => revealParts(a, false),
  // Directional word, line or letter slide: each piece settles in from a side. args: by=word|line|char, direction=up|down|left|right, distance, stagger, frames, ease, order=forward|reverse|center|edges|shuffle
  slide: (a) => revealParts(a, true),
  // A clean masked wipe over words or lines: an edge opens across each piece while it drifts a little the way the edge goes. mode=rise keeps the mask still and lifts the writing through it. args: by=word|line|char, mode=wipe|rise, direction=right|left|up|down, travel (size share), soft (edge softness), stagger, frames, ease, order=forward|reverse|center|edges|shuffle
  reveal: (a) => maskedParts(a),
  // Punchy type grows and settles. args: from, peak, frames, ease (the swell), settle (the return)
  scale: (a) => {
    if (!enabled(a)) return [];
    const frames = Math.max(2, Math.round(num(a.args.frames, a.ctx.theme.moveFrames)));
    const [swell, settle] = [ease(a.args.ease, "out"), ease(a.args.settle, "smooth")];
    return ["scaleX", "scaleY"].map((prop) => ({ target: a.target, prop, blend: "multiply", keys: [{ at: a.start, value: num(a.args.from, 0.7) }, { at: a.start + Math.round(frames * 0.6), value: num(a.args.peak, 1.12), ease: swell }, { at: a.start + frames, value: 1, ease: settle }] }));
  },
  // A heavy drop-in: the target arrives large and hidden, falls to size, squashes on the landing and settles tight with a short jolt. Hidden until it starts. args: from (starting scale), under (how far it squashes, 0.6 to 0.98), squash (sideways swell on impact), shake (size of the jolt), drift (how far it falls), frames
  slam: (a) => {
    if (!enabled(a)) return [];
    const { target, start, args, ctx, now } = a;
    const frames = Math.max(4, Math.round(num(args.frames, ctx.theme.moveFrames * 0.75)));
    const drop = Math.max(2, Math.round(frames * 0.45));
    const impact = start + drop;
    const end = start + frames;
    const size = num(now("size"), 60);
    const from = Math.max(1.05, num(args.from, 2.2));
    const under = Math.min(0.98, Math.max(0.6, num(args.under, 0.92)));
    const wide = 1 + Math.max(0, num(args.squash, 0.06));
    const kick = num(args.shake, size * 0.05);
    const drift = num(args.drift, size * 0.4);
    const grow = (prop: string, low: number, rebound: number): Track => ({ target, prop, blend: "multiply", keys: [{ at: start, value: from }, { at: impact, value: low, ease: "in" }, { at: impact + Math.max(1, Math.round((end - impact) * 0.5)), value: rebound, ease: "out" }, { at: end, value: 1, ease: "smooth" }] });
    return [
      { target, prop: "opacity", blend: "multiply", keys: [...(start > 0 ? [{ at: 0, value: 0 }] : []), { at: start, value: 0 }, { at: start + 2, value: 1, ease: "out" }] },
      grow("scaleX", wide, 0.985),
      grow("scaleY", under, 1.03),
      { target, prop: "y", blend: "add", keys: [{ at: start, value: -drift }, { at: impact, value: 0, ease: "in" }, { at: impact + 1, value: kick, ease: "out" }, { at: impact + 3, value: -kick * 0.5, ease: "smooth" }, { at: impact + 5, value: kick * 0.2, ease: "smooth" }, { at: impact + 7, value: 0, ease: "smooth" }] },
    ];
  },
  // Count with a unit, a sign, grouping and decimals, easing to its end. args: to, from, frames, ease, decimals, prefix, suffix, unit, sep (true or the mark to group thousands with), point (the decimal mark), land (swell on arrival, such as 1.08)
  count: (a) => {
    // Preserve the existing counter when the feature is off.
    if (!enabled(a)) return EFFECTS.count!(a);
    const { target, start, args, ctx, now } = a;
    if (typeof args.to !== "number") throw new Error("count needs `to`: a number");
    const showing = parseFloat(String(now("text") ?? "").replace(/[^0-9.-]/g, ""));
    const from = num(args.from, Number.isFinite(showing) ? showing : 0);
    const frames = Math.max(1, Math.round(num(args.frames, ctx.theme.moveFrames * 3)));
    const curve = EASES[ease(args.ease, "out")];
    const format = { decimals: num(args.decimals, 0), prefix: str(args.prefix, ""), suffix: str(args.suffix, str(args.unit, "")), sep: groupMark(args.sep), point: str(args.point, ".") };
    const keys: Key[] = [{ at: start, value: formatCount(from, format) }];
    for (let i = 1; i <= frames; i++) {
      const text = formatCount(i === frames ? args.to : from + (args.to - from) * curve(i / frames), format);
      if (text !== keys.at(-1)!.value) keys.push({ at: start + i, value: text, ease: "step" });
    }
    const out: Track[] = [{ target, prop: "text", keys }];
    const land = num(args.land, 1);
    if (land > 1) {
      const swell = Math.max(2, Math.round(ctx.theme.moveFrames * 0.6));
      for (const prop of ["scaleX", "scaleY"]) out.push({ target, prop, blend: "multiply", keys: [{ at: start + frames - 1, value: 1 }, { at: start + frames + Math.ceil(swell / 3), value: land, ease: "out" }, { at: start + frames + swell, value: 1, ease: "smooth" }] });
    }
    return out;
  },
};
