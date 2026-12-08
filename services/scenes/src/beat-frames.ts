/**
 * A beat's frames come back with it, and the agent says what it saw in them before the next beat is taken.
 *
 * When write_beat takes a beat whose picture builds, its answer carries phone-size stills of that beat at its own
 * moments: how it opens, each moment something new appears or changes noticeably on screen, and how it ends (two to
 * six, read from the beat, never an even spread). Beside each: its time, the words said then, and one line of what the
 * engine measured in that frame; and, when the beat is a planned scene (`teachingPlan`), the step of its plan meant
 * for that moment. Then one question: does each frame show what is said (and what was meant), does it look good, does
 * it follow from the beat before.
 *
 * Before another beat is added or changed, the agent says in `seen` what each of those frames showed against what was
 * said, and what it will change, or that it fits and why. Rewriting the same beat is acting on what was seen, so it
 * needs none. The owner decided this as a narrow exception to "no gates on the agent": a real documentary run wrote
 * twenty scene versions without once looking at one, and only the finished video showed what was wrong. Both parts are
 * behind the `beatFrames` switch; what was said is kept in the draft for a later turn or the viewer.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { when } from "../engine/core/compile.ts";
import type { Scene, Theme } from "../engine/core/types.ts";
import { parse } from "../engine/language/syntax.ts";
import { inventory, keptAt, measureLayout, readOf, wordsOnScreen, type Rect, type Thing } from "../pipeline/lib/look.ts";
import { kitKinds, plainMoments, renderStills } from "../pipeline/stages/scene.ts";
import { measureCraftFrame, wordsOnColor, wordsOnColorNotes } from "./craft-rules.ts";
import { featureEnabled, type FeatureEnv, type FeatureFlags } from "./features.ts";
import { forStills, jpegBase64, sceneJob, type Built, type SceneContext } from "./scene.ts";

/** The frames of a beat shown with write_beat, kept in the draft until the agent says what it saw in them. */
export interface FramesShown {
  beat: string;
  /** The beat's write count when they were shown: a later write of it shows new ones. */
  writes: number;
  frames: { t: number; words: string; file?: string }[];
  /** Shown during the polish turn on a viewer's notes. */
  polish?: boolean;
  /** How long the frames took to make, in milliseconds. */
  ms?: number;
}

/** What the agent said, in `seen`, a beat's frames showed. */
export interface Judgment {
  beat: string;
  writes: number;
  /** One line a frame, as said. */
  lines: string[];
  frames: number;
  polish?: boolean;
  at: string;
}

/** What this module keeps in the job's draft. */
export interface FramesDraft {
  framesShown?: FramesShown;
  judgments?: Judgment[];
  review?: { state?: string };
}

export const beatFramesOn = (flags?: Partial<FeatureFlags>, env?: FeatureEnv) => featureEnabled("beatFrames", flags, env);

/** Longer than this to make a beat's frames is said as slow in the answer. */
export const SLOW_FRAMES_MS = 15_000;
/** Longer than this and the frames are given up on for this answer, and that is said. */
export const FRAMES_TIMEOUT_MS = 60_000;
const MAX_FRAMES = 6;

// ---------------------------------------------------------------------------------------------------------------------
// The beat's own moments.

const area = (r: Rect) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
const meet = (a: Rect, b: Rect): Rect => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
/** A thing by the name the agent gave it: its own id, or its program's and part's (`plan.sewer`). */
const top = (owner: string) => owner.split(".").slice(0, 2).join(".");

type Seen = Map<string, { owner: string; box: Rect; opacity: number; text: string; look: string }>;

/** What is in the frame at a frame, by thing (most of it inside the frame), as far as a viewer would see it change. */
function onScreen(scene: Scene, frame: number): Seen {
  const out: Seen = new Map();
  const W = scene.width * scene.height;
  const whole: Rect = { x0: 0, y0: 0, x1: scene.width, y1: scene.height };
  for (const t of inventory(scene, frame)) if (t.opacity > 0.3 && area(t.box) < W * 0.8 && area(meet(t.box, whole)) >= area(t.box) * 0.3) out.set(t.id, { owner: t.owner, box: t.box, opacity: t.opacity, text: t.text ?? "", look: `${t.color ?? ""}${t.muted ? " muted" : ""}` });
  return out;
}

