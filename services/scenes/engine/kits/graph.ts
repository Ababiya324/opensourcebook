// Graphs: every node, edge, label and weight is its own part, so a scene can change any one of them.
import type { Kit, NodeSpec } from "../core/types.ts";
import { circle } from "./shapes.ts";

export type GraphData = { nodes: { id: string; x: number; y: number; label?: string }[]; edges: { id: string; from: string; to: string; weight?: number }[]; radius?: number };

// Part names, so scenes never have to spell them by hand.
export const part = {
  node: (g: string, n: string) => `${g}.node.${n}`,
  label: (g: string, n: string) => `${g}.label.${n}`,
  edge: (g: string, e: string) => `${g}.edge.${e}`,
  weight: (g: string, e: string) => `${g}.weight.${e}`,
};

// ---------- Room for labels ----------
// A graph's own labels (a road's weight, a place's number) are placed by the kit, so the kit keeps them off each other,
// off the roads and off the places. Everything here is in the graph's own units.

export type Spot = { x: number; y: number; w: number; h: number };
export type Seg = [number, number, number, number];

/** The box a short label takes, as the language estimates it: about 0.56 em a character, 1.2 em tall. */
export const labelBox = (x: number, y: number, value: string, size: number): Spot => ({ x, y, w: Math.max(1, [...value].length) * size * 0.56, h: size * 1.2 });

const pointToSeg = (px: number, py: number, [ax, ay, bx, by]: Seg) => {
  const [dx, dy] = [bx - ax, by - ay];
  const k = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
  return Math.hypot(px - (ax + dx * k), py - (ay + dy * k));
};
const cross = ([ax, ay, bx, by]: Seg, [cx, cy, dx, dy]: Seg) => {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by);
};
const segToSeg = (a: Seg, b: Seg) => (cross(a, b) ? 0 : Math.min(pointToSeg(a[0], a[1], b), pointToSeg(a[2], a[3], b), pointToSeg(b[0], b[1], a), pointToSeg(b[2], b[3], a)));
const sides = (b: Spot): Seg[] => {
  const [l, r, t, d] = [b.x - b.w / 2, b.x + b.w / 2, b.y - b.h / 2, b.y + b.h / 2];
  return [[l, t, r, t], [r, t, r, d], [r, d, l, d], [l, d, l, t]];
};
const inside = (b: Spot, x: number, y: number) => Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2;
/** How far a box is from a line: 0 when the line crosses or enters it. */
export const boxToSeg = (b: Spot, s: Seg) => (inside(b, s[0], s[1]) || inside(b, s[2], s[3]) ? 0 : Math.min(...sides(b).map((e) => segToSeg(e, s))));
/** How far apart two boxes are: 0 when they touch or overlap. */
export const boxToBox = (a: Spot, b: Spot) => Math.hypot(Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2), Math.max(0, Math.abs(a.y - b.y) - (a.h + b.h) / 2));
const boxToCircle = (b: Spot, c: { x: number; y: number; r: number }) => Math.max(0, Math.hypot(Math.max(0, Math.abs(c.x - b.x) - b.w / 2), Math.max(0, Math.abs(c.y - b.y) - b.h / 2)) - c.r);

export type Taken = { boxes: Spot[]; lines: Seg[]; circles: { x: number; y: number; r: number }[] };
/** The free room around a box: the least distance to anything already there. */
export const roomAround = (b: Spot, taken: Taken) => Math.min(Infinity, ...taken.boxes.map((o) => boxToBox(b, o)), ...taken.lines.map((s) => boxToSeg(b, s)), ...taken.circles.map((c) => boxToCircle(b, c)));
/** The first place, in the order given, with `enough` free room around it; when none has, the one with the most. */
export function clearSpot(options: Spot[], taken: Taken, enough = 12): Spot {
  let best = options[0]!;
  let most = -1;
  for (const o of options) {
    const room = roomAround(o, taken);
    if (room >= enough) return o;
    if (room > most) [best, most] = [o, room];
  }
  return best;
}

/** Where each road's weight sits: beside its own road, clear of the other roads, the places and the other weights. */
export function weightSpots(d: GraphData, size = 50): Map<string, Spot> {
  const r = d.radius ?? 62;
  const at = new Map(d.nodes.map((x) => [x.id, x]));
  const roads = new Map(d.edges.map((e) => [e.id, [at.get(e.from)!.x, at.get(e.from)!.y, at.get(e.to)!.x, at.get(e.to)!.y] as Seg]));
  const out = new Map<string, Spot>();
  for (const e of d.edges) {
    if (e.weight === undefined) continue;
    const [ax, ay, bx, by] = roads.get(e.id)!;
    const len = Math.max(1, Math.hypot(bx - ax, by - ay));
    const [nx, ny] = [-(by - ay) / len, (bx - ax) / len];
    const box = labelBox(0, 0, String(e.weight), size);
    // Far enough from its own road that the whole label clears it, whichever way the road leans.
    const off = (Math.abs(nx) * box.w) / 2 + (Math.abs(ny) * box.h) / 2 + 10;
    const options = [0.5, 0.42, 0.58, 0.34, 0.66].flatMap((k) => [1, -1].map((side) => ({ ...box, x: ax + (bx - ax) * k + nx * off * side, y: ay + (by - ay) * k + ny * off * side })));
    const taken: Taken = { boxes: [...out.values()], lines: [...roads].filter(([id]) => id !== e.id).map(([, s]) => s), circles: d.nodes.map((n) => ({ x: n.x, y: n.y, r })) };
    out.set(e.id, clearSpot(options, taken));
  }
  return out;
}

export const graphKit: Kit = {
  name: "graph",
  kinds: {
    graph: (n) => {
      const d = n.data as GraphData;
      const r = d.radius ?? 62;
      const at = new Map(d.nodes.map((x) => [x.id, x]));
      const out: NodeSpec[] = [{ id: n.id, kind: "group", parent: n.parent, props: n.props }];
      const weights = weightSpots(d);
      for (const e of d.edges) {
        const [a, b] = [at.get(e.from)!, at.get(e.to)!];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const [ux, uy] = [(b.x - a.x) / len, (b.y - a.y) / len];
        out.push({ id: part.edge(n.id, e.id), kind: "path", parent: n.id, props: { points: [a.x + ux * r, a.y + uy * r, b.x - ux * r, b.y - uy * r], stroke: "ink", strokeWidth: 7 } });
        if (e.weight !== undefined) out.push({ id: part.weight(n.id, e.id), kind: "text", parent: n.id, props: { text: String(e.weight), x: Math.round(weights.get(e.id)!.x), y: Math.round(weights.get(e.id)!.y), size: 50, color: "ink" } });
      }
      for (const x of d.nodes) {
        out.push({ id: part.node(n.id, x.id), kind: "path", parent: n.id, props: { x: x.x, y: x.y, points: circle(0, 0, r), closed: 1, stroke: "ink", strokeWidth: 7, fill: "paper" } });
        out.push({ id: part.label(n.id, x.id), kind: "text", parent: n.id, props: { x: x.x, y: x.y, text: x.label ?? x.id, size: 62, color: "ink", weight: 700 } });
      }
      return out;
    },
  },
};
