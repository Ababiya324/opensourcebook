/**
 * The video is planned before it is drawn: first the whole video, then each scene, then the scenes are written.
 *
 * `plan_video` keeps, each in its own field, who is watching and what they already have, what they can do or see at the
 * end, how the ideas build across the video, what is left out, what carries across scenes, and the scenes in order, each
 * with its one new idea, what it needs from earlier scenes and the terms it first uses. `plan_scene` keeps one scene's
 * plan, by its number in the video plan, step by step: every change the viewer sees is a step with its spoken words,
 * what is shown, where, how it moves and why. The shape asks for the detail; the checks are only that every field is
 * there and not empty, under sane caps, never what a plan says or how long it is. Both can be sent again at any time.
 * `write_beat` takes no scene until the video plan exists and every scene in it has a plan; that check is existence
 * only. The owner decided this as a named exception to "no gates on the agent". Each taken beat's answer carries its
 * scene's plan and the next one's. The examples come in the answers, as written in the slices of the video's style:
 * the first `about_video` ends with every slice's whole-video plan, so the agent sees a whole plan before it writes
 * its own; the first taken `plan_video` ends with every scene plan of the slice whose plans are shortest and one whole
 * scene plan from each other slice, so it sees how fully a step is written; the answer that completes the plans then
 * ends, once, with each slice's first coded scene's narration and code, so it sees what a plan became as drawing
 * starts. A style without slices adds nothing. A taken beat's answer also says what the viewer has by its scene, read
 * from the video plan's ideas and new terms, and a frame it shows stands beside its plan's step (src/beat-frames.ts); a
 * carry-on turn is told the plans again (src/prompt.ts). All of it is behind the `teachingPlan` switch; off, nothing
 * here is offered or checked.
 */
import { featureEnabled, type FeatureEnv, type FeatureFlags } from "./features.ts";
import { slices, type Slice } from "./skills.ts";
import type { Draft, Tool, ToolAnswer, ToolContext } from "./tools.ts";

/** One scene of the video plan. */
export interface PlannedScene {
  idea: string;
  needs?: string;
  /** Terms first used in this scene. */
  newTerms?: string[];
}

/** The whole video's plan, a field for each part, and the scenes in order. */
export interface VideoPlan {
  viewer: string;
  goal: string;
  path: string;
  leftOut: string;
  carries: string;
  scenes: PlannedScene[];
}

/** One change the viewer sees. */
export interface PlanStep {
  say: string;
  show: string;
  where: string;
  move: string;
  why: string;
}

/** One scene's plan, step by step. */
export interface ScenePlan {
  opens: string;
  steps: PlanStep[];
  chosen: string;
  turnedDown: string;
  pace: string;
  leaves: string;
}

/** What this module keeps in the job's draft. */
export interface PlanDraft {
  videoPlan?: VideoPlan;
  /** Each scene's plan, by its number in the video plan (1 is the first). */
  scenePlans?: Record<string, ScenePlan>;
  /** True once an about_video answer carried the example video plans, so they are shown only once. */
  exampleVideoPlansShown?: boolean;
  /** True once a plan_video answer carried the example scene plans, so they are shown only once. */
  examplePlansShown?: boolean;
  /** True once the answer that completed the plans carried the example scenes' code, so it is shown only once. */
  exampleCodeShown?: boolean;
}

export const teachingPlanOn = (flags?: Partial<FeatureFlags>, env?: FeatureEnv) => featureEnabled("teachingPlan", flags, env);

/** The page on planning, opened with read_skill. */
export const PLANNING_PAGE = "teaching/references/planning.md";

/** Sane upper sizes, never a judgment of what a plan says; there is no lower size beyond "not empty". */
export const PLAN_CAP = { videoField: 4_000, idea: 1_000, needs: 1_000, newTerms: 24, term: 200, steps: 24, part: 1_200 };