/**
 * How much changed between two frames, as shares of the frame: things that came, went, or whose words or color changed
 * (`arrive`), and things that moved or grew (`motion`); with the things (by owner) of each.
 */
function changeOf(a: Seen, b: Seen, scene: Scene): { arrive: number; motion: number; came: string[]; went: string[]; moved: string[] } {
  const W = scene.width;
  const H = scene.height;
  const share = (r: Rect) => Math.max(0.002, area(r) / (W * H));
  const came = new Set<string>();
  const went = new Set<string>();
  const moved = new Set<string>();
  let arrive = 0;
  let motion = 0;
  for (const [id, x] of b) {
    const y = a.get(id);
    if (!y) {
      arrive += share(x.box) + (x.text ? 0.01 : 0);
      came.add(top(x.owner));
    } else if (x.text !== y.text) {
      arrive += share(x.box) + 0.01;
      came.add(top(x.owner));
    } else {
      const dx = Math.abs((x.box.x0 + x.box.x1) / 2 - (y.box.x0 + y.box.x1) / 2) / W;
      const dy = Math.abs((x.box.y0 + x.box.y1) / 2 - (y.box.y0 + y.box.y1) / 2) / H;
      const grew = Math.abs(area(x.box) - area(y.box)) / Math.max(1, area(y.box));
      // A quarter second apart, a hundredth of the frame is a move a viewer follows.
      if (dx > 0.01 || dy > 0.01 || grew > 0.1 || Math.abs(x.opacity - y.opacity) > 0.25 || x.look !== y.look) {
        // Writing lit or dimmed is a change a viewer is meant to see, however small the word.
        if (x.look !== y.look) arrive += share(x.box) + (x.text ? 0.01 : 0);
        else motion += share(x.box);
        moved.add(top(x.owner));
      }
    }
  }
  for (const [id, y] of a) {
    if (!b.has(id)) {
      arrive += share(y.box);
      went.add(top(y.owner));
    }
  }
  const drop = (s: Set<string>, ...others: Set<string>[]) => [...s].filter((x) => !others.some((o) => o.has(x)));
  return { arrive, motion, came: [...came], went: drop(went, came), moved: drop(moved, came, went) };
}

export interface Moment {
  frame: number;
  why: "opens" | "changes" | "ends";
  /** When the change that led to it began, in frames (its own frame for the opening and the end). */
  from: number;
  came: string[];
  went: string[];
  moved: string[];
}

/**
 * The beat's own moments: how it opens (once what arrives first has settled), each stretch where something new appears
 * or changes noticeably (taken just after it settles, the biggest first and a change as a state begins ahead of one
 * within a state), each state that begins where nothing measured changes, and how it ends, just before the cut. At
 * most six, at least the opening and the end.
 */
