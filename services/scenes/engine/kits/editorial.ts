// Archival editorial and documentary primitives: primary-source clippings with progressive highlighter sweeps,
// elevated photographic/detail liftouts with backdrop separation, safe-zone lower-third attributions, and
// investigative route traces with anchored pin markers and organic hand-drawn brackets.
import { EASES } from "../core/ease.ts";
import { safeArea } from "../language/layout.ts";
import { colorOf, inkOn } from "../core/roles.ts";
import type { Behavior, CompileContext, Ease, Kit, NodeSpec, Props, Theme, Track, Value } from "../core/types.ts";
import { parallaxConstraint } from "../motion/camera.ts";
import { anticipateMove, springSettle, toward } from "../motion/moves.ts";
import { seeded } from "../motion/random.ts";
import { num, over as sampleOver } from "../motion/util.ts";
import { apart, blend, contrast, over } from "../style/color.ts";

/** The same content boundary used by scene layout and camera framing. */
export function captionSafeBottom(width: number, height: number): number {
  const area = safeArea(width, height);
  return area.y + area.h / 2;
}

/** Canonical part-name builders for addressing sub-nodes of editorialKit kinds. */
export const editorialPart = {
  clipping: {
    paper: (id: string) => `${id}.paper`,
    margin: (id: string) => `${id}.margin`,
    rule: (id: string) => `${id}.rule`,
    source: (id: string) => `${id}.source`,
    meta: (id: string) => `${id}.meta`,
    line: (id: string, k: number) => `${id}.line.${k}`,
    mark: (id: string, k: number) => `${id}.mark.${k}`,
    cite: (id: string) => `${id}.cite`,
  },
  liftout: {
    backdrop: (id: string) => `${id}.backdrop`,
    card: (id: string) => `${id}.card`,
    mat: (id: string) => `${id}.mat`,
    aperture: (id: string) => `${id}.aperture`,
    image: (id: string) => `${id}.image`,
    plate: (id: string) => `${id}.plate`,
    badge: (id: string) => `${id}.badge`,
    badgeText: (id: string) => `${id}.badge.text`,
    caption: (id: string) => `${id}.caption`,
    meta: (id: string) => `${id}.meta`,
  },
  lowerThird: {
    plate: (id: string) => `${id}.plate`,
    bar: (id: string) => `${id}.bar`,
    kicker: (id: string) => `${id}.kicker`,
    rule: (id: string) => `${id}.rule`,
    title: (id: string) => `${id}.title`,
    subtitle: (id: string) => `${id}.subtitle`,
  },
  routePin: {
    track: (id: string) => `${id}.track`,
    route: (id: string) => `${id}.route`,
    pin: (id: string, k: number) => `${id}.pin.${k}`,
    pinRing: (id: string, k: number) => `${id}.pin.${k}.ring`,
    pinHead: (id: string, k: number) => `${id}.pin.${k}.head`,
    pinDot: (id: string, k: number) => `${id}.pin.${k}.dot`,
    label: (id: string, k: number) => `${id}.label.${k}`,
    labelBg: (id: string, k: number) => `${id}.label.${k}.bg`,
    labelText: (id: string, k: number) => `${id}.label.${k}.text`,
    bracket: (id: string, k: number) => `${id}.bracket.${k}`,
    bracketLabel: (id: string, k: number) => `${id}.bracket.${k}.label`,
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// Input types

export type ClippingSpan = { from: number; to: number };
export type ClippingData = {
  text: string;
  source?: string;
  date?: string;
  cite?: string;
  highlights?: (string | ClippingSpan)[];
  highlight?: string;
  highlightWords?: number[];
  p?: number;
  w?: number;
  size?: number;
  font?: "serif" | "mono" | "typewriter" | "body" | string;
  tilt?: number;
  paper?: string;
  ink?: string;
  highlightColor?: string;
  highlightOpacity?: number;
  ruled?: boolean;
};

export type LiftoutData = {
  src?: string;
  crop?: number[];
  fit?: "cover" | "contain" | "fill";
  srcW?: number;
  srcH?: number;
  title?: string;
  detail?: string;
  text?: string;
  caption?: string;
  meta?: string;
  badge?: string;
  w?: number;
  h?: number;
  tilt?: number;
  dim?: number;
  reticle?: boolean;
  matColor?: string;
  ink?: string;
  accent?: string;
  shadow?: number;
};

export type LowerThirdData = {
  title?: string;
  name?: string;
  text?: string;
  subtitle?: string;
  role?: string;
  kicker?: string;
  date?: string;
  source?: string;
  w?: number;
  x?: number;
  y?: number;
  align?: "left" | "right";
  plate?: string;
  ink?: string;
  accent?: string;
};

export type RouteWaypoint = {
  id?: string;
  x: number;
  y: number;
  label?: string;
  note?: string;
  kind?: "pin" | "dot" | "ring";
};

export type RouteBracket = {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  from?: number | string;
  to?: number | string;
  label?: string;
  side?: "both" | "left" | "right" | "top" | "bottom";
  pad?: number;
};

export type RoutePinData = {
  waypoints?: (RouteWaypoint | [number, number])[];
  points?: (RouteWaypoint | [number, number])[];
  stops?: (RouteWaypoint | [number, number])[];
  brackets?: RouteBracket[];
  bracket?: RouteBracket;
  p?: number;
  dashed?: boolean;
  dash?: number[];
  smooth?: boolean;
  showTrack?: boolean;
  strokeWidth?: number;
  color?: string;
  pinColor?: string;
  bracketColor?: string;
};

// ---------------------------------------------------------------------------------------------------------------------
// Pure geometry, text measurement & theme-derived palettes (never names any specific style)

const HEX6 = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const round = (v: number) => Math.round(v * 100) / 100;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function asNumber(v: unknown, fallback: number): number {
  if (finite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}

function asBool(v: unknown, fallback: boolean): boolean {
  if (typeof v === "boolean") return v;
  if (v === 1 || v === "1" || v === "true") return true;
  if (v === 0 || v === "0" || v === "false") return false;
  return fallback;
}

function resolveColor(theme: Theme, value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim()) {
    const resolved = colorOf(theme, value.trim()) ?? value.trim();
    if (HEX6.test(resolved)) return resolved;
  }
  const fb = colorOf(theme, fallback) ?? fallback;
  return HEX6.test(fb) ? fb : "#1a1815";
}

function isDarkTheme(theme: Theme): boolean {
  const paper = resolveColor(theme, "paper", "#ffffff");
  return contrast(paper, "#ffffff") > contrast(paper, "#000000");
}

function hexWithAlpha(hex: string, alpha: number): string {
  const clean = HEX6.test(hex) ? hex : "#f6d44c";
  const a = Math.round(clamp01(alpha) * 255).toString(16).padStart(2, "0");
  return `${clean}${a}`;
}

/** Selects a vivid, archival highlighter pigment that glows cleanly on cardBg without obscuring ink. */
function pickHighlighter(theme: Theme, cardBg: string, textInk: string, override?: unknown): { color: string; opacity: number } {
  const warmAmber = "#f4cf47";
  const candidates: string[] = [];
  if (typeof override === "string" && override.trim()) {
    const c = resolveColor(theme, override, warmAmber);
    candidates.push(c);
  } else {
    const accent = colorOf(theme, "accent");
    const hi = colorOf(theme, "highlight");
    for (const c of [hi, accent]) if (c && HEX6.test(c)) candidates.push(c);
    candidates.push(warmAmber);
  }
  const preferOpaque = override !== undefined;
  for (const raw of candidates) {
    let pigment = raw;
    // Keep text sharp and legible through the highlight: if a dark theme accent is too deep, lift it toward warm marker gold.
    if (!preferOpaque && contrast(textInk, over(hexWithAlpha(pigment, 0.52), cardBg)) < 5.5) {
      pigment = blend(pigment, "#fbe074", 0.65);
    }
    const alpha = preferOpaque ? 0.52 : 0.56;
    const shown = over(hexWithAlpha(pigment, alpha), cardBg);
    if (contrast(textInk, shown) >= 5.2 && apart(shown, cardBg) >= 0.32) {
      return { color: pigment, opacity: alpha };
    }
  }
  return { color: warmAmber, opacity: 0.56 };
}

/** Selects a high-contrast accent color readable against the target surface. */
function readableAccent(theme: Theme, surface: string, override?: unknown): string {
  if (typeof override === "string" && override.trim()) return resolveColor(theme, override, "accent");
  const candidates = ["accent", "highlight", "ink"].map((n) => colorOf(theme, n)).filter((c): c is string => !!c && HEX6.test(c));
  for (const c of candidates) if (contrast(c, surface) >= 3.2) return c;
  return contrast("#f2c94c", surface) >= contrast("#b8331c", surface) ? "#f2c94c" : "#b8331c";
}

function roundedRectPoints(x: number, y: number, w: number, h: number, r: number, steps = 4): number[] {
  const cr = clamp(r, 0, Math.min(w, h) / 2);
  if (cr <= 0.1) return [x, y, x + w, y, x + w, y + h, x, y + h, x, y].map(round);
  const pts: number[] = [];
  const corners: [number, number, number][] = [
    [x + w - cr, y + h - cr, 0],
    [x + cr, y + h - cr, 1],
    [x + cr, y + cr, 2],
    [x + w - cr, y + cr, 3],
  ];
  for (const [cx, cy, q] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = (q + i / steps) * (Math.PI / 2);
      pts.push(round(cx + Math.cos(a) * cr), round(cy + Math.sin(a) * cr));
    }
  }
  pts.push(pts[0]!, pts[1]!);
  return pts;
}

function circlePoints(cx: number, cy: number, r: number, n = 28): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push(round(cx + Math.cos(a) * r), round(cy + Math.sin(a) * r));
  }
  return out;
}

