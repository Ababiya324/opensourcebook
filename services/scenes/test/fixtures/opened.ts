/**
 * A draft whose agent already opened the page on designing from the idea and planned the video, so its first beat is
 * taken (test/design-page.test.ts tests the page's refusal, test/teaching-plan.test.ts the plan's).
 */
import { emptyMaking } from "../../src/making.ts";
import { emptyDraft, type Draft } from "../../src/tools.ts";

export const openedDraft = (): Draft => ({ ...emptyDraft(), made: { ...emptyMaking(), designPage: "read_skill" }, ...plannedDraft() });

/** One step of a scene plan, every part filled in. */
export const step = (say: string, show: string, more: Partial<Record<"where" | "move" | "why", string>> = {}) => ({
  say,
  show,
  where: more.where ?? "In the middle of the board, nothing else on it yet.",
  move: more.move ?? "Drawn on slowly as the voice says it, then held still.",
  why: more.why ?? "The viewer sees the thing as it is named.",
});

/** A scene plan with every field, its steps given or one step. */
export const scenePlan = (steps = [step("Here it is.", "The one thing, drawn large.")], more: Partial<Record<"opens" | "chosen" | "turnedDown" | "pace" | "leaves", string>> = {}) => ({
  opens: more.opens ?? "The board is empty.",
  steps,
  chosen: more.chosen ?? "A plain drawing of the thing itself.",
  turnedDown: more.turnedDown ?? "A chart, which hides the thing behind numbers.",
  pace: more.pace ?? "Slow throughout.",
  leaves: more.leaves ?? "The drawing stays for the next scene.",
});

/** A video plan with every field and the scenes given. */
export const videoPlan = (scenes: { idea: string; needs?: string; newTerms?: string[] }[], more: Partial<Record<"viewer" | "goal" | "path" | "leftOut" | "carries", string>> = {}) => ({
  viewer: more.viewer ?? "Someone who has never used a lever.",
  goal: more.goal ?? "They can say why a long arm lifts a heavy load.",
  path: more.path ?? "A real bar first, then one slow pushed case, then the rule said quickly.",
  leftOut: more.leftOut ?? "The maths of torque, which the goal does not need.",
  carries: more.carries ?? "The bar and its fulcrum stay on the board.",
  scenes,
});

/** A video plan of one scene, with that scene's plan: enough for write_beat to take any beat. */
export const plannedDraft = (): Pick<Draft, "videoPlan" | "scenePlans"> => ({ videoPlan: videoPlan([{ idea: "The one idea." }]), scenePlans: { 1: scenePlan() } });

/** The calls that plan a video of two scenes, as an agent would send them before its first beat. */
export const PLAN_CALLS: [string, Record<string, unknown>][] = [
  ["plan_video", videoPlan([{ idea: "A lever is a bar on a fulcrum.", newTerms: ["fulcrum"] }, { idea: "A long arm trades distance for force.", needs: "the lever" }])],
  ["plan_scene", { scene: 1, ...scenePlan([step("A lever is a bar on a fulcrum.", "A long bar on a small triangle, the bar four times the triangle's width.")]) }],
  ["plan_scene", { scene: 2, ...scenePlan([step("Push the long arm down.", "A hand pressing the long end; the load near the fulcrum rises.", { where: "On the bar left by scene 1.", move: "The bar tips slowly." })], { opens: "The bar on its fulcrum from scene 1." }) }],
];
