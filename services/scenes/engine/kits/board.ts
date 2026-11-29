// Board storytelling primitives: chisel-tip highlighter sweeps, directional felt-eraser smears with faint ghost ink
// smudges, and hand-drawn organic ink connectors. Parameterized generically via properties and active theme tokens;
// expands strictly into engine primitives and tracks so everything renders, blends, and frames natively.
import type { Behavior, BlendMode, CompileContext, Kit, MotionTools, NodeSpec, Props, Theme, Value } from "../core/types.ts";
import { bounds, toFlat, type Pt } from "../motion/geometry.ts";
import { apply, invert, type Mat } from "../motion/matrix.ts";
import { drawStroke } from "../motion/moves.ts";
import { num, over, str, unique, worldOutline } from "../motion/util.ts";
import { blend } from "../style/color.ts";
import { noise } from "../style/noise.ts";

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const round = (v: number) => Math.round(v * 10) / 10;
const HEX6 = /^#[0-9a-f]{6}$/i;
const HEX3 = /^#[0-9a-f]{3}$/i;

function normalizeHex(raw: string): string | undefined {
  if (HEX6.test(raw)) return raw.toLowerCase();
  if (HEX3.test(raw)) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase();
  return undefined;
}

function resolveHex(value: Value | undefined, theme: Theme, fallback: string): string {
  if (typeof value === "string") {
    const named = theme.colors[value];
    const direct = normalizeHex(named ?? value);
    if (direct) return direct;
  }
  return normalizeHex(theme.colors[fallback] ?? fallback) ?? "#181b20";
}

function withAlpha(hex: string, alpha: number): string {
  const base = normalizeHex(hex) ?? "#181b20";
  const byte = Math.round(clamp01(alpha) * 255).toString(16).padStart(2, "0");
  return `${base}${byte}`;
}

function parsePoint(v: unknown): Pt | undefined {
  if (Array.isArray(v) && v.length >= 2 && typeof v[0] === "number" && typeof v[1] === "number") {
    return [v[0], v[1]];
  }
  if (typeof v === "string") {
    const parts = v.split(",").map((s) => Number(s.trim()));
    if (parts.length === 2 && parts.every(Number.isFinite)) return [parts[0]!, parts[1]!];
  }
  return undefined;
}

function descendants(tools: MotionTools, id: string): string[] {
  return tools.children(id).flatMap((c) => [c, ...descendants(tools, c)]);
}

// Accurate outline of any node (including measured text widths and anchor alignment) in world coordinates.
function nodeLocalOutline(tools: MotionTools, ctx: CompileContext, id: string, frame: number): Pt[] {
  const kind = tools.kind(id);
  if (kind !== "text") return worldOutline(tools, id, frame).map((p) => apply(invert(tools.matrix(id, frame) as Mat), p));
  const text = String(tools.value(id, "text", frame) ?? "");
  const size = num(tools.value(id, "size", frame), 60);
  const weight = num(tools.value(id, "weight", frame), 400);
  const fontName = String(tools.value(id, "font", frame) ?? "body");
  const font = (fontName === "title" || fontName === "body" || fontName === "mono" ? ctx.theme.fonts[fontName] : undefined) ?? fontName;
  const twProp = tools.value(id, "tw", frame);
  let w: number;
  if (typeof twProp === "number" && twProp > 0) {
    w = twProp;
  } else if (ctx.measure && text.length) {
    const measured = ctx.measure({ clusters: Array.from(text), font, weight });
    w = (measured.edges.at(-1) ?? text.length * 0.56) * size;
  } else {
    w = Math.max(size * 0.5, text.length * size * 0.56);
  }
  const h = size * 1.15;
  const anchor = str(tools.value(id, "anchor", frame), "middle");
  const x0 = anchor === "start" ? 0 : anchor === "end" ? -w : -w / 2;
  return [[x0, -h / 2], [x0 + w, -h / 2], [x0 + w, h / 2], [x0, h / 2], [x0, -h / 2]];
}

function extentWorld(tools: MotionTools, ctx: CompileContext, id: string, frame: number): Pt[] {
  if (tools.kind(id) === "group") {
    const kids = tools.children(id).flatMap((c) => extentWorld(tools, ctx, c, frame));
    if (kids.length) return kids;
  }
  const m = tools.matrix(id, frame) as Mat;
  return nodeLocalOutline(tools, ctx, id, frame).map((p) => apply(m, p));
}

function extentInParent(tools: MotionTools, ctx: CompileContext, id: string, frame: number) {
  const parent = tools.parent(id);
  const back = parent ? invert(tools.matrix(parent, frame) as Mat) : ([1, 0, 0, 1, 0, 0] as Mat);
  const pts = extentWorld(tools, ctx, id, frame).map((p) => apply(back, p));
  return { parent, back, box: bounds(pts) };
}

