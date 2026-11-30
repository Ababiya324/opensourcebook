import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { featureEnabled } from "../core/features.ts";
import { styleNames, themeFrom, themeOf } from "../render/theme.ts";
import {
  cameraStyleOf,
  pointingOf,
  resolveWorld,
  WORLD_BREAKING_TRANSITIONS,
  WORLD_DIRECTED_TRANSITIONS,
  WORLD_TRANSITION_DIRECTIONS,
  WORLD_TRANSITION_MODES,
  worldOf,
  worldText,
  type StyleWorld,
} from "./world.ts";

const FLAGSHIP = ["whiteboard", "blueprint", "flat", "documentary"] as const;
const fileOf = (name: string) => JSON.parse(readFileSync(new URL(`../../styles/${name}.json`, import.meta.url), "utf8"));
const audioKit = JSON.parse(readFileSync(new URL("../../audio/kit.json", import.meta.url), "utf8")) as {
  music: Record<string, unknown>;
  sfx: Record<string, unknown>;
};

const sampleWorld = (): StyleWorld => structuredClone(themeFrom("whiteboard").design.world!);

test("all four flagship styles load valid, genuinely distinct style worlds", () => {
  const worlds = FLAGSHIP.map((name) => {
    const theme = themeFrom(name);
    assert.ok(theme.design.world, `${name} must declare design.world`);
    return { name, theme, world: theme.design.world };
  });

  // Distinct worlds across space, pointing mode, and camera feel — not paint swaps.
  assert.equal(new Set(worlds.map((w) => w.world.space)).size, FLAGSHIP.length, "each flagship style defines its own space");
  assert.equal(new Set(worlds.map((w) => w.world.pointing.mode)).size, FLAGSHIP.length, "each flagship style defines its own pointing mode");
  assert.equal(new Set(worlds.map((w) => w.world.camera.feel)).size, FLAGSHIP.length, "each flagship style defines its own camera feel");

  // Every bed and cue named by a flagship world exists in audio/kit.json.
  for (const { name, world } of worlds) {
    for (const bed of world.sound.beds ?? []) assert.ok(audioKit.music[bed], `${name}: unknown music bed "${bed}"`);
    for (const cue of world.sound.cues ?? []) assert.ok(audioKit.sfx[cue], `${name}: unknown sound cue "${cue}"`);
    assert.ok(world.pacing.holdFrames >= world.rules.pacingMinHoldFrames, `${name}: pacing hold >= min hold`);
    assert.ok(world.rules.lineWeight.max >= world.rules.lineWeight.min, `${name}: lineWeight max >= min`);
  }

  const byName = Object.fromEntries(worlds.map((w) => [w.name, w.world])) as Record<(typeof FLAGSHIP)[number], StyleWorld>;

  // Whiteboard: continuous hand-drawn canvas with pullback and no hard cuts.
  assert.equal(byName.whiteboard.space, "canvas");
  assert.equal(byName.whiteboard.transition.mode, "continuous");
  assert.equal(byName.whiteboard.transition.neverCut, true);
  assert.equal(byName.whiteboard.camera.feel, "travel");
  assert.equal(byName.whiteboard.camera.endPullback, true);
  assert.ok(byName.whiteboard.transforms.includes("drawOn") && byName.whiteboard.transforms.includes("eraseAndRedraw"));

  // Blueprint: drafting world with assembly transforms, pullout pointing, and strong line-weight contrast.
  assert.equal(byName.blueprint.space, "drafting");
  assert.equal(byName.blueprint.pointing.mode, "pullout");
  assert.ok(byName.blueprint.transforms.includes("buildUp") && byName.blueprint.transforms.includes("takeApart"));
  assert.ok(byName.blueprint.rules.lineWeight.boldThinRatio >= 2.5);

  // Flat: vector stage with react pointing, neutral rhythm, no fixed recipe leans, and split/merge/morph transforms.
  assert.equal(byName.flat.space, "stage");
  assert.equal(byName.flat.pointing.mode, "react");
  assert.equal(byName.flat.pacing.cadence, undefined, "the scene chooses its rhythm");
  assert.deepEqual(themeFrom("flat").design.moves.leans, [], "no hardcoded recipe leanings");
  assert.ok(byName.flat.transforms.includes("morph") && byName.flat.transforms.includes("split") && byName.flat.transforms.includes("merge"));

  // Documentary: dark editorial world with zoom pointing, unhurried glide, deliberate pacing, sparse text.
  assert.equal(byName.documentary.space, "editorial");
  assert.equal(byName.documentary.pointing.mode, "zoom");
  assert.equal(byName.documentary.camera.feel, "glide");
  assert.equal(byName.documentary.pacing.cadence, "deliberate");
  assert.ok(byName.documentary.pacing.holdFrames >= 30);
  assert.ok(byName.documentary.text.maxWordsPerFrame <= 12);
});