function pinTeardropPoints(r: number, height: number): number[] {
  // Anchored with the sharp pin tip at (0, 0) and circular head centered at (0, -height + r).
  const cy = -(height - r);
  const pts: number[] = [0, 0];
  const steps = 20;
  // Sweep from lower-left tangent around the top dome to lower-right tangent.
  const startAngle = Math.PI * 0.72;
  const endAngle = Math.PI * 2.28;
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + (i / steps) * (endAngle - startAngle);
    pts.push(round(Math.cos(a) * r), round(cy + Math.sin(a) * r));
  }
  pts.push(0, 0);
  return pts;
}

// Calibrated per-character advance estimator (in em) used when ctx.measure is not supplied.
function charAdvance(ch: string, family: "serif" | "sans" | "mono", bold: boolean): number {
  if (family === "mono") return 0.61;
  const boost = bold ? 1.05 : 1;
  if (ch === " ") return 0.27;
  if ("ilI1|!.,;:'`".includes(ch)) return 0.28 * boost;
  if ("fjrt()[]{}-/\\".includes(ch)) return 0.36 * boost;
  if ("mwMW@%".includes(ch)) return 0.84 * boost;
  if ("GOQDCHNRU".includes(ch)) return 0.72 * boost;
  if (/[A-Z]/.test(ch)) return 0.65 * boost;
  if (/[0-9]/.test(ch)) return 0.56 * boost;
  if (ch === "—" || ch === "–") return 0.78;
  return (family === "serif" ? 0.50 : 0.52) * boost;
}

function measureWidth(text: string, size: number, font: string, weight: number, tracking: number, ctx: CompileContext): number {
  if (!text) return 0;
  const chars = [...text];
  if (ctx.measure) {
    const m = ctx.measure({ clusters: chars, font, weight });
    const raw = (m.edges.at(-1) ?? 0) * size;
    return raw + tracking * Math.max(0, chars.length - 1);
  }
  const fam: "serif" | "sans" | "mono" = /mono|courier|menlo|consolas/i.test(font) ? "mono" : /serif|caslon|baskerv|georgia|garamond/i.test(font) ? "serif" : "sans";
  const bold = weight >= 600;
  const em = chars.reduce((s, c) => s + charAdvance(c, fam, bold), 0);
  return em * size + tracking * Math.max(0, chars.length - 1);
}

function fitLine(text: string, width: number, size: number, font: string, weight: number, tracking: number, ctx: CompileContext): string {
  if (measureWidth(text, size, font, weight, tracking, ctx) <= width) return text;
  const chars = [...text];
  while (chars.length && measureWidth(chars.join("") + "…", size, font, weight, tracking, ctx) > width) chars.pop();
  return chars.join("").trimEnd() + "…";
}

// Per-compile metadata registry so behaviors can read computed mark lengths, pin arrival ratios, and bracket spans.
type ClippingMeta = { marks: { id: string; len: number }[]; totalLen: number };
type LiftoutMeta = { dim: number; tilt: number; shadow: number };
type LowerThirdMeta = { cardW: number; cardH: number; plateOpacity: number };
type RoutePinMeta = {
  pins: { id: string; labelId?: string; arrive: number }[];
  brackets: { id: string; labelId?: string; arrive: number }[];
};

type EditorialRegistry = {
  clippings: Map<string, ClippingMeta>;
  liftouts: Map<string, LiftoutMeta>;
  lowerThirds: Map<string, LowerThirdMeta>;
  routes: Map<string, RoutePinMeta>;
};

