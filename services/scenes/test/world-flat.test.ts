/**
 * Flat vector world flagship suite:
 * - Validates `styles/flat.json` against the style, design, contrast, world, and sound schemas.
 * - Compiles a 3-scene showcase exercising kinetic typography (`slam`, `reveal`, formatted `count`),
 *   `whip-pan` and `morph` transitions, `snappy` auto-camera choreography, `react` pointing response,
 *   and `>= 40%` open negative space on hero paused frames.
 * - Renders `.png` still frames via Remotion `renderStill` across mid-`slam`, settled hero,
 *   `whip-pan` streak, `react` pointing, and `morph` transition moments.
 */
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { evaluate } from "../engine/core/evaluate.ts";
import type { CompileContext, Resolved } from "../engine/core/types.ts";
import { measure as measureText } from "../engine/kits/text-browser.ts";
import { fontMeasure } from "../engine/language/measure.ts";
import { inventory } from "../pipeline/lib/look.ts";
import { build } from "../engine/language/build.ts";
import type { ContinuousScene } from "../engine/language/continuity.ts";
import { planAutoCamera } from "../engine/motion/auto-camera.ts";
import { morph, planBoundaries, planMorph, whipPan } from "../engine/motion/transitions.ts";
import { bundled } from "../engine/render/bundle.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { checkStyleFile } from "../engine/style/format.ts";
import { fontBook } from "../engine/style/shipped.ts";
import { cameraStyleOf, pointingOf, resolveWorld, worldOf, worldText } from "../engine/style/world.ts";
import { useChrome } from "../src/chrome.ts";
import { measureCraftFrame } from "../src/craft-rules.ts";
import { defaultWorldSound, KIT, placements, worldSoundNote } from "../src/sound.ts";
import { layOut, type Placed } from "../src/timeline.ts";
import { estimate } from "../src/voice.ts";

useChrome();

const tempDir = mkdtempSync(join(tmpdir(), "opensourcebook-world-flat-"));
after(() => rmSync(tempDir, { recursive: true, force: true }));

const FRAME = { width: 1080, height: 1920 };
const FPS = 30;
const FEATURES = {
  styleWorlds: true,
  continuity: true,
  autoCamera: true,
  movingType: true,
  pointing: true,
  craftRules: true,
};

const flatten = (nodes: Resolved[]): Resolved[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);

const S1_NARRATION = "Memory caches run ten thousand times faster than spinning disk.";
const S1_SOURCE = `
@0
text kicker "SPEED GAP" role=heading enter=none
text hero "CACHE WINS" role=title size=210 w=820 enter=none
text metric "0" role=answer color=ink
do reveal kicker.l1 direction=right frames=12
do slam hero.l1 from=1.25 frames=12
do slam hero.l2 from=1.25 frames=12
do count metric.l1 from=0 to=10000 sep=, suffix="x" frames=24 land=1.12
`.trim();

const S2_NARRATION = "Fast lookup checks the tiny L1 cache first before reaching main memory.";
const S2_SOURCE = `
@0
free system w=820 h=820
  text tag1 "HOT PATH" role=heading at=50,10
  box core "L1 Cache" w=280 h=124 at=25,38 fill=block stroke=ink strokeWidth=7
  box ram "Main RAM" w=320 h=124 at=70,75 fill=block stroke=slate strokeWidth=3
arrow core -> ram strokeWidth=5
@8 keep
do point core
`.trim();

const S3_NARRATION = "One compact cache hit delivers data in just four cycles.";
const S3_SOURCE = `
@0
free result w=820 h=1000
  text badge "CACHE HIT" role=heading at=50,15
  circle core "4 CYCLES" w=500 h=500 enter=none at=50,55 fill=block stroke=accent strokeWidth=8
do reveal badge.l1 direction=up frames=12
`.trim();

