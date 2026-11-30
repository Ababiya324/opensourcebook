/** Measurements shared by viewer reports and render callers. No render side effects. */
import { featureEnabled, type FeatureFlags } from "../engine/core/features.ts";
import type { Resolved, Scene, Theme } from "../engine/core/types.ts";
import { worldOf } from "../engine/style/world.ts";
import { evaluate } from "../engine/core/evaluate.ts";
import { apply, local, mul, IDENTITY, type Mat } from "../engine/motion/matrix.ts";
import { polyline } from "../engine/motion/geometry.ts";
import { inventory, type Rect } from "../pipeline/lib/look.ts";

export type CraftIssue = { rule: "stroke" | "label-crossing" | "subject" | "size-tiers" | "signature" | "world-line-weight" | "world-fullness" | "world-title-ratio" | "world-accent" | "world-words" | "world-anchor"; beat: string; at: number; ids: string[]; value: number; limit: number; severity: "warning" | "error"; blocking: boolean; text: string };
/** What the style's world measures on one frame; present only when the video's style has a world and worlds are on. */
export type WorldMetrics = { strokeRatio: number | null; items: number; emptyShare: number; textRatio: number | null; accentShare: number; words: number };
export type CraftMetrics = { beat: string; at: number; minStrokePoints: number | null; labelCrossings: number; subjectCoverage: number; textTiers: number; elementTiers: number; world?: WorldMetrics };
export type CraftReport = { metrics: CraftMetrics[]; signatureUses: number; issues: CraftIssue[]; blocking: boolean };
const n = (v: unknown, d = 0) => typeof v === "number" && Number.isFinite(v) ? v : d;
const area = (b: Rect) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
/** Segment/rectangle clipping, including strokes that touch the label edge. */
export function crossesLabel(a: [number, number], b: [number, number], box: Rect, radius = 0): boolean {
  let lo = 0, hi = 1;
  for (const [p, q] of [[-(b[0] - a[0]), a[0] - box.x0 + radius], [b[0] - a[0], box.x1 - a[0] + radius], [-(b[1] - a[1]), a[1] - box.y0 + radius], [b[1] - a[1], box.y1 - a[1] + radius]]) {
    if (p === 0) { if (q! < 0) return false; continue; }
    const r = q! / p!;
    if (p! < 0) lo = Math.max(lo, r); else hi = Math.min(hi, r);
    if (lo > hi) return false;
  }
  return true;
}
/** Cluster nearby sizes using a fixed 20% tolerance from each cluster's first member. */
export function sizeTiers(sizes: number[]): number {
  let base = 0, count = 0;
  for (const size of sizes.filter((s) => s > 0 && Number.isFinite(s)).sort((a, b) => a - b)) if (!base || size > base * 1.2) { base = size; count++; }
  return count;
}
export function measureCraftFrame(scene: Scene, frame: number, beat: string, at = frame / scene.fps, theme?: Theme, features?: Partial<FeatureFlags>): { metrics: CraftMetrics; issues: CraftIssue[] } {
  const issues: CraftIssue[] = [];
  const shown = inventory(scene, frame).filter((t) => t.opacity >= 0.6);
  const labels = shown.filter((t) => t.kind === "text");
  const strokes: { id: string; width: number; points: [number, number][]; color: unknown }[] = [];
  // Filled shapes as the frame shows them, for how much of the drawing the accent colour claims.
  const fills: { area: number; color: unknown }[] = [];
  const walk = (nodes: Resolved[], parent: Mat, opacity: number) => {
    for (const node of nodes) {
      const p = node.props;
      const m = mul(parent, local({ x: n(p.x), y: n(p.y), rotate: n(p.rotate), skew: n(p.skew), scaleX: n(p.scaleX, 1), scaleY: n(p.scaleY, 1) }));
      const o = opacity * n(p.opacity, 1);
      if (node.kind === "path" && o * n(p.strokeOpacity, 1) >= 0.6 && p.stroke && p.stroke !== "none" && p.stroke !== "transparent" && Array.isArray(p.points) && n(p.drawn, 1) > 0.95) {
        // Smallest singular value handles rotated and nonuniform parent scales.
        const sum = m[0] ** 2 + m[1] ** 2 + m[2] ** 2 + m[3] ** 2;
        const det = m[0] * m[3] - m[1] * m[2];
        const scale = Math.sqrt(Math.max(0, (sum - Math.sqrt(Math.max(0, sum * sum - 4 * det * det))) / 2));
        const points: [number, number][] = [];
        for (const point of polyline(p.points, !!p.smooth)) points.push(apply(m, point));
        if (p.closed && points.length > 1) points.push(points[0]!);
        strokes.push({ id: node.id, width: n(p.strokeWidth, 6) * scale, points, color: p.stroke });
      }
      if (node.kind === "path" && typeof p.fill === "string" && p.fill !== "none" && p.fill !== "transparent" && o * n(p.fillOpacity, 1) * n(p.drawn, 1) >= 0.6 && Array.isArray(p.points) && p.points.length >= 6) {
        const ring = polyline(p.points, !!p.smooth).map((point) => apply(m, point));
        let twice = 0;
        for (let i = 0; i < ring.length; i++) twice += ring[i]![0] * ring[(i + 1) % ring.length]![1] - ring[(i + 1) % ring.length]![0] * ring[i]![1];
        fills.push({ area: Math.abs(twice) / 2, color: p.fill });
      }
      walk(node.children, m, o);
    }
  };
  walk(evaluate(scene, frame), IDENTITY, 1);
  const add = (rule: CraftIssue["rule"], ids: string[], value: number, limit: number, error: boolean, text: string) => issues.push({ rule, beat, at, ids, value, limit, severity: error ? "error" : "warning", blocking: error, text });
  const phoneScale = 360 / Math.min(scene.width, scene.height);
  for (const s of strokes) if (s.width > 0 && s.width * phoneScale < 1.5) add("stroke", [s.id], s.width * phoneScale, 1.5, s.width * phoneScale < 0.5, `${s.id} has a ${ (s.width * phoneScale).toFixed(2) } point stroke on a phone; use at least 1.5.`);
  let crossings = 0;
  for (const s of strokes) for (const label of labels) {
    if (s.id === label.id) continue;
    if (s.points.slice(1).some((p, i) => crossesLabel(s.points[i]!, p, label.box, s.width / 2))) {
      crossings++;
      add("label-crossing", [s.id, label.id], 1, 0, true, `${s.id} crosses the label ${label.text ?? label.id}.`);
    }
  }
  const frameArea = scene.width * scene.height;
  const subject = new Map<string, Rect>();
  for (const t of shown.filter((t) => t.kind !== "text" && area(t.box) < frameArea * 0.9)) {
    const key = t.owner.split(".")[0]!;
    const b = { x0: Math.max(0, t.box.x0), y0: Math.max(0, t.box.y0), x1: Math.min(scene.width, t.box.x1), y1: Math.min(scene.height, t.box.y1) };
    const old = subject.get(key);
    subject.set(key, old ? { x0: Math.min(old.x0, b.x0), y0: Math.min(old.y0, b.y0), x1: Math.max(old.x1, b.x1), y1: Math.max(old.y1, b.y1) } : b);
  }
  const coverage = Math.max(0, ...[...subject.values()].map((b) => area(b) / frameArea));
  // A type-only scene's main subject is its largest piece of writing.
  const subjectCoverage = subject.size ? coverage : Math.max(0, ...labels.map((t) => area(t.box) / frameArea));
  if (shown.length && subjectCoverage < 1 / 3) add("subject", [], subjectCoverage, 1 / 3, subjectCoverage < 0.06, `The main subject fills ${(subjectCoverage * 100).toFixed(1)}% of the frame; aim for at least a third.`);
  const textTiers = sizeTiers(labels.map((t) => t.size ?? 0));
  const elementTiers = sizeTiers([...subject.values()].map((b) => Math.sqrt(area(b))));
  if (Math.max(textTiers, elementTiers) > 3) add("size-tiers", [], Math.max(textTiers, elementTiers), 3, Math.max(textTiers, elementTiers) > 5, `The frame has ${textTiers} text size tiers and ${elementTiers} element size tiers; use at most three of each.`);
  const world = worldOf(theme, features);
  const measured = world ? measureWorld(world, theme!, { scene, shown, labels, strokes, fills, frame, phoneScale, add }) : undefined;
  return { metrics: { beat, at, minStrokePoints: strokes.length ? Math.min(...strokes.map((s) => s.width * phoneScale)) : null, labelCrossings: crossings, subjectCoverage, textTiers, elementTiers, ...(measured ? { world: measured } : {}) }, issues };
}