/** The video plan's fields in order, with how each is labelled when printed and asked for. */
const VIDEO_FIELDS = [
  ["viewer", "Viewer", "who is watching and what they already have"],
  ["goal", "Goal", "what they can do or see at the end"],
  ["path", "Path", "how the ideas build across the video: what is concrete first, where the one slow fully worked case is, what goes faster after it, the order new terms arrive"],
  ["leftOut", "Left out", "what is left out and why"],
  ["carries", "Carries", "what stays on screen or returns across scenes"],
] as const satisfies readonly (readonly [keyof VideoPlan, string, string])[];

const STEP_FIELDS = [
  ["say", "Say", "the spoken words that start this step"],
  ["show", "Show", "what appears or is acted on, what it looks like, and its rough size next to other things"],
  ["where", "Where", "where it sits next to what is already on screen (beside, under, in line with, between), in words, not pixel numbers"],
  ["move", "Move", "how it arrives, moves or changes into something else, and how fast"],
  ["why", "Why", "why this helps the viewer at this moment; a teaching principle named only where it decided something"],
] as const satisfies readonly (readonly [keyof PlanStep, string, string])[];

const SCENE_FIELDS_BEFORE = [["opens", "Opens", "what is already on screen at the first frame (what the last scene left), or that the board is empty"]] as const;
const SCENE_FIELDS_AFTER = [
  ["chosen", "Chosen", "the way of showing this idea that was chosen"],
  ["turnedDown", "Turned down", "one way of showing it that was turned down, and why"],
  ["pace", "Pace", "where the scene is slow and where it speeds up"],
  ["leaves", "Leaves", "what stays on screen for the next scene"],
] as const satisfies readonly (readonly [keyof ScenePlan, string, string])[];

const fail = (text: string): ToolAnswer => ({ text, isError: true });
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const record = (v: unknown) => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const pageLine = () => {
  const [skill, ...rest] = PLANNING_PAGE.split("/");
  return `The page on planning is read_skill ${skill} ${rest.join("/")}.`;
};

/** A labelled line; the lines after the first of a value that has several sit under it. */
const labelled = (label: string, value: string, indent = "") => `${indent}${label}: ${value.trim().split("\n").join(`\n${indent}${" ".repeat(label.length + 2)}`)}`;

/** The scene numbers of the video plan that have no scene plan yet, in order. */
export function unplanned(draft: PlanDraft): number[] {
  const count = draft.videoPlan?.scenes.length ?? 0;
  return Array.from({ length: count }, (_, i) => i + 1).filter((n) => !draft.scenePlans?.[n]);
}

/** True when there is a video plan and every scene in it has a scene plan. */
export const allPlanned = (draft: PlanDraft) => !!draft.videoPlan && unplanned(draft).length === 0;

const sceneLine = (n: number, s: PlannedScene) => `${n}. ${s.idea}${s.needs ? ` (needs: ${s.needs})` : ""}${s.newTerms?.length ? ` (new terms: ${s.newTerms.join(", ")})` : ""}`;

/** The video plan's own fields, one labelled line each. */
export function videoPlanText(v: VideoPlan, indent = ""): string {
  return VIDEO_FIELDS.map(([key, label]) => labelled(label, String(v[key] ?? ""), indent)).join("\n");
}

/** A scene plan in full: its fields as labelled lines, its steps numbered with their five parts on labelled lines. */
export function scenePlanText(plan: ScenePlan, indent = ""): string {
  // A plan saved before plans had fields is its words as they were.
  if (typeof plan === "string") return (plan as string).trim().split("\n").map((l) => indent + l).join("\n");
  const steps = (plan.steps ?? []).flatMap((s, i) => {
    const head = `${indent}${i + 1}. `;
    const under = indent + " ".repeat(head.length - indent.length);
    return STEP_FIELDS.map(([key, label], j) => (j === 0 ? head + labelled(label, s[key], under).slice(under.length) : labelled(label, s[key], under)));
  });
  return [
    ...SCENE_FIELDS_BEFORE.map(([key, label]) => labelled(label, plan[key], indent)),
    `${indent}Steps:`,
    ...steps,
    ...SCENE_FIELDS_AFTER.map(([key, label]) => labelled(label, plan[key], indent)),
  ].join("\n");
}