async function compileThreeScenes() {
  const theme = themeFrom("flat");
  const measure = fontMeasure(theme);
  const timing1 = estimate(S1_NARRATION);
  const timing2 = estimate(S2_NARRATION);
  const timing3 = estimate(S3_NARRATION);

  const ctxFor = (timing: ReturnType<typeof estimate>, frames: number): CompileContext => ({
    fps: FPS,
    width: FRAME.width,
    height: FRAME.height,
    frames,
    words: timing.words.map((w) => ({ start: w.start })),
    theme,
    // The compiler supports exact glyph measurement; production sceneContext still needs to pass this hook.
    measure: measureText,
    features: FEATURES,
  });

  const s1 = await build(S1_SOURCE, {
    measure,
    ctx: ctxFor(timing1, Math.max(96, Math.ceil(timing1.seconds * FPS))),
    words: timing1.words.map((w) => w.text),
    features: FEATURES,
  });
  assert.deepEqual(s1.problems, [], `s1 problems: ${JSON.stringify(s1.problems)}`);
  assert.ok(s1.scene && s1.handoff);

  const s2 = await build(S2_SOURCE, {
    measure,
    ctx: ctxFor(timing2, Math.max(120, Math.ceil(timing2.seconds * FPS))),
    previous: s1.handoff,
    words: timing2.words.map((w) => w.text),
    features: FEATURES,
  });
  assert.deepEqual(s2.problems, [], `s2 problems: ${JSON.stringify(s2.problems)}`);
  assert.ok(s2.scene && s2.handoff);

  const s3 = await build(S3_SOURCE, {
    measure,
    ctx: ctxFor(timing3, Math.max(90, Math.ceil(timing3.seconds * FPS))),
    previous: s2.handoff,
    words: timing3.words.map((w) => w.text),
    features: FEATURES,
  });
  assert.deepEqual(s3.problems, [], `s3 problems: ${JSON.stringify(s3.problems)}`);
  assert.ok(s3.scene);

  const placed: Placed[] = [
    { id: "s1", scene: s1.scene, theme, spoken: { id: "s1", seconds: s1.scene.frames / FPS, words: timing1.words } },
    { id: "s2", scene: s2.scene, theme, spoken: { id: "s2", seconds: s2.scene.frames / FPS, words: timing2.words } },
    {
      id: "s3",
      scene: s3.scene,
      theme,
      spoken: { id: "s3", seconds: s3.scene.frames / FPS, words: timing3.words },
      transition: { mode: "morph", frames: 18, anchor: "core.shape" },
    },
  ];
  const laid = layOut(placed, "flat", FRAME, [], [], "Cache Speed", true);
  return { theme, s1, s2, s3, placed, laid };
}

let showcase: ReturnType<typeof compileThreeScenes> | undefined;
const buildThreeScenes = () => showcase ??= compileThreeScenes();

test("styles/flat.json passes schema, contrast, world, kinetic type, and sound validation", () => {
  const raw = JSON.parse(readFileSync(new URL("../styles/flat.json", import.meta.url), "utf8"));
  const checked = checkStyleFile(raw, fontBook());
  assert.equal(checked.style.line.pen, "vector");
  assert.equal(checked.style.fill.kind, "solid");
  assert.equal(checked.style.surface.kind, "plain");
  assert.equal(checked.style.motion.feel, "springy");

  const theme = themeFrom("flat");
  const world = resolveWorld(raw.design.world, checked.design, raw.palette);
  assert.deepEqual(worldOf(theme, { styleWorlds: true }), world);

  // Stage space, whip-pan default with morph transform compatibility, snappy camera, react pointing.
  assert.equal(world.space, "stage");
  assert.equal(world.transition.mode, "whip-pan");
  assert.equal(world.transition.direction, "left");
  assert.ok((world.transition.frames ?? 0) >= 8 && (world.transition.frames ?? 0) <= 18);
  assert.equal(world.transition.neverCut, false);
  assert.ok(world.transforms.includes("morph") && world.transforms.includes("split") && world.transforms.includes("merge"));

  assert.equal(world.camera.feel, "snappy");
  assert.ok((world.camera.moveFrames ?? 0) <= 12);
  assert.equal(cameraStyleOf(world)?.feel, "snappy");

  assert.equal(world.pointing.mode, "react");
  assert.equal(world.pointing.color, "accent");
  assert.ok((world.pointing.grow ?? 1) >= 1.08);
  assert.deepEqual(pointingOf(theme, { styleWorlds: true }), world.pointing);

  // Kinetic typography leanings, bold line contrast, and >=40% breathing room rules.
  const leanNames = checked.design.moves.leans.map((l) => l.move);
  assert.ok(leanNames.includes("slam") && leanNames.includes("reveal") && leanNames.includes("spring"));
  assert.ok(world.rules.lineWeight.boldThinRatio >= 2.5);
  assert.ok(world.rules.fullness.minEmptyShare >= 0.4);
  assert.ok(world.text.maxWordsPerFrame <= 12);
  assert.ok(world.rules.titleLabelRatio >= 3.0);
  assert.ok(world.pacing.holdFrames >= world.rules.pacingMinHoldFrames);

  // Sound cues & beds exist in audio/kit.json and flow through sound.ts helpers.
  assert.ok((world.sound.beds ?? []).length >= 1);
  assert.ok((world.sound.cues ?? []).includes("pop") && (world.sound.cues ?? []).includes("whoosh") && (world.sound.cues ?? []).includes("impact"));
  for (const bed of world.sound.beds ?? []) assert.ok(KIT.music[bed], `missing music bed: ${bed}`);
  for (const cue of world.sound.cues ?? []) assert.ok(KIT.sfx[cue], `missing sfx cue: ${cue}`);
  const note = worldSoundNote(world);
  assert.match(note, /pop/);
  assert.match(note, /whoosh/);
  const fallbackSound = defaultWorldSound(world, "s1");
  assert.deepEqual(fallbackSound?.effects, [], "effects remain authored choices, never inferred from the palette");
  assert.equal(fallbackSound?.music[0]?.name, world.sound.beds![0]);

  // Prompt summary fits strict 250B budget and advertises whip-pan>left + snappy + react.
  const summary = worldText(theme, { styleWorlds: true });
  assert.ok(Buffer.byteLength(summary) <= 250, `worldText too long: ${Buffer.byteLength(summary)}B`);
  assert.match(summary, /stage space/);
  assert.match(summary, /whip-pan>left/);
  assert.match(summary, /cam snappy/);
  assert.match(summary, /point react/);
});

