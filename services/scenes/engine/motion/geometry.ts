// Plain geometry on point lists. Every function is pure, so anything built on it stays frame-pure.
export type Pt = [number, number];

export const toPts = (flat: number[]): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!]);
  return out;
};
export const toFlat = (pts: Pt[]): number[] => pts.flat();
const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;

// The line a path really draws, matching how SceneView curves a smooth path.
export function polyline(points: number[], smooth = false): Pt[] {
  const p = toPts(points);
  if (!smooth || p.length < 3) return p;
  const out: Pt[] = [p[0]!];
  let from = p[0]!;
  for (let i = 1; i < p.length - 1; i++) {
    const c = p[i]!;
    const n = p[i + 1]!;
    const to: Pt = [(c[0] + n[0]) / 2, (c[1] + n[1]) / 2];
    for (let k = 1; k <= 8; k++) {
      const t = k / 8;
      const u = 1 - t;
      out.push([u * u * from[0] + 2 * u * t * c[0] + t * t * to[0], u * u * from[1] + 2 * u * t * c[1] + t * t * to[1]]);
    }
    from = to;
  }
  out.push(p.at(-1)!);
  return out;
}

// A closed outline without its repeated last point.
export function ring(pts: Pt[]): Pt[] {
  const out = pts.filter((p, i) => i === 0 || !near(p, pts[i - 1]!));
  if (out.length > 1 && near(out[0]!, out.at(-1)!)) out.pop();
  return out;
}
export const closeRing = (pts: Pt[]): Pt[] => [...pts, pts[0]!];
export const isLoop = (pts: Pt[]) => pts.length > 2 && near(pts[0]!, pts.at(-1)!);

export function length(pts: Pt[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) sum += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  return sum;
}

function cumulative(pts: Pt[]): number[] {
  const seg: number[] = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  return seg;
}

// Walks a line by distance, so speed along it never depends on how its points are spaced.
export function walker(pts: Pt[]): (t: number) => { x: number; y: number; angle: number } {
  const seg = cumulative(pts);
  const total = seg.at(-1)!;
  return (t) => {
    const d = Math.max(0, Math.min(1, t)) * total;
    let lo = 0;
    let hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (seg[mid]! <= d) lo = mid;
      else hi = mid;
    }
    const [a, b] = [pts[lo]!, pts[hi]!];
    const span = seg[hi]! - seg[lo]!;
    const u = span > 0 ? (d - seg[lo]!) / span : 0;
    return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, angle: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
  };
}

// More points along each edge, keeping every original point so corners stay sharp.
export function densify(pts: Pt[], step: number, loop: boolean): Pt[] {
  const out: Pt[] = [];
  const last = loop ? pts.length : pts.length - 1;
  for (let i = 0; i < last; i++) {
    const [a, b] = [pts[i]!, pts[(i + 1) % pts.length]!];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  if (!loop) out.push(pts.at(-1)!);
  return out;
}

export function area(pts: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i]!, pts[(i + 1) % pts.length]!];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

export function centroid(pts: Pt[]): Pt {
  const a = area(pts);
  if (Math.abs(a) < 1e-9) return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  let [x, y] = [0, 0];
  for (let i = 0; i < pts.length; i++) {
    const [p, q] = [pts[i]!, pts[(i + 1) % pts.length]!];
    const c = p[0] * q[1] - q[0] * p[1];
    x += (p[0] + q[0]) * c;
    y += (p[1] + q[1]) * c;
  }
  return [x / (6 * a), y / (6 * a)];
}

export function bounds(pts: Pt[]) {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

// The stretch of a line between two fractions of its length, with exact cut points.
export function slice(pts: Pt[], from: number, to: number): Pt[] {
  const walk = walker(pts);
  const seg = cumulative(pts);
  const total = seg.at(-1)!;
  const [a, b] = [walk(from), walk(to)];
  const out: Pt[] = [[a.x, a.y]];
  for (let i = 0; i < pts.length; i++) if (seg[i]! > from * total + 1e-9 && seg[i]! < to * total - 1e-9) out.push(pts[i]!);
  out.push([b.x, b.y]);
  return out;
}

// Cuts a filled shape into pie slices from its middle. Each slice takes its share of the outline, in order.
export function wedges(outline: Pt[], sizes: number[], phase = 0): Pt[][] {
  const edge = ring(outline);
  const loop = closeRing(edge);
  const c = centroid(edge);
  const sum = sizes.reduce((s, v) => s + v, 0);
  const out: Pt[][] = [];
  let at = phase % 1;
  for (const size of sizes) {
    const b = at + size / sum;
    const arc = b <= 1 ? slice(loop, at, b) : [...slice(loop, at, 1), ...slice(loop, 0, b - 1).slice(1)];
    out.push([c, ...arc, c]);
    at = b >= 1 ? b - 1 : b;
  }
  return out;
}

// What is left of a shape on one side of a line (points where nx*x + ny*y <= d). A filled shape stays one outline.
export function clipLoop(pts: Pt[], nx: number, ny: number, d: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i]!, pts[(i + 1) % pts.length]!];
    const [da, db] = [nx * a[0] + ny * a[1] - d, nx * b[0] + ny * b[1] - d];
    if (da <= 0) out.push(a);
    if (da < 0 !== db < 0 && da !== db) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