export function keyMoments(scene: Scene, stateStarts: number[] = []): { moments: Moment[]; still: [number, number][] } {
  const fps = scene.fps;
  const last = Math.max(0, scene.frames - 2);
  const step = Math.max(1, Math.round(fps / 4));
  const samples: number[] = [];
  for (let f = 0; f <= last; f += step) samples.push(f);
  if (samples.at(-1) !== last) samples.push(last);
  const seen = samples.map((f) => onScreen(scene, f));
  const changes = samples.map((_, i) => (i === 0 ? { arrive: 0, motion: 0, came: [], went: [], moved: [] } : changeOf(seen[i - 1]!, seen[i]!, scene)));
  // Stretches of change, consecutive samples a half second apart at most: things arriving, leaving or changing, and
  // apart from those, things moving. A move that goes on for more than three seconds (a slow drift of the camera or a
  // picture) is not a moment of its own; what arrives during it is.
  type Run = { first: number; last: number; score: number };
  const runsOf = (noticed: (i: number) => number): Run[] => {
    const runs: Run[] = [];
    for (const i of changes.keys()) {
      const score = noticed(i);
      if (score < 0.01) continue;
      const run = runs.at(-1);
      if (run && i - run.last <= 2) {
        run.last = i;
        run.score += score;
      } else runs.push({ first: i, last: i, score });
    }
    return runs;
  };
  const arrivals = runsOf((i) => changes[i]!.arrive);
  const moves = runsOf((i) => (changes[i]!.arrive < 0.01 ? changes[i]!.motion : 0)).filter((r) => samples[r.last]! - samples[r.first]! <= fps * 3);
  const runs = [...arrivals, ...moves].sort((a, b) => a.first - b.first);
  // Where nothing on screen changes for a second and a half or more.
  const still: [number, number][] = [];
  let from = 0;
  for (let i = 1; i <= samples.length; i++) {
    if (i < samples.length && changes[i]!.arrive + changes[i]!.motion < 0.002) continue;
    if (samples[i - 1]! - samples[from]! >= fps * 1.5) still.push([samples[from]!, samples[i - 1]!]);
    from = i;
  }
  const settled = (run: Run) => Math.min(last, samples[run.last]! + Math.round(fps * 0.3));
  // The opening is taken once what arrives with the cut (one change after another) has settled, when that is within a
  // second and a half; a longer arrival is a moment of its own, and the opening is how it starts.
  let opens = Math.min(last, Math.round(fps * 0.4));
  while (runs[0] && samples[runs[0].first]! <= Math.max(fps * 0.6, opens) && settled(runs[0]) <= fps * 1.5) opens = Math.max(opens, settled(runs.shift()!));
  const gap = Math.round(fps * 0.8);
  const atState = (f: number) => stateStarts.some((s) => s > 0 && Math.abs(f - s) <= fps * 0.4);
  // A state that begins with no arrival measured near it is still a moment the writer made: seen once it settles.
  const starts = [...new Set(stateStarts)].filter((f) => f > opens).sort((a, b) => a - b);
  const quiet = starts
    .filter((f) => !runs.some((r) => f >= samples[r.first]! - fps * 0.4 && f <= samples[r.last]! + fps * 0.4))
    .map((f, k) => ({ first: f, last: Math.min(starts[k + 1] ?? last, f + Math.round(fps * 0.7)) }));
  const candidates = [
    ...runs.map((r) => ({ frame: settled(r), from: samples[r.first]!, weight: r.score + (atState(samples[r.first]!) ? 0.05 : 0) })),
    ...quiet.map((q) => ({ frame: Math.min(last, q.last), from: q.first, weight: 0.02 })),
  ];
  const picked = candidates
    .filter((x) => x.frame - opens >= gap && last - x.frame >= gap)
    .sort((a, b) => b.weight - a.weight)
    .reduce<typeof candidates>((keep, x) => (keep.length < MAX_FRAMES - 2 && keep.every((k) => Math.abs(k.frame - x.frame) >= gap) ? [...keep, x] : keep), [])
    .sort((a, b) => a.frame - b.frame);
  const moments: Moment[] = [
    { frame: opens, why: "opens", from: 0, came: [], went: [], moved: [] },
    // What changed is read from just before the change began to the frame shown, whatever else moved in between.
    ...picked.map(({ frame, from }) => ({ frame, why: "changes" as const, from, ...changeOf(onScreen(scene, Math.max(0, from - step)), onScreen(scene, frame), scene) })).map(({ arrive: _a, motion: _m, ...m }) => m),
    ...(last - opens >= Math.round(fps * 0.5) ? [{ frame: last, why: "ends" as const, from: last, came: [], went: [], moved: [] }] : []),
  ];
  return { moments, still };
}

// ---------------------------------------------------------------------------------------------------------------------
// What is said, and what is measured, at a frame.

