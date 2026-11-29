/** Spoken emphasis is explicit or selected by the caller, never tied to a topic. */
import { featureEnabled, type FeatureFlags } from "../core/features.ts";
import type { CompileContext, Ease, Props, SceneDoc } from "../core/types.ts";
import { contrast } from "../style/color.ts";
import { worldOf } from "../style/world.ts";

export type Keyword = { text: string; word: number };
/** How a key word comes on: lifted and written on, popped, dropped heavily, written alone, or faded. */
export const ARRIVALS = ["rise", "pop", "slam", "write", "fade"] as const;
export type Arrival = (typeof ARRIVALS)[number];
/** How a key word leaves at the end of its scene: not at all (it stays until the cut), faded, or dropped away. */
export type Exit = "none" | "fade" | "drop";
/**
 * `arrival` is left to the style's pacing when it is not given; `recede` is the opacity an earlier key word falls to when
 * the next one is said (1 keeps them all equal); `exit` and `exitFrames` take key words off before the scene ends.
 */
export type Lettering = { font: string; size: number; weight: number; color: string; backgrounds: string[]; alternatives?: string[]; case?: "asis" | "upper"; frames?: number; gap?: number; arrival?: Arrival; recede?: number; exit?: Exit; exitFrames?: number };
const tokens = (s: string) => s.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];
/** Word indices refer to narration after the emphasis markers are removed. */
export function parseKeywords(source: string, features?: Partial<FeatureFlags>): { text: string; keywords: Keyword[] } {
  let text = "";
  let end = 0;
  const keywords: Keyword[] = [];
  for (const m of source.matchAll(/(?<![\\*])\*([^*\n]+)\*(?!\*)/gu)) {
    text += source.slice(end, m.index);
    if (featureEnabled("movingType", features)) keywords.push({ text: m[1]!, word: (text.replace(/\[pause\s+[^\]]*\]/gi, " ").match(/\S+/gu) ?? []).length });
    text += m[1]!;
    end = m.index + m[0].length;
  }
  return { text: text + source.slice(end), keywords };
}
/** Accept exact word indices (including repeated words), or pick first occurrences by text. */
export function selectKeywords(words: { text: string }[], selected: (number | string)[], limit = 3): Keyword[] {
  const used = new Set<number>();
  return selected.flatMap((s) => {
    const word = typeof s === "number" ? s : words.findIndex((w) => tokens(w.text).join(" ").toLowerCase() === tokens(s).join(" ").toLowerCase());
    if (!Number.isInteger(word) || word < 0 || !words[word] || used.has(word)) return [];
    used.add(word);
    return [{ word, text: words[word]!.text }];
  }).slice(0, Math.max(0, limit));
}
export function readableKeywordColor(lettering: Lettering): { color: string; contrast: number } {
  const colors = [lettering.color, ...lettering.alternatives ?? []];
  if (!lettering.backgrounds.length) throw new Error("keyword lettering needs the backgrounds it sits on");
  if (![...colors, ...lettering.backgrounds].every((c) => /^#[\da-f]{6}$/i.test(c))) throw new Error("keyword contrast needs resolved six-digit colors");
  const scored = colors.map((color) => ({ color, contrast: Math.min(...lettering.backgrounds.map((b) => contrast(color, b))) }));
  const readable = scored.find((c) => c.contrast >= 4.5);
  if (!readable) throw new Error("keyword lettering needs contrast of at least 4.5 against every surface");
  return readable;
}
type Phase = { set: Props; frames: number; ease: Ease };

/** What a key word starts as and the passes that bring it to rest, for one way of arriving. `y` is where it rests. */
function arrive(kind: Arrival, size: number, y: number, frames: number): { from: Props; phases: Phase[]; jolt?: { at: number; size: number } } {
  const rest = { scaleX: 1, scaleY: 1, y };
  switch (kind) {
    case "pop":
      return { from: { opacity: 0, drawn: 1, scaleX: 0.55, scaleY: 0.55 }, phases: [{ set: { opacity: 1 }, frames: Math.max(2, Math.round(frames * 0.4)), ease: "out" }, { set: { scaleX: 1, scaleY: 1 }, frames, ease: "overshoot" }] };
    case "slam": {
      const drop = Math.max(2, Math.round(frames * 0.5));
      return { from: { opacity: 0, drawn: 1, scaleX: 2.2, scaleY: 2.2, y: y - size * 0.4 }, phases: [{ set: { opacity: 1 }, frames: 3, ease: "out" }, { set: rest, frames: drop, ease: "in" }], jolt: { at: drop, size: size * 0.08 } };
    }
    case "write":
      return { from: { opacity: 0, drawn: 0 }, phases: [{ set: { opacity: 1 }, frames: Math.max(2, Math.round(frames * 0.3)), ease: "out" }, { set: { drawn: 1 }, frames: Math.round(frames * 1.5), ease: "linear" }] };
    case "fade":
      return { from: { opacity: 0, drawn: 1 }, phases: [{ set: { opacity: 1 }, frames, ease: "smooth" }] };
    default:
      return { from: { opacity: 0, drawn: 0, scaleX: 0.92, scaleY: 0.92, y: y + size * 0.4 }, phases: [{ set: { drawn: 1 }, frames, ease: "linear" }, { set: { opacity: 1 }, frames: Math.max(2, Math.round(frames * 0.6)), ease: "out" }, { set: rest, frames, ease: "out" }] };
  }
}

/**
 * Place in a caller-reserved box; write from @word and persist to the scene cut. Each word arrives its own way (`arrival`,
 * or what the style's pacing suggests), the one before it steps back when the next is said so the newest leads, and a
 * scene may take them off before it ends (`exit`). The style's world decides whether key words show and how many a scene
 * keeps, so callers that already trim the list are unchanged.
 */
export function keywordSteps(keywords: Keyword[], ctx: CompileContext, lettering: Lettering, box: { x: number; y: number; w: number; h: number }, prefix = "keywords"): SceneDoc["steps"] {
  if (!featureEnabled("movingType", ctx.features) || !keywords.length) return [];
  const world = worldOf(ctx.theme, ctx.features);
  const policy = world?.text.keywords;
  if (policy?.show === false) return [];
  const picked = policy?.maxPerScene === undefined ? keywords : keywords.slice(0, Math.max(0, policy.maxPerScene));
  if (!picked.length) return [];
  const { color } = readableKeywordColor(lettering);
  const gap = lettering.gap ?? lettering.size * 0.3;
  if (picked.length * (lettering.size * 1.2 + gap) - gap > box.h) throw new Error("keyword box is too short for the selected words");
  const frames = Math.max(1, Math.round(lettering.frames ?? ctx.theme.moveFrames));
  const way: Arrival = lettering.arrival ?? (world?.pacing.cadence === "snappy" ? "pop" : world?.pacing.cadence === "deliberate" ? "write" : "rise");
  const recede = Math.min(1, Math.max(0.3, lettering.recede ?? 0.78));
  const ids = picked.map((_, i) => `${prefix}.${i}`);
  const resting = (i: number) => box.y + lettering.size * 0.6 + i * (lettering.size * 1.2 + gap);
  // The keyword said next after each one, whatever order the list is in.
  const byWord = picked.map((k, i) => ({ word: k.word, i })).sort((a, b) => a.word - b.word);
  const after = new Map(byWord.slice(0, -1).map((k, n) => [k.i, byWord[n + 1]!.i]));
  const steps: SceneDoc["steps"] = [];
  picked.forEach((keyword, i) => {
    const spoken = ctx.words?.[keyword.word];
    if (!spoken) throw new Error(`keyword has no spoken @${keyword.word}`);
    const text = lettering.case === "upper" ? keyword.text.toUpperCase() : keyword.text;
    const clusters = Array.from(text);
    const width = (ctx.measure?.({ clusters, font: lettering.font, weight: lettering.weight }).edges.at(-1) ?? clusters.length * 0.6) * lettering.size;
    if (width > box.w) throw new Error(`keyword ${text} does not fit its reserved box`);
    const id = ids[i]!;
    const y = resting(i);
    const { from, phases, jolt } = arrive(way, lettering.size, y, frames);
    const at = { word: keyword.word };
    steps.push({ at, enter: "none", add: [{ id, kind: "text", props: { text, x: box.x + box.w / 2, y, size: lettering.size, font: lettering.font, weight: lettering.weight, color, tw: width, screen: 1, drawn: 0, ...from } }] });
    for (const phase of phases) steps.push({ at, set: { [id]: phase.set }, move: { frames: phase.frames, ease: phase.ease } });
    if (jolt) steps.push({ at: { word: keyword.word, offset: jolt.at }, play: [{ behavior: "shake", target: id, args: { size: jolt.size } }] });
    const next = after.get(i);
    if (next !== undefined && recede < 1) steps.push({ at: { word: picked[next]!.word }, set: { [id]: { opacity: recede, scaleX: 0.94, scaleY: 0.94 } }, move: { frames, ease: "smooth" } });
    if (lettering.exit && lettering.exit !== "none") {
      const out = Math.max(1, Math.round(lettering.exitFrames ?? ctx.theme.moveFrames));
      // Gone by the scene's last frame, and never before the word has had time to be read.
      const exitAt = Math.max(Math.round(spoken.start * ctx.fps) + frames * 2, ctx.frames - 1 - out);
      if (exitAt < ctx.frames - 1) steps.push({ at: exitAt, set: { [id]: lettering.exit === "drop" ? { opacity: 0, y: y + lettering.size * 0.5 } : { opacity: 0 } }, move: { frames: Math.min(out, ctx.frames - 1 - exitAt), ease: lettering.exit === "drop" ? "in" : "smooth" } });
    }
  });
  return steps;
}