test("world.pointing populates design.pointing when omitted and merges cleanly when both are present", () => {
  const wb = themeFrom("whiteboard");
  assert.deepEqual(wb.design.pointing, wb.design.world!.pointing);

  const custom = structuredClone(fileOf("whiteboard"));
  custom.design.pointing = { mode: "redraw" };
  const merged = themeOf(custom);
  assert.equal(merged.design.pointing?.mode, "redraw");
  assert.equal(merged.design.pointing?.color, "red");
  assert.equal(merged.design.world?.pointing.mode, "label");
});

test("styles without a design.world block remain 100% valid", () => {
  const withoutWorld = styleNames().filter((name) => !(FLAGSHIP as readonly string[]).includes(name));
  assert.ok(withoutWorld.length >= 3);
  for (const name of withoutWorld) {
    const theme = themeFrom(name);
    assert.ok(theme.design, name);
    assert.equal(theme.design.world, undefined, `${name} has no world block`);
    assert.equal(worldOf(theme, { styleWorlds: true }), undefined, name);
    assert.equal(worldText(theme, { styleWorlds: true }), "", name);
  }
});

test("worldOf and worldText respect the styleWorlds feature switch and byte budget", () => {
  const wb = themeFrom("whiteboard");

  assert.deepEqual(worldOf(wb, { styleWorlds: true }), wb.design.world);
  assert.equal(worldOf(wb, { styleWorlds: false }), undefined);
  assert.equal(worldOf(wb, undefined, { SCENES_DISABLE: "styleWorlds" }), undefined);
  assert.deepEqual(worldOf(wb, undefined, {}), wb.design.world);

  // Respects current process.env (verified under both default and SCENES_DISABLE=styleWorlds runs).
  assert.equal(worldOf(wb) !== undefined, featureEnabled("styleWorlds"));

  for (const name of FLAGSHIP) {
    const t = themeFrom(name);
    const summary = worldText(t, { styleWorlds: true });
    assert.ok(summary.length > 20, `${name} summary is non-empty`);
    assert.ok(Buffer.byteLength(summary) <= 250, `${name} summary (${Buffer.byteLength(summary)}B) exceeds 250B budget`);
    assert.equal(worldText(t, { styleWorlds: false }), "");
    assert.equal(worldText(t, undefined, { SCENES_DISABLE: "styleWorlds" }), "");
  }
});

test("resolveWorld rejects malformed worlds loudly with actionable errors", () => {
  const bad = (mutate: (w: Record<string, any>) => void, pattern: RegExp) => {
    const w = sampleWorld() as Record<string, any>;
    mutate(w);
    assert.throws(() => resolveWorld(w, themeFrom("whiteboard").design), pattern);
  };

  assert.throws(() => resolveWorld(null), /design\.world must be an object/);
  assert.throws(() => resolveWorld([]), /design\.world must be an object/);

  bad((w) => { w.extra = 1; }, /design\.world\.extra: unknown setting/);
  bad((w) => { delete w.camera; }, /design\.world\.camera is missing/);
  bad((w) => { w.space = "void"; }, /design\.world\.space: "void" is not one of/);
  bad((w) => { w.transition.mode = "dissolve"; }, /design\.world\.transition\.mode: "dissolve" is not one of/);
  bad((w) => { w.transition = { mode: "cut", neverCut: true }; }, /neverCut cannot be true when mode is "cut"/);
  bad((w) => { w.transition.frames = 0; }, /design\.world\.transition\.frames/);
  bad((w) => { w.transforms = []; }, /design\.world\.transforms must list at least one entry/);
  bad((w) => { w.transforms = ["morph", "morph"]; }, /listed more than once/);
  bad((w) => { w.transforms = ["draw on"]; }, /must be a name without spaces/);
  bad((w) => { w.pointing.mode = "laser"; }, /design\.world\.pointing\.mode: "laser" is not one of/);
  bad((w) => { w.pointing.color = "magenta"; }, /design\.world\.pointing\.color: "magenta" is not a color name/);
  bad((w) => { w.pointing.grow = 10; }, /design\.world\.pointing\.grow/);
  bad((w) => { w.camera.feel = "spin"; }, /design\.world\.camera\.feel: "spin" is not one of/);
  bad((w) => { w.camera.minZoomGain = 2.5; w.camera.maxZoom = 1.5; }, /maxZoom.*must be at least minZoomGain/);
  bad((w) => { w.pacing.maxConcurrent = 1.5; }, /must be a whole number/);
  bad((w) => { w.pacing.cadence = "frantic"; }, /design\.world\.pacing\.cadence/);
  bad((w) => { w.pacing.holdFrames = 10; w.rules.pacingMinHoldFrames = 20; }, /below rules\.pacingMinHoldFrames/);
  bad((w) => { w.text.maxWordsPerFrame = 0; }, /design\.world\.text\.maxWordsPerFrame/);
  bad((w) => { w.text.keywords = { show: "yes" }; }, /design\.world\.text\.keywords\.show must be true or false/);
  bad((w) => { w.sound.sparse = "quiet"; }, /design\.world\.sound\.sparse must be true or false/);
  bad((w) => { w.rules.lineWeight = { min: 8, max: 4, boldThinRatio: 2 }; }, /lineWeight\.max.*must be at least min/);
  bad((w) => { w.rules.fullness.minEmptyShare = 0.99; }, /minEmptyShare/);
  bad((w) => { w.rules.maxAccentShare = 0.9; }, /maxAccentShare/);
});