const REGISTRY = new WeakMap<CompileContext, EditorialRegistry>();
function registryOf(ctx: CompileContext): EditorialRegistry {
  let r = REGISTRY.get(ctx);
  if (!r) {
    r = { clippings: new Map(), liftouts: new Map(), lowerThirds: new Map(), routes: new Map() };
    REGISTRY.set(ctx, r);
  }
  return r;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kind 1: `clipping` — Primary-source paper excerpt + animated translucent highlighter sweep

type WordToken = { text: string; para: number; index: number };

/** Parses inline `==highlighted==` syntax and returns clean text + word-index highlight spans. */
function parseInlineHighlights(raw: string): { clean: string; inlineSpans: ClippingSpan[] } {
  const spans: ClippingSpan[] = [];
  let clean = "";
  let wordCount = 0;
  const re = /==([^=]+)==/g;
  let last = 0;
  for (const m of raw.matchAll(re)) {
    const before = raw.slice(last, m.index!);
    clean += before;
    wordCount += before.trim() ? before.trim().split(/\s+/).length : 0;
    const inner = m[1]!;
    const innerWords = inner.trim() ? inner.trim().split(/\s+/).length : 0;
    clean += inner;
    if (innerWords > 0) spans.push({ from: wordCount, to: wordCount + innerWords - 1 });
    wordCount += innerWords;
    last = m.index! + m[0].length;
  }
  clean += raw.slice(last);
  return { clean, inlineSpans: spans };
}

function normalizeWord(w: string): string {
  return w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function resolveHighlightSpans(words: WordToken[], d: ClippingData, inlineSpans: ClippingSpan[]): ClippingSpan[] {
  const spans: ClippingSpan[] = [...inlineSpans];
  const entries: (string | ClippingSpan)[] = [];
  if (typeof d.highlight === "string" && d.highlight.trim()) entries.push(d.highlight);
  if (Array.isArray(d.highlights)) entries.push(...d.highlights);

  if (Array.isArray(d.highlightWords) && d.highlightWords.length) {
    const sorted = [...new Set(d.highlightWords.filter((i) => Number.isInteger(i) && i >= 0 && i < words.length))].sort((a, b) => a - b);
    let runStart = sorted[0];
    let prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev! + 1) prev = sorted[i]!;
      else {
        if (runStart !== undefined && prev !== undefined) spans.push({ from: runStart, to: prev });
        runStart = prev = sorted[i]!;
      }
    }
    if (runStart !== undefined && prev !== undefined) spans.push({ from: runStart, to: prev });
  }

  for (const entry of entries) {
    if (typeof entry === "object" && entry !== null) {
      const from = clamp(Math.floor(asNumber(entry.from, 0)), 0, Math.max(0, words.length - 1));
      const to = clamp(Math.floor(asNumber(entry.to, from)), from, Math.max(0, words.length - 1));
      if (words.length) spans.push({ from, to });
      continue;
    }
    const phrase = String(entry).trim();
    if (!phrase) continue;
    const needle = phrase.split(/\s+/).map(normalizeWord).filter(Boolean);
    if (!needle.length) continue;
    for (let i = 0; i <= words.length - needle.length; i++) {
      let ok = true;
      for (let j = 0; j < needle.length; j++) {
        if (normalizeWord(words[i + j]!.text) !== needle[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        spans.push({ from: i, to: i + needle.length - 1 });
        break;
      }
    }
  }

  // Sort and merge overlapping spans so marks never double-darken.
  if (!spans.length) return [];
  spans.sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: ClippingSpan[] = [{ ...spans[0]! }];
  for (let i = 1; i < spans.length; i++) {
    const cur = spans[i]!;
    const last = merged.at(-1)!;
    if (cur.from <= last.to) last.to = Math.max(last.to, cur.to);
    else merged.push({ ...cur });
  }
  return merged;
}

function buildClipping(n: NodeSpec, ctx: CompileContext): NodeSpec[] {
  const d = (n.data ?? {}) as ClippingData;
  const rawText = typeof d.text === "string" ? d.text.trim() : "";
  if (!rawText) throw new Error(`clipping ${n.id} needs text`);

  const { clean, inlineSpans } = parseInlineHighlights(rawText);
  const dark = isDarkTheme(ctx.theme);
  const canvasPaper = resolveColor(ctx.theme, "paper", "#ffffff");
  const canvasInk = resolveColor(ctx.theme, "ink", "#1a1815");

  // Physical archival paper stock: warm off-white stock on dark canvases, brighter ivory slip on light canvases.
  const paperColor = d.paper
    ? resolveColor(ctx.theme, d.paper, "#f5efe2")
    : dark
      ? blend("#f4eee0", canvasInk, 0.06)
      : blend(canvasPaper, "#ffffff", 0.58);
  const textInk = d.ink
    ? resolveColor(ctx.theme, d.ink, "#191714")
    : contrast(canvasInk, paperColor) >= 7
      ? canvasInk
      : contrast(canvasPaper, paperColor) >= 7
        ? canvasPaper
        : "#191714";
  const mutedInk = blend(textInk, paperColor, 0.45);
  const borderColor = dark ? blend(paperColor, "#000000", 0.22) : blend(textInk, paperColor, 0.68);
  const marginRuleColor = readableAccent(ctx.theme, paperColor);
  const marker = pickHighlighter(ctx.theme, paperColor, textInk, d.highlightColor);
  const highlightOpacity = clamp(asNumber(d.highlightOpacity, marker.opacity), 0.15, 0.85);

  const fontChoice = String(d.font ?? "serif");
  const font =
    fontChoice === "mono" || fontChoice === "typewriter"
      ? (ctx.theme.fonts.mono ?? '"PT Mono", Menlo, monospace')
      : fontChoice === "body"
        ? ctx.theme.fonts.body
        : fontChoice === "serif"
          ? '"Baskervville", Georgia, serif'
          : fontChoice;
  const monoFont = ctx.theme.fonts.mono ?? '"PT Mono", Menlo, monospace';
  const size = clamp(asNumber(d.size, 38), 24, 72);
  const weight = 400;
  const w = clamp(asNumber(d.w, 880), 420, Math.max(960, ctx.width - 80));
  const padLeft = 58;
  const padRight = 50;
  const padTop = 44;
  const padBottom = 42;
  const innerW = w - padLeft - padRight;
  const lineH = Math.round(size * 1.54);
  const tracking = (ctx.theme.style?.type.tracking ?? 0) * size;

  // Tokenize paragraphs into indexed words and greedily wrap into lines.
  const paragraphs = clean.split(/\r?\n|\\n/).map((p) => p.trim()).filter(Boolean);
  const allWords: WordToken[] = [];
  type WrappedLine = { words: WordToken[]; text: string };
  const lines: WrappedLine[] = [];

  paragraphs.forEach((para, pIdx) => {
    const parts = para.split(/\s+/).filter(Boolean);
    let current: WordToken[] = [];
    for (const rawW of parts) {
      const tok: WordToken = { text: rawW, para: pIdx, index: allWords.length };
      allWords.push(tok);
      const candidate = [...current, tok].map((t) => t.text).join(" ");
      if (current.length && measureWidth(candidate, size, font, weight, tracking, ctx) > innerW) {
        lines.push({ words: current, text: current.map((t) => t.text).join(" ") });
        current = [tok];
      } else {
        current.push(tok);
      }
    }
    if (current.length) lines.push({ words: current, text: current.map((t) => t.text).join(" ") });
  });

  const hasHeader = Boolean(d.source || d.date);
  const headerH = hasHeader ? 46 : 0;
  const hasCite = Boolean(d.cite);
  const citeH = hasCite ? 40 : 0;
  const bodyH = Math.max(lineH, lines.length * lineH);
  const h = padTop + headerH + bodyH + citeH + padBottom;

  const left = -w / 2;
  const top = -h / 2;
  const textX = left + padLeft;
  const bodyTop = top + padTop + headerH;

  const progress = clamp01(asNumber(d.p, 1));
  const tilt = clamp(asNumber(d.tilt, 0), -4, 4);
  const ruled = asBool(d.ruled, true);

  const rootProps: Props = { ...(n.props ?? {}), ...(tilt !== 0 && n.props?.rotate === undefined ? { rotate: tilt } : {}) };
  const out: NodeSpec[] = [{ id: n.id, kind: "group", parent: n.parent, props: rootProps }];

  // Archival paper sheet with subtle elevation shadow and hairline border.
  out.push({
    id: editorialPart.clipping.paper(n.id),
    kind: "path",
    parent: n.id,
    props: {
      points: roundedRectPoints(left, top, w, h, 4),
      closed: 1,
      trimEnd: 1,
      fill: paperColor,
      stroke: borderColor,
      strokeWidth: 1.5,
      shadowX: 0,
      shadowY: dark ? 16 : 10,
      shadowBlur: dark ? 36 : 24,
      shadowColor: "#000000",
      shadowOpacity: dark ? 0.5 : 0.16,
      z: 0,
    },
  });

  // Subtle archival left margin rule.
  out.push({
    id: editorialPart.clipping.margin(n.id),
    kind: "path",
    parent: n.id,
    props: {
      points: [left + 32, top + 20, left + 32, top + h - 20],
      trimEnd: 1,
      stroke: marginRuleColor,
      strokeWidth: 2,
      strokeOpacity: 0.28,
      z: 0.2,
    },
  });

  // Optional faint ruled ledger lines under each excerpt line for subtle archival document texture.
  if (ruled) {
    lines.forEach((_, idx) => {
      const ly = round(bodyTop + idx * lineH + lineH * 0.84);
      out.push({
        id: `${n.id}.ledger.${idx}`,
        kind: "path",
        parent: n.id,
        props: {
          points: [textX, ly, left + w - padRight, ly],
          trimEnd: 1,
          stroke: textInk,
          strokeWidth: 1,
          strokeOpacity: 0.08,
          z: 0.15,
        },
      });
    });
  }

  // Optional archival source header and hairline divider.
  if (hasHeader) {
    const headerY = round(top + padTop + 10);
    if (d.source) {
      out.push({
        id: editorialPart.clipping.source(n.id),
        kind: "text",
        parent: n.id,
        props: {
          x: textX,
          y: headerY,
          text: fitLine(String(d.source).toUpperCase(), d.date ? innerW * 0.55 : innerW, 21, monoFont, 700, 1.6, ctx),
          size: 21,
          weight: 700,
          font: monoFont,
          anchor: "start",
          color: mutedInk,
          tracking: 1.6,
          halo: 0,
          z: 2,
        },
      });
    }
    if (d.date) {
      out.push({
        id: editorialPart.clipping.meta(n.id),
        kind: "text",
        parent: n.id,
        props: {
          x: left + w - padRight,
          y: headerY,
          text: fitLine(String(d.date).toUpperCase(), innerW * 0.4, 20, monoFont, 400, 1.4, ctx),
          size: 20,
          weight: 400,
          font: monoFont,
          anchor: "end",
          color: mutedInk,
          tracking: 1.4,
          halo: 0,
          z: 2,
        },
      });
    }
    const ruleY = round(top + padTop + headerH - 14);
    out.push({
      id: editorialPart.clipping.rule(n.id),
      kind: "path",
      parent: n.id,
      props: {
        points: [textX, ruleY, left + w - padRight, ruleY],
        trimEnd: 1,
        stroke: textInk,
        strokeWidth: 1.2,
        strokeOpacity: 0.22,
        z: 0.5,
      },
    });
  }

  // Compute exact highlight mark geometry across wrapped lines.
  const spans = resolveHighlightSpans(allWords, d, inlineSpans);
  type MarkGeom = { id: string; x: number; y: number; w: number; h: number };
  const marks: MarkGeom[] = [];

  for (const span of spans) {
    lines.forEach((line, lineIdx) => {
      const hitIndices = line.words.map((wt, wi) => (wt.index >= span.from && wt.index <= span.to ? wi : -1)).filter((wi) => wi >= 0);
      if (!hitIndices.length) return;
      const firstWi = hitIndices[0]!;
      const lastWi = hitIndices.at(-1)!;
      const prefix = firstWi > 0 ? `${line.words.slice(0, firstWi).map((wt) => wt.text).join(" ")} ` : "";
      const targetStr = line.words.slice(firstWi, lastWi + 1).map((wt) => wt.text).join(" ");
      const startOffset = measureWidth(prefix, size, font, weight, tracking, ctx);
      const spanW = measureWidth(targetStr, size, font, weight, tracking, ctx);
      const padH = Math.round(size * 0.14);
      const markX = round(textX + Math.max(0, startOffset - padH));
      const markW = round(Math.min(innerW - Math.max(0, startOffset - padH) + padH, spanW + padH * 2));
      const markY = round(bodyTop + lineIdx * lineH + lineH * 0.48);
      const markH = round(size * 1.16);
      marks.push({ id: editorialPart.clipping.mark(n.id, marks.length), x: markX, y: markY, w: Math.max(12, markW), h: markH });
    });
  }

  const totalLen = marks.reduce((s, m) => s + m.w, 0);
  let consumed = 0;
  for (const m of marks) {
    const localP = totalLen > 0 ? clamp01((progress * totalLen - consumed) / m.w) : 0;
    consumed += m.w;
    const slant = 4;
    // Left-anchored parallelogram with subtle chisel-tip slant so scaleX sweeps cleanly left-to-right.
    const pts = [slant, -m.h / 2, m.w + slant, -m.h / 2, m.w, m.h / 2, 0, m.h / 2, slant, -m.h / 2].map(round);
    out.push({
      id: m.id,
      kind: "path",
      parent: n.id,
      props: {
        x: m.x,
        y: m.y,
        points: pts,
        closed: 1,
        trimEnd: 1,
        fill: marker.color,
        fillOpacity: highlightOpacity,
        stroke: "none",
        scaleX: localP,
        opacity: localP > 0.001 ? 1 : 0,
        z: 1,
      },
    });
  }

  // Excerpt text lines on top of highlighter sweep (`halo: 0` keeps ink razor-sharp over translucent wash).
  lines.forEach((line, idx) => {
    out.push({
      id: editorialPart.clipping.line(n.id, idx),
      kind: "text",
      parent: n.id,
      props: {
        x: textX,
        y: round(bodyTop + idx * lineH + lineH * 0.48),
        text: line.text,
        size,
        weight,
        font,
        anchor: "start",
        color: textInk,
        halo: 0,
        z: 2,
      },
    });
  });

  if (hasCite) {
    out.push({
      id: editorialPart.clipping.cite(n.id),
      kind: "text",
      parent: n.id,
      props: {
        x: left + w - padRight,
        y: round(top + h - padBottom + 4),
        text: fitLine(String(d.cite), innerW, 21, monoFont, 400, 0, ctx),
        size: 21,
        weight: 400,
        font: monoFont,
        anchor: "end",
        color: mutedInk,
        halo: 0,
        z: 2,
      },
    });
  }

  registryOf(ctx).clippings.set(n.id, { marks: marks.map((m) => ({ id: m.id, len: m.w })), totalLen });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kind 2: `liftout` — Archival photograph / detail magnification callout

function buildLiftout(n: NodeSpec, ctx: CompileContext): NodeSpec[] {
  const d = (n.data ?? {}) as LiftoutData;
  const dark = isDarkTheme(ctx.theme);
  const canvasPaper = resolveColor(ctx.theme, "paper", "#ffffff");
  const canvasInk = resolveColor(ctx.theme, "ink", "#1a1815");

  const matColor = d.matColor
    ? resolveColor(ctx.theme, d.matColor, "#f5f0e4")
    : dark
      ? blend("#f3eee2", canvasInk, 0.08)
      : blend(canvasPaper, "#ffffff", 0.65);
  const matInk = d.ink
    ? resolveColor(ctx.theme, d.ink, "#1a1815")
    : contrast(canvasInk, matColor) >= 6
      ? canvasInk
      : "#1a1815";
  const mutedInk = blend(matInk, matColor, 0.46);
  const accent = readableAccent(ctx.theme, matColor, d.accent);
  const hairline = blend(matInk, matColor, 0.72);
  const monoFont = ctx.theme.fonts.mono ?? '"PT Mono", Menlo, monospace';

  const w = clamp(asNumber(d.w, 780), 360, Math.max(920, ctx.width - 100));
  const h = clamp(asNumber(d.h, 540), 260, Math.max(920, ctx.height - 520));
  const hasFooter = Boolean(d.caption || d.meta);
  const padSide = 22;
  const padTop = 22;
  const padBottom = hasFooter ? 78 : 24;
  const apW = w - padSide * 2;
  const apH = h - padTop - padBottom;
  const apCenterY = round(-h / 2 + padTop + apH / 2);

  // Restrained archival tilt: default -1.2 deg (1-2 deg range), explicit 0 keeps level.
  const tilt = clamp(asNumber(d.tilt, -1.2), -3, 3);
  const dim = clamp(asNumber(d.dim, 0.48), 0, 0.85);
  const shadowStrength = clamp(asNumber(d.shadow, 1), 0, 1.5);
  const reticle = asBool(d.reticle, Boolean(d.crop || d.badge));

  const out: NodeSpec[] = [{ id: n.id, kind: "group", parent: n.parent, props: { ...(n.props ?? {}) } }];

  // Backdrop dimming veil uses SVG `d` without `points` so layout bounds measure only the lifted card itself.
  const spanX = Math.max(ctx.width * 2, 2400);
  const spanY = Math.max(ctx.height * 2, 4200);
  out.push({
    id: editorialPart.liftout.backdrop(n.id),
    kind: "path",
    parent: n.id,
    props: {
      d: `M${-spanX} ${-spanY} H${spanX} V${spanY} H${-spanX} Z`,
      fill: "#07080a",
      fillOpacity: dim,
      stroke: "none",
      opacity: dim > 0 ? 1 : 0,
      z: -2,
    },
  });

  // Lifted card container: carries tilt, lift animation, and optional camera parallaxConstraint.
  const cardId = editorialPart.liftout.card(n.id);
  out.push({
    id: cardId,
    kind: "group",
    parent: n.id,
    props: { rotate: tilt, z: 0 },
  });

  // Outer museum mat with realistic elevation shadow and crisp border.
  out.push({
    id: editorialPart.liftout.mat(n.id),
    kind: "path",
    parent: cardId,
    props: {
      points: roundedRectPoints(-w / 2, -h / 2, w, h, 3),
      closed: 1,
      trimEnd: 1,
      fill: matColor,
      stroke: hairline,
      strokeWidth: 1.5,
      shadowX: 0,
      shadowY: round(22 * shadowStrength),
      shadowBlur: round(46 * shadowStrength),
      shadowColor: "#000000",
      shadowOpacity: round((dark ? 0.62 : 0.28) * Math.min(1, shadowStrength)),
      z: 0,
    },
  });

  const apLeft = -apW / 2;
  const apTop = apCenterY - apH / 2;

  if (typeof d.src === "string" && d.src.trim()) {
    // Clipped archival photograph / cropped magnification window.
    const crop = Array.isArray(d.crop) && d.crop.length === 4 ? d.crop.map((v) => asNumber(v, 0)) : undefined;
    out.push({
      id: editorialPart.liftout.image(n.id),
      kind: "image",
      parent: cardId,
      props: {
        x: 0,
        y: apCenterY,
        w: apW,
        h: apH,
        src: d.src.trim(),
        fit: d.fit ?? "cover",
        ...(crop ? { crop } : {}),
        ...(finite(d.srcW) ? { srcW: d.srcW } : {}),
        ...(finite(d.srcH) ? { srcH: d.srcH } : {}),
        clip: [-apW / 2, -apH / 2, apW / 2, -apH / 2, apW / 2, apH / 2, -apW / 2, apH / 2, -apW / 2, -apH / 2],
        z: 1,
      },
    });
  } else {
    // Archival documentary specimen / detail plate when magnifying structured detail without an external photo.
    const plateBg = blend(matColor, matInk, 0.06);
    out.push({
      id: editorialPart.liftout.plate(n.id),
      kind: "path",
      parent: cardId,
      props: {
        points: roundedRectPoints(apLeft, apTop, apW, apH, 2),
        closed: 1,
        trimEnd: 1,
        fill: plateBg,
        stroke: "none",
        z: 0.8,
      },
    });

    const heading = typeof d.title === "string" ? d.title.trim() : "";
    const detail = typeof d.detail === "string" ? d.detail.trim() : typeof d.text === "string" ? d.text.trim() : "";
    const padIn = 38;
    const textW = apW - padIn * 2;
    let curY = apTop + 48;

    if (heading) {
      out.push({
        id: `${n.id}.title`,
        kind: "text",
        parent: cardId,
        props: {
          x: apLeft + padIn,
          y: curY,
          text: heading,
          size: 36,
          weight: 700,
          font: ctx.theme.fonts.title,
          anchor: "start",
          color: matInk,
          halo: 0,
          z: 2,
        },
      });
      curY += 36;
      out.push({
        id: `${n.id}.divider`,
        kind: "path",
        parent: cardId,
        props: {
          points: [apLeft + padIn, curY, apLeft + apW - padIn, curY],
          trimEnd: 1,
          stroke: accent,
          strokeWidth: 2,
          strokeOpacity: 0.7,
          z: 1.5,
        },
      });
      curY += 36;
    }

    if (detail) {
      const bodySize = 31;
      const bodyLH = Math.round(bodySize * 1.48);
      const words = detail.split(/\s+/).filter(Boolean);
      const wrapped: string[] = [];
      let cur = "";
      for (const word of words) {
        const next = cur ? `${cur} ${word}` : word;
        if (cur && measureWidth(next, bodySize, ctx.theme.fonts.body, 400, 0, ctx) > textW) {
          wrapped.push(cur);
          cur = word;
        } else cur = next;
      }
      if (cur) wrapped.push(cur);
      const maxLines = Math.max(1, Math.floor((apTop + apH - 28 - curY) / bodyLH));
      wrapped.slice(0, maxLines).forEach((line, i) => {
        out.push({
          id: `${n.id}.detail.${i}`,
          kind: "text",
          parent: cardId,
          props: {
            x: apLeft + padIn,
            y: round(curY + i * bodyLH),
            text: line,
            size: bodySize,
            weight: 400,
            font: ctx.theme.fonts.body,
            anchor: "start",
            color: matInk,
            halo: 0,
            z: 2,
          },
        });
      });
    }
  }

  // Crisp inner aperture hairline border.
  out.push({
    id: editorialPart.liftout.aperture(n.id),
    kind: "path",
    parent: cardId,
    props: {
      points: [apLeft, apTop, apLeft + apW, apTop, apLeft + apW, apTop + apH, apLeft, apTop + apH, apLeft, apTop].map(round),
      closed: 1,
      trimEnd: 1,
      fill: "none",
      stroke: hairline,
      strokeWidth: 1.5,
      z: 2.2,
    },
  });

  // Optional corner loupe registration ticks inside the aperture.
  if (reticle) {
    const t = 18;
    const inset = 12;
    const corners: number[][] = [
      [apLeft + inset, apTop + inset + t, apLeft + inset, apTop + inset, apLeft + inset + t, apTop + inset],
      [apLeft + apW - inset - t, apTop + inset, apLeft + apW - inset, apTop + inset, apLeft + apW - inset, apTop + inset + t],
      [apLeft + apW - inset, apTop + apH - inset - t, apLeft + apW - inset, apTop + apH - inset, apLeft + apW - inset - t, apTop + apH - inset],
      [apLeft + inset + t, apTop + apH - inset, apLeft + inset, apTop + apH - inset, apLeft + inset, apTop + apH - inset - t],
    ];
    corners.forEach((pts, i) => {
      out.push({
        id: `${n.id}.tick.${i}`,
        kind: "path",
        parent: cardId,
        props: {
          points: pts.map(round),
          trimEnd: 1,
          stroke: accent,
          strokeWidth: 2.5,
          strokeOpacity: 0.85,
          z: 2.4,
        },
      });
    });
  }

  // Optional magnification / exhibit badge tucked at top-right of the aperture.
  if (d.badge) {
    const label = String(d.badge).toUpperCase();
    const bSize = 20;
    const bW = Math.max(76, Math.round(measureWidth(label, bSize, monoFont, 700, 1.4, ctx) + 28));
    const bH = 34;
    const bx = round(apLeft + apW - bW - 14);
    const by = round(apTop + 14);
    const badgeFill = matInk;
    const badgeInk = contrast(matColor, badgeFill) >= 7 ? matColor : "#f7f4ec";
    out.push({
      id: editorialPart.liftout.badge(n.id),
      kind: "path",
      parent: cardId,
      props: {
        points: roundedRectPoints(bx, by, bW, bH, 2),
        closed: 1,
        trimEnd: 1,
        fill: badgeFill,
        fillOpacity: 0.9,
        stroke: "none",
        z: 2.8,
      },
    });
    out.push({
      id: editorialPart.liftout.badgeText(n.id),
      kind: "text",
      parent: cardId,
      props: {
        x: round(bx + bW / 2),
        y: round(by + bH / 2),
        text: label,
        size: bSize,
        weight: 700,
        font: monoFont,
        anchor: "middle",
        color: badgeInk,
        tracking: 1.4,
        halo: 0,
        z: 3,
      },
    });
  }

  // Museum mat apron caption + archive reference.
  if (hasFooter) {
    const footY = round(h / 2 - padBottom / 2 + 2);
    if (d.caption) {
      out.push({
        id: editorialPart.liftout.caption(n.id),
        kind: "text",
        parent: cardId,
        props: {
          x: apLeft + 4,
          y: footY,
          text: fitLine(String(d.caption), d.meta ? apW * 0.6 : apW - 8, 25, ctx.theme.fonts.body, 600, 0, ctx),
          size: 25,
          weight: 600,
          font: ctx.theme.fonts.body,
          anchor: "start",
          color: matInk,
          halo: 0,
          z: 2.5,
        },
      });
    }
    if (d.meta) {
      out.push({
        id: editorialPart.liftout.meta(n.id),
        kind: "text",
        parent: cardId,
        props: {
          x: apLeft + apW - 4,
          y: footY,
          text: fitLine(String(d.meta).toUpperCase(), d.caption ? apW * 0.34 : apW - 8, 20, monoFont, 400, 1.2, ctx),
          size: 20,
          weight: 400,
          font: monoFont,
          anchor: "end",
          color: mutedInk,
          tracking: 1.2,
          halo: 0,
          z: 2.5,
        },
      });
    }
  }

  registryOf(ctx).liftouts.set(n.id, { dim, tilt, shadow: shadowStrength });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kind 3: `lower-third` — Editorial attribution / interviewee / archive source card

function buildLowerThird(n: NodeSpec, ctx: CompileContext): NodeSpec[] {
  const d = (n.data ?? {}) as LowerThirdData;
  const primary = String(d.title ?? d.name ?? d.text ?? "").trim();
  if (!primary) throw new Error(`lower-third ${n.id} needs title, name, or text`);

  const secondary = String(d.subtitle ?? d.role ?? "").trim();
  const kickerParts = [d.kicker, d.source, d.date].map((v) => (typeof v === "string" ? v.trim() : "")).filter(Boolean);
  const kicker = kickerParts.join("  ·  ").toUpperCase();

  const dark = isDarkTheme(ctx.theme);
  const canvasInk = resolveColor(ctx.theme, "ink", "#1a1815");
  const canvasPaper = resolveColor(ctx.theme, "paper", "#ffffff");
  const cardColor = colorOf(ctx.theme, "card");

  // Restrained high-contrast broadcast card surface.
  const plateColor = d.plate
    ? resolveColor(ctx.theme, d.plate, "#0d0f13")
    : dark
      ? (cardColor && HEX6.test(cardColor) ? cardColor : blend(canvasPaper, "#000000", 0.35))
      : blend(canvasInk, "#0d0f13", 0.35);

  const primaryInk = d.ink
    ? resolveColor(ctx.theme, d.ink, "#f5f2ea")
    : contrast(inkOn(ctx.theme, plateColor), plateColor) >= 7
      ? resolveColor(ctx.theme, inkOn(ctx.theme, plateColor), "#f5f2ea")
      : contrast("#f5f2ea", plateColor) >= contrast("#141414", plateColor)
        ? "#f5f2ea"
        : "#141414";
  const mutedInk = blend(primaryInk, plateColor, 0.32);
  const accent = readableAccent(ctx.theme, plateColor, d.accent);
  const borderColor = blend(primaryInk, plateColor, 0.8);

  const titleFont = ctx.theme.fonts.title;
  const bodyFont = ctx.theme.fonts.body;
  const monoFont = ctx.theme.fonts.mono ?? '"PT Mono", Menlo, monospace';

  const sideMargin = Math.round(ctx.width * 0.065);
  const maxCardW = ctx.width - sideMargin * 2;
  const barW = 8;
  const padLeft = 28;
  const padRight = 34;

  const titleSize = 40;
  const subSize = 26;
  const kickerSize = 20;

  const kickerW = kicker ? measureWidth(kicker, kickerSize, monoFont, 700, 1.8, ctx) : 0;
  const titleW = measureWidth(primary, titleSize, titleFont, 700, 0, ctx);
  const subW = secondary ? measureWidth(secondary, subSize, bodyFont, 400, 0, ctx) : 0;
  const naturalInnerW = Math.max(kickerW, titleW, subW, 280);
  const cardW = clamp(asNumber(d.w, Math.ceil(barW + padLeft + naturalInnerW + padRight)), 360, maxCardW);
  const innerW = cardW - barW - padLeft - padRight;

  // Auto-shrink title/subtitle gracefully if user provided a very long line so nothing overflows the card.
  const fitTitleSize = titleW > innerW ? Math.max(28, Math.floor(titleSize * (innerW / titleW))) : titleSize;
  const fitSubSize = subW > innerW ? Math.max(21, Math.floor(subSize * (innerW / subW))) : subSize;
  const fitKickerSize = kickerW > innerW ? Math.max(17, Math.floor(kickerSize * (innerW / kickerW))) : kickerSize;

  const padTop = 22;
  const padBottom = 22;
  const kickerRowH = kicker ? 32 : 0;
  const ruleGap = kicker ? 14 : 0;
  const titleRowH = Math.round(fitTitleSize * 1.22);
  const subRowH = secondary ? Math.round(fitSubSize * 1.38) : 0;
  const cardH = padTop + kickerRowH + ruleGap + titleRowH + subRowH + padBottom;

  // Direct placement stays inside the shared content boundary. Layout owns placement in a composition.
  const safeLimit = captionSafeBottom(ctx.width, ctx.height);
  const maxBottom = safeLimit - ctx.height * 0.012;
  const defaultBottom = Math.min(maxBottom, safeLimit - 48);
  const topMargin = Math.round(ctx.height * 0.047);

  const requestedX = n.props?.x !== undefined ? asNumber(n.props.x, sideMargin) : d.x !== undefined ? asNumber(d.x, sideMargin) : d.align === "right" ? ctx.width - sideMargin - cardW : sideMargin;
  const requestedY = n.props?.y !== undefined ? asNumber(n.props.y, defaultBottom - cardH) : d.y !== undefined ? asNumber(d.y, defaultBottom - cardH) : defaultBottom - cardH;

  const clampedX = n.parent ? requestedX : round(clamp(requestedX, sideMargin, Math.max(sideMargin, ctx.width - sideMargin - cardW)));
  const clampedY = n.parent ? requestedY : round(clamp(requestedY, topMargin, Math.max(topMargin, maxBottom - cardH)));

  const plateOpacity = 0.94;
  const rootProps: Props = { ...(n.props ?? {}), x: clampedX, y: clampedY, w: cardW, h: cardH };
  const out: NodeSpec[] = [{ id: n.id, kind: "group", parent: n.parent, props: rootProps }];

  // High-contrast broadcast backing plate.
  out.push({
    id: editorialPart.lowerThird.plate(n.id),
    kind: "path",
    parent: n.id,
    props: {
      points: roundedRectPoints(0, 0, cardW, cardH, 3),
      closed: 1,
      trimEnd: 1,
      fill: plateColor,
      fillOpacity: plateOpacity,
      stroke: borderColor,
      strokeWidth: 1.2,
      shadowX: 0,
      shadowY: 10,
      shadowBlur: 26,
      shadowColor: "#000000",
      shadowOpacity: dark ? 0.5 : 0.24,
      z: 0,
    },
  });

  // Left vertical accent rule.
  out.push({
    id: editorialPart.lowerThird.bar(n.id),
    kind: "path",
    parent: n.id,
    props: {
      points: [0, 0, barW, 0, barW, cardH, 0, cardH, 0, 0].map(round),
      closed: 1,
      trimEnd: 1,
      fill: accent,
      stroke: "none",
      z: 1,
    },
  });

  const textX = barW + padLeft;
  let curY = padTop;

  if (kicker) {
    out.push({
      id: editorialPart.lowerThird.kicker(n.id),
      kind: "text",
      parent: n.id,
      props: {
        x: textX,
        y: round(curY + kickerRowH * 0.45),
        text: fitLine(kicker, innerW, fitKickerSize, monoFont, 700, 1.8, ctx),
        size: fitKickerSize,
        weight: 700,
        font: monoFont,
        anchor: "start",
        color: accent,
        tracking: 1.8,
        halo: 0,
        z: 2,
      },
    });
    curY += kickerRowH;
    const ruleY = round(curY + ruleGap * 0.3);
    out.push({
      id: editorialPart.lowerThird.rule(n.id),
      kind: "path",
      parent: n.id,
      props: {
        points: [textX, ruleY, cardW - padRight, ruleY].map(round),
        trimEnd: 1,
        stroke: primaryInk,
        strokeWidth: 1,
        strokeOpacity: 0.22,
        z: 1.5,
      },
    });
    curY += ruleGap;
  }

  out.push({
    id: editorialPart.lowerThird.title(n.id),
    kind: "text",
    parent: n.id,
    props: {
      x: textX,
      y: round(curY + titleRowH * 0.52),
      text: fitLine(primary, innerW, fitTitleSize, titleFont, 700, 0, ctx),
      size: fitTitleSize,
      weight: 700,
      font: titleFont,
      anchor: "start",
      color: primaryInk,
      halo: 0,
      z: 2,
    },
  });
  curY += titleRowH;

  if (secondary) {
    out.push({
      id: editorialPart.lowerThird.subtitle(n.id),
      kind: "text",
      parent: n.id,
      props: {
        x: textX,
        y: round(curY + subRowH * 0.54),
        text: fitLine(secondary, innerW, fitSubSize, bodyFont, 400, 0, ctx),
        size: fitSubSize,
        weight: 400,
        font: bodyFont,
        anchor: "start",
        color: mutedInk,
        halo: 0,
        z: 2,
      },
    });
  }

  registryOf(ctx).lowerThirds.set(n.id, { cardW, cardH, plateOpacity });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kind 4: `route-pin` — Investigative route trace + anchored pin markers + organic hand-drawn brackets

function parseWaypoints(d: RoutePinData): RouteWaypoint[] {
  const raw = d.waypoints ?? d.points ?? d.stops;
  if (!Array.isArray(raw) || raw.length === 0) throw new Error(`route-pin needs waypoints (array of {x,y,label?} or [x,y])`);
  return raw.map((item, idx) => {
    if (Array.isArray(item) && item.length >= 2) {
      const [x, y] = [asNumber(item[0], NaN), asNumber(item[1], NaN)];
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`route-pin waypoint ${idx} needs finite x and y`);
      return { x, y };
    }
    if (item && typeof item === "object") {
      const w = item as RouteWaypoint;
      const [x, y] = [asNumber(w.x, NaN), asNumber(w.y, NaN)];
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`route-pin waypoint ${idx} needs finite x and y`);
      return { id: w.id, x, y, label: w.label, note: w.note, kind: w.kind };
    }
    throw new Error(`route-pin waypoint ${idx} is invalid`);
  });
}

function organicBracketPoints(side: "left" | "right" | "top" | "bottom", x: number, y: number, w: number, h: number, seed: number): number[] {
  const rand = seeded(seed);
  const jitter = () => (rand() - 0.5) * 3.2;
  const hook = Math.min(26, Math.max(14, (side === "left" || side === "right" ? w : h) * 0.16));
  const segs = 6;
  const pts: number[] = [];

  if (side === "left") {
    pts.push(x + hook + jitter(), y + jitter());
    pts.push(x + hook * 0.25 + jitter(), y + 2 + jitter());
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const bow = Math.sin(t * Math.PI) * -3.5;
      pts.push(x + bow + jitter(), y + t * h + jitter());
    }
    pts.push(x + hook * 0.25 + jitter(), y + h - 2 + jitter());
    pts.push(x + hook + jitter(), y + h + jitter());
  } else if (side === "right") {
    pts.push(x + w - hook + jitter(), y + jitter());
    pts.push(x + w - hook * 0.25 + jitter(), y + 2 + jitter());
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const bow = Math.sin(t * Math.PI) * 3.5;
      pts.push(x + w + bow + jitter(), y + t * h + jitter());
    }
    pts.push(x + w - hook * 0.25 + jitter(), y + h - 2 + jitter());
    pts.push(x + w - hook + jitter(), y + h + jitter());
  } else if (side === "top") {
    pts.push(x + jitter(), y + hook + jitter());
    pts.push(x + 2 + jitter(), y + hook * 0.25 + jitter());
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const bow = Math.sin(t * Math.PI) * -3.5;
      pts.push(x + t * w + jitter(), y + bow + jitter());
    }
    pts.push(x + w - 2 + jitter(), y + hook * 0.25 + jitter());
    pts.push(x + w + jitter(), y + hook + jitter());
  } else {
    pts.push(x + jitter(), y + h - hook + jitter());
    pts.push(x + 2 + jitter(), y + h - hook * 0.25 + jitter());
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const bow = Math.sin(t * Math.PI) * 3.5;
      pts.push(x + t * w + jitter(), y + h + bow + jitter());
    }
    pts.push(x + w - 2 + jitter(), y + h - hook * 0.25 + jitter());
    pts.push(x + w + jitter(), y + h - hook + jitter());
  }
  return pts.map(round);
}