type Thing = ReturnType<typeof inventory>[number];
type Add = (rule: CraftIssue["rule"], ids: string[], value: number, limit: number, error: boolean, text: string) => void;
const hexOf = (c: unknown) => {
  if (typeof c !== "string") return "";
  const v = c.trim().toLowerCase();
  return /^#[\da-f]{3}$/.test(v) ? `#${[...v.slice(1)].map((d) => d + d).join("")}` : v;
};
const WORD = /[\p{L}\p{N}]/u;
const GRID = 12;
/** Share of a text's box its glyphs actually cover, so writing weighs against drawn shapes by ink and not by its box. */
const INK = 0.4;

/**
 * The balance the style's world asks for, measured on one frame: line weight (on a phone), how full it is, how far the
 * title stands above the labels, how much the accent claims, and how many words are up. Nothing here names a style:
 * every limit is read from the world.
 */
function measureWorld(
  world: NonNullable<ReturnType<typeof worldOf>>,
  theme: Theme,
  f: { scene: Scene; shown: Thing[]; labels: Thing[]; strokes: { id: string; width: number; points: [number, number][]; color: unknown }[]; fills: { area: number; color: unknown }[]; frame: number; phoneScale: number; add: Add },
): WorldMetrics {
  const { scene, shown, labels, strokes, fills, add } = f;
  const frameArea = scene.width * scene.height;
  const weights = strokes.filter((s) => s.width > 0).map((s) => ({ id: s.id, points: s.width * f.phoneScale }));
  const { min, boldThinRatio } = world.rules.lineWeight;
  const thin = weights.filter((w) => w.points < min);
  if (thin.length) add("world-line-weight", thin.map((w) => w.id).sort(), Math.min(...thin.map((w) => w.points)), min, false, `${thin.length === 1 ? `${thin[0]!.id} is` : `${thin.length} lines are`} drawn thinner than this style's ${min} point minimum on a phone (thinnest ${Math.min(...thin.map((w) => w.points)).toFixed(2)}).`);
  const strokeRatio = weights.length ? Math.max(...weights.map((w) => w.points)) / Math.min(...weights.map((w) => w.points)) : null;
  const flat = Math.min(1.4, boldThinRatio * 0.5);
  if (weights.length >= 3 && strokeRatio !== null && strokeRatio < flat) add("world-line-weight", weights.map((w) => w.id).sort(), strokeRatio, flat, false, `Every line is nearly the same weight (heaviest ${strokeRatio.toFixed(2)}x the lightest); this style's world sets bold lines about ${boldThinRatio}x the thin ones.`);

  // Fullness: distinct things at once, and the room left open around them.
  const things = shown.filter((t) => area(t.box) < frameArea * 0.9);
  const owners = [...new Set(things.map((t) => t.owner.split(".")[0]!))].sort();
  const { maxItems, minEmptyShare } = world.rules.fullness;
  if (owners.length > maxItems) add("world-fullness", [], owners.length, maxItems, owners.length > maxItems * 2, `${owners.length} separate things are on screen at once (${owners.slice(0, 8).join(", ")}${owners.length > 8 ? ", ..." : ""}); this style's world keeps to ${maxItems}.`);
  const used = new Set<number>();
  const fill = (box: Rect, weight: number) => {
    for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) {
      const cell: Rect = { x0: (c * scene.width) / GRID, x1: ((c + 1) * scene.width) / GRID, y0: (r * scene.height) / GRID, y1: ((r + 1) * scene.height) / GRID };
      const meet = area({ x0: Math.max(cell.x0, box.x0), y0: Math.max(cell.y0, box.y0), x1: Math.min(cell.x1, box.x1), y1: Math.min(cell.y1, box.y1) });
      if (meet > area(cell) * weight) used.add(r * GRID + c);
    }
  };
  for (const t of things) fill(t.box, 0.15);
  for (const h of scene.held ?? []) if (f.frame >= h.from && f.frame < h.to) for (const b of h.boxes) fill({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }, 0.15);
  const emptyShare = things.length ? 1 - used.size / (GRID * GRID) : 1;
  if (things.length && emptyShare < minEmptyShare) add("world-fullness", [], emptyShare, minEmptyShare, false, `Only ${(emptyShare * 100).toFixed(0)}% of the frame is left open; this style's world keeps at least ${(minEmptyShare * 100).toFixed(0)}%.`);

  // Title against labels: with two sizes of writing, the larger must clearly lead.
  const sizes = labels.map((t) => t.size ?? 0).filter((s) => s > 0);
  const textRatio = sizes.length ? Math.max(...sizes) / Math.min(...sizes) : null;
  const wanted = world.rules.titleLabelRatio * 0.55;
  if (textRatio !== null && sizeTiers(sizes) >= 2 && textRatio < wanted) add("world-title-ratio", [], textRatio, wanted, false, `The largest writing is only ${textRatio.toFixed(2)}x the smallest; this style's world wants its title well above its labels (about ${world.rules.titleLabelRatio}x).`);

  // The accent: its share of everything drawn, by painted area (ink for writing, filled area for shapes, line length times width for lines).
  const accent = hexOf(theme.colors.accent);
  const paints: { area: number; color: unknown }[] = [
    ...fills,
    ...strokes.map((s) => ({ area: s.points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - s.points[i]![0], p[1] - s.points[i]![1]), 0) * s.width, color: s.color })),
    ...labels.map((t) => ({ area: area(t.box) * INK, color: t.color })),
    ...shown.filter((t) => t.kind === "image").map((t) => ({ area: area(t.box), color: undefined })),
  ].map((x) => ({ ...x, area: Math.min(frameArea, x.area) }));
  const total = paints.reduce((sum, x) => sum + x.area, 0);
  const claimed = accent ? paints.filter((x) => hexOf(x.color) === accent || x.color === "accent").reduce((sum, x) => sum + x.area, 0) : 0;
  const accentShare = total > frameArea * 0.005 ? claimed / total : 0;
  if (accentShare > world.rules.maxAccentShare) add("world-accent", [], accentShare, world.rules.maxAccentShare, false, `The accent colour covers ${(accentShare * 100).toFixed(0)}% of what is drawn; this style's world keeps it to ${(world.rules.maxAccentShare * 100).toFixed(0)}%.`);

  // Where the focal subject sits, when the world says: off to one side, or against an edge. The subject is the largest
  // thing drawn (not writing) short of the whole stage, as the frame shows it.
  const anchor = world.compose?.anchor;
  if (anchor && anchor !== "center") {
    const owned = new Map<string, Rect>();
    for (const t of things.filter((t) => t.kind !== "text")) {
      const key = t.owner.split(".")[0]!;
      const b = { x0: Math.max(0, t.box.x0), y0: Math.max(0, t.box.y0), x1: Math.min(scene.width, t.box.x1), y1: Math.min(scene.height, t.box.y1) };
      const old = owned.get(key);
      owned.set(key, old ? { x0: Math.min(old.x0, b.x0), y0: Math.min(old.y0, b.y0), x1: Math.max(old.x1, b.x1), y1: Math.max(old.y1, b.y1) } : b);
    }
    // A thing that covers half the frame or more is the whole stage (a scene drawn over the frame), not one subject.
    const [id, box] = [...owned.entries()].filter(([, b]) => area(b) < frameArea * 0.45).sort((a, b) => area(b[1]) - area(a[1]))[0] ?? [];
    if (id && box && area(box) > frameArea * 0.04) {
      const off = Math.max(Math.abs((box.x0 + box.x1) / 2 - scene.width / 2) / scene.width, Math.abs((box.y0 + box.y1) / 2 - scene.height / 2) / scene.height);
      const edge = Math.min(box.x0, box.y0, scene.width - box.x1, scene.height - box.y1) / Math.min(scene.width, scene.height);
      if (anchor === "offset" && off < 0.06 && box.x1 - box.x0 < scene.width * 0.8) add("world-anchor", [id], off, 0.06, false, `${id}, the largest thing on screen, sits in the frame's centre; this style's world sets its subject off to one side and balances it with the rest.`);
      if (anchor === "edge" && edge > 0.06) add("world-anchor", [id], edge, 0.06, false, `${id}, the largest thing on screen, stays clear of every edge; this style's world runs its subject large against an edge.`);
    }
  }

  // Words up at once.
  const words = labels.reduce((sum, t) => sum + (t.text ?? "").split(/\s+/u).filter((w) => WORD.test(w)).length, 0);
  if (words > world.text.maxWordsPerFrame) add("world-words", [], words, world.text.maxWordsPerFrame, false, `${words} words are on screen at once; this style's world keeps to ${world.text.maxWordsPerFrame}.`);
  return { strokeRatio, items: owners.length, emptyShare, textRatio, accentShare, words };
}
/**
 * Signature effects opt in through events: emit signature, or data.signature=true. With the video's theme, the balance its
 * style's world asks for is measured too (`world-*` rules), when worlds are on.
 */