test("style engine code stays generic and never hardcodes flagship style names", () => {
  for (const file of ["world.ts", "design.ts", "format.ts"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    // Strip comments so explanatory comments never false-positive; check code identifiers & string literals.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const name of FLAGSHIP) {
      assert.doesNotMatch(code, new RegExp(`["'\`]${name}["'\`]`), `${file} must not hardcode "${name}"`);
    }
  }
});

test("pointingOf gives the world's pointing only while worlds are on, and a plain style's own pointing always", () => {
  for (const name of FLAGSHIP) {
    const t = themeFrom(name);
    assert.deepEqual(pointingOf(t, { styleWorlds: true }), t.design.world!.pointing, name);
    assert.equal(pointingOf(t, { styleWorlds: false }), undefined, name);
    assert.equal(pointingOf(t, undefined, { SCENES_DISABLE: "styleWorlds" }), undefined, name);
  }
  const plain = { design: { pointing: { mode: "dim" as const } } } as Parameters<typeof pointingOf>[0];
  assert.deepEqual(pointingOf(plain, { styleWorlds: false }), { mode: "dim" });
  assert.deepEqual(pointingOf(plain, { styleWorlds: true }), { mode: "dim" });
  assert.equal(pointingOf(undefined), undefined);
});

test("cameraStyleOf turns the world's zoom ratio into the planner's fractional gain and keeps the rest", () => {
  assert.equal(cameraStyleOf(undefined), undefined);
  for (const name of FLAGSHIP) {
    const camera = themeFrom(name).design.world!.camera;
    const style = cameraStyleOf(themeFrom(name).design.world)!;
    assert.ok(Math.abs(style.minZoomGain! - (camera.minZoomGain! - 1)) < 1e-9, name);
    assert.ok(style.minZoomGain! >= 0 && style.minZoomGain! < 1, name);
    for (const key of ["feel", "holdFrames", "zoomGapFrames", "endPullback", "maxZoom", "moveFrames"] as const) assert.equal(style[key], camera[key], `${name} ${key}`);
  }
  const world = sampleWorld();
  delete world.camera.minZoomGain;
  assert.equal("minZoomGain" in cameraStyleOf(world)!, false);
});

test("every transition mode resolves, a world that never cuts refuses the breaking ones, and directions belong to moves that travel", () => {
  const design = themeFrom("whiteboard").design;
  const withTransition = (transition: unknown) => {
    const w = sampleWorld() as Record<string, any>;
    w.transition = transition;
    return () => resolveWorld(w, design);
  };
  assert.deepEqual([...WORLD_TRANSITION_MODES], ["continuous", "carry", "cut", "dip", "wipe", "match-cut", "whip-pan", "iris", "morph"]);
  for (const mode of WORLD_TRANSITION_MODES) {
    assert.deepEqual(withTransition({ mode, frames: 18 })().transition, { mode, frames: 18 }, mode);
    assert.equal(withTransition({ mode, neverCut: false })().transition.neverCut, false, mode);
    if (WORLD_BREAKING_TRANSITIONS.includes(mode)) assert.throws(withTransition({ mode, neverCut: true }), new RegExp(`neverCut cannot be true when mode is "${mode}"`));
    else assert.equal(withTransition({ mode, neverCut: true })().transition.neverCut, true, mode);
  }
  assert.deepEqual([...WORLD_BREAKING_TRANSITIONS], ["cut", "dip"]);
  for (const mode of WORLD_DIRECTED_TRANSITIONS) {
    for (const direction of WORLD_TRANSITION_DIRECTIONS) assert.equal(withTransition({ mode, direction })().transition.direction, direction, `${mode} ${direction}`);
    assert.throws(withTransition({ mode, direction: "sideways" }), /design\.world\.transition\.direction: "sideways" is not one of left, right, up, down, diag/);
    assert.equal("direction" in withTransition({ mode })().transition, false);
  }
  for (const mode of WORLD_TRANSITION_MODES.filter((m) => !WORLD_DIRECTED_TRANSITIONS.includes(m))) {
    assert.throws(withTransition({ mode, direction: "left" }), new RegExp(`a "${mode}" transition has no direction`));
  }
  assert.throws(withTransition({ mode: "wipe", angle: 45 }), /design\.world\.transition\.angle: unknown setting/);
});

