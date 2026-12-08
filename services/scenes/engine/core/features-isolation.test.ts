// Each of the motion switches, alone and switched off, with nothing else moving with it.
//
// A switch is read from the environment when no explicit flag is given. These tests set the environment the way a
// person would (`SCENES_ONLY`, `SCENES_DISABLE`) and then ask each feature's own code whether it is active, not just
// the flag table, so a feature that reads another's switch, or none, shows up here.
import assert from "node:assert/strict";
import test from "node:test";
import { bannedDefaultsPromptSection, readBannedDefaults } from "../../src/banned.ts";
import { describeBeatFrames } from "../../src/beat-frames.ts";
import { measureCraftVideo } from "../../src/craft-rules.ts";
import { knowledgeText, shelfIntro } from "../../src/knowledge.ts";
import { planOwed } from "../../src/teaching-plan.ts";
import { toolkit } from "../../src/toolkit/cli.ts";
import { figureKitWithAssets } from "../kits/figure.ts";
import { parseKeywords } from "../language/keywords.ts";
import { build } from "../language/build.ts";
import { carry, handoff } from "../language/continuity.ts";
import { POINTING } from "../language/pointing.ts";
import { planAutoCamera } from "../motion/auto-camera.ts";
import { TRANSFORM_NAMES, TRANSFORMS } from "../motion/transforms.ts";
import { worldOf } from "../style/world.ts";
import { compile } from "./compile.ts";
import { MOTION_FEATURE_NAMES, featureEnabled, featuresFromEnv, type MotionFeature } from "./features.ts";
import type { CompileContext, NodeSpec, Scene, SceneDoc, Theme } from "./types.ts";

const THEME: Theme = { colors: { ink: "#111111", accent: "#cc5500" }, fonts: { body: "sans-serif", title: "sans-serif" }, moveFrames: 12, ease: "smooth" };
// Features come from the environment alone: every context here leaves `features` unset.
const context = (frames = 360): CompileContext => ({ width: 800, height: 600, fps: 30, frames, theme: THEME, kits: [{ name: "test", behaviors: POINTING }] });
const image = (id: string, x: number): NodeSpec => ({ id, kind: "image", props: { x, y: 300, w: 200, h: 100, src: "subject.png" } });
const scene = (x: number): Scene => compile({ steps: [{ at: 0, enter: "none", add: [{ id: "thing", kind: "path", props: { x, points: [0, 0, 20, 20], stroke: "ink" } }] }] }, context(90));

// What each feature's own code does, read as a yes or no. None of these is given a flag.
const probes: Record<MotionFeature, () => boolean | Promise<boolean>> = {
  toolkit: async () => { try { await toolkit(["--help"]); return true; } catch (e) { return !/disabled/.test(String((e as Error).message)); } },
  ideaDesign: () => knowledgeText({ language: "" }, { style: "ink", open: false }).includes("## Designing from the idea"),
  bannedDefaults: () => readBannedDefaults().length > 0 && bannedDefaultsPromptSection() !== "",
  buildingBlocks: () => /building block/.test(shelfIntro()),
  transforms: () => { try { TRANSFORMS[TRANSFORM_NAMES.find((n) => n !== "split" && n !== "merge")!]!({ ctx: context(), tools: {} } as never); return true; } catch (e) { return !/needs the transforms feature/.test(String((e as Error).message)); } },
  continuity: () => { const next = scene(300); return carry(next, handoff(scene(100)), { mode: "carry", frames: 20 }) !== next; },
  pointing: () => {
    const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [{ id: "a", kind: "path", props: { x: 200, y: 200, points: [-40, -40, 40, 40], stroke: "ink" } }] }, { at: 15, play: [{ target: "a", behavior: "point", args: { mode: "redraw" } }] }] };
    return compile(doc, context(90)).nodes.some((n) => n.id.includes(".point"));
  },
  styleWorlds: () => worldOf({ design: { world: { space: "canvas" } } } as never) !== undefined,
  movingType: () => parseKeywords("a *b* c").keywords.length === 1,
  autoTransitions: async () => (await build('@0\ntext new "New"', { ctx: { ...context(), words: [{ start: 0 }] }, previous: handoff(scene(100)) })).transition !== undefined,
  autoCamera: () => {
    const doc: SceneDoc = { steps: [{ at: 0, enter: "none", add: [image("left", 200)] }, { at: 100, enter: "none", add: [image("right", 800)] }] };
    return planAutoCamera(doc, { ...context(), width: 1000 }).steps.some((s) => s.set?.camera);
  },
  rebuiltFigures: () => { try { figureKitWithAssets().kinds!.figure!({ id: "f", kind: "figure", data: { spec: {} } }, context()); return true; } catch (e) { return !/rebuiltFigures feature is disabled/.test(String((e as Error).message)); } },
  craftRules: () => measureCraftVideo([]) !== undefined,
  beatFrames: () => { const tool = { description: "Write one beat.", inputSchema: {} }; describeBeatFrames(tool); return tool.description !== "Write one beat."; },
  teachingPlan: () => planOwed({ scenes: {}, timings: {}, toolCalls: 0 }) !== "",
};
assert.deepEqual(Object.keys(probes).sort(), [...MOTION_FEATURE_NAMES].sort(), "every switch has a probe");