test("multi-scene flat vector showcase compiles kinetic type, whip-pan/morph, snappy camera, react pointing, and >=40% breathing room", async () => {
  const { theme, s1, s2, s3, laid } = await buildThreeScenes();

  // Sound suggestions are not automatic effects. An authored plan resolves on the same spoken words as the scenes.
  const sound = placements({
    music: defaultWorldSound(theme.design.world, "s1")!.music,
    effects: [
      { scene: "s1", at: 0, name: "pop", level: -24, why: "headline lands" },
      { scene: "s2", at: 8, name: "impact", level: -28, why: "lookup focuses on the cache" },
    ],
  }, laid.timeline.clips.slice(0, 3).map((clip, i) => ({
    id: `s${i + 1}`,
    offset: clip.from / FPS,
    words: [S1_NARRATION, S2_NARRATION, S3_NARRATION].map(estimate)[i]!.words,
  })), laid.timeline.clips[2]!.from / FPS + s3.scene!.frames / FPS, theme.design.world!.sound);
  assert.deepEqual(sound.hits.map(h => h.name), ["pop", "impact"]);
  assert.ok(sound.hits[1]!.at > laid.timeline.clips[1]!.from / FPS);
  assert.equal(sound.music[0]!.name, theme.design.world!.sound.beds![0]);

  // 1. Kinetic typography in Scene 1: slam, reveal, formatted count.
  const s1At = (frame: number) => flatten(evaluate(s1.scene!, frame));
  const slamStart = s1At(8).find((n) => n.id === "hero.l1")!;
  const slamImpact = s1At(13).find((n) => n.id === "hero.l1")!;
  const slamSettled = s1At(65).find((n) => n.id === "hero.l1")!;
  assert.equal(slamStart.props.scaleX, 1.25, "slam starts oversized");
  assert.ok(Number(slamImpact.props.scaleX) > 1 && Number(slamImpact.props.scaleY) < 1, `slam squashes on impact (${slamImpact.props.scaleX}, ${slamImpact.props.scaleY})`);
  assert.equal(slamSettled.props.scaleX, 1);
  assert.equal(slamSettled.props.scaleY, 1);

  const revealClipsStart = s1At(0).filter((n) => n.id.startsWith("kicker.l1.type.") && Array.isArray(n.props.clip));
  const revealClipsEnd = s1At(65).filter((n) => n.id.startsWith("kicker.l1.type.") && Array.isArray(n.props.clip));
  assert.equal(revealClipsStart.length, 2, "reveal splits kicker into 2 masked words");
  assert.ok(revealClipsStart.every((n) => (n.props.clip as number[])[0] === (n.props.clip as number[])[2]), "wipe starts closed");
  assert.ok(revealClipsEnd.every((n) => (n.props.clip as number[])[2]! > (n.props.clip as number[])[0]!), "wipe ends fully open");

  const countMid = s1At(10).find((n) => n.id === "metric.l1")!;
  const countEnd = s1At(65).find((n) => n.id === "metric.l1")!;
  assert.notEqual(countMid.props.text, "0");
  assert.notEqual(countMid.props.text, "10,000x");
  assert.equal(countEnd.props.text, "10,000x", "formatted count lands with comma separator and suffix");


  const coreSpring = flatten(evaluate(s2.scene!, 12)).find(n => n.id === "core")!;
  assert.ok(Number(coreSpring.props.scaleX) > 1.09, "compiled spring overshoots the final vector subject size");
  assert.equal(flatten(evaluate(s2.scene!, 65)).find(n => n.id === "core")!.props.scaleX, 1);

  // 2. Hero paused frame craft rules: >= 40% breathing room, <= 10 words, <= 5 items, disciplined accent.
  const craftHero = measureCraftFrame(s1.scene!, 65, "s1", 65 / FPS, theme, FEATURES);
  assert.ok(craftHero.metrics.world, "world metrics measured");
  assert.ok(craftHero.metrics.world.emptyShare >= 0.4, `hero open area ${(craftHero.metrics.world.emptyShare * 100).toFixed(1)}% < 40%`);
  assert.ok(craftHero.metrics.world.words <= theme.design.world!.text.maxWordsPerFrame, `hero words ${craftHero.metrics.world.words}`);
  assert.ok(craftHero.metrics.world.items <= theme.design.world!.rules.fullness.maxItems, `hero items ${craftHero.metrics.world.items}`);
  assert.ok(craftHero.metrics.world.accentShare <= theme.design.world!.rules.maxAccentShare, `accent share ${craftHero.metrics.world.accentShare}`);
  assert.equal(craftHero.issues.filter((i) => i.blocking).length, 0, `blocking craft issues: ${JSON.stringify(craftHero.issues)}`);

  // 3. Automatic whip-pan transition on Scene 2 from flat.json world, plus morph compatibility on Scene 3.
  const s2Tr = (s2.scene as ContinuousScene).transition;
  assert.deepEqual(s2Tr, { mode: "whip-pan", frames: 12, direction: "left" });
  const clip2 = laid.timeline.clips[1]!;
  const clip3 = laid.timeline.clips[2]!;
  assert.equal(clip2.transition?.mode, "whip-pan");
  assert.equal(clip2.transition?.direction, "left");
  assert.equal(clip3.transition?.mode, "morph");
  assert.ok(clip3.transition?.outlines?.from.points.length && clip3.transition.outlines.to.points.length, "morph measured outlines across s2 -> s3");

  const boundaries = planBoundaries(
    laid.timeline.clips.map((c) => ({ from: c.from, frames: c.frames, transition: c.transition, scene: c.type === "engine" })),
    { fps: FPS, style: theme.style?.motion },
  );
  assert.equal(boundaries.length, 2);
  assert.equal(boundaries[0]!.transition.mode, "whip-pan");
  assert.equal(boundaries[1]!.transition.mode, "morph");

  // Pure transition solver checks for whip-pan motion blur and morph interpolation.
  const midWhip = whipPan(0.5, { width: FRAME.width, height: FRAME.height, frames: 12, direction: "left" });
  assert.ok(midWhip.blur[0] > 10 && midWhip.stretch[0] > 1.05, `whip-pan streak expected blur & stretch: ${JSON.stringify(midWhip)}`);
  const mPlan = planMorph(clip3.transition!.outlines!);
  const midMorph = morph(0.5, mPlan, clip3.transition!.outlines!);
  assert.equal(midMorph.cover, 1);
  assert.ok(midMorph.points.length >= 16);

  // 4. Snappy auto-camera choreography on Scene 2; the broad group needs a short travel rather than a push-in.
  const s2CamTracks = s2.scene!.tracks.filter((t) => t.target === "camera");
  assert.ok(s2CamTracks.length > 0, "snappy auto-camera generated camera tracks on Scene 2");
  const camAtStart = evaluate(s2.scene!, 0).find((n) => n.id === "camera")!.props;
  const camSettled = evaluate(s2.scene!, 65).find((n) => n.id === "camera")!.props;
  assert.ok(Math.abs(Number(camSettled.panX) - Number(camAtStart.panX)) > 5, "snappy camera travels to frame the arriving group");
  assert.ok(s2CamTracks.some(t => t.keys.some(k => k.ease === "out")), "snappy camera uses its fast ease-out");
  // Confirm the world camera settings plan cleanly on a standalone doc too.
  const planned = planAutoCamera(s2.doc!, { fps: FPS, width: FRAME.width, height: FRAME.height, frames: s2.scene!.frames, words: [], theme, features: FEATURES }, cameraStyleOf(theme.design.world));
  assert.ok(planned.steps.length >= s2.doc!.steps.length);

  // 5. React pointing response on Scene 2: core grows to 1.1x, lifts upward, and shifts stroke/text to accent.
  const s2BeforePoint = flatten(evaluate(s2.scene!, 70));
  const s2AfterPoint = flatten(evaluate(s2.scene!, s2.scene!.frames - 1));
  const coreBefore = s2BeforePoint.find((n) => n.id === "core")!;
  const coreAfter = s2AfterPoint.find((n) => n.id === "core")!;
  const shapeAfter = s2AfterPoint.find((n) => n.id === "core.shape")!;
  assert.ok(Number(coreAfter.props.scaleX) >= 1.09, `react grow expected ~1.1, got ${coreAfter.props.scaleX}`);
  assert.ok(Number(coreAfter.props.y) < Number(coreBefore.props.y), "react lifts target upward");
  assert.equal(shapeAfter.props.stroke, theme.colors.accent, "react shifts shape stroke to accent");

  for (const [index, part] of [s1, s2, s3].entries()) {
    for (let frame = 0; frame < part.scene!.frames; frame++) {
      for (const thing of inventory(part.scene!, frame).filter(t => t.opacity >= 0.6)) {
        const b = thing.box;
        assert.ok(b.y1 <= FRAME.height * 0.84, `scene ${index+1} frame ${frame} ${thing.id} overlaps caption area`);
        if (thing.kind === "text") assert.ok(thing.size! >= FRAME.width * 0.03, `scene ${index+1} frame ${frame} ${thing.id} reads too small`);
        assert.ok(b.x0 >= 0 && b.x1 <= FRAME.width && b.y0 >= 0 && b.y1 <= FRAME.height, `scene ${index+1} frame ${frame} ${thing.id} outside: ${JSON.stringify(b)}`);
      }
    }
  }

  // Scene 3 breathing room also >= 40%.
  const craftS3 = measureCraftFrame(s3.scene!, 60, "s3", 60 / FPS, theme, FEATURES);
  assert.ok(craftS3.metrics.world!.emptyShare >= 0.4, `s3 open area ${(craftS3.metrics.world!.emptyShare * 100).toFixed(1)}% < 40%`);
});