/** The words said at a moment: from where its change began (or a second before) to just after the frame. */
export function wordsAt(c: SceneContext, from: number, t: number): string {
  const hold = (c.timing.holds ?? []).find((h) => t >= h.start && t < h.start + h.seconds);
  const said = c.timing.words.map((w, i) => ({ ...w, i })).filter((w) => w.start <= t + 0.15 && w.end >= Math.min(from, t - 1.2));
  const words = said.slice(-12);
  const quoted = words.length ? `"${words.map((w) => w.text).join(" ")}" (@${words[0]!.i}${words.length > 1 ? `..@${words.at(-1)!.i}` : ""})` : "";
  if (hold) return `the voice waits (pause @${hold.id})${quoted ? ` after ${quoted}` : ""}`;
  if (quoted) return quoted;
  return t < (c.timing.words[0]?.start ?? 0) ? "nothing yet; the voice has not started" : "nothing; the voice has finished";
}

/** What the scene's plan meant on screen (src/teaching-plan.ts keeps the whole plan): how it opens, and its steps in order. */
export interface Meant {
  opens: string;
  steps: { say: string; show: string; where: string; move: string }[];
}

/** Words as compared: lower case, letters and digits only. */
const plainWords = (s: string) => s.toLowerCase().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Where each step of the plan starts in the beat's narration: the time its `say` words begin, found whole and in order
 * in the timed words, each after the step before it; undefined for a step whose words are not said that way.
 */
export function stepStarts(steps: Meant["steps"], words: { text: string; start: number }[]): (number | undefined)[] {
  const said = words.map((w) => plainWords(w.text).join(""));
  let from = 0;
  return steps.map((s) => {
    const want = plainWords(s.say);
    if (!want.length) return undefined;
    for (let i = from; i + want.length <= said.length; i++) {
      if (want.every((w, j) => said[i + j] === w)) {
        from = i + 1;
        return words[i]!.start;
      }
    }
    return undefined;
  });
}

/**
 * Beside each frame, the step of the plan meant for that moment: when every step's words are found in the narration,
 * the last step whose words began by the frame's time (the plan's opening before the first); otherwise by order, the
 * first frame with the first step, the last frame with the last, those between spread in order. With the line that
 * says how they were matched first.
 */
export function meantAt(plan: Meant, words: { text: string; start: number }[], times: number[]): { head: string; lines: string[] } {
  const starts = stepStarts(plan.steps, words);
  const missing = starts.flatMap((s, i) => (s === undefined ? [i + 1] : []));
  const step = (i: number, how: string) => {
    const s = plan.steps[i]!;
    return `   Meant (step ${i + 1}${how}): show ${oneLine(s.show)}; where ${oneLine(s.where)}; move ${oneLine(s.move)}`;
  };
  if (!missing.length) {
    return {
      head: "Under each frame, the step of this scene's plan meant for that moment, found by when its say words begin in the narration.",
      lines: times.map((t) => {
        const i = starts.reduce<number>((at, s, k) => (s! <= t ? k : at), -1);
        return i < 0 ? `   Meant (before step 1's words, as the plan opens): ${oneLine(plan.opens)}` : step(i, `, from "${oneLine(plan.steps[i]!.say)}" at ${starts[i]!.toFixed(1)} s`);
      }),
    };
  }
  const n = plan.steps.length;
  return {
    head: `Under each frame, a step of this scene's plan, matched by order only: the say words of step${missing.length === 1 ? "" : "s"} ${missing.join(", ")} are not in the narration as said, so the plan's steps cannot be placed in time.`,
    lines: times.map((_, k) => step(times.length > 1 ? Math.round((k * (n - 1)) / (times.length - 1)) : 0, ", by order")),
  };
}