/** A scene plan in short: what it opens on, each step as its words and what is shown, what it leaves. */
export function scenePlanBrief(plan: ScenePlan): string {
  if (typeof plan === "string") return (plan as string).trim();
  const one = (s: string) => s.replace(/\s+/g, " ").trim();
  return [
    labelled("Opens", one(plan.opens)),
    ...(plan.steps ?? []).map((s, i) => `${i + 1}. "${one(s.say)}" / ${one(s.show)}`),
    labelled("Leaves", one(plan.leaves)),
  ].join("\n");
}

/** The video plan and every scene plan together, in full: what the read-through and the person's approval show. */
export function plansText(draft: PlanDraft): string {
  const v = draft.videoPlan;
  if (!v) return "";
  return [
    "The video plan:",
    videoPlanText(v),
    "",
    "Scenes:",
    ...v.scenes.flatMap((s, i) => {
      const plan = draft.scenePlans?.[i + 1];
      return [sceneLine(i + 1, s), plan ? scenePlanText(plan, "   ") : "   (no scene plan yet)", ""];
    }),
  ].join("\n").trim();
}

/**
 * Why write_beat cannot take a scene yet, in one or two lines; empty when it can. Empty with the switch off, and for a
 * draft that already has beats and was never planned (made before the switch), which is never refused.
 */
export function planOwed(draft: Draft & PlanDraft): string {
  if (!teachingPlanOn()) return "";
  if (!draft.videoPlan) {
    if (draft.script?.scenes.length) return "";
    return "No scene is written before the video is planned. Send plan_video first (the whole video and its scenes), then plan_scene for each scene; then send this beat again.";
  }
  const owed = unplanned(draft);
  if (!owed.length) return "";
  return `No scene is written before every scene in the video plan has its plan. Still to plan with plan_scene: ${owed.map((n) => `scene ${n}`).join(", ")}. Then send this beat again.`;
}

/** The scene number in the video plan of a beat (the Nth beat is scene N), or 0 when it is none. */
const sceneOfBeat = (draft: Draft & PlanDraft, beatId: string) => {
  const n = (draft.script?.scenes.findIndex((s) => s.id === beatId) ?? -1) + 1;
  return n > 0 && n <= (draft.videoPlan?.scenes.length ?? 0) ? n : 0;
};

/** The plan of the scene a beat is, while the switch is on; none for a beat that is no planned scene, or a plan saved before plans had fields. */
export function planOfBeat(draft: Draft & PlanDraft, beatId: string): ScenePlan | undefined {
  if (!teachingPlanOn() || !draft.videoPlan) return undefined;
  const plan = draft.scenePlans?.[sceneOfBeat(draft, beatId)];
  return plan && typeof plan === "object" ? plan : undefined;
}

