/**
 * The teaching plan (src/teaching-plan.ts): the whole video, then each scene, planned before any scene is written,
 * in that order, by the tools; each plan can be sent again; each taken beat ends with its scene's plan and the next
 * one's; with the person's approval asked, the plans are what they approve. All behind the `teachingPlan` switch.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Connector } from "../src/connector.ts";
import { Jobs, view } from "../src/jobs.ts";
import { emptyMaking } from "../src/making.ts";
import { DEFAULT_LIMITS, FIXED } from "../src/script.ts";
import { listStyles } from "../src/styles.ts";
import { callTool, emptyDraft, listing, pausesForApproval, type Draft, type ToolContext } from "../src/tools.ts";
import { PLAN_CAP, PLAN_TOOLS, viewerLedger } from "../src/teaching-plan.ts";
import { slices } from "../src/skills.ts";
import { silentVoice } from "../src/voice.ts";
import { scenePlan, step, videoPlan } from "./fixtures/opened.ts";
import { passages } from "./fixtures/scenes.ts";

const request = { id: "plan-1", title: "Levers", brief: "How a lever lifts", assumes: [], frame: { width: 1080, height: 1920 }, style: "auto", passages, limits: DEFAULT_LIMITS };
const opened = (): Draft => ({ ...emptyDraft(), made: { ...emptyMaking(), designPage: "read_skill" } });
const context = (draft = opened(), req: typeof request & { approveScenes?: boolean } = request): ToolContext => ({ draft, request: req, folder: tmpdir(), styles: listStyles(), voice: silentVoice(), save: () => undefined, step: () => undefined });
const beat = (narration: string) => ({ narration, visual: "A bar resting on a small triangle, a load at one end." });
const twoScenes = videoPlan([{ idea: "A lever is a bar on a fulcrum.", newTerms: ["fulcrum"] }, { idea: "A long arm trades distance for force.", needs: "the lever" }]);
/** A scene plan of one step whose words are `say`. */
const said = (say: string) => scenePlan([step(say, "A bar on a small triangle.")]);

async function withEnv<T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}
const on = <T>(fn: () => Promise<T>) => withEnv({ SCENES_DISABLE: undefined, SCENES_ONLY: undefined }, fn);
const off = <T>(fn: () => Promise<T>) => withEnv({ SCENES_DISABLE: "teachingPlan", SCENES_ONLY: undefined }, fn);