/** The share of the frame above the captions with anything in it, and of its lower half, on the layout check's grid. */
function filled(things: Thing[], scene: Scene, kept: Rect[]): { all: number; lower: number } {
  const W = scene.width;
  const H = scene.height;
  const [y0, y1] = [H * 0.047, H * 0.812];
  const [cols, rows] = [9, 16];
  const content = things.filter((t) => t.opacity >= 0.15 && !(t.kind === "shape" && area(t.box) > W * H * 0.8));
  let all = 0;
  let lower = 0;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const cell: Rect = { x0: (col * W) / cols, x1: ((col + 1) * W) / cols, y0: y0 + (r * (y1 - y0)) / rows, y1: y0 + ((r + 1) * (y1 - y0)) / rows };
      const used = content.some((t) => area(meet(t.box, cell)) > area(cell) * 0.15) || kept.some((k) => area(meet(k, cell)) > area(cell) * 0.15);
      if (used) {
        all++;
        if (r >= rows / 2) lower++;
      }
    }
  }
  return { all: all / (rows * cols), lower: lower / ((rows / 2) * cols) };
}

/**
 * Words that sit on a picture: by picture, the words, how much of it they cover with what they are drawn on (the card
 * or band of the same thing), and where on it they sit.
 */
function wordsOnPictures(things: Thing[], scene: Scene): string[] {
  const pictures = things.filter((t) => t.kind === "image" && t.opacity > 0.3 && area(t.box) > scene.width * scene.height * 0.01);
  const out: string[] = [];
  for (const p of pictures) {
    // The part of the picture in the frame is what a viewer sees of it.
    const seen = meet(p.box, { x0: 0, y0: 0, x1: scene.width, y1: scene.height });
    const over = things.filter((t) => t.order > p.order && t.opacity >= 0.5 && area(meet(t.box, seen)) > area(t.box) * 0.5);
    const texts = over.filter((t) => t.kind === "text");
    if (!texts.length) continue;
    // What the words are drawn on: a filled card or band over the picture that holds most of a line of them.
    const backs = over.filter((t) => t.kind === "shape" && t.filled && texts.some((x) => area(meet(x.box, t.box)) > area(x.box) * 0.5));
    const parts = [...texts, ...backs].map((t) => meet(t.box, seen));
    const box = parts.reduce<Rect>((b, r) => ({ x0: Math.min(b.x0, r.x0), y0: Math.min(b.y0, r.y0), x1: Math.max(b.x1, r.x1), y1: Math.max(b.y1, r.y1) }), parts[0]!);
    const covered = area(box) / Math.max(1, area(seen));
    const middle = ((box.y0 + box.y1) / 2 - seen.y0) / Math.max(1, seen.y1 - seen.y0);
    const where = middle < 1 / 3 ? "its top third" : middle > 2 / 3 ? "its bottom third" : "its middle third";
    const words = [...new Set(texts.map((t) => t.text ?? t.id))].map((w) => `"${w.slice(0, 30)}"`).slice(0, 3).join(", ");
    out.push(`words sit on the picture ${p.id}: ${words}, in ${where}, covering ${Math.max(1, Math.round(covered * 100))}% of what shows of it${backs.length ? " with what they are drawn on" : ""}`);
  }
  return out;
}

/**
 * One line of what the engine measures in a frame: how full the frame is above the captions and its lower half, and
 * any words cut by the edge, too small for a phone, on top of other words, on a picture, crossed by a line, in a colour
 * that may not read on what is right behind them or across the edge between two fills, a picture
 * hidden under a shape, a mostly empty or dimmed frame. The measurements the build and the viewer report already use.
 */