function buildRoutePin(n: NodeSpec, ctx: CompileContext): NodeSpec[] {
  const d = (n.data ?? {}) as RoutePinData;
  const waypoints = parseWaypoints(d);
  const dark = isDarkTheme(ctx.theme);
  const canvasPaper = resolveColor(ctx.theme, "paper", "#ffffff");
  const canvasInk = resolveColor(ctx.theme, "ink", "#1a1815");

  const routeColor = readableAccent(ctx.theme, canvasPaper, d.color);
  const pinColor = d.pinColor ? resolveColor(ctx.theme, d.pinColor, routeColor) : routeColor;
  const bracketColor = d.bracketColor ? resolveColor(ctx.theme, d.bracketColor, routeColor) : routeColor;
  const pinCenterInk = contrast("#ffffff", pinColor) >= contrast("#141414", pinColor) ? "#ffffff" : "#141414";
  const labelBg = dark ? blend(canvasPaper, "#050608", 0.55) : blend(canvasPaper, "#ffffff", 0.72);
  const labelInk = contrast(canvasInk, labelBg) >= 6 ? canvasInk : contrast("#f5f2ea", labelBg) >= 6 ? "#f5f2ea" : "#181715";
  const labelBorder = blend(labelInk, labelBg, 0.72);
  const monoFont = ctx.theme.fonts.mono ?? '"PT Mono", Menlo, monospace';

  const progress = clamp01(asNumber(d.p, 1));
  const dashed = asBool(d.dashed, true);
  const dash = Array.isArray(d.dash) && d.dash.length >= 2 ? d.dash.map((v) => Math.max(2, asNumber(v, 10))) : [14, 10];
  const smooth = asBool(d.smooth, false);
  const showTrack = asBool(d.showTrack, false);
  const strokeWidth = clamp(asNumber(d.strokeWidth, 5), 2, 16);

  const routePoints: number[] = [waypoints[0]!.x, waypoints[0]!.y];
  const cumLen: number[] = [0];
  let totalDist = 0;
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[Math.max(0, i - 2)]!;
    const b = waypoints[i - 1]!;
    const c = waypoints[i]!;
    const d = waypoints[Math.min(waypoints.length - 1, i + 1)]!;
    const steps = smooth ? 32 : 1;
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      const coord = (k: "x" | "y") => smooth
        ? 0.5 * (2 * b[k] + (-a[k] + c[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * t * t * t)
        : c[k];
      const x = round(coord("x")), y = round(coord("y"));
      totalDist += Math.hypot(x - routePoints.at(-2)!, y - routePoints.at(-1)!);
      routePoints.push(x, y);
    }
    cumLen.push(totalDist);
  }
  const arrive = cumLen.map((length) => totalDist > 1e-6 ? length / totalDist : 0);
  const out: NodeSpec[] = [{ id: n.id, kind: "group", parent: n.parent, props: { ...(n.props ?? {}) } }];
  const flatPts = routePoints;

  if (waypoints.length >= 2) {
    if (showTrack) {
      out.push({
        id: editorialPart.routePin.track(n.id),
        kind: "path",
        parent: n.id,
        props: {
          points: flatPts,
          smooth: 0,
          dash: [4, 10],
          trimEnd: 1,
          fill: "none",
          stroke: canvasInk,
          strokeWidth: Math.max(2, strokeWidth * 0.6),
          strokeOpacity: 0.2,
          z: 0,
        },
      });
    }
    out.push({
      id: editorialPart.routePin.route(n.id),
      kind: "path",
      parent: n.id,
      props: {
        points: flatPts,
        smooth: 0,
        ...(dashed ? { dash } : {}),
        trimEnd: progress,
        fill: "none",
        stroke: routeColor,
        strokeWidth,
        lineCap: "round",
        lineJoin: "round",
        z: 1,
      },
    });
  }

  // Anchored pin markers + smart-offset callout tags.
  const pinMeta: RoutePinMeta["pins"] = [];
  const pinBounds: { left: number; top: number; right: number; bottom: number }[] = [];
  waypoints.forEach((wp, i) => {
    const arr = arrive[i]!;
    const settleSpan = 0.08;
    const localT = progress >= 1 ? 1 : progress >= arr ? clamp01((progress - arr) / settleSpan) : 0;
    const visible = progress >= arr && progress > 0;
    const scale = visible ? (localT >= 1 ? 1 : 0.72 + 0.28 * springSettle(localT, { bounce: 0.14 })) : 0.01;
    const opacity = visible ? clamp01(localT * 2.2) : 0;

    const pinId = editorialPart.routePin.pin(n.id, i);
    out.push({
      id: pinId,
      kind: "group",
      parent: n.id,
      props: { x: round(wp.x), y: round(wp.y), scaleX: round(scale), scaleY: round(scale), opacity: round(opacity), z: 2 },
    });

    // Anchor target ring at exact coordinate (0, 0).
    out.push({
      id: editorialPart.routePin.pinRing(n.id, i),
      kind: "path",
      parent: pinId,
      props: {
        points: circlePoints(0, 0, 12, 24),
        closed: 1,
        trimEnd: 1,
        fill: pinColor,
        fillOpacity: 0.2,
        stroke: pinColor,
        strokeWidth: 2,
        z: 0,
      },
    });

    const kind = wp.kind ?? "pin";
    if (kind === "dot" || kind === "ring") {
      out.push({
        id: editorialPart.routePin.pinHead(n.id, i),
        kind: "path",
        parent: pinId,
        props: {
          points: circlePoints(0, 0, kind === "ring" ? 10 : 8, 24),
          closed: 1,
          trimEnd: 1,
          fill: kind === "ring" ? labelBg : pinColor,
          stroke: pinColor,
          strokeWidth: 3.5,
          z: 1,
        },
      });
    } else {
      const r = 14;
      const pinH = 38;
      out.push({
        id: editorialPart.routePin.pinHead(n.id, i),
        kind: "path",
        parent: pinId,
        props: {
          points: pinTeardropPoints(r, pinH),
          closed: 1,
          trimEnd: 1,
          fill: pinColor,
          stroke: pinCenterInk,
          strokeWidth: 1.8,
          shadowX: 0,
          shadowY: 4,
          shadowBlur: 8,
          shadowColor: "#000000",
          shadowOpacity: 0.35,
          z: 1,
        },
      });
      out.push({
        id: editorialPart.routePin.pinDot(n.id, i),
        kind: "path",
        parent: pinId,
        props: {
          points: circlePoints(0, -(pinH - r), 5, 16),
          closed: 1,
          trimEnd: 1,
          fill: pinCenterInk,
          stroke: "none",
          z: 2,
        },
      });
    }

    const extent = { left: wp.x - 18, top: wp.y - 40, right: wp.x + 18, bottom: wp.y + 14 };
    let labelId: string | undefined;
    if (wp.label) {
      labelId = editorialPart.routePin.label(n.id, i);
      const labelText = wp.note ? `${wp.label} · ${wp.note}` : wp.label;
      const lSize = 23;
      const textW = measureWidth(labelText, lSize, monoFont, 700, 0.8, ctx);
      const tagW = Math.max(88, Math.round(textW + 26));
      const tagH = 38;

      // Offset label cleanly above or beside the pin to avoid overlapping the incoming/outgoing route line.
      const prev = waypoints[i - 1];
      const next = waypoints[i + 1];
      const avgY = ((prev?.y ?? wp.y) + (next?.y ?? wp.y)) / 2;
      const placeBelow = avgY < wp.y - 10;
      const ly = placeBelow ? wp.y + 34 : wp.y - 58;
      const lx = wp.x;
      extent.left = Math.min(extent.left, lx - tagW / 2);
      extent.right = Math.max(extent.right, lx + tagW / 2);
      extent.top = Math.min(extent.top, ly - tagH / 2);
      extent.bottom = Math.max(extent.bottom, ly + tagH / 2);

      out.push({
        id: labelId,
        kind: "group",
        parent: n.id,
        props: { x: round(lx), y: round(ly), opacity: round(opacity), z: 3 },
      });
      out.push({
        id: editorialPart.routePin.labelBg(n.id, i),
        kind: "path",
        parent: labelId,
        props: {
          points: roundedRectPoints(-tagW / 2, -tagH / 2, tagW, tagH, 3),
          closed: 1,
          trimEnd: 1,
          fill: labelBg,
          fillOpacity: 0.92,
          stroke: labelBorder,
          strokeWidth: 1.2,
          shadowX: 0,
          shadowY: 4,
          shadowBlur: 10,
          shadowColor: "#000000",
          shadowOpacity: dark ? 0.42 : 0.16,
          z: 0,
        },
      });
      out.push({
        id: editorialPart.routePin.labelText(n.id, i),
        kind: "text",
        parent: labelId,
        props: {
          x: 0,
          y: 0,
          text: labelText,
          size: lSize,
          weight: 700,
          font: monoFont,
          anchor: "middle",
          color: labelInk,
          tracking: 0.8,
          halo: 0,
          z: 1,
        },
      });
    }
    pinBounds.push(extent);
    pinMeta.push({ id: pinId, labelId, arrive: arr });
  });

  // Optional organic hand-drawn brackets framing highlighted regions or waypoint spans.
  const rawBrackets: RouteBracket[] = [...(Array.isArray(d.brackets) ? d.brackets : []), ...(d.bracket ? [d.bracket] : [])];
  const bracketMeta: RoutePinMeta["brackets"] = [];

  const findWpIndex = (ref: number | string | undefined, fallback: number): number => {
    if (typeof ref === "number" && Number.isFinite(ref)) return clamp(Math.floor(ref), 0, waypoints.length - 1);
    if (typeof ref === "string") {
      const idx = waypoints.findIndex((w) => w.id === ref || w.label === ref);
      if (idx >= 0) return idx;
    }
    return fallback;
  };

  rawBrackets.forEach((br, idx) => {
    const pad = asNumber(br.pad, 36);
    let bx: number;
    let by: number;
    let bw: number;
    let bh: number;
    let brArrive = 1;

    if (finite(br.x) && finite(br.y) && finite(br.w) && finite(br.h)) {
      bx = br.x;
      by = br.y;
      bw = br.w;
      bh = br.h;
      brArrive = 0.85;
    } else {
      const a = findWpIndex(br.from, 0);
      const b = findWpIndex(br.to, waypoints.length - 1);
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const slice = pinBounds.slice(lo, hi + 1);
      bx = Math.min(...slice.map((b) => b.left)) - pad;
      by = Math.min(...slice.map((b) => b.top)) - pad;
      bw = Math.max(80, Math.max(...slice.map((b) => b.right)) + pad - bx);
      bh = Math.max(80, Math.max(...slice.map((b) => b.bottom)) + pad - by);
      brArrive = arrive[hi] ?? 1;
    }

    const side = br.side ?? "both";
    const brDraw = progress >= brArrive ? 1 : progress >= brArrive - 0.12 ? clamp01((progress - (brArrive - 0.12)) / 0.12) : 0;
    const sides: ("left" | "right" | "top" | "bottom")[] = side === "both" ? ["left", "right"] : [side];
    const seedBase = [...n.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 17 + idx * 101);

    const groupId = editorialPart.routePin.bracket(n.id, idx);
    out.push({ id: groupId, kind: "group", parent: n.id, props: { z: 2.5 } });

    sides.forEach((s, si) => {
      out.push({
        id: `${groupId}.${s}`,
        kind: "path",
        parent: groupId,
        props: {
          points: organicBracketPoints(s, bx, by, bw, bh, seedBase + si * 37),
          smooth: 1,
          trimEnd: round(brDraw),
          fill: "none",
          stroke: bracketColor,
          strokeWidth: 3.5,
          strokeOpacity: 0.9,
          lineCap: "round",
          lineJoin: "round",
          z: 0,
        },
      });
    });

    let labelId: string | undefined;
    if (br.label) {
      labelId = editorialPart.routePin.bracketLabel(n.id, idx);
      out.push({
        id: labelId,
        kind: "text",
        parent: groupId,
        props: {
          x: round(bx + bw / 2),
          y: round(by - 20),
          text: String(br.label).toUpperCase(),
          size: 21,
          weight: 700,
          font: monoFont,
          anchor: "middle",
          color: bracketColor,
          tracking: 1.4,
          opacity: brDraw > 0.2 ? 1 : 0,
          halo: 0,
          z: 1,
        },
      });
    }
    bracketMeta.push({ id: groupId, labelId, arrive: brArrive });
  });

  registryOf(ctx).routes.set(n.id, { pins: pinMeta, brackets: bracketMeta });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Behaviors: progressive highlight sweep, liftout elevation + parallax, lower-third reveal, and route trace

function resolveFrameArg(v: Value | undefined, fallback: number, ctx: CompileContext): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^@\d+$/.test(v.trim())) {
    const idx = Number(v.trim().slice(1));
    const w = ctx.words?.[idx];
    if (w) return Math.round(w.start * ctx.fps);
  }
  return fallback;
}