function dominantInk(tools: MotionTools, id: string, frame: number): Value | undefined {
  const leaves = [id, ...descendants(tools, id)].filter((n) => tools.kind(n) !== "group");
  for (const leaf of leaves) {
    const kind = tools.kind(leaf);
    if (kind === "text") {
      const c = tools.value(leaf, "color", frame);
      if (typeof c === "string" && c !== "none") return c;
    } else if (kind === "path") {
      const s = tools.value(leaf, "stroke", frame);
      if (typeof s === "string" && s !== "none") return s;
      const f = tools.value(leaf, "fill", frame);
      if (typeof f === "string" && f !== "none") return f;
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// 1. Chisel-tip marker highlighter sweep

export type HighlighterOptions = {
  w?: number;
  h?: number;
  x?: number;
  y?: number;
  rotate?: number;
  color?: Value;
  opacity?: number;
  blend?: BlendMode;
  bevel?: number; // chisel-tip bevel angle in degrees (default 22)
  progress?: number; // 0..1 reveal
  seed?: number;
  parent?: string;
  z?: number;
};

/** Gradient modeling richer pigment pooling along the top/bottom chisel edges and luminous translucent wash across the center. */
export function chiselPigmentGradient(hex: string): string {
  const edge = blend(hex, "#000000", 0.09);
  const mid = hex;
  const center = blend(hex, "#ffffff", 0.1);
  return `linear(90, ${edge} 0, ${mid} 0.16, ${center} 0.5, ${mid} 0.84, ${edge} 1)`;
}

function chiselBevelGradient(hex: string): string {
  const deep = blend(hex, "#000000", 0.18);
  return `linear(0, ${withAlpha(deep, 0)} 0, ${withAlpha(deep, 0.52)} 1)`;
}

/**
 * Closed polygon of a chisel-tip marker ribbon swept to `progress` (0..1), centered at (0, 0).
 * Both ends carry the angled chisel bevel, and top/bottom edges carry subtle seeded hand-drift.
 */
export function chiselRibbonPoints(
  w: number,
  h: number,
  progress: number,
  opts: { bevel?: number; seed?: number; segments?: number } = {},
): number[] {
  const p = clamp01(progress);
  const width = Math.max(2, w);
  const height = Math.max(4, h);
  const bevelRad = (Math.max(-45, Math.min(45, opts.bevel ?? 22)) * Math.PI) / 180;
  const seed = opts.seed ?? 1;
  const segs = Math.max(2, Math.round(opts.segments ?? 10));
  const halfH = height / 2;
  const slant = Math.tan(bevelRad) * halfH;
  const xStart = -width / 2;
  const span = Math.max(0.5, width * p);
  const driftAmp = Math.min(2.6, height * 0.048);

  const top: Pt[] = [];
  const bottom: Pt[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const xBase = xStart + span * u;
    const waveTop = noise(seed * 13 + 1, u * 2.7) * driftAmp;
    const waveBot = noise(seed * 13 + 7, u * 2.7 + 3.1) * driftAmp;
    top.push([round(xBase + slant), round(-halfH + waveTop)]);
    bottom.push([round(xBase - slant), round(halfH + waveBot)]);
  }
  const ring: Pt[] = [...top, ...bottom.reverse(), top[0]!];
  return toFlat(ring);
}

/** Narrow chisel-bevel ink-pooling lip at the leading edge of a marker sweep. */
export function chiselBevelTipPoints(
  w: number,
  h: number,
  progress: number,
  opts: { bevel?: number; tipWidth?: number; seed?: number } = {},
): number[] {
  const p = clamp01(progress);
  const width = Math.max(2, w);
  const height = Math.max(4, h);
  const bevelRad = (Math.max(-45, Math.min(45, opts.bevel ?? 22)) * Math.PI) / 180;
  const halfH = height / 2;
  const slant = Math.tan(bevelRad) * halfH;
  const xStart = -width / 2;
  const xLead = xStart + Math.max(0.5, width * p);
  const tipW = Math.min(Math.max(0.4, width * p), opts.tipWidth ?? Math.max(8, Math.min(22, height * 0.34)));
  const xBack = xLead - tipW;
  const pts: Pt[] = [
    [round(xBack + slant), round(-halfH)],
    [round(xLead + slant), round(-halfH)],
    [round(xLead - slant), round(halfH)],
    [round(xBack - slant), round(halfH)],
    [round(xBack + slant), round(-halfH)],
  ];
  return toFlat(pts);
}

export function highlighterSpec(id: string, o: HighlighterOptions, theme: Theme): NodeSpec[] {
  const w = Math.max(8, o.w ?? 320);
  const h = Math.max(10, o.h ?? 56);
  const bevel = o.bevel ?? 22;
  const seed = o.seed ?? 1;
  const progress = clamp01(o.progress ?? 1);
  const hex = resolveHex(o.color ?? "highlight", theme, "#ffe14d");
  const opacity = clamp01(o.opacity ?? 0.76);
  const blendMode: BlendMode = o.blend ?? "multiply";
  return [
    {
      id,
      kind: "group",
      parent: o.parent,
      props: {
        x: o.x ?? 0,
        y: o.y ?? 0,
        rotate: o.rotate ?? 0,
        ...(o.z !== undefined ? { z: o.z } : {}),
        hlW: w,
        hlH: h,
        hlBevel: bevel,
        hlSeed: seed,
        hlOpacity: opacity,
      },
    },
    {
      id: `${id}.body`,
      kind: "path",
      parent: id,
      props: {
        points: chiselRibbonPoints(w, h, progress, { bevel, seed }),
        closed: 1,
        fill: chiselPigmentGradient(hex),
        stroke: "none",
        blend: blendMode,
        opacity: progress <= 1e-4 ? 0 : opacity,
      },
    },
    {
      id: `${id}.bevel`,
      kind: "path",
      parent: id,
      props: {
        points: chiselBevelTipPoints(w, h, progress, { bevel, seed }),
        closed: 1,
        fill: chiselBevelGradient(hex),
        stroke: "none",
        blend: blendMode,
        opacity: progress <= 1e-4 ? 0 : opacity * 0.42,
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Directional felt-board eraser smear + faint ghost ink smudge

export type EraserSmearOptions = {
  w?: number;
  h?: number;
  x?: number;
  y?: number;
  angle?: number; // sweep direction in degrees (0 = left-to-right)
  progress?: number; // 0..1
  ink?: Value;
  ghost?: number; // max opacity of trailing ghost ink smudge (default 0.18)
  padWidth?: number;
  seed?: number;
  parent?: string;
  z?: number;
};

const GHOST_STREAKS = 3;

function smudgeGradient(inkHex: string, paperHex: string): string {
  const tint = blend(inkHex, paperHex, 0.22);
  return `linear(0, ${withAlpha(tint, 0)} 0, ${withAlpha(tint, 0.72)} 0.2, ${withAlpha(tint, 0.88)} 0.72, ${withAlpha(tint, 0.14)} 1)`;
}

function feltPadGradient(paperHex: string, inkHex: string): string {
  const body = blend(paperHex, inkHex, 0.05);
  const edge = blend(paperHex, inkHex, 0.14);
  const highlight = blend(paperHex, "#ffffff", 0.35);
  return `linear(0, ${withAlpha(edge, 0.25)} 0, ${body} 0.22, ${highlight} 0.62, ${edge} 1)`;
}

/** Organic tapered ghost-ink streak dragged behind a directional felt eraser sweep (in rotated local coords). */
export function smudgeStreakPoints(
  w: number,
  h: number,
  progress: number,
  index: number,
  count: number,
  seed: number,
): number[] {
  const p = clamp01(progress);
  const width = Math.max(8, w);
  const height = Math.max(12, h);
  const xStart = -width / 2;
  const span = Math.max(1, width * p);
  const lane = count <= 1 ? 0 : (index / (count - 1) - 0.5) * height * 0.68;
  const bandH = (height / Math.max(1.5, count)) * (0.78 + 0.18 * noise(seed * 19, index * 3.7));
  const segs = 8;
  const top: Pt[] = [];
  const bottom: Pt[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const x = xStart + span * u;
    const taper = 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, u * 1.15));
    const wave = noise(seed * 23 + index * 11, u * 3.2) * Math.min(5, height * 0.06);
    const half = (bandH * taper) / 2;
    top.push([round(x), round(lane + wave - half)]);
    bottom.push([round(x), round(lane + wave + half)]);
  }
  return toFlat([...top, ...bottom.reverse(), top[0]!]);
}

/** Softly rounded felt eraser pad polygon riding along the active sweep front `progress`. */
export function feltPadPoints(w: number, h: number, progress: number, padWidth: number): number[] {
  const p = clamp01(progress);
  const xCenter = -w / 2 + w * p;
  const hw = Math.max(8, padWidth / 2);
  const hh = Math.max(12, (h * 1.12) / 2);
  const bevel = Math.min(hw * 0.32, hh * 0.16);
  const pts: Pt[] = [
    [round(xCenter - hw + bevel), round(-hh)],
    [round(xCenter + hw - bevel), round(-hh)],
    [round(xCenter + hw), round(-hh + bevel)],
    [round(xCenter + hw), round(hh - bevel)],
    [round(xCenter + hw - bevel), round(hh)],
    [round(xCenter - hw + bevel), round(hh)],
    [round(xCenter - hw), round(hh - bevel)],
    [round(xCenter - hw), round(-hh + bevel)],
    [round(xCenter - hw + bevel), round(-hh)],
  ];
  return toFlat(pts);
}

/**
 * Local clip polygon covering the remaining (unerased) side of a box as a directional eraser sweeps from 0..1.
 */
export function eraserClipPolygon(
  box: { x0: number; y0: number; x1: number; y1: number },
  angleDeg: number,
  progress: number,
  pad = 36,
): number[] {
  const rad = (angleDeg * Math.PI) / 180;
  const [ux, uy] = [Math.cos(rad), Math.sin(rad)];
  const [nx, ny] = [-uy, ux];
  const corners: Pt[] = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]];
  const along = corners.map(([x, y]) => x * ux + y * uy);
  const across = corners.map(([x, y]) => x * nx + y * ny);
  const lo = Math.min(...along) - pad;
  const hi = Math.max(...along) + pad;
  const a0 = Math.min(...across) - pad;
  const a1 = Math.max(...across) + pad;
  const cut = lo + (hi - lo) * clamp01(progress);
  const right = Math.max(cut + 0.5, hi);
  const toWorld = (s: number, t: number): Pt => [round(s * ux + t * nx), round(s * uy + t * ny)];
  const poly = [toWorld(cut, a0), toWorld(right, a0), toWorld(right, a1), toWorld(cut, a1), toWorld(cut, a0)];
  return toFlat(poly);
}

export function eraserSmearSpec(id: string, o: EraserSmearOptions, theme: Theme): NodeSpec[] {
  const w = Math.max(16, o.w ?? 320);
  const h = Math.max(16, o.h ?? 110);
  const angle = o.angle ?? 0;
  const progress = clamp01(o.progress ?? 0.55);
  const ghost = Math.max(0, Math.min(0.6, o.ghost ?? 0.18));
  const seed = o.seed ?? 1;
  const padWidth = o.padWidth ?? Math.max(26, Math.min(64, h * 0.36));
  const inkHex = resolveHex(o.ink ?? "ink", theme, "#181b20");
  const paperHex = resolveHex("paper", theme, "#faf9f5");
  const grad = smudgeGradient(inkHex, paperHex);
  const padVisible = progress > 0.01 && progress < 0.99;

  const out: NodeSpec[] = [
    {
      id,
      kind: "group",
      parent: o.parent,
      props: { x: o.x ?? 0, y: o.y ?? 0, rotate: angle, ...(o.z !== undefined ? { z: o.z } : {}) },
    },
  ];
  const weights = [1, 0.78, 0.58];
  for (let i = 0; i < GHOST_STREAKS; i++) {
    out.push({
      id: `${id}.ghost.${i}`,
      kind: "path",
      parent: id,
      props: {
        points: smudgeStreakPoints(w, h, progress, i, GHOST_STREAKS, seed),
        closed: 1,
        fill: grad,
        stroke: "none",
        blend: "multiply",
        blur: 5 + i * 2,
        opacity: progress <= 1e-4 ? 0 : ghost * (weights[i] ?? 0.6),
      },
    });
  }
  out.push({
    id: `${id}.pad`,
    kind: "path",
    parent: id,
    props: {
      points: feltPadPoints(w, h, progress, padWidth),
      closed: 1,
      fill: feltPadGradient(paperHex, inkHex),
      stroke: withAlpha(blend(inkHex, paperHex, 0.72), 0.45),
      strokeWidth: 2,
      shadowBlur: 10,
      shadowY: 3,
      shadowColor: inkHex,
      shadowOpacity: 0.16,
      opacity: padVisible ? 0.94 : 0,
    },
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. Hand-drawn organic connector / ink trail with arrowhead draw-on

export type ConnectorGeometryOptions = {
  bend?: number; // lateral curve share of chord length (default 0.14)
  wobble?: number; // subtle hand wobble in px, pinned at both ends (default 2)
  headSize?: number; // arrowhead wing length in px (default 22)
  headAngle?: number; // half-angle of open arrowhead in degrees (default 29)
  pad?: number; // clearance outside anchored boxes (default 16)
  seed?: number;
  fromBox?: { x0: number; y0: number; x1: number; y1: number };
  toBox?: { x0: number; y0: number; x1: number; y1: number };
};

export type ConnectorGeometry = {
  start: Pt;
  end: Pt;
  trail: Pt[];
  headA: Pt[];
  headB: Pt[];
};

function trimToBoxEdge(box: { x0: number; y0: number; x1: number; y1: number }, toward: Pt, pad: number): Pt {
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const hw = Math.max(1, (box.x1 - box.x0) / 2 + pad);
  const hh = Math.max(1, (box.y1 - box.y0) / 2 + pad);
  const dx = toward[0] - cx;
  const dy = toward[1] - cy;
  const scale = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh, 1e-6);
  const t = Math.min(1, scale);
  return [cx + dx * t, cy + dy * t];
}

/**
 * Pure geometry for a hand-drawn organic curved connector trail and two open-V marker arrowhead wings.
 * Endpoints stay pinned to exact anchor/trimmed positions while the interior carries gentle organic curvature & wobble.
 */
export function connectorGeometry(from: Pt, to: Pt, o: ConnectorGeometryOptions = {}): ConnectorGeometry {
  const pad = o.pad ?? 16;
  const start = o.fromBox ? trimToBoxEdge(o.fromBox, to, pad) : from;
  const end = o.toBox ? trimToBoxEdge(o.toBox, from, pad) : to;
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const dist = Math.max(1, Math.hypot(dx, dy));
  const [ux, uy] = [dx / dist, dy / dist];
  const [nx, ny] = [-uy, ux];
  const bend = o.bend ?? 0.14;
  const wobbleAmt = o.wobble ?? 2;
  const seed = o.seed ?? 1;

  // Quadratic control point slightly shifted for organic hand-swept arc.
  const ctrl: Pt = [(start[0] + end[0]) / 2 + nx * dist * bend, (start[1] + end[1]) / 2 + ny * dist * bend];
  const steps = Math.max(10, Math.min(36, Math.round(dist / 18)));
  const trail: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const bx = u * u * start[0] + 2 * u * t * ctrl[0] + t * t * end[0];
    const by = u * u * start[1] + 2 * u * t * ctrl[1] + t * t * end[1];
    // Taper wobble cleanly to 0 at both endpoints so connector always meets its anchors cleanly.
    const env = Math.sin(Math.PI * t);
    const jn = wobbleAmt * env * noise(seed * 31 + 3, t * 4.5);
    const jt = wobbleAmt * 0.35 * env * noise(seed * 31 + 17, t * 4.5 + 1.7);
    trail.push([round(bx + nx * jn + ux * jt), round(by + ny * jn + uy * jt)]);
  }

  // Exact tangent at t = 1 along the quadratic curve: 2 * (end - ctrl).
  const tx = end[0] - ctrl[0];
  const ty = end[1] - ctrl[1];
  const tLen = Math.max(1e-6, Math.hypot(tx, ty));
  const endAngle = Math.atan2(ty / tLen, tx / tLen);
  const headLen = Math.min(dist * 0.4, Math.max(8, o.headSize ?? 22));
  const baseRad = ((o.headAngle ?? 29) * Math.PI) / 180;
  // Subtle seeded asymmetry so the arrowhead reads as hand-flicked, not CAD-stamped.
  const asymA = baseRad + noise(seed * 17 + 1, 0.5) * 0.055;
  const asymB = baseRad + noise(seed * 17 + 2, 1.5) * 0.055;
  const lenA = headLen * (1 + noise(seed * 17 + 3, 2.5) * 0.07);
  const lenB = headLen * (1 + noise(seed * 17 + 4, 3.5) * 0.07);

  const wing = (side: 1 | -1, spread: number, len: number): Pt[] => {
    const dir = endAngle + Math.PI + side * spread;
    const tip: Pt = [round(end[0]), round(end[1])];
    const back: Pt = [round(end[0] + Math.cos(dir) * len), round(end[1] + Math.sin(dir) * len)];
    const bow = side * len * 0.08;
    const mid: Pt = [
      round((tip[0] + back[0]) / 2 - Math.sin(dir) * bow),
      round((tip[1] + back[1]) / 2 + Math.cos(dir) * bow),
    ];
    return [tip, mid, back];
  };

  return { start, end, trail, headA: wing(1, asymA, lenA), headB: wing(-1, asymB, lenB) };
}

export type InkConnectorOptions = ConnectorGeometryOptions & {
  from: Pt;
  to: Pt;
  color?: Value;
  width?: number;
  arrow?: boolean;
  dashed?: boolean;
  progress?: number; // 0..1 overall draw-on
  parent?: string;
  z?: number;
};

export function inkConnectorSpec(id: string, o: InkConnectorOptions, theme: Theme): NodeSpec[] {
  const g = connectorGeometry(o.from, o.to, o);
  const stroke = resolveHex(o.color ?? "ink", theme, "#181b20");
  const strokeWidth = Math.max(1.5, o.width ?? 5);
  const arrow = o.arrow !== false;
  const p = clamp01(o.progress ?? 1);
  const trailDrawn = arrow ? clamp01(p / 0.78) : p;
  const headADrawn = clamp01((p - 0.72) / 0.19);
  const headBDrawn = clamp01((p - 0.82) / 0.18);
  const dashProps: Props = o.dashed ? { dash: [14, 10] } : {};

  const out: NodeSpec[] = [
    { id, kind: "group", parent: o.parent, props: { ...(o.z !== undefined ? { z: o.z } : {}) } },
    {
      id: `${id}.trail`,
      kind: "path",
      parent: id,
      props: {
        points: toFlat(g.trail),
        stroke,
        strokeWidth,
        fill: "none",
        lineCap: "round",
        lineJoin: "round",
        drawn: trailDrawn,
        ...dashProps,
      },
    },
  ];
  if (arrow) {
    out.push(
      {
        id: `${id}.head.a`,
        kind: "path",
        parent: id,
        props: {
          points: toFlat(g.headA),
          stroke,
          strokeWidth: round(strokeWidth * 0.94),
          fill: "none",
          lineCap: "round",
          lineJoin: "round",
          drawn: headADrawn,
        },
      },
      {
        id: `${id}.head.b`,
        kind: "path",
        parent: id,
        props: {
          points: toFlat(g.headB),
          stroke,
          strokeWidth: round(strokeWidth * 0.94),
          fill: "none",
          lineCap: "round",
          lineJoin: "round",
          drawn: headBDrawn,
        },
      },
    );
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kit behaviors

function animateHighlighterSweep(
  tools: MotionTools,
  groupId: string,
  w: number,
  h: number,
  bevel: number,
  seed: number,
  opacity: number,
  start: number,
  frames: number,
  attack: number,
) {
  const bodyId = `${groupId}.body`;
  const bevelId = `${groupId}.bevel`;
  tools.write({
    target: bodyId,
    prop: "opacity",
    keys: [{ at: 0, value: 0 }, { at: start, value: 0, ease: "step" }, { at: start + 1, value: opacity, ease: "linear" }],
  });
  tools.write({
    target: bevelId,
    prop: "opacity",
    keys: [{ at: 0, value: 0 }, { at: start, value: 0, ease: "step" }, { at: start + 1, value: opacity * 0.42, ease: "linear" }],
  });
  tools.write({
    target: bodyId,
    prop: "points",
    keys: over(start, frames, (t) => chiselRibbonPoints(w, h, drawStroke(t, attack), { bevel, seed })),
  });
  tools.write({
    target: bevelId,
    prop: "points",
    keys: over(start, frames, (t) => chiselBevelTipPoints(w, h, drawStroke(t, attack), { bevel, seed })),
  });
}

const highlightSweep: Behavior = ({ target, start, args, ctx, tools }) => {
  const frames = Math.max(2, Math.round(num(args.frames, Math.max(14, ctx.theme.moveFrames))));
  const attack = num(args.attack, 0.42);
  // Existing highlighter node: animate it directly from p = 0..1.
  if (tools.has(`${target}.body`) && tools.has(`${target}.bevel`)) {
    const p = tools.props(target);
    const w = num(args.w, num(p.hlW, 320));
    const h = num(args.h, num(p.hlH, 56));
    const bevel = num(args.bevel, num(p.hlBevel, 22));
    const seed = num(args.seed, num(p.hlSeed, 1));
    const opacity = num(args.opacity, num(p.hlOpacity, 0.76));
    animateHighlighterSweep(tools, target, w, h, bevel, seed, opacity, start, frames, attack);
    return [];
  }
  // Any other target (text, shape, group): spawn a chisel highlighter behind it hugging its measured bounds.
  const { parent, box } = extentInParent(tools, ctx, target, start);
  const padY = num(args.padY, Math.max(8, box.h * 0.14));
  const h = Math.max(18, num(args.h, box.h + padY * 2));
  const padX = num(args.padX, Math.max(16, h * 0.34));
  const w = Math.max(24, num(args.w, box.w + padX * 2));
  const bevel = num(args.bevel, 22);
  const seed = num(args.seed, 1);
  const opacity = clamp01(num(args.opacity, 0.76));
  const blendMode = str(args.blend, "multiply") as BlendMode;
  const id = unique(tools, `${target}.highlight`);
  const specs = highlighterSpec(
    id,
    {
      w,
      h,
      x: box.cx,
      y: box.cy,
      rotate: num(args.angle, 0),
      color: args.color ?? "highlight",
      opacity,
      blend: blendMode,
      bevel,
      progress: 0,
      seed,
      parent,
    },
    ctx.theme,
  );
  for (const spec of specs) tools.spawn(spec, spec.id === id ? { before: target } : undefined);
  animateHighlighterSweep(tools, id, w, h, bevel, seed, opacity, start, frames, attack);
  return [];
};

const eraseSmear: Behavior = ({ target, start, args, ctx, tools }) => {
  const frames = Math.max(4, Math.round(num(args.frames, Math.max(18, Math.round(ctx.theme.moveFrames * 1.4)))));
  const angle = num(args.angle, 0);
  const ghost = Math.max(0, Math.min(0.6, num(args.ghost, 0.18)));
  const linger = clamp01(num(args.linger, 0.65));
  const feather = Math.max(0, num(args.feather, 12));
  const seed = num(args.seed, 1);

  const { parent, box: parentBox } = extentInParent(tools, ctx, target, start);
  const padX = Math.max(22, parentBox.w * 0.08);
  const padY = Math.max(16, parentBox.h * 0.16);
  const rad = (angle * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const smearW = Math.max(24, parentBox.w * cos + parentBox.h * sin + padX * 2);
  const smearH = Math.max(20, parentBox.w * sin + parentBox.h * cos + padY * 2);
  const padWidth = num(args.padWidth, Math.max(26, Math.min(68, smearH * 0.36)));

  // Target's own local bounding box & transformed sweep direction for feathered clip erasure.
  const invTarget = invert(tools.matrix(target, start) as Mat);
  const localPts = extentWorld(tools, ctx, target, start).map((p) => apply(invTarget, p));
  const localBox = bounds(localPts);
  const parentMat = parent ? (tools.matrix(parent, start) as Mat) : ([1, 0, 0, 1, 0, 0] as Mat);
  const wux = parentMat[0] * Math.cos(rad) + parentMat[2] * Math.sin(rad);
  const wuy = parentMat[1] * Math.cos(rad) + parentMat[3] * Math.sin(rad);
  const lux = invTarget[0] * wux + invTarget[2] * wuy;
  const luy = invTarget[1] * wux + invTarget[3] * wuy;
  const localAngle = (Math.atan2(luy, lux) * 180) / Math.PI;
  const clipPad = Math.max(28, feather * 2.5);

  const ink = args.ink ?? dominantInk(tools, target, start) ?? "ink";
  const smearId = unique(tools, `${target}.smear`);
  const padGroupId = unique(tools, `${target}.eraser`);
  const fullSpecs = eraserSmearSpec(
    smearId,
    { w: smearW, h: smearH, x: parentBox.cx, y: parentBox.cy, angle, progress: 0, ink, ghost, padWidth, seed, parent },
    ctx.theme,
  );
  // Ghost smudge sits behind the target so unerased ink stays crisp; felt pad sweeps in front.
  const padSpec = fullSpecs.find((s) => s.id === `${smearId}.pad`)!;
  for (const spec of fullSpecs) {
    if (spec.id === padSpec.id) continue;
    tools.spawn(spec, spec.id === smearId ? { before: target } : undefined);
  }
  tools.spawn({ id: padGroupId, kind: "group", parent, props: { x: parentBox.cx, y: parentBox.cy, rotate: angle } });
  tools.spawn({ ...padSpec, id: `${padGroupId}.pad`, parent: padGroupId });

  // Keep a faint impression of the actual erased ink beneath the dragged pigment.
  // Snapshot each local pose so nested drawings leave their own ghost, rather than a generic stain alone.
  const residueId = unique(tools, `${target}.residue`);
  const snapshot = (source: string, id: string, parentId: string | undefined) => {
    const props = Object.fromEntries(Object.keys(tools.props(source)).map((key) => [key, tools.value(source, key, start)!]));
    const children = tools.children(source);
    tools.spawn({ id, kind: tools.kind(source), parent: parentId, props }, id === residueId ? { before: target } : undefined);
    for (const [i, child] of children.entries()) snapshot(child, `${id}.${i}`, id);
  };
  snapshot(target, residueId, parent);
  tools.write({ target: residueId, prop: "feather", keys: [{ at: 0, value: feather * 0.5 }] });
  tools.write({ target: residueId, prop: "clip", keys: over(start, frames, (t) =>
    eraserClipPolygon(localBox, localAngle + 180, 1 - drawStroke(t, 0.46), clipPad)) });
  tools.write({ target: residueId, prop: "opacity", keys: [
    { at: 0, value: 0 }, { at: start, value: 0 },
    { at: start + 2, value: ghost * 0.24 },
    { at: start + frames, value: ghost * 0.24 },
    { at: start + frames + Math.max(4, Math.round(frames * 0.45)), value: ghost * 0.24 * linger, ease: "smooth" },
  ] });

  // Progressive feathered clip on the target itself, finishing cleanly at opacity 0.
  tools.write({ target, prop: "feather", keys: [{ at: start, value: feather, ease: "step" }] });
  tools.write({
    target,
    prop: "clip",
    keys: [
      { at: 0, value: eraserClipPolygon(localBox, localAngle, 0, clipPad), ease: "step" },
      ...over(start, frames, (t) => eraserClipPolygon(localBox, localAngle, drawStroke(t, 0.46), clipPad)),
    ],
  });
  const fadeOut = Math.max(1, Math.round(frames * 0.14));
  tools.write({
    target,
    prop: "opacity",
    blend: "multiply",
    keys: [
      { at: start + frames - fadeOut, value: 1 },
      { at: start + frames, value: 0, ease: "smooth" },
    ],
  });

  // Trailing faint ghost ink smudges grow behind the wipe front and settle to a subtle dry-erase residue.
  const weights = [1, 0.78, 0.58];
  const settleFrames = Math.max(4, Math.round(frames * 0.45));
  for (let i = 0; i < GHOST_STREAKS; i++) {
    const id = `${smearId}.ghost.${i}`;
    const peak = ghost * (weights[i] ?? 0.6);
    const rest = peak * linger;
    tools.write({
      target: id,
      prop: "points",
      keys: over(start, frames, (t) => smudgeStreakPoints(smearW, smearH, drawStroke(t, 0.46), i, GHOST_STREAKS, seed)),
    });
    tools.write({
      target: id,
      prop: "opacity",
      keys: [
        { at: 0, value: 0 },
        { at: start, value: 0 },
        { at: start + Math.max(2, Math.round(frames * 0.25)), value: peak, ease: "smooth" },
        { at: start + frames, value: peak, ease: "linear" },
        { at: start + frames + settleFrames, value: rest, ease: "smooth" },
      ],
    });
  }

  // Moving felt pad rides the sweep front and lifts cleanly off the board at the end.
  const padId = `${padGroupId}.pad`;
  tools.write({
    target: padId,
    prop: "points",
    keys: over(start, frames, (t) => feltPadPoints(smearW, smearH, drawStroke(t, 0.46), padWidth)),
  });
  tools.write({
    target: padId,
    prop: "opacity",
    keys: [
      { at: 0, value: 0 },
      { at: start, value: 0 },
      { at: start + Math.max(1, Math.round(frames * 0.12)), value: 0.94, ease: "smooth" },
      { at: start + Math.max(2, Math.round(frames * 0.86)), value: 0.94, ease: "linear" },
      { at: start + frames, value: 0, ease: "smooth" },
    ],
  });
  return [];
};

function animateConnectorDraw(tools: MotionTools, id: string, start: number, frames: number) {
  const hasHead = tools.has(`${id}.head.a`) && tools.has(`${id}.head.b`);
  const trailSpan = hasHead ? Math.max(2, Math.round(frames * 0.78)) : frames;
  tools.write({
    target: `${id}.trail`,
    prop: "drawn",
    keys: [{ at: 0, value: 0 }, ...over(start, trailSpan, (t) => drawStroke(t, 0.45))],
  });
  if (hasHead) {
    const aStart = start + Math.round(frames * 0.72);
    const aSpan = Math.max(2, Math.round(frames * 0.19));
    const bStart = start + Math.round(frames * 0.82);
    const bSpan = Math.max(2, frames - Math.round(frames * 0.82));
    tools.write({
      target: `${id}.head.a`,
      prop: "drawn",
      keys: [{ at: 0, value: 0 }, ...over(aStart, aSpan, (t) => drawStroke(t, 0.4))],
    });
    tools.write({
      target: `${id}.head.b`,
      prop: "drawn",
      keys: [{ at: 0, value: 0 }, ...over(bStart, bSpan, (t) => drawStroke(t, 0.4))],
    });
  }
}

const drawConnector: Behavior = ({ target, start, args, ctx, tools }) => {
  const frames = Math.max(4, Math.round(num(args.frames, Math.max(18, Math.round(ctx.theme.moveFrames * 1.2)))));
  // Existing inkConnector node with no explicit `to=`: animate its stroke & arrowhead draw-on directly.
  if (args.to === undefined && tools.has(`${target}.trail`)) {
    animateConnectorDraw(tools, target, start, frames);
    return [];
  }
  if (args.to === undefined) throw new Error("drawConnector needs to= another element id or [x,y] point");

  const { parent, back, box: fromBox } = extentInParent(tools, ctx, target, start);
  const fromCenter: Pt = [fromBox.cx, fromBox.cy];
  let toCenter: Pt;
  let toBox: { x0: number; y0: number; x1: number; y1: number } | undefined;

  const explicitPt = parsePoint(args.to);
  if (explicitPt) {
    toCenter = explicitPt;
  } else if (typeof args.to === "string" && tools.has(args.to)) {
    const pts = extentWorld(tools, ctx, args.to, start).map((p) => apply(back, p));
    const b = bounds(pts);
    toCenter = [b.cx, b.cy];
    toBox = b;
  } else {
    throw new Error(`drawConnector to=${String(args.to)} names nothing on screen`);
  }

  const id = unique(tools, `${target}.connector`);
  const specs = inkConnectorSpec(
    id,
    {
      from: fromCenter,
      to: toCenter,
      fromBox,
      toBox,
      bend: num(args.bend, 0.14),
      wobble: num(args.wobble, 2),
      headSize: num(args.headSize, 22),
      headAngle: num(args.headAngle, 29),
      pad: num(args.pad, 16),
      color: args.color ?? "ink",
      width: num(args.width, 5),
      arrow: args.arrow === 0 ? false : true,
      dashed: !!args.dashed,
      progress: 0,
      seed: num(args.seed, 1),
      parent,
    },
    ctx.theme,
  );
  for (const spec of specs) tools.spawn(spec);
  animateConnectorDraw(tools, id, start, frames);
  return [];
};

// ---------------------------------------------------------------------------------------------------------------------
// Kit definition

export const boardKit: Kit = {
  name: "board",
  docs: {
    highlighter: "`highlighter id w=320 h=56 color=highlight`: chisel-tip translucent marker band.",
    eraserSmear: "`eraserSmear id w=320 h=110 angle=0 ghost=0.18`: directional felt-eraser smear with ghost ink.",
    inkConnector: "`inkConnector id from=[x,y] to=[x,y] bend=0.14`: hand-drawn curved ink trail with arrowhead.",
    highlightSweep: "`do highlightSweep id color=highlight frames=18`: sweeps a chisel-tip highlighter behind a target.",
    eraseSmear: "`do eraseSmear id angle=0 ghost=0.18 frames=24`: smears a target off with a felt eraser and faint ghost ink.",
    drawConnector: "`do drawConnector from to=id bend=0.14 frames=22`: draws an organic curved ink connector between elements or points.",
  },
  kinds: {
    highlighter: (n, ctx) => {
      const d = n.data ?? {};
      return highlighterSpec(
        n.id,
        {
          w: typeof d.w === "number" ? d.w : undefined,
          h: typeof d.h === "number" ? d.h : undefined,
          x: typeof n.props?.x === "number" ? n.props.x : typeof d.x === "number" ? d.x : 0,
          y: typeof n.props?.y === "number" ? n.props.y : typeof d.y === "number" ? d.y : 0,
          rotate: typeof n.props?.rotate === "number" ? n.props.rotate : typeof d.rotate === "number" ? d.rotate : 0,
          color: (d.color as Value | undefined) ?? "highlight",
          opacity: typeof d.opacity === "number" ? d.opacity : undefined,
          blend: (typeof d.blend === "string" ? d.blend : "multiply") as BlendMode,
          bevel: typeof d.bevel === "number" ? d.bevel : undefined,
          progress: typeof d.progress === "number" ? d.progress : 1,
          seed: typeof d.seed === "number" ? d.seed : 1,
          parent: n.parent,
        },
        ctx.theme,
      ).map((spec) => spec.id === n.id ? { ...spec, props: { ...spec.props, ...n.props } } : spec);
    },
    eraserSmear: (n, ctx) => {
      const d = n.data ?? {};
      return eraserSmearSpec(
        n.id,
        {
          w: typeof d.w === "number" ? d.w : undefined,
          h: typeof d.h === "number" ? d.h : undefined,
          x: typeof n.props?.x === "number" ? n.props.x : typeof d.x === "number" ? d.x : 0,
          y: typeof n.props?.y === "number" ? n.props.y : typeof d.y === "number" ? d.y : 0,
          angle: typeof d.angle === "number" ? d.angle : 0,
          progress: typeof d.progress === "number" ? d.progress : 0.55,
          ink: (d.ink as Value | undefined) ?? "ink",
          ghost: typeof d.ghost === "number" ? d.ghost : undefined,
          padWidth: typeof d.padWidth === "number" ? d.padWidth : undefined,
          seed: typeof d.seed === "number" ? d.seed : 1,
          parent: n.parent,
        },
        ctx.theme,
      ).map((spec) => spec.id === n.id ? { ...spec, props: { ...spec.props, ...n.props } } : spec);
    },
    inkConnector: (n, ctx) => {
      const d = n.data ?? {};
      const from = parsePoint(d.from) ?? (typeof d.x1 === "number" && typeof d.y1 === "number" ? ([d.x1, d.y1] as Pt) : undefined);
      const to = parsePoint(d.to) ?? (typeof d.x2 === "number" && typeof d.y2 === "number" ? ([d.x2, d.y2] as Pt) : undefined);
      if (!from || !to) throw new Error("inkConnector needs from=[x,y] and to=[x,y] (or x1, y1, x2, y2)");
      return inkConnectorSpec(
        n.id,
        {
          from,
          to,
          bend: typeof d.bend === "number" ? d.bend : undefined,
          wobble: typeof d.wobble === "number" ? d.wobble : undefined,
          headSize: typeof d.headSize === "number" ? d.headSize : undefined,
          headAngle: typeof d.headAngle === "number" ? d.headAngle : undefined,
          pad: typeof d.pad === "number" ? d.pad : undefined,
          color: (d.color as Value | undefined) ?? "ink",
          width: typeof d.width === "number" ? d.width : undefined,
          arrow: d.arrow === 0 || d.arrow === false ? false : true,
          dashed: Boolean(d.dashed),
          progress: typeof d.progress === "number" ? d.progress : 1,
          seed: typeof d.seed === "number" ? d.seed : 1,
          parent: n.parent,
        },
        ctx.theme,
      ).map((spec) => spec.id === n.id ? { ...spec, props: { ...spec.props, ...n.props } } : spec);
    },
  },
  behaviors: {
    highlightSweep,
    eraseSmear,
    drawConnector,
  },
};