export function measuredAt(scene: Scene, frame: number, theme: Theme, beat: string): string {
  const things = inventory(scene, frame);
  const kept = keptAt(scene, frame);
  const fill = filled(things, scene, kept);
  const found = measureLayout(things, scene.width, scene.height, readOf(theme), false, kept).filter((f) => f.severity >= 2 && f.kind !== "empty");
  const crossed = measureCraftFrame(scene, frame, beat, frame / scene.fps, theme).issues.filter((i) => i.rule === "label-crossing").map((i) => i.text.replace(/\.$/, ""));
  const facts = [
    `fills ${Math.round(fill.all * 100)}% of the frame above the captions, ${Math.round(fill.lower * 100)}% of its lower half`,
    ...wordsOnPictures(things, scene),
    ...found.map((f) => f.note),
    ...(crossed.length ? [`a line crosses words: ${crossed.slice(0, 2).join("; ")}`] : []),
    ...wordsOnColorNotes(wordsOnColor(scene, frame, theme)),
  ];
  return `${facts.join("; ")}.`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The section of write_beat's answer.

export interface BeatFrames {
  /** The lines of the answer's section on the frames. */
  lines: string[];
  images: { mimeType: string; dataBase64: string }[];
  /** What to keep as waiting for `seen`; none when no frames could be shown. */
  shown?: FramesShown;
  ms: number;
}

const sec = (frame: number, fps: number) => `${(frame / fps).toFixed(1)} s`;

/** What changed at a moment, by the ids the agent wrote. */
const whatChanged = (m: Moment) => {
  const list = [...m.came.map((x) => `${x} comes in`), ...m.went.map((x) => `${x} goes`), ...m.moved.map((x) => `${x} moves or changes`)];
  return list.length ? `${list.slice(0, 3).join(", ")}${list.length > 3 ? ", and more" : ""}` : "a new state of the scene";
};

/**
 * The beat's frames at its own moments, rendered at phone size through the stills path the look tool uses, each with
 * its time, the words said then and what was measured, and the one question. A render that fails or runs too long is
 * said plainly, with the moments' words and measures still given.
 */
export async function beatFrames(c: SceneContext, source: string, built: Built & { scene: Scene }, folder: string, o: { writes: number; previous?: string; polish?: boolean; plan?: Meant; /** A fact about the whole beat, said just above the question. */ note?: string }): Promise<BeatFrames> {
  const started = Date.now();
  const scene = built.scene;
  const fps = scene.fps;
  const beat = c.scene.id;
  const job = sceneJob(c, folder);
  let starts: number[] = [];
  try {
    starts = parse(plainMoments(source, job.opts), kitKinds()).doc.states.map((s) => Math.max(0, when(s.at, job.opts.ctx)));
  } catch {
    // The moments are then read from what changes on screen alone.
  }
  const { moments, still } = keyMoments(scene, starts);
  let files: string[] | undefined;
  let trouble = "";
  try {
    // The width watch shows a phone's frames at; loaded here, as cut.ts imports the tools that import this.
    const { PHONE_TILE } = await import("./cut.ts");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`still not done after ${FRAMES_TIMEOUT_MS / 1000} s`)), FRAMES_TIMEOUT_MS)));
    try {
      files = await Promise.race([renderStills(await forStills(scene, c.assets?.root), built.theme, moments.map((m) => m.frame), folder, PHONE_TILE / scene.width), late]);
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    trouble = (e as Error).message.split("\n")[0]!.slice(0, 200);
  }
  const ms = Date.now() - started;
  // Beside each frame, what the scene's plan meant then, so what is seen is judged against what was meant.
  const meant = o.plan?.steps.length ? meantAt(o.plan, c.timing.words, moments.map((m) => m.frame / fps)) : undefined;
  const lines = moments.flatMap((m, k) => {
    const t = m.frame / fps;
    const what = m.why === "opens" ? "how it opens" : m.why === "ends" ? "how it ends, just before the cut" : `${whatChanged(m)} (from ${sec(m.from, fps)})`;
    const said = wordsAt(c, m.why === "changes" ? m.from / fps : t, t);
    const onIt = wordsOnScreen(inventory(scene, m.frame)).map((w) => `"${w.slice(0, 30)}"`).join(", ") || "no words";
    return [`${k + 1}. ${t.toFixed(1)} s, ${what}. Said: ${said}. On screen: ${onIt}. Measured: ${measuredAt(scene, m.frame, built.theme, beat)}`, ...(meant ? [meant.lines[k]!] : [])];
  });
  const stands = still.map(([a, b]) => {
    const said = c.timing.words.filter((w) => w.start < b / fps && w.end > a / fps).map((w) => w.text);
    return `- ${sec(a, fps)} to ${sec(b, fps)} nothing on screen changes${said.length ? `, while the voice says "${said.slice(0, 14).join(" ")}${said.length > 14 ? " ..." : ""}"` : ""}`;
  });
  const follows = o.previous ? `follow from ${o.previous}` : "open the video well";
  const head = files
    ? `What ${beat} shows at its own moments, at phone size: ${moments.length} frames below, in this order.`
    : `The frames of ${beat} could not be made this time (${trouble || "no reason given"}), so none are below; here is what was said and measured at its own moments. look shows it as the viewer will.`;
  const slow = files && ms > SLOW_FRAMES_MS ? [`These frames took ${(ms / 1000).toFixed(1)} s to make, slower than usual.`] : [];
  const planned = meant ? " and what its plan step meant" : "";
  const ask = files
    ? `Does each frame show what is being said at that moment${planned}, does it look good, and does it ${follows}? Before another beat is taken, say in seen one line a frame: what it shows against what is said${meant ? " and what was meant" : ""}, and what you will change, or that it fits and why. Rewriting ${beat} needs none.`
    : `Does each moment show what is being said${planned}, does it look good, and does it ${follows}?`;
  const images = files ? files.filter((f) => existsSync(f)).map((f) => ({ mimeType: "image/jpeg", dataBase64: jpegBase64(f) })) : [];
  return {
    lines: [head, ...slow, ...(meant ? [meant.head] : []), ...lines, ...(stands.length ? ["Where the picture stands still:", ...stands] : []), ...(o.note ? [o.note] : []), ask],
    images,
    ...(files && images.length ? { shown: { beat, writes: o.writes, frames: moments.map((m, k) => ({ t: Math.round((m.frame / fps) * 10) / 10, words: wordsAt(c, m.why === "changes" ? m.from / fps : m.frame / fps, m.frame / fps), file: files![k] })), ...(o.polish ? { polish: true } : {}), ms } } : {}),
    ms,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// What the agent saw, before the next beat.

/** The lines of `seen`, as an array or as one string a line each. */
export function seenLines(seen: unknown): string[] {
  const raw = Array.isArray(seen) ? seen.map(String) : typeof seen === "string" ? seen.split(/\n+/) : [];
  return raw.map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s*/, "").trim()).filter(Boolean);
}