function dedupeKeys(keys: { at: number; value: Value; ease?: Ease }[]): { at: number; value: Value; ease?: Ease }[] {
  const out: { at: number; value: Value; ease?: Ease }[] = [];
  for (const k of keys) {
    const last = out.at(-1);
    if (last && last.at === k.at) out[out.length - 1] = k;
    else out.push(k);
  }
  return out;
}

const highlightBehavior: Behavior = ({ target, start, args, ctx, tools }) => {
  const meta = registryOf(ctx).clippings.get(target);
  const marks = meta?.marks ?? tools.children(target).filter((id) => /\.mark\.\d+$/.test(id)).map((id) => ({ id, len: 1 }));
  if (!marks.length) return [];

  const totalLen = marks.reduce((s, m) => s + m.len, 0) || marks.length;
  const until = args.until !== undefined ? resolveFrameArg(args.until, start + 30, ctx) : undefined;
  const frames = Math.max(4, Math.round(until !== undefined ? Math.max(4, until - start) : num(args.frames, Math.max(24, ctx.theme.moveFrames * 2))));
  const ease = (typeof args.ease === "string" ? args.ease : "out") as Ease;
  const fromP = clamp01(num(args.from, 0));
  const toP = clamp01(num(args.to, 1));
  const holdAt = fromP === 0 ? 0 : Math.max(0, start);

  // Optional per-mark word timestamps: `at="@2,@5"` sweeps each mark starting at its spoken word.
  const atList =
    typeof args.at === "string"
      ? args.at.split(",").map((s) => resolveFrameArg(s.trim(), start, ctx))
      : undefined;

  const tracks: Track[] = [];
  let cursor = 0;
  marks.forEach((m, idx) => {
    const fracStart = cursor / totalLen;
    const fracEnd = (cursor + m.len) / totalLen;
    cursor += m.len;

    let segStart: number;
    let segDur: number;
    if (atList && atList[idx] !== undefined) {
      segStart = atList[idx]!;
      const nextStart = atList[idx + 1];
      segDur = nextStart !== undefined ? Math.max(6, Math.min(24, nextStart - segStart)) : Math.max(10, Math.round(frames / marks.length));
    } else {
      const span = Math.max(1e-6, toP - fromP);
      const t0 = clamp01((fracStart - fromP) / span);
      const t1 = clamp01((fracEnd - fromP) / span);
      segStart = start + Math.round(t0 * frames);
      segDur = Math.max(4, Math.round((t1 - t0) * frames));
    }

    const startScale = fracEnd <= fromP ? 1 : fracStart >= fromP ? 0 : clamp01((fromP - fracStart) / Math.max(1e-6, fracEnd - fracStart));
    const endScale = fracEnd <= toP ? 1 : fracStart >= toP ? 0 : clamp01((toP - fracStart) / Math.max(1e-6, fracEnd - fracStart));
    tracks.push(
      { target: m.id, prop: "opacity", keys: dedupeKeys([{ at: holdAt, value: startScale > 0 ? 1 : 0 }, { at: segStart, value: endScale > 0 ? 1 : 0, ease: "step" }]) },
      { target: m.id, prop: "scaleX", keys: dedupeKeys([{ at: holdAt, value: startScale }, { at: segStart, value: startScale }, { at: segStart + segDur, value: endScale, ease }]) },
    );
  });
  return tracks;
};