test("the chain: video plan, then each scene's plan, then the scenes, each refusal naming what is owed", () =>
  on(async () => {
    const ctx = context();
    const first = await callTool("write_beat", beat("A lever is a bar."), ctx);
    assert.equal(first.isError, true);
    assert.match(first.text, /plan_video/);
    const early = await callTool("plan_scene", { scene: 1, ...said("One step.") }, ctx);
    assert.equal(early.isError, true);
    assert.match(early.text, /no video plan yet.*plan_video/s);
    assert.equal((await callTool("plan_video", { ...twoScenes, scenes: [] }, ctx)).isError, true);
    assert.equal((await callTool("plan_video", { ...twoScenes, goal: "" }, ctx)).isError, true);
    assert.equal((await callTool("plan_video", { ...twoScenes, scenes: Array.from({ length: DEFAULT_LIMITS.maxScenes + 1 }, () => ({ idea: "x" })) }, ctx)).isError, true);

    const video = await callTool("plan_video", twoScenes, ctx);
    assert.equal(video.isError, undefined);
    assert.match(video.text, /Viewer: Someone who has never used a lever\.\nGoal: /);
    assert.match(video.text, /1\. A lever is a bar on a fulcrum\. \(new terms: fulcrum\)\n2\. A long arm trades distance for force\. \(needs: the lever\)/);
    assert.match(video.text, /plan scene 1 with plan_scene/);
    assert.match(video.text, /read_skill teaching references\/planning\.md/);
    assert.deepEqual(ctx.draft.videoPlan, twoScenes);

    const outside = await callTool("plan_scene", { scene: 3, ...said("Too far.") }, ctx);
    assert.equal(outside.isError, true);
    assert.match(outside.text, /no scene 3.*scenes 1 to 2/s);
    const owedBoth = await callTool("write_beat", beat("A lever is a bar."), ctx);
    assert.equal(owedBoth.isError, true);
    assert.match(owedBoth.text, /scene 1, scene 2/);

    const one = await callTool("plan_scene", { scene: 1, ...said("The bar is drawn on its fulcrum as the voice names it.") }, ctx);
    assert.equal(one.isError, undefined);
    assert.match(one.text, /Next, plan scene 2/);
    const owedOne = await callTool("write_beat", beat("A lever is a bar."), ctx);
    assert.equal(owedOne.isError, true);
    assert.match(owedOne.text, /plan_scene: scene 2\./);
    assert.doesNotMatch(owedOne.text, /scene 1/);

    const last = await callTool("plan_scene", { scene: 2, ...said("The long arm is pushed down; the load rises slowly.") }, ctx);
    assert.equal(last.isError, undefined);
    assert.match(last.text, /The video plan:/);
    assert.match(last.text, /drawn on its fulcrum/);
    assert.match(last.text, /load rises slowly/);
    assert.match(last.text, /as the viewer/);
    assert.match(last.text, /plan_scene again/);
    assert.deepEqual(ctx.draft.scenePlans, { 1: said("The bar is drawn on its fulcrum as the voice names it."), 2: said("The long arm is pushed down; the load rises slowly.") });

    // Now the scenes are taken, each answer ending with its scene's plan and the next one's.
    const s1 = await callTool("write_beat", beat("A lever is a bar resting on a fulcrum."), ctx);
    assert.equal(s1.isError, undefined, s1.text);
    assert.match(s1.text, /scene 1 of the plan\. Its plan:\nOpens: The board is empty\.\nSteps:\n1\. Say: The bar is drawn on its fulcrum as the voice names it\.\n   Show: A bar on a small triangle\.\n   Where: .+\n   Move: .+\n   Why: .+\nChosen: .+\nTurned down: .+\nPace: .+\nLeaves: /);
    assert.match(s1.text, /Next, scene 2's plan, in short:\nOpens: .+\n1\. "The long arm is pushed down; the load rises slowly\." \/ A bar on a small triangle\.\nLeaves: /);
    const s2 = await callTool("write_beat", beat("Push the long arm and the load rises."), ctx);
    assert.match(s2.text, /scene 2 of the plan\. Its plan:\nOpens:[\s\S]*Say: The long arm/);
    assert.doesNotMatch(s2.text, /Next, scene/);
    // A beat that is no scene of the plan ends with no plan.
    const s3 = await callTool("write_beat", beat("That is all a lever does."), ctx);
    assert.equal(s3.isError, undefined);
    assert.doesNotMatch(s3.text, /of the plan/);
    // Removing a beat is never refused, and a refused beat carries no plan.
    ctx.draft.videoPlan!.scenes.push({ idea: "A third." });
    assert.match((await callTool("write_beat", { beat: "s1", narration: "A lever." }, ctx)).text, /plan_scene: scene 3/);
    assert.equal((await callTool("write_beat", { beat: "s3", remove: true }, ctx)).isError, undefined);
  }));

test("a taken beat says what the viewer has by its scene from the video plan, and notes a term used before the plan introduces it, never refusing", () =>
  on(async () => {
    const plan = videoPlan([
      { idea: "A lever is a bar on a fulcrum.", newTerms: ["fulcrum"] },
      { idea: "A long arm trades distance for force.", needs: "the lever and its fulcrum" },
      { idea: "Turning force is force times distance.", needs: "the long arm", newTerms: ["torque", "Moment arm"] },
    ]);
    assert.equal(
      viewerLedger(plan, 2),
      [
        "What the viewer has before scene 2, by the video plan:",
        "- What they came with: Someone who has never used a lever.",
        "- From scene 1: A lever is a bar on a fulcrum. (new terms: fulcrum)",
        "Scene 2 needs: the lever and its fulcrum",
        "Is each of those in the list above? One that is not is given by no earlier scene: give it in this scene, or plan it into an earlier one.",
      ].join("\n"),
    );
    assert.match(viewerLedger(plan, 1), /before scene 1, by the video plan:\n- What they came with: .+\nScene 1 needs nothing from earlier scenes, by the plan\.$/);
    // Only a later scene's new term, as a whole word in any case, is noted; the scene's own and earlier ones are not.
    assert.match(viewerLedger(plan, 2, "The fulcrum gives TORQUE, and the moment arm is long; torques add."), /Note, on the order of new terms:\n- "torque" is in this beat's narration, but the plan first introduces it in scene 3\.\n- "Moment arm" is in this beat's narration, but the plan first introduces it in scene 3\.$/);
    assert.doesNotMatch(viewerLedger(plan, 2, "Torques add up."), /Note/);
    assert.doesNotMatch(viewerLedger(plan, 3, "torque is force times the moment arm, on the fulcrum"), /Note/);
    assert.match(viewerLedger({ ...plan, scenes: [plan.scenes[0]!, { idea: "Torque turns it.", needs: "torque" }, plan.scenes[2]!] }, 2), /- "torque" is in its idea and what it needs, but the plan first introduces it in scene 3\./);

    // In write_beat's answer, after the scene's own plan, and a beat that says a later term is still taken.
    const ctx = context();
    await callTool("plan_video", plan, ctx);
    for (const n of [1, 2, 3]) await callTool("plan_scene", { scene: n, ...said(`Step of scene ${n}.`) }, ctx);
    await callTool("write_beat", beat("A lever is a bar resting on a fulcrum."), ctx);
    const s2 = await callTool("write_beat", beat("Push far out: that is torque at work."), ctx);
    assert.equal(s2.isError, undefined, s2.text);
    assert.match(s2.text, /This beat is scene 2 of the plan\. Its plan:[\s\S]*Leaves: .+\nWhat the viewer has before scene 2, by the video plan:\n[\s\S]*- From scene 1: A lever is a bar on a fulcrum\. \(new terms: fulcrum\)\nScene 2 needs: the lever and its fulcrum\n[\s\S]*- "torque" is in this beat's narration, but the plan first introduces it in scene 3\.\nNext, scene 3's plan, in short:/);
  }));

test("the first taken about_video ends with every slice's whole-video plan for the style, once; a style without slices, or the switch off, gets none", async () => {
  const own = slices("whiteboard").filter((s) => s.videoPlan);
  assert.ok(own.length >= 1);
  const sentAs = (s: (typeof own)[number]) => `The video plan of "${s.title}", as sent to plan_video (the whole video is read_skill make-a-video ${s.path}):`;
  await on(async () => {
    const ctx = context(opened(), { ...request, style: "whiteboard" });
    const refused = await callTool("about_video", { title: "x".repeat(FIXED.titleChars + 1) }, ctx);
    assert.equal(refused.isError, true);
    assert.doesNotMatch(refused.text, /as sent to plan_video/);
    assert.equal(ctx.draft.exampleVideoPlansShown, undefined);
    const first = await callTool("about_video", { title: "Levers" }, ctx);
    assert.equal(first.isError, undefined);
    assert.match(first.text, /unrelated to yours\. They are examples, not a template\./);
    for (const s of own) {
      assert.ok(first.text.includes(`${sentAs(s)}\n\n${s.videoPlan}`), `${s.name}: its whole-video plan as written`);
      assert.ok(!first.text.includes(s.plans[s.scenes[0]!.scene]!), `${s.name}: no scene plan yet`);
    }
    assert.equal(first.text.match(/as sent to plan_video/g)?.length, own.length);
    assert.ok(first.text.indexOf(sentAs(own[0]!)) > first.text.indexOf('The video: "Levers"'), "after the answer itself");
    assert.equal(ctx.draft.exampleVideoPlansShown, true);
    assert.doesNotMatch((await callTool("about_video", { title: "Levers, again" }, ctx)).text, /as sent to plan_video/);

    // A style the agent picks is the one whose plans are shown.
    const picked = context(opened(), request);
    assert.ok((await callTool("about_video", { style: "whiteboard" }, picked)).text.includes(own[0]!.videoPlan!));

    for (const style of listStyles().map((s) => s.id).filter((id) => !slices(id).some((s) => s.videoPlan))) {
      const bare = context(opened(), { ...request, style });
      assert.doesNotMatch((await callTool("about_video", { title: "Levers" }, bare)).text, /as sent to plan_video|examples\//, style);
      assert.equal(bare.draft.exampleVideoPlansShown, undefined);
    }
  });
  await off(async () => {
    const ctx = context(opened(), { ...request, style: "whiteboard" });
    assert.doesNotMatch((await callTool("about_video", { title: "Levers" }, ctx)).text, /as sent to plan_video/);
    assert.equal(ctx.draft.exampleVideoPlansShown, undefined);
  });
});

test("the first taken plan_video carries every scene plan of the slice whose plans are shortest and one from each other slice, once; a style without slices gets none", () =>
  on(async () => {
    const own = slices("whiteboard");
    assert.ok(own.length >= 1);
    const size = (s: (typeof own)[number]) => Object.values(s.plans).join("").length;
    const whole = own.reduce((a, b) => (size(b) < size(a) ? b : a));
    const ctx = context(opened(), { ...request, style: "whiteboard" });
    assert.equal((await callTool("plan_video", { ...twoScenes, goal: "" }, ctx)).isError, true);
    assert.equal(ctx.draft.examplePlansShown, undefined);
    const first = await callTool("plan_video", twoScenes, ctx);
    assert.equal(first.isError, undefined);
    for (const s of own) {
      const n = s.scenes[0]!.scene;
      assert.ok(first.text.includes(`read_skill make-a-video ${s.path}`), s.name);
      assert.ok(first.text.includes(s.plans[n]!), `${s.name}: scene ${n}'s plan as written`);
      assert.match(s.plans[n]!, /^\*\*opens:\*\*[\s\S]*why[\s\S]*\*\*leaves:\*\* .+$/i);
      if (s === whole) {
        assert.ok(first.text.includes(`From another video, on ${s.title}: the plan of every one of its scenes, in order, as each was sent to plan_scene.`), s.name);
        const at = Object.entries(s.plans).map(([k, plan]) => first.text.indexOf(`Scene ${k}:\n${plan}`));
        assert.ok(at.every((i) => i >= 0), `${s.name}: every scene plan, each under its number`);
        assert.deepEqual(at, [...at].sort((a, b) => a - b), `${s.name}: in order`);
      } else {
        assert.ok(first.text.includes(`From another video, on ${s.title}: the plan of one of its scenes, as sent to plan_scene.`), s.name);
        for (const [k, plan] of Object.entries(s.plans)) if (Number(k) !== n) assert.ok(!first.text.includes(plan), `${s.name}: only scene ${n}'s plan`);
      }
    }
    assert.equal(first.text.match(/From another video/g)?.length, own.length);
    assert.equal(first.text.match(/the plan of every one of its scenes/g)?.length, 1);
    assert.equal(ctx.draft.examplePlansShown, true);
    const again = await callTool("plan_video", twoScenes, ctx);
    assert.doesNotMatch(again.text, /From another video/);

    for (const style of listStyles().map((s) => s.id).filter((id) => !slices(id).length)) {
      const bare = context(opened(), { ...request, style });
      const answer = await callTool("plan_video", twoScenes, bare);
      assert.doesNotMatch(answer.text, /From another video|examples\//, style);
      assert.equal(bare.draft.examplePlansShown, undefined);
    }
  }));

test("the answer that completes the plans carries the shown example scenes' narration and code, once; a style without slices gets none", () =>
  on(async () => {
    const own = slices("whiteboard");
    assert.ok(own.length >= 1);
    const ctx = context(opened(), { ...request, style: "whiteboard" });
    await callTool("plan_video", twoScenes, ctx);
    const one = await callTool("plan_scene", { scene: 1, ...said("First.") }, ctx);
    assert.doesNotMatch(one.text, /```scene/);
    assert.equal(ctx.draft.exampleCodeShown, undefined);
    const last = await callTool("plan_scene", { scene: 2, ...said("Second.") }, ctx);
    for (const s of own) {
      const sc = s.scenes[0]!;
      assert.ok(last.text.includes(`The scene whose plan you were shown, from the video on ${s.title}, as it was then written`), s.name);
      assert.ok(last.text.includes(`Scene ${sc.scene} narration: "${sc.narration}"`), s.name);
      const block = "```scene\n" + sc.source + "```";
      assert.ok(s.text.includes(block), `${s.name}: the block as in the slice`);
      assert.equal(last.text.split(block).length - 1, 1, `${s.name}: its code exactly once`);
    }
    assert.equal(last.text.match(/```scene/g)?.length, own.length);
    assert.equal(ctx.draft.exampleCodeShown, true);
    const again = await callTool("plan_scene", { scene: 2, ...said("Second, changed.") }, ctx);
    assert.doesNotMatch(again.text, /```scene|whose plan you were shown/);

    for (const style of listStyles().map((s) => s.id).filter((id) => !slices(id).length)) {
      const bare = context(opened(), { ...request, style });
      await callTool("plan_video", twoScenes, bare);
      await callTool("plan_scene", { scene: 1, ...said("First.") }, bare);
      const done = await callTool("plan_scene", { scene: 2, ...said("Second.") }, bare);
      assert.doesNotMatch(done.text, /```scene|whose plan you were shown/, style);
      assert.equal(bare.draft.exampleCodeShown, undefined);
    }
  }));

test("plans can be sent again: a scene plan changes, and the scenes still in the video plan keep theirs", () =>
  on(async () => {
    const ctx = context();
    await callTool("plan_video", twoScenes, ctx);
    await callTool("plan_scene", { scene: 1, ...said("First.") }, ctx);
    await callTool("plan_scene", { scene: 2, ...said("Second.") }, ctx);
    const again = await callTool("plan_scene", { scene: 1, ...said("First, changed.") }, ctx);
    assert.match(again.text, /Scene 1's plan is changed:\nOpens: /);
    assert.deepEqual(ctx.draft.scenePlans![1], said("First, changed."));
    await callTool("plan_video", { ...twoScenes, scenes: [twoScenes.scenes[0]!] }, ctx);
    assert.deepEqual(ctx.draft.scenePlans, { 1: said("First, changed.") });
    const grown = await callTool("plan_video", { ...twoScenes, scenes: [...twoScenes.scenes, { idea: "Where levers are." }] }, ctx);
    assert.match(grown.text, /plan scene 2 with plan_scene/);
    assert.match((await callTool("write_beat", beat("A lever."), ctx)).text, /scene 2, scene 3/);
  }));

test("a scene plan missing any part is refused, naming exactly which field of which step; content and length are never judged", () =>
  on(async () => {
    const ctx = context();
    await callTool("plan_video", twoScenes, ctx);
    const two = [step("A lever.", "A bar."), step("And its fulcrum.", "A triangle.")];
    const refused = async (args: Record<string, unknown>) => {
      const a = await callTool("plan_scene", { scene: 1, ...args }, ctx);
      assert.equal(a.isError, true, a.text);
      assert.equal(ctx.draft.scenePlans?.[1], undefined);
      return a.text;
    };
    for (const key of ["say", "show", "where", "move", "why"] as const) {
      const text = await refused(scenePlan([two[0]!, { ...two[1]!, [key]: "  " }]));
      assert.match(text, new RegExp(`- step 2: ${key} is missing or empty\\.`));
      assert.doesNotMatch(text, /step 1/);
      const { [key]: _, ...without } = two[0]!;
      assert.match(await refused(scenePlan([without as never, two[1]!])), new RegExp(`- step 1: ${key} is missing or empty\\.`));
    }
    for (const key of ["opens", "chosen", "turnedDown", "pace", "leaves"] as const) {
      const { [key]: _, ...without } = scenePlan(two);
      assert.match(await refused(without), new RegExp(`^- ${key} is missing or empty\\.$`, "m"));
    }
    const { steps: _, ...noSteps } = scenePlan(two);
    assert.match(await refused(noSteps), /- steps is missing/);
    assert.match(await refused(scenePlan([])), /- steps: at least one step\./);
    assert.match(await refused(scenePlan(["Draw the bar." as never])), /- step 1 is not a step/);
    assert.match(await refused(scenePlan(Array.from({ length: PLAN_CAP.steps + 1 }, () => two[0]!))), new RegExp(`steps: at most ${PLAN_CAP.steps}`));
    assert.match(await refused(scenePlan([step("x".repeat(PLAN_CAP.part + 1), "A bar.")])), new RegExp(`step 1: say: at most ${PLAN_CAP.part} characters`));
    // Several missing at once are named together.
    const many = await refused({ ...scenePlan([{ ...two[0]!, why: "" }]), pace: "" });
    assert.match(many, /^Scene 1's plan is not taken:\n- step 1: why is missing or empty\.\n- pace is missing or empty\.$/);
    // One word a part, one step: taken.
    const tiny = scenePlan([step("Lever.", "Bar.", { where: "Middle.", move: "Drawn.", why: "Seen." })], { opens: "Empty.", chosen: "Bar.", turnedDown: "Chart, busy.", pace: "Slow.", leaves: "Bar." });
    assert.equal((await callTool("plan_scene", { scene: 1, ...tiny }, ctx)).isError, undefined);
    assert.deepEqual(ctx.draft.scenePlans![1], tiny);
  }));

test("a video plan missing any field is refused by name; newTerms is optional and a list", () =>
  on(async () => {
    const ctx = context();
    for (const key of ["viewer", "goal", "path", "leftOut", "carries"] as const) {
      const { [key]: _, ...without } = twoScenes;
      const a = await callTool("plan_video", without, ctx);
      assert.equal(a.isError, true);
      assert.match(a.text, new RegExp(`^- ${key} is missing or empty\\.$`, "m"));
    }
    const noIdea = await callTool("plan_video", { ...twoScenes, scenes: [twoScenes.scenes[0], { needs: "the lever" }] }, ctx);
    assert.match(noIdea.text, /- scene 2: idea is missing or empty\./);
    assert.match((await callTool("plan_video", { ...twoScenes, scenes: [{ idea: "x", newTerms: "fulcrum" }] }, ctx)).text, /scene 1: newTerms is a list/);
    assert.equal(ctx.draft.videoPlan, undefined);
    assert.equal((await callTool("plan_video", { ...twoScenes, scenes: [{ idea: "x" }] }, ctx)).isError, undefined);
    assert.deepEqual(ctx.draft.videoPlan!.scenes, [{ idea: "x" }]);
  }));

test("the plan_scene description asks for a plan someone else could draw from, and never for a short one", () => {
  const d = PLAN_TOOLS.map((t) => `${t.description} ${JSON.stringify(t.inputSchema)}`).join(" ");
  assert.match(d, /someone else could draw the scene from it without asking anything/);
  assert.match(d, /one step for every change the viewer sees/);
  assert.doesNotMatch(d, /\bbrief\b|\bshort\b|a few words/i);
});

test("with the switch off, nothing is planned or checked and plan_scenes is offered as before", () =>
  off(async () => {
    const names = listing().map((t) => t.name);
    assert.ok(names.includes("plan_scenes"));
    assert.ok(!names.includes("plan_video") && !names.includes("plan_scene"));
    const ctx = context();
    assert.match((await callTool("plan_video", twoScenes, ctx)).text, /There is no tool "plan_video"/);
    const taken = await callTool("write_beat", beat("A lever is a bar."), ctx);
    assert.equal(taken.isError, undefined, taken.text);
    assert.doesNotMatch(taken.text, /of the plan/);
  }));

test("with the switch on, plan_video and plan_scene take plan_scenes' place, and a draft written before the switch is never refused", () =>
  on(async () => {
    const names = listing().map((t) => t.name);
    assert.deepEqual(names.slice(0, 2), ["plan_video", "plan_scene"]);
    assert.ok(!names.includes("plan_scenes"));
    const ctx = context();
    ctx.draft.script = { title: "Levers", idea: "", scenes: [] };
    await withEnv({ SCENES_DISABLE: "teachingPlan" }, () => callTool("write_beat", beat("Written before the switch."), ctx));
    assert.equal(ctx.draft.script.scenes.length, 1);
    const another = await callTool("write_beat", beat("And here is another beat."), ctx);
    assert.equal(another.isError, undefined, another.text);
  }));

test("with approval asked, the plans are what the person approves, once every scene has one", () =>
  on(async () => {
    const ctx = context(opened(), { ...request, approveScenes: true });
    assert.match((await callTool("write_beat", beat("A lever."), ctx)).text, /approve the plan.*plan_video.*plan_scene/s);
    await callTool("plan_video", twoScenes, ctx);
    assert.equal(pausesForApproval("plan_video", ctx.draft, ctx.request), false);
    await callTool("plan_scene", { scene: 1, ...said("First.") }, ctx);
    assert.equal(pausesForApproval("plan_scene", ctx.draft, ctx.request), false);
    const last = await callTool("plan_scene", { scene: 2, ...said("Second.") }, ctx);
    assert.match(last.text, /pauses here until the person approves/);
    assert.equal(pausesForApproval("plan_scene", ctx.draft, ctx.request), true);
    assert.match(ctx.draft.sceneList!, /The video plan:[\s\S]*1\. A lever is a bar[\s\S]*First\.[\s\S]*Second\./);
    ctx.draft.sceneListApproved = true;
    assert.equal(pausesForApproval("plan_scene", ctx.draft, ctx.request), false);
  }));

test("a live job asked for approval pauses once every scene is planned, before any scene is drawn", () =>
  on(async () => {
    const dir = mkdtempSync(join(tmpdir(), "teaching-plan-live-"));
    const req = { ...request, approveScenes: true };
    let start: { turnId: string; callback: { token: string }; prompt: string; tools: { name: string }[] } | undefined;
    const connector = new Connector({ url: "http://127.0.0.1:1", token: "test" }, async (url, init) => {
      if (String(url).endsWith("/status")) return Response.json({ agent: "test", agents: [{ id: "test", installed: true, signedIn: true }] });
      if (String(url).endsWith("/turns")) { start = JSON.parse(String(init?.body)); return Response.json({ ok: true, agent: "test" }); }
      return Response.json({});
    });
    const jobs = new Jobs({ dataDir: dir, connector, voice: silentVoice(), styles: listStyles, callbackBase: () => "http://127.0.0.1:1", log: () => undefined, knowledge: false });
    try {
      jobs.create(req);
      for (let i = 0; i < 100 && !start; i++) await new Promise((resolve) => setTimeout(resolve, 5));
      assert.ok(start);
      assert.match(start.prompt, /plan_video/);
      assert.doesNotMatch(start.prompt, /plan_scenes/);
      const call = (name: string, args: unknown) => jobs.toolCall(start!.turnId, `Bearer ${start!.callback.token}`, { name, arguments: args });
      await call("plan_video", twoScenes);
      await call("plan_scene", { scene: 1, ...said("First.") });
      assert.equal(jobs.get(req.id)!.state, "writing");
      const last = await call("plan_scene", { scene: 2, ...said("Second.") });
      assert.equal(last?.isError, undefined);
      assert.equal(jobs.get(req.id)!.state, "stopped");
      assert.equal(jobs.get(req.id)!.awaitingApproval, true);
      assert.match(view(jobs.get(req.id)!).sceneList!, /The video plan:[\s\S]*Second\./);
      const draft = JSON.parse(readFileSync(join(dir, req.id, "draft.json"), "utf8"));
      assert.deepEqual(draft.scenes, {});
      assert.deepEqual(draft.scenePlans, { 1: said("First."), 2: said("Second.") });
      await new Promise((resolve) => setTimeout(resolve, 20));
      // Approved, the video carries on in a new turn that is told the plans it approved.
      const paused = start;
      jobs.resume(req.id, { approveScenes: true });
      for (let i = 0; i < 100 && start === paused; i++) await new Promise((resolve) => setTimeout(resolve, 5));
      assert.notEqual(start, paused);
      assert.match(start.prompt, /The person approved it before drawing\.[\s\S]*The video plan:[\s\S]*Say: First\.[\s\S]*Say: Second\./);
    } finally { await jobs.stop(req.id); rmSync(dir, { recursive: true, force: true }); }
  }));