/** The frames still waiting for the agent's word, when they gate a write: none in the polish turn for frames shown before it. */
function waiting(draft: FramesDraft, beats: string[]): FramesShown | undefined {
  const shown = draft.framesShown;
  if (!shown || !beats.includes(shown.beat)) return undefined;
  if (draft.review?.state === "polishing" && !shown.polish) return undefined;
  return shown;
}

/**
 * Before write_beat adds a beat or changes another: the refusal when the last beat's frames are not yet judged in
 * `seen`, or undefined when the write may go on (with the judgment kept). `target` is the beat being changed (none for a
 * new one); a call naming only a beat reads it and is never held. Writing the beat whose frames wait clears them.
 */
export function judgeBefore(draft: FramesDraft, input: Record<string, unknown>, target: string | undefined, beats: string[], o: { flags?: Partial<FeatureFlags>; env?: FeatureEnv } = {}): { refuse: string; images: { mimeType: string; dataBase64: string }[] } | undefined {
  if (!beatFramesOn(o.flags, o.env)) return undefined;
  const shown = waiting(draft, beats);
  if (!shown) {
    if (draft.framesShown && !beats.includes(draft.framesShown.beat)) delete draft.framesShown;
    return undefined;
  }
  const writes = ["narration", "cites", "visual", "onScreenText", "emphasis", "source", "depictions", "after", "remove", "seen"].some((k) => input[k] !== undefined);
  if (!writes) return undefined;
  const lines = seenLines(input.seen);
  if (lines.length) {
    const n = shown.frames.length;
    if (lines.length < n && target !== shown.beat) {
      return { refuse: `seen has ${lines.length} line${lines.length === 1 ? "" : "s"} for ${shown.beat}'s ${n} frames: say one line a frame (${shown.frames.map((f) => `${f.t.toFixed(1)} s`).join(", ")}), what it showed against what was said and what you'll change, or that it fits and why.`, images: [] };
    }
    (draft.judgments ??= []).push({ beat: shown.beat, writes: shown.writes, lines, frames: n, ...(shown.polish ? { polish: true } : {}), at: new Date().toISOString() });
    delete draft.framesShown;
    return undefined;
  }
  // Rewriting the beat whose frames wait is acting on what was seen; removing it leaves nothing to judge.
  if (target === shown.beat || input.remove === true) {
    if (target === shown.beat && input.remove === true) delete draft.framesShown;
    return undefined;
  }
  const images = shown.frames.flatMap((f) => (f.file && existsSync(f.file) ? [{ mimeType: "image/jpeg", dataBase64: jpegBase64(f.file) }] : []));
  const again = images.length ? ` Its frames are below again, at ${shown.frames.map((f) => `${f.t.toFixed(1)} s`).join(", ")}.` : "";
  return { refuse: `First say, in seen, what each frame of ${shown.beat} showed and what you'll change.${again}`, images };
}