/** True when a text has the term as a whole word or phrase, in any case. */
const hasTerm = (text: string, term: string) => new RegExp(`(?<![\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text);

/**
 * What the viewer has by scene `n`, read from the video plan alone: what they came with, then each earlier scene's idea
 * and new terms; then what scene `n` needs, for the writer to hold against that list. A term the plan first introduces
 * in a later scene, found as a whole word in this scene's narration, idea or needs, is said as a note. Nothing else is
 * matched: whether a need is met is the writer's to judge.
 */
export function viewerLedger(v: VideoPlan, n: number, narration = ""): string {
  const scene = v.scenes[n - 1];
  if (!scene) return "";
  const first = new Map<string, { term: string; at: number }>();
  v.scenes.forEach((s, i) => s.newTerms?.forEach((term) => first.has(term.toLowerCase()) || first.set(term.toLowerCase(), { term, at: i + 1 })));
  const places: [string, string][] = [["this beat's narration", narration], ["its idea", scene.idea], ["what it needs", scene.needs ?? ""]];
  const early = [...first.values()]
    .filter(({ at }) => at > n)
    .flatMap(({ term, at }) => {
      const where = places.filter(([, text]) => text && hasTerm(text, term)).map(([name]) => name);
      return where.length ? [`- "${term}" is in ${where.join(" and ")}, but the plan first introduces it in scene ${at}.`] : [];
    });
  return [
    `What the viewer has before scene ${n}, by the video plan:`,
    labelled("- What they came with", v.viewer),
    ...v.scenes.slice(0, n - 1).map((s, i) => `- From ${sceneLine(i + 1, { idea: s.idea, ...(s.newTerms ? { newTerms: s.newTerms } : {}) }).replace(/^(\d+)\. /, "scene $1: ")}`),
    scene.needs
      ? `${labelled(`Scene ${n} needs`, scene.needs)}\nIs each of those in the list above? One that is not is given by no earlier scene: give it in this scene, or plan it into an earlier one.`
      : `Scene ${n} needs nothing from earlier scenes, by the plan.`,
    ...(early.length ? ["Note, on the order of new terms:", ...early] : []),
  ].join("\n");
}

/**
 * What a taken beat's answer ends with: the plan of the scene it is (the Nth beat is scene N), in full, what the viewer
 * has by then from the video plan, and the next scene's plan in short. Empty when the beat is not a planned scene.
 */
export function plansBeside(draft: Draft & PlanDraft, beatId: string): string[] {
  if (!teachingPlanOn() || !draft.videoPlan) return [];
  const at = draft.script?.scenes.findIndex((s) => s.id === beatId) ?? -1;
  const n = at + 1;
  const plan = n > 0 ? draft.scenePlans?.[n] : undefined;
  if (!plan) return [];
  const next = draft.scenePlans?.[n + 1];
  return [
    `This beat is scene ${n} of the plan. Its plan:\n${scenePlanText(plan)}`,
    viewerLedger(draft.videoPlan, n, draft.script?.scenes[at]?.narration ?? ""),
    ...(next ? [`Next, scene ${n + 1}'s plan, in short:\n${scenePlanBrief(next)}`] : []),
  ].filter(Boolean);
}

/**
 * When the person asked to approve the plan and every scene now has one: the plans become the text they approve, and
 * the video pauses. True when it should.
 */
export function readyForApproval(ctx: ToolContext): boolean {
  const d = ctx.draft as Draft & PlanDraft;
  if (!ctx.request.approveScenes || d.sceneListApproved || !allPlanned(d)) return false;
  d.sceneList = plansText(d);
  return true;
}

/** The video's style as it stands (styleOf in tools.ts, which this module cannot import without a cycle). */
const styleNow = (ctx: ToolContext) => (ctx.request.style !== "auto" ? ctx.request.style : (ctx.draft.style ?? ctx.draft.script?.style ?? ctx.styles[0]?.id ?? ""));

/** The slice's scene plans in order, by scene number. */
const plansInOrder = (s: Slice) => Object.entries(s.plans).map(([n, plan]) => [Number(n), plan] as const).sort(([a], [b]) => a - b);

/**
 * Every slice's whole-video plan for the style, as written there, after one line saying they are examples on other
 * topics. Empty for a style whose slices mark none.
 */
export function exampleVideoPlans(style: string): string[] {
  const own = slices(style).filter((s) => s.videoPlan);
  if (!own.length) return [];
  return [
    `Before you plan this video with plan_video: how other videos in the ${style} style were planned, each on a topic unrelated to yours. They are examples, not a template. Learn from them the shape of a whole-video plan and how much it decides before anything is drawn; do not copy their subject, their scenes, their wording or how many scenes they have.`,
    ...own.map((s) => [`The video plan of "${s.title}", as sent to plan_video (the whole video is read_skill make-a-video ${s.path}):`, "", s.videoPlan!].join("\n")),
  ];
}

/**
 * What the about_video answer ends with, once per job with the switch on: every slice's whole-video plan for the
 * style. Not marked shown while the style has none, so a later style with some still shows them.
 */