const liftBehavior: Behavior = ({ target, start, args, ctx, tools }) => {
  const meta = registryOf(ctx).liftouts.get(target);
  const backdropId = editorialPart.liftout.backdrop(target);
  const cardId = editorialPart.liftout.card(target);
  const matId = editorialPart.liftout.mat(target);
  if (!tools.has(cardId)) return [];

  const frames = Math.max(6, Math.round(num(args.frames, Math.max(20, ctx.theme.moveFrames * 1.6))));
  const dim = clamp(num(args.dim, meta?.dim ?? 0.5), 0, 0.85);
  const rise = num(args.rise, 34);
  const tilt = num(args.tilt, meta?.tilt ?? -1.2);
  const depth = num(args.depth, -0.15);

  const curve = (t: number) => anticipateMove(t, { back: 0.06, lead: 0.16, bounce: 0.12 });
  const tracks: Track[] = [
    { target: cardId, prop: "y", keys: dedupeKeys([{ at: 0, value: rise }, ...sampleOver(start, frames, (t) => toward(rise, 0, curve(t), t))]) },
    { target: cardId, prop: "scaleX", keys: dedupeKeys([{ at: 0, value: 0.92 }, ...sampleOver(start, frames, (t) => toward(0.92, 1, curve(t), t))]) },
    { target: cardId, prop: "scaleY", keys: dedupeKeys([{ at: 0, value: 0.92 }, ...sampleOver(start, frames, (t) => toward(0.92, 1, curve(t), t))]) },
    { target: cardId, prop: "rotate", keys: dedupeKeys([{ at: 0, value: 0 }, ...sampleOver(start, frames, (t) => toward(0, tilt, curve(t), t))]) },
    { target: cardId, prop: "opacity", keys: dedupeKeys([{ at: 0, value: 0 }, { at: start, value: 0 }, { at: start + Math.max(4, Math.round(frames * 0.4)), value: 1, ease: "smooth" }]) },
  ];

  if (tools.has(backdropId)) {
    tracks.push({ target: backdropId, prop: "opacity", keys: dedupeKeys([{ at: 0, value: 0 }, { at: start, value: 0 }, { at: start + Math.round(frames * 0.6), value: dim > 0 ? 1 : 0, ease: "smooth" }]) });
    tracks.push({ target: backdropId, prop: "fillOpacity", keys: dedupeKeys([{ at: 0, value: 0 }, { at: start, value: 0 }, { at: start + Math.round(frames * 0.6), value: dim, ease: "smooth" }]) });
  }
  if (tools.has(matId)) {
    const sh = meta?.shadow ?? 1;
    tracks.push(
      { target: matId, prop: "shadowY", keys: dedupeKeys([{ at: 0, value: 6 }, { at: start, value: 6 }, { at: start + frames, value: round(24 * sh), ease: "out" }]) },
      { target: matId, prop: "shadowBlur", keys: dedupeKeys([{ at: 0, value: 12 }, { at: start, value: 12 }, { at: start + frames, value: round(48 * sh), ease: "out" }]) },
    );
  }
  // When the scene has a camera, attach real parallax depth separation in front of the background plane.
  if (tools.has("camera") && depth !== 0 && depth >= -0.9 && depth <= 3) {
    const side = Math.max(ctx.width, ctx.height);
    tools.constrain({ ...parallaxConstraint(cardId, depth * side, ctx, 3 * side), start });
  }
  return tracks;
};

