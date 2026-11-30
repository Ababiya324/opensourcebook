// Boundary editing uses resolved subjects and the narration, never a style's name.
import { resample } from "../core/evaluate.ts";
import type { Scene } from "../core/types.ts";
import { handoff, type Handoff, type HandoffElement } from "../language/continuity.ts";
import type { WorldTransition } from "../style/world.ts";
import { anchorShape, type AnchorShape, type ClipTransition, type TransitionMode } from "./transitions.ts";

export type BoundaryNarration = { text: string; leadingSilence?: number; trailingSilence?: number };
export const SIGNATURE_LIMIT = 3;

/** A deterministic editor: evidence supplies candidates; the world and recent edits break ties. */
export function planTransition(o: {
  previous: Handoff; scene: Scene; world?: WorldTransition; narration?: BoundaryNarration;
  explicit?: ClipTransition; continuity?: boolean;
}): ClipTransition {
  if (o.explicit) return o.explicit;
  const { previous, scene, world } = o;
  const history = previous.transitionHistory ?? [];
  const pause = Math.max(0, previous.narration?.trailingSilence ?? 0) + Math.max(0, o.narration?.leadingSilence ?? 0);
  const frames = Math.max(1, Math.min(Math.max(1, scene.frames - 1), Math.round(Math.min(world?.frames ?? scene.fps * 0.8, scene.fps * (0.16 + pause * 0.8)))));
  // A continuous world stays one canvas even on a new topic. Carry and morph still keep its subjects in place.
  const canvas = world?.mode === "continuous";
  const candidates: { transition: ClipTransition; score: number }[] = [];
  const add = (mode: TransitionMode, score: number, extra: Partial<ClipTransition> = {}) => {
    if ((mode === "carry" || mode === "continuous") && o.continuity === false) return;
    if (world?.neverCut && (mode === "cut" || mode === "dip")) return;
    if (canvas && o.continuity !== false && !["continuous", "carry", "morph"].includes(mode)) return;
    const count = history.filter((m) => m === mode).length;
    // Semantic continuity takes priority over decoration quotas.
    if (mode === world?.mode && count >= SIGNATURE_LIMIT && !["carry", "continuous"].includes(mode)) return;
    const repetition = history.slice(-2).filter((m) => m === mode).length * 9;
    candidates.push({ transition: { mode, frames, ...(world?.direction && ["continuous", "wipe", "whip-pan"].includes(mode) ? { direction: world.direction } : {}), ...extra }, score: score + (world?.mode === mode ? 7 : 0) - repetition });
  };
  const beforeScene: Scene = { ...scene, background: previous.background, nodes: previous.elements.map((e) => ({ id: e.id, kind: e.kind, parent: e.parent, props: e.props })), tracks: [] };
  const subjects = (h: Handoff, s: Scene) => h.elements.filter((e) => (!e.parent || e.parent === "camera") && e.id !== "camera" && !e.id.startsWith("__") && !e.props.screen && e.opacity > 0.05).flatMap((e) => {
    const shape = anchorShape(s, e.id, 0);
    return shape && shape.box.w > 2 && shape.box.h > 2 ? [{ element: e, shape }] : [];
  });
  const before = subjects(previous, beforeScene);
  const opening = handoff(scene, 0);
  const after = subjects(opening, scene);
  const shared = after.flatMap((b) => before.filter((a) => a.element.id === b.element.id).map((a) => ({ a, b })));
  // A beat may draw the same subject again under a new id: the same program run again, the same parts inside it,
  // or the same body in the same place. Such a subject continues, so the join keeps it rather than leaving it.
  const continuing = after.flatMap((b) => before.filter((a) => a.element.id !== b.element.id && sameSubject(a, previous, b, opening, scene)).map((a) => ({ a, b })));
  const kept = shared.length > 0 || continuing.length > 0;
  const text = o.narration?.text ?? "";
  const change = /\b(meanwhile|years? later|days? later|next topic|turning to|elsewhere|previously)\b/i.test(text);
  const advance = /\b(before and after|instead|compared|next step|second|third|finally|firstly|secondly|next item)\b/i.test(text);
  const grows = /\b(becomes?|transforms?|grows?|unfolds?|splits?|merges?)\b/i.test(text);
  if (shared.length) {
    add("carry", 85);
    const pair = shared.find(({ a, b }) => a.element.kind === "path" && b.element.kind === "path" && JSON.stringify(a.element.props.points) !== JSON.stringify(b.element.props.points));
    if (pair) add("morph", grows ? 105 : 89, { anchor: pair.a.element.id });
  }
  // Outlines can rhyme across the frame; near-identical positions can link different silhouettes.
  // Labels alone are not evidence of a visual match.
  const rhyme = (a: AnchorShape, b: AnchorShape) => {
    const aspect = Math.abs(Math.log((a.box.w / a.box.h) / (b.box.w / b.box.h)));
    const distance = Math.hypot((a.box.x + a.box.w / 2 - b.box.x - b.box.w / 2) / scene.width, (a.box.y + a.box.h / 2 - b.box.y - b.box.h / 2) / scene.height);
    return a.kind === b.kind && ((aspect < 0.18 && outlineGap(a, b) < 0.12) || (distance < 0.06 && aspect < 0.5));
  };
  const pair = before.flatMap((a) => after.filter((b) => a.element.kind !== "text" && a.element.id !== b.element.id && rhyme(a.shape, b.shape)).map((b) => ({ a, b })))[0];
  if (continuing.length && !shared.length) add("match-cut", 110, { anchor: [continuing[0]!.a.element.id, continuing[0]!.b.element.id] });
  else if (pair) add("match-cut", change ? 35 : 74, { anchor: [pair.a.element.id, pair.b.element.id] });
  const growth = pair ?? (before[0] && after[0] ? { a: before[0], b: after[0] } : undefined);
  if (grows && growth && growth.a.element.kind === "path" && growth.b.element.kind === "path") add("morph", 95, { anchor: [growth.a.element.id, growth.b.element.id] });
  if (advance) add("wipe", 100);
  // A dip or an iris closes the picture; a subject that continues is never closed over.
  if (!kept && (change || pause >= 0.65)) {
    add("dip", change ? 102 : 68);
    add("iris", change ? 98 : 66, { color: scene.background });
  }
  const common = new Set(["this", "that", "with", "from", "have", "will", "they", "then", "there", "these", "those", "into", "when", "what", "which", "their", "about"]);
  const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => !common.has(w)));
  const oldWords = words(previous.narration?.text ?? "");
  const related = [...words(text)].some((w) => oldWords.has(w));
  if (related && pause < 0.65 && !change) add("whip-pan", 65);
  add("continuous", canvas ? 78 : world?.neverCut ? 40 : 5);
  add("wipe", 25);
  if (!kept) {
    add("iris", 24, { color: scene.background });
    add("dip", 23);
  }
  add("cut", 0);
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.transition ?? { mode: "cut" };
}