export function videoPlansAfterAbout(draft: Draft & PlanDraft, style: string): string[] {
  if (!teachingPlanOn() || draft.exampleVideoPlansShown) return [];
  const shown = exampleVideoPlans(style);
  if (shown.length) draft.exampleVideoPlansShown = true;
  return shown;
}

/**
 * The example scene plans of the style, as written in its slices: every scene plan of the slice whose plans are
 * shortest in all, and one whole scene plan from each other slice (the first scene that has code in it). Empty for a
 * style without slices.
 */
export function examplePlans(style: string): string[] {
  const all = slices(style).filter((s) => s.plans[s.scenes[0]!.scene]);
  if (!all.length) return [];
  const size = (s: Slice) => Object.values(s.plans).join("").length;
  const whole = all.reduce((a, b) => (size(b) < size(a) ? b : a));
  return all.map((s) => {
    if (s === whole)
      return [
        `From another video, on ${s.title}: the plan of every one of its scenes, in order, as each was sent to plan_scene. It is one example among many, on another subject: what to take from it is how fully each step is written and how each scene opens on what the one before it left, not what it says. The whole video is read_skill make-a-video ${s.path}.`,
        ...plansInOrder(s).flatMap(([n, plan]) => ["", `Scene ${n}:`, plan]),
      ].join("\n");
    return [
      `From another video, on ${s.title}: the plan of one of its scenes, as sent to plan_scene. It is one example among many, on another subject: what to take from it is how fully each step is written, not what it says. The whole video is read_skill make-a-video ${s.path}.`,
      "",
      s.plans[s.scenes[0]!.scene]!,
    ].join("\n");
  });
}

/**
 * The first scene with code in each slice, whose plan examplePlans showed, as written there: per slice, a line on what
 * it is, then its narration line and its scene code exactly as there. Empty for a style without slices.
 */
export function exampleCode(style: string): string[] {
  return slices(style).flatMap((s) => {
    const scene = s.scenes[0]!;
    if (!s.plans[scene.scene]) return [];
    return [
      `The scene whose plan you were shown, from the video on ${s.title}, as it was then written: its words, and the picture made from that plan. One example among many, on another subject: what to take from it is how each step of the plan became something drawn and moved on its words, not its subject.`,
      "",
      `Scene ${scene.scene} narration: "${scene.narration}"`,
      "",
      "```scene",
      scene.source.replace(/\n?$/, "\n") + "```",
    ].join("\n");
  });
}

/** A required text field: its value, or what is wrong with it pushed onto `problems`. */
function field(problems: string[], where: string, v: unknown, cap: number): string {
  const s = text(v);
  if (!s) problems.push(`${where} is missing or empty.`);
  else if (s.length > cap) problems.push(`${where}: at most ${cap} characters.`);
  return s;
}

const str = (description: string) => ({ type: "string", description });