const revealLowerThirdBehavior: Behavior = ({ target, start, args, ctx, tools }) => {
  const plateId = editorialPart.lowerThird.plate(target);
  const barId = editorialPart.lowerThird.bar(target);
  if (!tools.has(plateId) || !tools.has(barId)) return [];

  const frames = Math.max(8, Math.round(num(args.frames, Math.max(18, ctx.theme.moveFrames))));
  const barDur = Math.max(4, Math.round(frames * 0.45));
  const plateStart = start + Math.round(frames * 0.15);
  const textStart = start + Math.round(frames * 0.38);
  const textDur = Math.max(5, frames - (textStart - start));

  const tracks: Track[] = [
    { target: barId, prop: "scaleY", keys: dedupeKeys([{ at: 0, value: 0 }, { at: start, value: 0 }, { at: start + barDur, value: 1, ease: "out" }]) },
    { target: barId, prop: "opacity", keys: dedupeKeys([{ at: 0, value: 0 }, { at: start, value: 0 }, { at: start + 2, value: 1, ease: "linear" }]) },
    { target: plateId, prop: "scaleX", keys: dedupeKeys([{ at: 0, value: 0 }, { at: plateStart, value: 0 }, { at: start + frames, value: 1, ease: "out" }]) },
    { target: plateId, prop: "opacity", keys: dedupeKeys([{ at: 0, value: 0 }, { at: plateStart, value: 0 }, { at: plateStart + 4, value: 1, ease: "smooth" }]) },
  ];

  const textIds = [
    editorialPart.lowerThird.kicker(target),
    editorialPart.lowerThird.rule(target),
    editorialPart.lowerThird.title(target),
    editorialPart.lowerThird.subtitle(target),
  ].filter((id) => tools.has(id));

  textIds.forEach((id, i) => {
    const t0 = textStart + i * 2;
    tracks.push(
      { target: id, prop: "opacity", keys: dedupeKeys([{ at: 0, value: 0 }, { at: t0, value: 0 }, { at: t0 + textDur, value: 1, ease: "out" }]) },
      { target: id, prop: "x", blend: "add", keys: dedupeKeys([{ at: 0, value: -14 }, { at: t0, value: -14 }, { at: t0 + textDur, value: 0, ease: "out" }]) },
    );
  });
  return tracks;
};

