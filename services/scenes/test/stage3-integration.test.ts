import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { useChrome } from "../src/chrome.ts";
useChrome();
import { compile } from "../engine/core/compile.ts";
import { KITS, kindsOf } from "../engine/kits/index.ts";
import { build } from "../engine/language/build.ts";
import { languagePrompt } from "../engine/language/author.ts";
import { isoStack } from "../engine/motion/drafting.ts";
import { parseBackdrop, withAmbientBackdrop } from "../engine/render/shaders.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { resolveWorld } from "../engine/style/world.ts";
import { sceneContext, SCENE_KITS } from "../pipeline/stages/scene.ts";
import type { Project } from "../schemas/project.ts";

const theme = themeFrom("ink");
const ctx = { fps: 30, width: 1080, height: 1920, frames: 180, theme, kits: SCENE_KITS, words: [{ text: "Measured", start: 0 }] };
const backdrop = { preset: "geo-drift" as const, intensity: 0.8 };
const infographic = () => compile({ backdrop, steps: [{ at: 0, enter: "none", add: [
  { id: "g", kind: "gauge", props: { x: 540, y: 650 }, data: { value: 72, suffix: "%", label: "Measured" } },
  { id: "s", kind: "spline-area", props: { x: 540, y: 1100 }, data: { values: [2, 5, 3, 8], width: 680, height: 300 } },
  { id: "n", kind: "stat-hero", props: { x: 540, y: 1450 }, data: { value: 1280, label: "Total" } },
] }] }, ctx);

test("runtime, authoring and pipeline registries expose every infographic kind", async () => {
  for (const kit of KITS) for (const kind of Object.keys(kit.kinds ?? {})) {
    assert.ok(kindsOf().includes(kind));
    assert.ok(SCENE_KITS.some(k => k.kinds?.[kind]));
  }
  const pipeline = sceneContext({ input: { style: "ink" }, narration: { seconds: 6, words: ctx.words } } as Project);
  assert.ok(pipeline.kits?.some(k => k.name === "infographic"));
  const source = '@0\ngauge g value=72 suffix="%" label="Measured"\nspline-area s values=[2,5,3,8]\nstat-hero n value=1280 label="Total"';
  const built = await build(source, { ctx, words: ["Measured"] });
  assert.deepEqual(built.problems, []);
  assert.ok(built.scene?.nodes.some(n => n.id.includes("g.sweep")));
  assert.match(languagePrompt({ ctx, words: ["Measured"] }), /spline-area/);
});

test("world backdrop schema retains optional metadata and rejects malformed values", () => {
  const raw = themeFrom("blueprint").design.world!;
  assert.deepEqual(resolveWorld({ ...raw, backdrop }).backdrop, backdrop);
  for (const bad of [{ preset: "missing" }, { ...backdrop, intensity: NaN }, { ...backdrop, intensity: 2 }, { ...backdrop, extra: true }]) {
    assert.throws(() => parseBackdrop(bad));
    assert.throws(() => resolveWorld({ ...raw, backdrop: bad }));
  }
});

test("compiled backdrop survives JSON and obeys persisted world isolation", () => {
  const scene = JSON.parse(JSON.stringify(infographic()));
  assert.deepEqual(scene.backdrop, backdrop);
  const drawn = withAmbientBackdrop(scene, theme, 60);
  assert.ok(drawn.nodes.length > scene.nodes.length);
  assert.deepEqual(drawn.nodes.slice(-scene.nodes.length), scene.nodes);
  const off = { ...scene, features: { styleWorlds: false } };
  assert.equal(withAmbientBackdrop(off, theme, 60), off);
});

test("combined surface, backdrop, infographic and drafting inspection renders", { skip: !process.env.OPENSOURCEBOOK_STAGE3_STILLS }, async () => {
  const { bundled, releaseBundles } = await import("../engine/render/bundle.ts");
  const { renderStill, selectComposition } = await import("@remotion/renderer");
  const dir = resolve(process.env.OPENSOURCEBOOK_STAGE3_STILLS!);
  mkdirSync(dir, { recursive: true });
  try {
    const serveUrl = await bundled("engine/render/preview.tsx");
    const draftTheme = themeFrom("blueprint");
    const drafting = compile({ backdrop: { preset: "grid-flow" }, steps: [
      { at: 0, enter: "none", add: isoStack("assembly", [{ name: "base", h: 28 }, { name: "core", h: 42 }, { name: "lid", h: 18 }], { w: 440, d: 300, x: 540, y: 1120, stroke: "highlight", strokeWidth: 3 }), set: { camera: { pitch: 16, tilt: 2.5, orbit: 12 } } },
      { at: 30, play: [{ behavior: "explode", target: "assembly", args: { axis: "z", spread: 190, frames: 30, trace: 1 } }] },
      { at: 70, play: [{ behavior: "dimension", target: "assembly.base", args: { label: "440 mm", side: "bottom", size: 40, offset: 80, frames: 20 } }] },
    ] }, { ...ctx, theme: draftTheme });
    for (const [name, scene, look, frame] of [["ink-0", infographic(), theme, 0], ["ink-60", infographic(), theme, 60], ["drafting-100", drafting, draftTheme, 100]] as const) {
      const inputProps = { scene, theme: look };
      const browserExecutable = process.env.OPENSOURCEBOOK_CHROME;
      const composition = await selectComposition({ serveUrl, id: "Scene", inputProps, browserExecutable });
      await renderStill({ serveUrl, composition, inputProps, frame, imageFormat: "png", output: resolve(dir, `${name}.png`), browserExecutable });
    }
  } finally { await releaseBundles(); }
});