const KEYS = ["SCENES_ONLY", "SCENES_DISABLE", ...Object.keys(process.env).filter((k) => k.startsWith("SCENES_STEP_"))];
async function within<T>(env: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  try { return await run(); } finally { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } for (const k of Object.keys(env)) if (!KEYS.includes(k)) delete process.env[k]; }
}
const readAll = async () => Object.fromEntries(await Promise.all(MOTION_FEATURE_NAMES.map(async (n) => [n, Boolean(await probes[n]())]))) as Record<MotionFeature, boolean>;
const only = (on: MotionFeature[]) => Object.fromEntries(MOTION_FEATURE_NAMES.map((n) => [n, on.includes(n)])) as Record<MotionFeature, boolean>;

test("with nothing set, every feature's own code is active", async () => {
  assert.deepEqual(await within({}, readAll), only([...MOTION_FEATURE_NAMES]));
});

for (const name of MOTION_FEATURE_NAMES) {
  test(`${name}: SCENES_ONLY=${name} runs this feature and no other`, async () => {
    const env = { SCENES_ONLY: name };
    assert.deepEqual(featuresFromEnv(env), only([name]));
    assert.deepEqual(await within(env, readAll), only([name]));
  });
  test(`${name}: SCENES_DISABLE=${name} stops this feature and nothing else`, async () => {
    const env = { SCENES_DISABLE: name };
    assert.deepEqual(featuresFromEnv(env), only(MOTION_FEATURE_NAMES.filter((n) => n !== name)));
    assert.deepEqual(await within(env, readAll), only(MOTION_FEATURE_NAMES.filter((n) => n !== name)));
  });
  test(`${name}: an explicit flag outranks the environment either way`, () => {
    assert.equal(featureEnabled(name, { [name]: true }, { SCENES_DISABLE: "all" }), true);
    assert.equal(featureEnabled(name, { [name]: false }, {}), false);
    assert.equal(featureEnabled(name, { [name]: false }, { SCENES_ONLY: name }), false);
  });
}

test("SCENES_DISABLE=all stops every feature's own code, and the scene it leaves is the plain one", async () => {
  assert.deepEqual(await within({ SCENES_DISABLE: "all" }, readAll), only([]));
  assert.deepEqual(await within({ SCENES_DISABLE: "*" }, readAll), only([]));
  await within({ SCENES_DISABLE: "all" }, async () => {
    const plain = scene(300);
    assert.equal(carry(plain, handoff(scene(100)), { mode: "continuous", frames: 20 }), plain, "a disabled continuous transition returns the scene untouched");
    assert.equal(bannedDefaultsPromptSection(), "");
    assert.deepEqual(parseKeywords("a *b* c"), { text: "a b c", keywords: [] });
    assert.equal(measureCraftVideo([]), undefined);
    await assert.rejects(toolkit(["--help"]), /disabled/);
  });
});

test("every switch, one at a time, reads the same from the environment as from the table", async () => {
  for (const name of MOTION_FEATURE_NAMES) for (const env of [{ SCENES_ONLY: name }, { SCENES_DISABLE: name }, { SCENES_DISABLE: "all" }] as Record<string, string>[]) {
    const table = featuresFromEnv(env);
    assert.deepEqual(await within(env, readAll), table, JSON.stringify(env));
  }
});

test("the test leaves the environment as it found it", async () => {
  const before = JSON.stringify(KEYS.map((k) => process.env[k]));
  await within({ SCENES_ONLY: "toolkit" }, async () => undefined);
  assert.equal(JSON.stringify(KEYS.map((k) => process.env[k])), before);
});