export const planVideo: Tool = {
  name: "plan_video",
  description:
    "Plan the whole video before any scene is written. Every field is required and in your own words: viewer, goal, path, leftOut, carries. In scenes, the scenes in order, each with the one new idea it brings, what it needs from earlier scenes, and the terms it is the first to use. Send it again any time to change it; scene plans of scenes still in it are kept. Scenes are written once the video and each of its scenes have a plan.",
  inputSchema: {
    type: "object",
    properties: {
      ...Object.fromEntries(VIDEO_FIELDS.map(([key, , about]) => [key, str(`${about[0]!.toUpperCase()}${about.slice(1)}.`)])),
      scenes: {
        type: "array",
        description: "The scenes in order.",
        items: {
          type: "object",
          properties: {
            idea: str("The one new idea of this scene."),
            needs: str("What it needs from earlier scenes, if anything."),
            newTerms: { type: "array", items: { type: "string" }, description: "The terms first used in this scene, if any." },
          },
          required: ["idea"],
        },
      },
    },
    required: [...VIDEO_FIELDS.map(([key]) => key), "scenes"],
  },
  async run(input, ctx) {
    const d = ctx.draft as Draft & PlanDraft;
    const problems: string[] = [];
    const fields = Object.fromEntries(VIDEO_FIELDS.map(([key]) => [key, field(problems, key, input[key], PLAN_CAP.videoField)])) as Pick<VideoPlan, (typeof VIDEO_FIELDS)[number][0]>;
    const list = Array.isArray(input.scenes) ? input.scenes : [];
    const max = ctx.request.limits.maxScenes;
    if (!list.length) problems.push("scenes: at least one scene, each with its idea.");
    else if (list.length > max) problems.push(`scenes: at most ${max}.`);
    const scenes = list.map((item, i): PlannedScene => {
      const s = record(item) ?? {};
      const idea = field(problems, `scene ${i + 1}: idea`, s.idea, PLAN_CAP.idea);
      const needs = text(s.needs);
      if (needs.length > PLAN_CAP.needs) problems.push(`scene ${i + 1}: needs of at most ${PLAN_CAP.needs} characters.`);
      let newTerms: string[] = [];
      if (s.newTerms !== undefined) {
        if (!Array.isArray(s.newTerms)) problems.push(`scene ${i + 1}: newTerms is a list of terms.`);
        else {
          newTerms = s.newTerms.map(text).filter(Boolean);
          if (newTerms.length > PLAN_CAP.newTerms) problems.push(`scene ${i + 1}: at most ${PLAN_CAP.newTerms} new terms.`);
          if (newTerms.some((t) => t.length > PLAN_CAP.term)) problems.push(`scene ${i + 1}: each new term at most ${PLAN_CAP.term} characters.`);
        }
      }
      return { idea, ...(needs ? { needs } : {}), ...(newTerms.length ? { newTerms } : {}) };
    });
    if (problems.length) return fail(["Not taken:", ...problems.map((p) => `- ${p}`)].join("\n"));
    ctx.step("Planning the video");
    d.videoPlan = { ...fields, scenes };
    // Scene plans of scenes that are still in the plan are kept.
    if (d.scenePlans) for (const k of Object.keys(d.scenePlans)) if (Number(k) > scenes.length) delete d.scenePlans[k];
    const pause = readyForApproval(ctx);
    const shown = d.examplePlansShown ? [] : examplePlans(styleNow(ctx));
    if (shown.length) d.examplePlansShown = true;
    ctx.save();
    const owed = unplanned(d);
    return {
      text: [
        "The video plan is saved:",
        videoPlanText(d.videoPlan),
        "",
        "Its scenes:",
        ...scenes.map((s, i) => sceneLine(i + 1, s)),
        "",
        pause
          ? "Every scene has its plan. The video pauses here until the person approves it."
          : owed.length
            ? `Next, plan scene ${owed[0]} with plan_scene, one step for every change the viewer sees. ${pageLine()}`
            : "Every scene still has its plan; send plan_scene for any scene whose plan should change.",
        ...shown.flatMap((e) => ["", e]),
      ].join("\n"),
    };
  },
};