const traceBehavior: Behavior = ({ target, start, args, ctx, tools }) => {
  const routeId = editorialPart.routePin.route(target);
  const meta = registryOf(ctx).routes.get(target);
  const until = args.until !== undefined ? resolveFrameArg(args.until, start + 45, ctx) : undefined;
  const frames = Math.max(8, Math.round(until !== undefined ? Math.max(8, until - start) : num(args.frames, Math.max(40, ctx.theme.moveFrames * 3))));
  const fromP = clamp01(num(args.from, 0));
  const toP = clamp01(num(args.to, 1));
  const ease = (["linear", "smooth", "in", "out"].includes(String(args.ease)) ? args.ease : "smooth") as Ease;
  const timeAt = (fraction: number) => {
    let lo = 0, hi = 1;
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2;
      if (EASES[ease](mid) < clamp01(fraction)) lo = mid;
      else hi = mid;
    }
    return start + Math.ceil(hi * frames - 1e-6);
  };
  const holdAt = fromP === 0 ? 0 : start;

  const tracks: Track[] = [];
  if (tools.has(routeId)) {
    tracks.push({ target: routeId, prop: "trimEnd", keys: dedupeKeys([{ at: holdAt, value: fromP }, { at: start, value: fromP }, { at: start + frames, value: toP, ease }]) });
  }

  const stampDur = 12;
  const span = Math.max(1e-6, toP - fromP);
  for (const pin of meta?.pins ?? []) {
    if (!tools.has(pin.id)) continue;
    if (pin.arrive < fromP - 1e-6 || pin.arrive > toP + 1e-6) continue;
    const hit = timeAt((pin.arrive - fromP) / span);
    tracks.push(
      { target: pin.id, prop: "opacity", keys: dedupeKeys([{ at: holdAt, value: 0 }, { at: hit, value: 0 }, { at: hit + 4, value: 1, ease: "out" }]) },
      { target: pin.id, prop: "scaleX", keys: dedupeKeys([{ at: holdAt, value: 0.01 }, ...sampleOver(hit, stampDur, (t) => 0.35 + 0.65 * springSettle(t, { bounce: 0.2 }))]) },
      { target: pin.id, prop: "scaleY", keys: dedupeKeys([{ at: holdAt, value: 0.01 }, ...sampleOver(hit, stampDur, (t) => 0.35 + 0.65 * springSettle(t, { bounce: 0.2 }))]) },
    );
    if (pin.labelId && tools.has(pin.labelId)) {
      tracks.push(
        { target: pin.labelId, prop: "opacity", keys: dedupeKeys([{ at: holdAt, value: 0 }, { at: hit + 3, value: 0 }, { at: hit + stampDur, value: 1, ease: "out" }]) },
        { target: pin.labelId, prop: "y", blend: "add", keys: dedupeKeys([{ at: holdAt, value: 8 }, { at: hit + 3, value: 8 }, { at: hit + stampDur, value: 0, ease: "out" }]) },
      );
    }
  }

  for (const br of meta?.brackets ?? []) {
    if (br.arrive > toP) continue;
    const hit = timeAt((br.arrive - fromP) / span);
    for (const child of tools.children(br.id)) {
      if (tools.kind(child) === "path") {
        tracks.push({ target: child, prop: "trimEnd", keys: dedupeKeys([{ at: holdAt, value: 0 }, { at: hit, value: 0 }, { at: hit + 14, value: 1, ease: "out" }]) });
      }
    }
    if (br.labelId && tools.has(br.labelId)) {
      tracks.push({ target: br.labelId, prop: "opacity", keys: dedupeKeys([{ at: holdAt, value: 0 }, { at: hit + 6, value: 0 }, { at: hit + 16, value: 1, ease: "out" }]) });
    }
  }
  return tracks;
};

// ---------------------------------------------------------------------------------------------------------------------
// Exported Kit

export const editorialKit: Kit = {
  name: "editorial",
  kinds: {
    clipping: buildClipping,
    liftout: buildLiftout,
    "lower-third": buildLowerThird,
    "route-pin": buildRoutePin,
  },
  behaviors: {
    highlight: highlightBehavior,
    lift: liftBehavior,
    "reveal-card": revealLowerThirdBehavior,
    "route-trace": traceBehavior,
  },
  docs: {
    clipping: "`clipping c text=\"...\" source=\"...\" highlights=[\"phrase\"] p=1` primary-source paper excerpt with translucent highlighter sweep (or ==phrase== inline). Parts: c.paper, c.line.K, c.mark.K.",
    liftout: "`liftout l src=... title=\"...\" caption=\"...\" tilt=-1.2 dim=0.48` elevated detail callout window with museum mat, shadow and backdrop dimming. Parts: l.backdrop, l.card, l.mat, l.caption.",
    "lower-third": "`lower-third lt title=\"...\" subtitle=\"...\" kicker=\"...\" date=\"...\"` high-contrast broadcast attribution card kept above the bottom caption band. Parts: lt.plate, lt.bar, lt.title.",
    "route-pin": "`route-pin r waypoints=[{x,y,label}] brackets=[{from,to,label}] dashed=1 p=1` progressive dashed/solid route trace with anchored pins and organic brackets. Parts: r.route, r.pin.K, r.bracket.K.",
    highlight: "`do highlight id frames=30 at=@2,@5`: sweeps a clipping's translucent highlighter spans progressively.",
    lift: "`do lift id frames=24 dim=0.5 depth=-0.15`: elevates a liftout with backdrop dimming and camera parallax.",
    "reveal-card": "`do reveal-card id frames=20`: reveals a lower-third card (accent bar, plate, then typography).",
    "route-trace": "`do route-trace id frames=45 until=@8`: animates a route-pin path, stamping pins and drawing brackets on arrival.",
  },
};