export function measureCraftVideo(scenes: { id: string; scene: Scene; offset: number }[], features?: Partial<FeatureFlags>, theme?: Theme): CraftReport | undefined {
  if (!featureEnabled("craftRules", features)) return undefined;
  const metrics: CraftMetrics[] = [], issues: CraftIssue[] = [];
  let signatureUses = 0;
  const seen = new Map<string, number>();
  for (const { id, scene, offset } of scenes) {
    for (let f = 0; f < scene.frames; f += Math.max(1, Math.round(scene.fps / 2))) {
      const measured = measureCraftFrame(scene, f, id, offset + f / scene.fps, theme, features);
      metrics.push(measured.metrics);
      for (const issue of measured.issues) {
        // One of each per scene. For the world's rules a later sighting that blocks takes the place of an earlier mild one.
        const key = JSON.stringify([id, issue.rule, issue.ids, issue.limit]);
        const earlier = seen.get(key);
        if (earlier === undefined) { seen.set(key, issues.length); issues.push(issue); }
        else if (issue.rule.startsWith("world-") && issue.blocking && !issues[earlier]!.blocking) issues[earlier] = issue;
      }
    }
    for (const event of scene.events) if (event.name === "signature" || event.data?.signature === true) {
      signatureUses++;
      if (signatureUses > 2) issues.push({ rule: "signature", beat: id, at: offset + (event.at ?? 0) / scene.fps, ids: [], value: signatureUses, limit: 2, severity: signatureUses > 3 ? "error" : "warning", blocking: signatureUses > 3, text: `The signature effect is used ${signatureUses} times in this video; use it at most twice.` });
    }
  }
  return { metrics, signatureUses, issues, blocking: issues.some((i) => i.blocking) };
}