// The longest unbroken run of an open line on one side of a line.
export function clipLine(pts: Pt[], nx: number, ny: number, d: number): Pt[] {
  const runs: Pt[][] = [];
  let run: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const da = nx * a[0] + ny * a[1] - d;
    if (da <= 0) run.push(a);
    const b = pts[i + 1];
    if (!b) break;
    const db = nx * b[0] + ny * b[1] - d;
    if (da < 0 !== db < 0 && da !== db) {
      const t = da / (da - db);
      const cut: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (da <= 0) {
        run.push(cut);
        runs.push(run);
        run = [];
      } else run = [cut];
    }
  }
  if (run.length) runs.push(run);
  return runs.reduce((best, r) => (length(r) > length(best) ? r : best), [] as Pt[]);
}

// ---------------------------------------------------------------------------------------------------------------------
// SVG path data. A `d` string is read the way a browser reads it, every command and its relative form, and kept as exact
// segments: lines, cubic and quadratic curves, and elliptical arcs in center form. Bounds come from the curves
// themselves (endpoints plus every turning point), so a curve that bulges past its endpoints is framed whole. Anything
// the grammar does not allow gives no segments at all, never a guess at part of the shape.

export type SvgSegment =
  | { kind: "move"; to: Pt }
  | { kind: "line"; from: Pt; to: Pt }
  | { kind: "cubic"; from: Pt; c1: Pt; c2: Pt; to: Pt }
  | { kind: "quad"; from: Pt; c: Pt; to: Pt }
  // Center form, as in the SVG implementation notes: angles in radians, `sweep` signed and never more than a full turn.
  | { kind: "arc"; from: Pt; to: Pt; cx: number; cy: number; rx: number; ry: number; phi: number; start: number; sweep: number };

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const NUM = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const isSpace = (c: string | undefined) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";