export const planScene: Tool = {
  name: "plan_scene",
  description:
    "Plan one scene of the video plan before it is written, by its number there. Write it so that someone else could draw the scene from it without asking anything: one step for every change the viewer sees, in order, each with say, show, where, move and why all filled in. Also what is on screen at the first frame (opens), the way of showing it you chose and one you turned down, where it is slow and where it speeds up, and what it leaves for the next scene. Every field is required. Sending it again replaces the scene's plan.",
  inputSchema: {
    type: "object",
    properties: {
      scene: { type: "number", description: "The scene's number in the video plan, 1 for the first." },
      ...Object.fromEntries(SCENE_FIELDS_BEFORE.map(([key, , about]) => [key, str(`${about[0]!.toUpperCase()}${about.slice(1)}.`)])),
      steps: {
        type: "array",
        description: `The steps in order, one for every change the viewer sees (at most ${PLAN_CAP.steps}).`,
        items: {
          type: "object",
          properties: Object.fromEntries(STEP_FIELDS.map(([key, , about]) => [key, str(`${about[0]!.toUpperCase()}${about.slice(1)}.`)])),
          required: STEP_FIELDS.map(([key]) => key),
        },
      },
      ...Object.fromEntries(SCENE_FIELDS_AFTER.map(([key, , about]) => [key, str(`${about[0]!.toUpperCase()}${about.slice(1)}.`)])),
    },
    required: ["scene", ...SCENE_FIELDS_BEFORE.map(([key]) => key), "steps", ...SCENE_FIELDS_AFTER.map(([key]) => key)],
  },
  async run(input, ctx) {
    const d = ctx.draft as Draft & PlanDraft;
    if (!d.videoPlan) return fail("There is no video plan yet. Send plan_video first, with the whole video and its scenes; then plan each scene.");
    const count = d.videoPlan.scenes.length;
    const n = Number(input.scene);
    if (!Number.isInteger(n) || n < 1 || n > count) return fail(`There is no scene ${String(input.scene ?? "")} in the video plan; it has scenes 1 to ${count}. Send plan_video again to add one.`);
    const problems: string[] = [];
    const [opens] = SCENE_FIELDS_BEFORE.map(([key]) => field(problems, key, input[key], PLAN_CAP.part));
    const list = Array.isArray(input.steps) ? input.steps : undefined;
    if (!list) problems.push(`steps is missing: an ordered list of steps, each with ${STEP_FIELDS.map(([k]) => k).join(", ")}.`);
    else if (!list.length) problems.push("steps: at least one step.");
    else if (list.length > PLAN_CAP.steps) problems.push(`steps: at most ${PLAN_CAP.steps}.`);
    const steps = (list ?? []).slice(0, PLAN_CAP.steps).map((item, i) => {
      const s = record(item);
      if (!s) {
        problems.push(`step ${i + 1} is not a step: send it with ${STEP_FIELDS.map(([k]) => k).join(", ")}.`);
        return undefined;
      }
      return Object.fromEntries(STEP_FIELDS.map(([key]) => [key, field(problems, `step ${i + 1}: ${key}`, s[key], PLAN_CAP.part)])) as unknown as PlanStep;
    });
    const after = Object.fromEntries(SCENE_FIELDS_AFTER.map(([key]) => [key, field(problems, key, input[key], PLAN_CAP.part)])) as Pick<ScenePlan, (typeof SCENE_FIELDS_AFTER)[number][0]>;
    if (problems.length) return fail([`Scene ${n}'s plan is not taken:`, ...problems.map((p) => `- ${p}`)].join("\n"));
    ctx.step(`Planning scene ${n}`);
    const wasOwed = unplanned(d);
    const changed = !!d.scenePlans?.[n];
    (d.scenePlans ??= {})[n] = { opens: opens!, steps: steps as PlanStep[], ...after };
    const pause = readyForApproval(ctx);
    ctx.save();
    const owed = unplanned(d);
    const saved = `Scene ${n}'s plan is ${changed ? "changed" : "saved"}:\n${scenePlanText(d.scenePlans[n]!)}\n`;
    if (owed.length) return { text: `${saved}\nNext, plan scene ${owed[0]} with plan_scene.` };
    // The last scene planned: every plan together, to read once as the viewer.
    if (wasOwed.length) {
      const code = d.examplePlansShown && !d.exampleCodeShown ? exampleCode(styleNow(ctx)) : [];
      if (code.length) {
        d.exampleCodeShown = true;
        ctx.save();
      }
      return {
        text: [
          `Scene ${n}'s plan is ${changed ? "changed" : "saved"}. Every scene has its plan now:`,
          "",
          plansText(d),
          "",
          "Read them once as the viewer would, from the start: does anything repeat, and does any scene need something no earlier scene gave? Send plan_scene again for any scene to change it.",
          pause ? "The video pauses here until the person approves this plan." : "Then write the scenes with write_beat, scene 1 first.",
          ...code.flatMap((e) => ["", e]),
        ].join("\n"),
      };
    }
    return { text: `${saved}${pause ? "\nThe video pauses here until the person approves this plan." : ""}` };
  },
};

export const PLAN_TOOLS: Tool[] = [planVideo, planScene];