/** Keeps the frames a write_beat just showed as waiting for `seen`, or clears what waited for that beat when none were shown. */
export function keepShown(draft: FramesDraft, beat: string, shown: FramesShown | undefined): void {
  if (shown) draft.framesShown = shown;
  else if (draft.framesShown?.beat === beat) delete draft.framesShown;
}

// ---------------------------------------------------------------------------------------------------------------------
// What the tool and the pages say of it, while the switch is on.

/** write_beat's description, with what comes back and what is asked, while the switch is on. */
export const BEAT_FRAMES_TOOL =
  " A beat whose picture builds comes back as phone-size frames at its own moments, each with the words said then and what was measured; before another beat is added or changed, say in seen what each showed and what you'll change.";

/** write_beat's `seen` field. */
export const SEEN_FIELD = {
  type: "string",
  description: "What the last beat's frames showed: one line a frame, what it shows against what is said, and what you will change, or that it fits and why. Needed before another beat is added or changed; rewriting that beat needs none.",
} as const;

/**
 * Makes a tool's description and input schema say what comes back and what is asked while the switch is on, and read
 * as before while it is off: both are read each time the tools are listed.
 */
export function describeBeatFrames(tool: { description: string; inputSchema: Record<string, unknown> }): void {
  const description = tool.description;
  const schema = tool.inputSchema as { properties?: Record<string, unknown> };
  // Read when listed, never at import: this module and the tools' import each other.
  Object.defineProperty(tool, "description", { get: () => `${description}${beatFramesOn() ? BEAT_FRAMES_TOOL : ""}`, enumerable: true, configurable: true });
  Object.defineProperty(tool, "inputSchema", { get: () => (beatFramesOn() ? { ...schema, properties: { ...schema.properties, seen: SEEN_FIELD } } : schema), enumerable: true, configurable: true });
}

/** The make-a-video page's step on looking, as it reads with the switch on, and as it reads without, whatever its number. */
export const LOOK_STEP_ON =
  "**See each beat as you go.** A beat that builds comes back as frames at its own moments with what is said then; before the next, say in `seen` what each showed and what you'll change.";
export const LOOK_STEP_OFF =
  "**Look at scenes as you go**, above all the one that carries the idea. A build's measures say what the engine can count; only stills and strips show whether the thing is on screen when it is named.";

/** The make-a-video page as the switch has it: its step on looking, with or without the frames and `seen`. */
export const withLookStep = (page: string, flags?: Partial<FeatureFlags>, env?: FeatureEnv) => (beatFramesOn(flags, env) ? page : page.replace(LOOK_STEP_ON, LOOK_STEP_OFF));