test("the camera's projection and drift resolve within their ranges, and only a projected feel tips the board", () => {
  const design = themeFrom("whiteboard").design;
  const withCamera = (camera: Record<string, unknown>) => {
    const w = sampleWorld() as Record<string, any>;
    w.camera = camera;
    return () => resolveWorld(w, design);
  };
  const orbit = withCamera({ feel: "orbit", pitch: 16, tilt: -2.5, orbit: 12, drift: 0.03 })().camera;
  assert.deepEqual(orbit, { feel: "orbit", pitch: 16, tilt: -2.5, orbit: 12, drift: 0.03 });
  for (const [key, lo, hi] of [["pitch", 0, 40], ["tilt", -15, 15], ["orbit", 0, 35]] as const) {
    assert.equal(withCamera({ feel: "orbit", [key]: lo })().camera[key], lo);
    assert.equal(withCamera({ feel: "orbit", [key]: hi })().camera[key], hi);
    assert.throws(withCamera({ feel: "orbit", [key]: hi + 1 }), new RegExp(`design\\.world\\.camera\\.${key}: ${hi + 1} must be a number from ${lo} to ${hi}`));
    assert.throws(withCamera({ feel: "orbit", [key]: lo - 1 }), new RegExp(`design\\.world\\.camera\\.${key}`));
    assert.throws(withCamera({ feel: "orbit", [key]: "steep" }), new RegExp(`design\\.world\\.camera\\.${key}`));
    assert.throws(withCamera({ feel: "travel", [key]: lo }), new RegExp(`design\\.world\\.camera\\.${key}: the "travel" feel keeps the board flat`));
  }
  for (const feel of ["travel", "orbit", "glide", "snappy", "step", "panel"]) {
    assert.equal(withCamera({ feel, drift: 0.15 })().camera.drift, 0.15, feel);
    assert.equal(withCamera({ feel, drift: 0 })().camera.drift, 0, feel);
  }
  assert.throws(withCamera({ feel: "glide", drift: 0.2 }), /design\.world\.camera\.drift: 0\.2 must be a number from 0 to 0\.15/);
  assert.throws(withCamera({ feel: "glide", drift: -0.01 }), /design\.world\.camera\.drift/);
  const flat = withCamera({ feel: "glide" })().camera;
  for (const key of ["pitch", "tilt", "orbit", "drift"]) assert.equal(key in flat, false, key);
  // cameraStyleOf hands the projection and drift to the planner untouched.
  const world = sampleWorld();
  world.camera = { ...orbit, minZoomGain: 1.3 };
  assert.deepEqual(cameraStyleOf(world), { feel: "orbit", pitch: 16, tilt: -2.5, orbit: 12, drift: 0.03, minZoomGain: 1.3 - 1 });
});

test("worldText names a transition's direction and the camera's projection and drift within its byte budget", () => {
  const theme = structuredClone(themeFrom("whiteboard"));
  theme.design.world!.transition = { mode: "whip-pan", direction: "left", frames: 10, neverCut: true };
  theme.design.world!.camera = { ...theme.design.world!.camera, feel: "orbit", pitch: 16, drift: 0.04 };
  const line = worldText(theme, { styleWorlds: true });
  assert.match(line, /flow whip-pan>left\/no-cut;/);
  assert.match(line, /cam orbit@16deg\+drift\+pullback;/);
  assert.ok(Buffer.byteLength(line) <= 250);
});