test("renders PNG stills for mid-slam, settled hero, whip-pan streak, react pointing, and morph via Remotion renderStill", async () => {
  const { theme, s1, s2, s3, laid } = await buildThreeScenes();
  const stillsDir = join(tempDir, "stills");
  mkdirSync(stillsDir, { recursive: true });

  const inputProps = { timeline: laid.timeline, scenes: {}, imageCredits: {} };
  const serveUrl = await bundled(resolve(import.meta.dirname, "../video/index.ts"));
  const { openBrowser, renderStill, selectComposition } = await import("@remotion/renderer");
  const browser = await openBrowser("chrome", {
    browserExecutable: process.env.OPENSOURCEBOOK_CHROME ?? null,
    chromiumOptions: { gl: "angle" },
  });

  try {
    const composition = await selectComposition({ serveUrl, id: "OpenSourcebook", inputProps, puppeteerInstance: browser });
    const cut12 = laid.timeline.clips[1]!.from;
    const cut23 = laid.timeline.clips[2]!.from;
    const targets: { name: string; frame: number }[] = [
      { name: "01-mid-slam.png", frame: 10 },
      { name: "02-hero-settled.png", frame: 65 },
      { name: "03-whip-pan.png", frame: cut12 },
      { name: "04-react-point.png", frame: cut12 + s2.scene!.frames - 12 },
      { name: "05-morph-mid.png", frame: cut23 },
      { name: "06-final-settled.png", frame: cut23 + Math.min(65, s3.scene!.frames - 1) },
      { name: "07-before-point.png", frame: cut12 + 70 },
    ];
    assert.ok(s1.scene!.frames > 65);

    const exportDir = process.env.FLAT_STILLS_DIR;
    if (exportDir) {
      mkdirSync(exportDir, { recursive: true });
      writeFileSync(join(exportDir, "compiled-showcase.json"), JSON.stringify({
        sources: [S1_SOURCE, S2_SOURCE, S3_SOURCE], timeline: laid.timeline, targets,
        craft: [s1, s2, s3].map((part, i) => measureCraftFrame(part.scene!, 65, `s${i + 1}`, 65 / FPS, theme, FEATURES)),
      }, null, 2));
    }

    for (const { name, frame } of targets) {
      const output = join(stillsDir, name);
      await renderStill({
        serveUrl,
        composition,
        inputProps,
        frame,
        imageFormat: "png",
        scale: 0.5,
        output,
        puppeteerInstance: browser,
      });
      assert.ok(existsSync(output), `${name} rendered`);
      const stat = statSync(output);
      assert.ok(stat.size > 4000, `${name} too small (${stat.size} bytes)`);
      const header = readFileSync(output).subarray(0, 8);
      assert.deepEqual([...header], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${name} is a valid PNG`);
      if (exportDir) copyFileSync(output, join(exportDir, name));
    }
  } finally {
    await browser.close({ silent: true });
  }
});