// The arc's end point form turned into center form (SVG 1.1 implementation notes F.6.5 and F.6.6). A zero radius is a
// line and a zero-length arc draws nothing, as the notes say.
function arcSegment(from: Pt, rxIn: number, ryIn: number, angle: number, large: boolean, sweepOn: boolean, to: Pt): SvgSegment | undefined {
  if (near(from, to)) return undefined;
  let [rx, ry] = [Math.abs(rxIn), Math.abs(ryIn)];
  if (rx === 0 || ry === 0) return { kind: "line", from, to };
  const phi = ((angle % 360) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [hx, hy] = [(from[0] - to[0]) / 2, (from[1] - to[1]) / 2];
  const x1 = cos * hx + sin * hy;
  const y1 = -sin * hx + cos * hy;
  const grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (grow > 1) [rx, ry] = [rx * Math.sqrt(grow), ry * Math.sqrt(grow)];
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = (large !== sweepOn ? 1 : -1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
  const [cxp, cyp] = [(k * rx * y1) / ry, (-k * ry * x1) / rx];
  const cx = cos * cxp - sin * cyp + (from[0] + to[0]) / 2;
  const cy = sin * cxp + cos * cyp + (from[1] + to[1]) / 2;
  const start = Math.atan2((y1 - cyp) / ry, (x1 - cxp) / rx);
  let sweep = Math.atan2((-y1 - cyp) / ry, (-x1 - cxp) / rx) - start;
  if (sweepOn && sweep < 0) sweep += 2 * Math.PI;
  if (!sweepOn && sweep > 0) sweep -= 2 * Math.PI;
  return { kind: "arc", from, to, cx, cy, rx, ry, phi, start, sweep };
}

/** Every segment of a path in absolute coordinates, or undefined when the data is malformed or empty. */
export function parseSvgPath(d: string): SvgSegment[] | undefined {
  const out: SvgSegment[] = [];
  let i = 0;
  const ws = () => {
    while (isSpace(d[i])) i++;
  };
  // Between two arguments: spaces, at most one comma, spaces.
  const sep = () => {
    ws();
    if (d[i] === ",") {
      i++;
      ws();
      return true;
    }
    return false;
  };
  const num = (): number | undefined => {
    NUM.lastIndex = i;
    const m = NUM.exec(d);
    if (!m) return undefined;
    i = NUM.lastIndex;
    const v = Number(m[0]);
    return Number.isFinite(v) ? v : undefined;
  };
  // Arc flags are one character each, so "a5 5 0 1120 20" packs both flags against the next number.
  const flag = (): number | undefined => {
    const c = d[i];
    if (c !== "0" && c !== "1") return undefined;
    i++;
    return c === "1" ? 1 : 0;
  };
  const startsArg = () => {
    const c = d[i];
    return c !== undefined && /[0-9+\-.]/.test(c);
  };

  let cur: Pt = [0, 0];
  let begin: Pt = [0, 0];
  let lastCubic: Pt | undefined; // the second control point of the previous C or S, for S
  let lastQuad: Pt | undefined; // the control point of the previous Q or T, for T
  let first = true;
  ws();
  if (i >= d.length) return undefined;
  while (i < d.length) {
    const letter = d[i]!;
    const lower = letter.toLowerCase();
    const count = ARGS[lower];
    if (count === undefined || (first && lower !== "m")) return undefined;
    first = false;
    i++;
    ws();
    const rel = letter !== letter.toUpperCase();
    if (lower === "z") {
      if (!near(cur, begin)) out.push({ kind: "line", from: cur, to: begin });
      cur = begin;
      lastCubic = lastQuad = undefined;
      // A number straight after Z belongs to no command.
      if (startsArg() || d[i] === ",") return undefined;
      continue;
    }
    let group = 0;
    for (;;) {
      const a: number[] = [];
      for (let k = 0; k < count; k++) {
        if (k > 0) sep();
        const v = lower === "a" && (k === 3 || k === 4) ? flag() : num();
        if (v === undefined) return undefined;
        a.push(v);
      }
      const at = (x: number, y: number): Pt => (rel ? [cur[0] + x, cur[1] + y] : [x, y]);
      const head = lower === "m" && group > 0 ? "l" : lower; // pairs after a moveto are lines
      let cubic: Pt | undefined;
      let quad: Pt | undefined;
      if (head === "m") {
        cur = begin = at(a[0]!, a[1]!);
        out.push({ kind: "move", to: cur });
      } else if (head === "l") {
        const to = at(a[0]!, a[1]!);
        out.push({ kind: "line", from: cur, to });
        cur = to;
      } else if (head === "h" || head === "v") {
        const to: Pt = head === "h" ? [rel ? cur[0] + a[0]! : a[0]!, cur[1]] : [cur[0], rel ? cur[1] + a[0]! : a[0]!];
        out.push({ kind: "line", from: cur, to });
        cur = to;
      } else if (head === "c" || head === "s") {
        const c1: Pt = head === "c" ? at(a[0]!, a[1]!) : lastCubic ? [2 * cur[0] - lastCubic[0], 2 * cur[1] - lastCubic[1]] : cur;
        const rest = head === "c" ? 2 : 0;
        const c2 = at(a[rest]!, a[rest + 1]!);
        const to = at(a[rest + 2]!, a[rest + 3]!);
        out.push({ kind: "cubic", from: cur, c1, c2, to });
        cubic = c2;
        cur = to;
      } else if (head === "q" || head === "t") {
        const c: Pt = head === "q" ? at(a[0]!, a[1]!) : lastQuad ? [2 * cur[0] - lastQuad[0], 2 * cur[1] - lastQuad[1]] : cur;
        const to = head === "q" ? at(a[2]!, a[3]!) : at(a[0]!, a[1]!);
        out.push({ kind: "quad", from: cur, c, to });
        quad = c;
        cur = to;
      } else if (head === "a") {
        const to = at(a[5]!, a[6]!);
        const seg = arcSegment(cur, a[0]!, a[1]!, a[2]!, a[3] === 1, a[4] === 1, to);
        if (seg) out.push(seg);
        cur = to;
      }
      lastCubic = cubic;
      lastQuad = quad;
      group++;
      const mark = i;
      const comma = sep();
      if (startsArg()) continue;
      if (comma) return undefined; // a comma must lead to another number
      i = mark;
      ws();
      break;
    }
  }
  return out;
}

// Where a curve turns back along x or y, as fractions of its length in (0, 1).
function quadRoots(a: number, b: number, c: number): number[] {
  const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
  if (scale === 0) return [];
  if (Math.abs(a) < 1e-12 * scale) return Math.abs(b) < 1e-12 * scale ? [] : [-c / b];
  const disc = b * b - 4 * a * c;
  if (disc < 0) return [];
  const r = Math.sqrt(disc);
  // The stable form, so a near-flat curve does not lose its turning point to cancellation.
  const q = -0.5 * (b + (b >= 0 ? r : -r));
  return q === 0 ? [0] : [q / a, c / q];
}
const inside01 = (ts: number[]) => ts.filter((t) => t > 1e-12 && t < 1 - 1e-12);

const cubicAt = (s: Extract<SvgSegment, { kind: "cubic" }>, t: number): Pt => {
  const u = 1 - t;
  const [a, b, c, e] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [a * s.from[0] + b * s.c1[0] + c * s.c2[0] + e * s.to[0], a * s.from[1] + b * s.c1[1] + c * s.c2[1] + e * s.to[1]];
};
const quadAt = (s: Extract<SvgSegment, { kind: "quad" }>, t: number): Pt => {
  const u = 1 - t;
  return [u * u * s.from[0] + 2 * u * t * s.c[0] + t * t * s.to[0], u * u * s.from[1] + 2 * u * t * s.c[1] + t * t * s.to[1]];
};
const arcAt = (s: Extract<SvgSegment, { kind: "arc" }>, t: number): Pt => {
  if (t <= 0) return s.from;
  if (t >= 1) return s.to;
  const th = s.start + s.sweep * t;
  const [c, n, cp, sp] = [Math.cos(th), Math.sin(th), Math.cos(s.phi), Math.sin(s.phi)];
  return [s.cx + s.rx * cp * c - s.ry * sp * n, s.cy + s.rx * sp * c + s.ry * cp * n];
};

function turns(s: SvgSegment): number[] {
  if (s.kind === "cubic") {
    const axis = (k: 0 | 1) => quadRoots(-s.from[k] + 3 * s.c1[k] - 3 * s.c2[k] + s.to[k], 2 * (s.from[k] - 2 * s.c1[k] + s.c2[k]), s.c1[k] - s.from[k]);
    return inside01([...axis(0), ...axis(1)]);
  }
  if (s.kind === "quad") {
    const axis = (k: 0 | 1) => {
      const den = s.from[k] - 2 * s.c[k] + s.to[k];
      return Math.abs(den) < 1e-12 ? [] : [(s.from[k] - s.c[k]) / den];
    };
    return inside01([...axis(0), ...axis(1)]);
  }
  if (s.kind === "arc") {
    const [cp, sp] = [Math.cos(s.phi), Math.sin(s.phi)];
    const ts: number[] = [];
    for (const base of [Math.atan2(-s.ry * sp, s.rx * cp), Math.atan2(s.ry * cp, s.rx * sp)]) {
      for (const th of [base, base + Math.PI]) {
        const span = Math.abs(s.sweep);
        const off = s.sweep >= 0 ? th - s.start : s.start - th;
        const dist = ((off % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (dist <= span) ts.push(dist / span);
      }
    }
    return inside01(ts);
  }
  return [];
}

// How many even steps keep a chord within `tol` of the true curve: the second derivative bounds a chord's error.
function steps(s: SvgSegment, tol: number): number {
  const fine = (n: number) => Math.min(512, Math.max(1, Math.ceil(n)));
  if (s.kind === "cubic") {
    const dd = Math.max(Math.hypot(s.from[0] - 2 * s.c1[0] + s.c2[0], s.from[1] - 2 * s.c1[1] + s.c2[1]), Math.hypot(s.c1[0] - 2 * s.c2[0] + s.to[0], s.c1[1] - 2 * s.c2[1] + s.to[1]));
    return fine(Math.sqrt((0.75 * dd) / tol));
  }
  if (s.kind === "quad") return fine(Math.sqrt(Math.hypot(s.from[0] - 2 * s.c[0] + s.to[0], s.from[1] - 2 * s.c[1] + s.to[1]) / (4 * tol)));
  if (s.kind === "arc") {
    const r = Math.max(s.rx, s.ry);
    const step = r <= tol / 2 ? Math.PI / 2 : 2 * Math.acos(1 - tol / r);
    return fine(Math.abs(s.sweep) / step);
  }
  return 1;
}

const segmentAt = (s: SvgSegment, t: number): Pt => (s.kind === "cubic" ? cubicAt(s, t) : s.kind === "quad" ? quadAt(s, t) : s.kind === "arc" ? arcAt(s, t) : s.kind === "line" ? [s.from[0] + (s.to[0] - s.from[0]) * t, s.from[1] + (s.to[1] - s.from[1]) * t] : s.to);

/** The path drawn as lines, one list per subpath, within `tol` pixels of every curve and through every turning point. */
export function svgPathSubpaths(d: string, tol = 0.25): Pt[][] {
  const segs = parseSvgPath(d);
  if (!segs) return [];
  const tolerance = Number.isFinite(tol) && tol > 0 ? tol : 0.25;
  const out: Pt[][] = [];
  let run: Pt[] = [];
  for (const s of segs) {
    if (s.kind === "move") {
      if (run.length) out.push(run);
      run = [s.to];
      continue;
    }
    const n = steps(s, tolerance);
    const ts = [...Array.from({ length: n }, (_, k) => (k + 1) / n), ...turns(s)].sort((a, b) => a - b);
    let last = -1;
    for (const t of ts) {
      if (t - last < 1e-12) continue;
      last = t;
      run.push(t >= 1 ? s.to : segmentAt(s, t));
    }
  }
  if (run.length) out.push(run);
  return out;
}

/** The path as one list of points (subpaths one after another); [] when the data is malformed. */
export const svgPathPoints = (d: string, tol = 0.25): Pt[] => svgPathSubpaths(d, tol).flat();

/** The exact box around everything a path draws, curves included; undefined when the data is malformed. */
export function svgPathBounds(d: string): ReturnType<typeof bounds> | undefined {
  const segs = parseSvgPath(d);
  if (!segs?.length) return undefined;
  const pts: Pt[] = [];
  for (const s of segs) {
    if (s.kind !== "move") pts.push(s.from);
    pts.push(s.to);
    for (const t of turns(s)) pts.push(segmentAt(s, t));
  }
  return bounds(pts);
}

// ---------------------------------------------------------------------------------------------------------------------
// 2.5D drafting: exact orthographic projection of a solid onto the page. The world has x and y on the ground and z up.
// The view turns the ground by `angleDeg` about the vertical (45 is the even, isometric turn) and tips it back by
// `pitchDeg` from straight overhead (0 looks down on a plan, 90 is a front elevation). The default pitch makes the
// three axes shorten equally, so the result is a true isometric projection with its axes 30 degrees off the level.
// These angles mean the same as the camera's `orbit` and `pitch`, so a ground plan seen through a camera turned
// that way lines up with what these functions draw over it.

export type Vec3 = [number, number, number];
export const ISO_ANGLE = 45;
export const ISO_PITCH = (Math.atan(Math.SQRT2) * 180) / Math.PI; // 54.7356 degrees: every axis shortened to sqrt(2/3)

type IsoBasis = { ca: number; sa: number; cp: number; sp: number; toward: Vec3; across: Vec3; down: Vec3 };
function isoBasis(angleDeg: number, pitchDeg: number): IsoBasis {
  const [a, p] = [(angleDeg * Math.PI) / 180, (pitchDeg * Math.PI) / 180];
  const [ca, sa, cp, sp] = [Math.cos(a), Math.sin(a), Math.cos(p), Math.sin(p)];
  // `across` and `down` are the page's x and y as world directions; `toward` points at the viewer. All three are unit
  // length and square to each other, which is what makes this a true projection and not a sheared drawing.
  return { ca, sa, cp, sp, toward: [sp * sa, sp * ca, cp], across: [ca, -sa, 0], down: [sa * cp, ca * cp, -sp] };
}
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit3 = (v: Vec3): Vec3 => {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n > 0 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 0];
};

/** Where a world point lands on the page. */
export function isoProject(x: number, y: number, z: number, angleDeg = ISO_ANGLE, pitchDeg = ISO_PITCH): Pt {
  const b = isoBasis(angleDeg, pitchDeg);
  return [x * b.ca - y * b.sa, (x * b.sa + y * b.ca) * b.cp - z * b.sp];
}

/** Where one unit along each world axis lands on the page, and the unit direction toward the viewer. */
export function isoAxes(angleDeg = ISO_ANGLE, pitchDeg = ISO_PITCH): { x: Pt; y: Pt; z: Pt; toward: Vec3 } {
  return { x: isoProject(1, 0, 0, angleDeg, pitchDeg), y: isoProject(0, 1, 0, angleDeg, pitchDeg), z: isoProject(0, 0, 1, angleDeg, pitchDeg), toward: isoBasis(angleDeg, pitchDeg).toward };
}

// `shade` is how much light a face takes, 0 to 1, from a fixed light above, in front and to the left of the viewer, so
// tops read lightest, the left face middling and the right face darkest whichever way the view turns. A style maps it
// to its own tints. `depth` grows toward the viewer.
export type IsoFace = { name: string; world: Vec3[]; pts: Pt[]; normal: Vec3; facing: boolean; shade: number; depth: number };
// An edge's drawn stretches (`visible`) and the stretches the solid itself hides (`hidden`), for dashed hidden lines.
// `silhouette` marks an edge between a face toward the viewer and one away from it: the solid's outline.
export type IsoEdge = { from: Pt; to: Pt; faces: string[]; silhouette: boolean; visible: Pt[][]; hidden: Pt[][] };
// Faces in painting order: every face turned away first, then the faces toward the viewer, each after anything it covers.
export type IsoSolid = { faces: IsoFace[]; edges: IsoEdge[]; bounds?: ReturnType<typeof bounds> };

const LIGHT_VIEW = unit3([-0.5, 0.35, 1]); // left, toward the viewer, up: in the view's own turned ground frame

function insideStrict(p: Pt, poly: Pt[], eps: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[j]!, poly[i]!];
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    const len2 = ex * ex + ey * ey;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / len2)) : 0;
    if (Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t) <= eps) return false; // on the boundary is not inside
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < a[0] + ((p[1] - a[1]) * ex) / ey) hit = !hit;
  }
  return hit;
}