test("switching worlds off keeps a style's own pointing and drops only what its world brought", () => {
  const withWorld = (pointing?: Record<string, unknown>) => {
    const file = structuredClone(fileOf("whiteboard"));
    if (pointing) file.design.pointing = pointing;
    else delete file.design.pointing;
    return themeOf(file);
  };
  const explicit = withWorld({ mode: "redraw" });
  const worldPointing = explicit.design.world!.pointing;
  assert.deepEqual(explicit.design.authoredPointing, { mode: "redraw" });
  assert.deepEqual(pointingOf(explicit, { styleWorlds: true }), { ...worldPointing, mode: "redraw" });
  assert.deepEqual(pointingOf(explicit, { styleWorlds: false }), { mode: "redraw" });
  assert.deepEqual(pointingOf(explicit, undefined, { SCENES_DISABLE: "styleWorlds" }), { mode: "redraw" });
  // The answer is a copy, so a caller changing it cannot rewrite the style.
  pointingOf(explicit, { styleWorlds: false })!.mode = "dim";
  assert.deepEqual(explicit.design.authoredPointing, { mode: "redraw" });

  const inherited = withWorld();
  assert.equal(inherited.design.authoredPointing, undefined);
  assert.deepEqual(pointingOf(inherited, { styleWorlds: true }), worldPointing);
  assert.equal(pointingOf(inherited, { styleWorlds: false }), undefined);

  // The difference survives the theme being sent as JSON, as it is to the renderer.
  for (const theme of [explicit, inherited]) {
    const sent = JSON.parse(JSON.stringify(theme)) as typeof theme;
    for (const styleWorlds of [true, false]) assert.deepEqual(pointingOf(sent, { styleWorlds }), pointingOf(theme, { styleWorlds }), String(styleWorlds));
  }

  // A style without a world points its own way whatever the switch says.
  const plainFile = structuredClone(fileOf("whiteboard"));
  delete plainFile.design.world;
  plainFile.design.pointing = { mode: "dim" };
  const plain = themeOf(plainFile);
  assert.equal(plain.design.world, undefined);
  for (const styleWorlds of [true, false]) assert.deepEqual(pointingOf(plain, { styleWorlds }), { mode: "dim" });
  delete plainFile.design.pointing;
  for (const styleWorlds of [true, false]) assert.equal(pointingOf(themeOf(plainFile), { styleWorlds }), undefined);
});

test("world drawing defaults accept scalar kit data and reject nested or non-finite values", () => {
  const input = sampleWorld();
  input.pointing.color = "accent";
  input.kindDefaults = { solid: { hidden: true, fill: "ink", strokeWidth: 3 } };
  assert.deepEqual(resolveWorld(input).kindDefaults, input.kindDefaults);
  for (const value of [null, [], {}, Infinity]) {
    assert.throws(() => resolveWorld({ ...input, kindDefaults: { solid: { fill: value } } }), /finite number, string or boolean/);
  }
});

test("a world's compose block validates, offers backdrops without laying them down, and becomes a guide section", async () => {
  const { composeGuide } = await import("./world.ts");
  const raw = structuredClone(fileOf("flat").design.world);
  const world = resolveWorld(raw);
  assert.equal(world.compose?.anchor, undefined);
  assert.equal(world.backdrop, undefined, "a backdrop the style offers is not one it lays down");
  for (const bad of [{ anchor: "middle" }, { anchor: "offset", build: "stack" }, { anchor: "offset", backdrops: ["fog"] }, { anchor: "offset", extra: 1 }, { anchor: "offset", notes: Array(11).fill("x") }, { anchor: 2 }]) {
    assert.throws(() => resolveWorld({ ...raw, compose: bad }), /design\.world\.compose/);
  }
  assert.deepEqual(resolveWorld({ ...raw, compose: { bleed: true } }).compose, { bleed: true });
  const openGuide = composeGuide({ design: { world: resolveWorld({ ...raw, compose: { bleed: true, backdrops: ["depth"] } }) } } as never, { styleWorlds: true });
  assert.match(openGuide, /The idea decides where its subjects sit/);
  assert.match(openGuide, /`backdrop depth`/);
  const theme = { design: { world: resolveWorld({ ...raw, compose: { anchor: "edge", bleed: true, build: "replace", kinds: ["gauge", "nothing"], backdrops: ["depth"], notes: ["Keep it bold."] } }) } } as never;
  const guide = composeGuide(theme, { styleWorlds: true }, ["gauge"]);
  assert.match(guide, /against or past an edge/);
  assert.match(guide, /run off the frame's edge/);
  assert.match(guide, /replaces the last one whole/);
  assert.match(guide, /`gauge`/);
  assert.doesNotMatch(guide, /`nothing`/, "only kinds the writer's engine has");
  assert.match(guide, /`backdrop depth`/);
  assert.match(guide, /- Keep it bold\./);
  assert.equal(composeGuide(theme, { styleWorlds: false }, ["gauge"]), "");
  assert.equal(cameraStyleOf((theme as { design: { world: StyleWorld } }).design.world)?.bleed, true);
});