type Subject = { element: HandoffElement; shape: AnchorShape };
/** Whether two top-level subjects, under different ids, are one subject drawn again. */
function sameSubject(a: Subject, before: Handoff, b: Subject, after: Handoff, scene: Scene): boolean {
  const pa = a.element.props, pb = b.element.props;
  // The same program, by name or by its text.
  if (typeof pa.program === "string" && pa.program === pb.program) return true;
  if (typeof pa.programSource === "string" && pa.programSource === pb.programSource) return true;
  if (a.element.kind !== b.element.kind) return false;
  // Words are not a body: labels alone never make two subjects one.
  const words = (h: Handoff, id: string) => {
    const parent = new Map(h.elements.map((e) => [e.id, e.parent]));
    const drawn = h.elements.filter((e) => e.id === id || [...ancestors(e, parent)].includes(id)).filter((e) => e.kind !== "group");
    return drawn.every((e) => e.kind === "text");
  };
  if (words(before, a.element.id) || words(after, b.element.id)) return false;
  // The same parts inside, ids read without the subject's own id: most of the smaller one's parts, so a subject
  // that gains a part or two between beats is still itself.
  const inner = (h: Handoff, id: string) => {
    const parent = new Map(h.elements.map((e) => [e.id, e.parent]));
    return new Set(h.elements.filter((e) => [...ancestors(e, parent)].includes(id)).map((e) => e.id.startsWith(`${id}.`) ? e.id.slice(id.length + 1) : e.id));
  };
  const ia = inner(before, a.element.id), ib = inner(after, b.element.id);
  const common = [...ia].filter((x) => ib.has(x)).length;
  if (common >= 3 && common / Math.min(ia.size, ib.size) >= 0.8) return true;
  // The same body in the same place: bounds that nearly coincide, not a backdrop filling the frame.
  const A = a.shape.box, B = b.shape.box;
  const filling = (r: typeof A) => r.w * r.h >= 0.8 * scene.width * scene.height;
  if (filling(A) || filling(B)) return false;
  const w = Math.max(0, Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x)), h = Math.max(0, Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y));
  const overlap = (w * h) / (A.w * A.h + B.w * B.h - w * h);
  if (overlap < 0.8) return false;
  if (a.element.kind !== "path") return true;
  return outlineGap(a.shape, b.shape) < 0.12;
}
function* ancestors(e: HandoffElement, parent: Map<string, string | undefined>) {
  for (let p = e.parent; p; p = parent.get(p)) yield p;
}
function outlineGap(a: AnchorShape, b: AnchorShape): number {
  const normalized = (s: AnchorShape) => resample(s.outline, 24).map((v, i) => (v - (i % 2 ? s.box.y : s.box.x)) / (i % 2 ? s.box.h : s.box.w));
  const aa = normalized(a), bb = normalized(b);
  return aa.reduce((sum, v, i) => sum + Math.abs(v - bb[i]!), 0) / aa.length;
}