function convex(poly: Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [a, b, c] = [poly[i]!, poly[(i + 1) % poly.length]!, poly[(i + 2) % poly.length]!];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-12) continue;
    if (sign && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

// What of `subject` lies inside the convex polygon `clipper`, one edge's half-plane at a time.
function clipConvex(subject: Pt[], clipper: Pt[]): Pt[] {
  const turn = Math.sign(area(clipper)) || 1;
  let out = subject;
  for (let i = 0; i < clipper.length && out.length; i++) {
    const [a, b] = [clipper[i]!, clipper[(i + 1) % clipper.length]!];
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    if (ex === 0 && ey === 0) continue;
    out = clipLoop(out, turn * ey, -turn * ex, turn * (ey * a[0] - ex * a[1]));
  }
  return out;
}

/** Projects a closed solid given as outward-facing planar faces, and works out shading, order and hidden lines. */
export function isoSolid(input: { name: string; world: Vec3[]; normal: Vec3 }[], angleDeg = ISO_ANGLE, pitchDeg = ISO_PITCH): IsoSolid {
  const b = isoBasis(angleDeg, pitchDeg);
  const light = unit3([LIGHT_VIEW[0] * b.ca + LIGHT_VIEW[1] * b.sa, -LIGHT_VIEW[0] * b.sa + LIGHT_VIEW[1] * b.ca, LIGHT_VIEW[2]]);
  const project = (v: Vec3) => isoProject(v[0], v[1], v[2], angleDeg, pitchDeg);
  const faces: IsoFace[] = input.filter((f) => f.world.length >= 3).map((f) => {
    const normal = unit3(f.normal);
    const mid: Vec3 = [0, 1, 2].map((k) => f.world.reduce((s, v) => s + v[k]!, 0) / f.world.length) as Vec3;
    return { name: f.name, world: f.world, pts: f.world.map(project), normal, facing: dot3(normal, b.toward) > 1e-9, shade: Math.max(0, Math.min(1, 0.5 + 0.5 * dot3(normal, light))), depth: dot3(mid, b.toward) };
  });
  if (!faces.length) return { faces: [], edges: [] };
  const all = faces.flatMap((f) => f.pts);
  const box = bounds(all);
  const eps = 1e-9 * Math.max(1, box.w, box.h);

  // How near the viewer a face's plane is at a page point: walk from the page plane along the view to the face.
  const depthAt = (f: IsoFace, q: Pt) => {
    const at: Vec3 = [q[0] * b.across[0] + q[1] * b.down[0], q[0] * b.across[1] + q[1] * b.down[1], q[0] * b.across[2] + q[1] * b.down[2]];
    return dot3(f.normal, sub3(f.world[0]!, at)) / dot3(f.normal, b.toward);
  };

  // Painting order. Two faces toward the viewer that overlap on the page are compared where they overlap; planes of a
  // solid never pass through each other there, so one point settles which is in front.
  const front = faces.filter((f) => f.facing);
  const behind = new Map<IsoFace, Set<IsoFace>>(front.map((f) => [f, new Set()]));
  for (let i = 0; i < front.length; i++) {
    for (let j = i + 1; j < front.length; j++) {
      const [p, q] = [front[i]!, front[j]!];
      const shared = convex(q.pts) ? clipConvex(p.pts, q.pts) : convex(p.pts) ? clipConvex(q.pts, p.pts) : [];
      if (shared.length < 3 || Math.abs(area(shared)) < eps * Math.max(1, box.w, box.h)) continue;
      const probes = [centroid(shared), ...shared.slice(1, -1).map((v, k) => [(shared[0]![0] + v[0] + shared[k + 2]![0]) / 3, (shared[0]![1] + v[1] + shared[k + 2]![1]) / 3] as Pt)];
      const probe = probes.find((c) => insideStrict(c, p.pts, eps) && insideStrict(c, q.pts, eps));
      if (!probe) continue;
      const gap = depthAt(p, probe) - depthAt(q, probe);
      if (gap > eps) behind.get(p)!.add(q);
      else if (gap < -eps) behind.get(q)!.add(p);
    }
  }
  const painted: IsoFace[] = faces.filter((f) => !f.facing).sort((x, y) => x.depth - y.depth);
  const left = new Set(front);
  while (left.size) {
    const ready = [...left].filter((f) => [...behind.get(f)!].every((g) => !left.has(g)));
    const pick = (ready.length ? ready : [...left]).sort((x, y) => x.depth - y.depth)[0]!;
    painted.push(pick);
    left.delete(pick);
  }

  // Edges, each once, with the faces that meet along it. A seam between two faces in one plane is not an edge.
  const key = (v: Vec3) => v.map((n) => n.toFixed(9)).join(",");
  const found = new Map<string, { a: Vec3; b: Vec3; faces: IsoFace[] }>();
  for (const f of faces) {
    for (let i = 0; i < f.world.length; i++) {
      const [a, c] = [f.world[i]!, f.world[(i + 1) % f.world.length]!];
      if (key(a) === key(c)) continue;
      const k = [key(a), key(c)].sort().join("|");
      (found.get(k) ?? found.set(k, { a, b: c, faces: [] }).get(k)!).faces.push(f);
    }
  }
  const edges: IsoEdge[] = [];
  for (const { a, b: c, faces: by } of found.values()) {
    if (by.length === 2 && Math.abs(dot3(by[0]!.normal, by[1]!.normal) - 1) < 1e-9) continue;
    const [pa, pc] = [project(a), project(c)];
    const lit = by.filter((f) => f.facing).length;
    const edge: IsoEdge = { from: pa, to: pc, faces: by.map((f) => f.name), silhouette: lit > 0 && lit < by.length, visible: [], hidden: [] };
    if (!lit) {
      edge.hidden.push([pa, pc]);
      edges.push(edge);
      continue;
    }
    // Cut the edge wherever it crosses another face's outline on the page, then ask of each piece whether a face
    // toward the viewer covers its middle from in front.
    const others = front.filter((f) => !by.includes(f));
    const cuts = [0, 1];
    const [dx, dy] = [pc[0] - pa[0], pc[1] - pa[1]];
    for (const f of others) {
      for (let i = 0; i < f.pts.length; i++) {
        const [s, e] = [f.pts[i]!, f.pts[(i + 1) % f.pts.length]!];
        const [fx, fy] = [e[0] - s[0], e[1] - s[1]];
        const den = dx * fy - dy * fx;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((s[0] - pa[0]) * fy - (s[1] - pa[1]) * fx) / den;
        const u = ((s[0] - pa[0]) * dy - (s[1] - pa[1]) * dx) / den;
        if (t > 0 && t < 1 && u >= -1e-12 && u <= 1 + 1e-12) cuts.push(t);
      }
    }
    cuts.sort((x, y) => x - y);
    let run: { seen: boolean; from: number; to: number } | undefined;
    const flush = () => {
      if (!run) return;
      const piece: Pt[] = [[pa[0] + dx * run.from, pa[1] + dy * run.from], [pa[0] + dx * run.to, pa[1] + dy * run.to]];
      (run.seen ? edge.visible : edge.hidden).push(piece);
    };
    for (let i = 1; i < cuts.length; i++) {
      const [t0, t1] = [cuts[i - 1]!, cuts[i]!];
      if (t1 - t0 < 1e-12) continue;
      const tm = (t0 + t1) / 2;
      const q: Pt = [pa[0] + dx * tm, pa[1] + dy * tm];
      const point: Vec3 = [a[0] + (c[0] - a[0]) * tm, a[1] + (c[1] - a[1]) * tm, a[2] + (c[2] - a[2]) * tm];
      const own = dot3(point, b.toward);
      const seen = !others.some((f) => insideStrict(q, f.pts, eps) && depthAt(f, q) > own + eps);
      if (run && run.seen === seen) run.to = t1;
      else {
        flush();
        run = { seen, from: t0, to: t1 };
      }
    }
    flush();
    edges.push(edge);
  }
  return { faces: painted, edges, bounds: box };
}

/** A box standing on the ground, centered on the origin: `w` along x, `h` up, `d` along y. */
export function isoBoxFaces(w: number, h: number, d: number, angleDeg = ISO_ANGLE, pitchDeg = ISO_PITCH): IsoSolid {
  const [x0, x1, y0, y1, z0, z1] = [-w / 2, w / 2, -d / 2, d / 2, 0, h];
  if (!(Math.abs(w) > 0 && Math.abs(h) > 0 && Math.abs(d) > 0)) return { faces: [], edges: [] };
  const [lx, hx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ly, hy] = [Math.min(y0, y1), Math.max(y0, y1)];
  const [lz, hz] = [Math.min(z0, z1), Math.max(z0, z1)];
  return isoSolid([
    { name: "top", normal: [0, 0, 1], world: [[lx, ly, hz], [hx, ly, hz], [hx, hy, hz], [lx, hy, hz]] },
    { name: "bottom", normal: [0, 0, -1], world: [[lx, ly, lz], [lx, hy, lz], [hx, hy, lz], [hx, ly, lz]] },
    { name: "right", normal: [1, 0, 0], world: [[hx, ly, lz], [hx, hy, lz], [hx, hy, hz], [hx, ly, hz]] },
    { name: "left", normal: [-1, 0, 0], world: [[lx, ly, lz], [lx, ly, hz], [lx, hy, hz], [lx, hy, lz]] },
    { name: "front", normal: [0, 1, 0], world: [[lx, hy, lz], [lx, hy, hz], [hx, hy, hz], [hx, hy, lz]] },
    { name: "back", normal: [0, -1, 0], world: [[lx, ly, lz], [hx, ly, lz], [hx, ly, hz], [lx, ly, hz]] },
  ], angleDeg, pitchDeg);
}

/**
 * A flat profile pushed back into a solid. The profile is drawn as on the page (x right, y down) and stands in the
 * front plane of the world (world z is up, so page y becomes -z); it is pushed `depth` back along -y. The faces are
 * "front", "back" and "side0", "side1", ... one per profile edge (points on a straight run between their neighbours are dropped first).
 */
export function isoExtrude(facePts: Pt[], depth: number, angleDeg = ISO_ANGLE, pitchDeg = ISO_PITCH): IsoSolid {
  // A point on a straight run between its neighbours is no corner: it would only split one side in two.
  let profile = ring(facePts);
  for (let changed = true; changed && profile.length > 3; ) {
    changed = false;
    for (let i = 0; i < profile.length; i++) {
      const [a, b, c] = [profile[(i + profile.length - 1) % profile.length]!, profile[i]!, profile[(i + 1) % profile.length]!];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cross) <= 1e-12 * Math.max(1, Math.hypot(c[0] - a[0], c[1] - a[1])) ** 2) {
        profile = profile.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  const flat = profile.map((p) => [p[0], -p[1]] as Pt); // the profile in world (x, z)
  const turn = Math.sign(area(flat));
  if (profile.length < 3 || !turn || !Number.isFinite(depth)) return { faces: [], edges: [] };
  const at = (p: Pt, y: number): Vec3 => [p[0], y, p[1]];
  const face = { name: "front", normal: [0, Math.sign(depth) || 1, 0] as Vec3, world: flat.map((p) => at(p, 0)) };
  if (Math.abs(depth) < 1e-12) return isoSolid([face], angleDeg, pitchDeg);
  const back = { name: "back", normal: [0, -Math.sign(depth), 0] as Vec3, world: flat.map((p) => at(p, -depth)).reverse() };
  const sides = flat.map((p, i) => {
    const q = flat[(i + 1) % flat.length]!;
    const [dx, dz] = [q[0] - p[0], q[1] - p[1]];
    return { name: `side${i}`, normal: [turn * dz, 0, -turn * dx] as Vec3, world: [at(p, 0), at(q, 0), at(q, -depth), at(p, -depth)] };
  });
  return isoSolid([face, back, ...sides], angleDeg, pitchDeg);
}
