import assert from "node:assert/strict";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { compile } from "../engine/core/compile.ts";
import { evaluate } from "../engine/core/evaluate.ts";
import type { CompileContext, Resolved, SceneDoc } from "../engine/core/types.ts";
import { planAutoCamera } from "../engine/motion/auto-camera.ts";
import { isoLayer, isoStack, DRAFTING } from "../engine/motion/drafting.ts";
import { apply, IDENTITY, local, mul, type Mat } from "../engine/motion/matrix.ts";
import { TRANSFORMS } from "../engine/motion/transforms.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { cameraStyleOf, pointingOf, resolveWorld, worldOf } from "../engine/style/world.ts";
import { defaultWorldSound, EFFECT_GAP, KIT, placements, SPARSE_BED_LEVEL, worldSoundNote } from "../src/sound.ts";

const theme = themeFrom("blueprint");
const world = theme.design.world!;
const ctx: CompileContext = { width: 1080, height: 1920, fps: 30, frames: 300, theme,
  features: { styleWorlds: true, transforms: true, pointing: true, autoCamera: true } };
const flat = (nodes: Resolved[]): Resolved[] => nodes.flatMap((n) => [n, ...flat(n.children)]);
const at = (doc: SceneDoc, frame: number, id: string) => flat(evaluate(compile(doc, ctx), frame)).find((n) => n.id === id)!.props;
const heading = (text: string) => ({ id: "heading", kind: "text", props: { text, x: 540, y: 310, size: 76, font: theme.fonts.title, weight: 700, color: "ink", screen: 1 } });
function assembly(): SceneDoc {
  return { steps: [
    { at: 0, enter: "none", add: [heading("ASSEMBLY"), ...isoStack("assembly", [{ name: "base", h: 28 }, { name: "core", h: 42 }, { name: "lid", h: 18 }], { w: 440, d: 300, x: 540, y: 1120, stroke: "highlight", strokeWidth: 3 })], set: { camera: { pitch: 16, tilt: 2.5, orbit: 12 } } },
    { at: 50, play: [{ behavior: "explode", target: "assembly", args: { axis: "z", spread: 190, stagger: 4, frames: 30, trace: 1 } }] },
    { at: 95, play: [{ behavior: "dimension", target: "assembly.base", args: { side: "bottom", label: "440 mm", size: 40, offset: 80, stroke: "accent", frames: 24 } }] },
    { at: 180, play: [{ behavior: "reassemble", target: "assembly", args: { frames: 30, stagger: 4 } }] },
  ] };
}
function detail(): SceneDoc {
  return { steps: [
    { at: 0, enter: "none", add: [heading("DETAIL"), ...isoLayer("plate", { w: 270, d: 180, h: 28, x: 330, y: 1040, stroke: "highlight", strokeWidth: 3 })] },
    { at: 30, play: [{ behavior: "point", target: "plate", args: { x: 730, y: 800, frames: 24 } }] },
  ] };
}
function overview(): SceneDoc {
  return planAutoCamera({ steps: [
    { at: 0, enter: "draw", add: isoLayer("foundation", { w: 240, d: 180, h: 25, x: 300, y: 650, stroke: "highlight", strokeWidth: 3 }) },
    { at: 110, enter: "draw", add: isoLayer("roof", { w: 240, d: 180, h: 25, x: 770, y: 1250, stroke: "ink", strokeWidth: 3 }) },
  ] }, ctx, cameraStyleOf(world));
}

test("drafting style validates its paint, shipped fonts and complete world schema", () => {
  const file = JSON.parse(readFileSync(new URL("../styles/blueprint.json", import.meta.url), "utf8"));
  assert.deepEqual(resolveWorld(file.design.world, file.design, file.palette), world);
  assert.equal(theme.style!.line.pen, "drafting");
  assert.deepEqual([theme.style!.surface.grid, theme.style!.surface.major, theme.style!.surface.grain], [48, 5, 0]);
  assert.match(theme.fonts.body, /Barlow Condensed/);
  assert.equal(world.space, "drafting");
  assert.deepEqual([world.camera.feel, world.camera.pitch, world.camera.tilt, world.camera.orbit, world.camera.endPullback], ["orbit", 16, 0, 12, true]);
  assert.equal(world.rules.lineWeight.boldThinRatio, 3);
  assert.ok(world.pacing.holdFrames >= world.rules.pacingMinHoldFrames);
  assert.ok(world.text.maxWordsPerFrame <= 12);
  for (const name of world.transforms) assert.ok(({ ...TRANSFORMS, ...DRAFTING })[name], name);
});
test("world defaults reach camera and pointing and respect the world switch", () => {
  assert.deepEqual(pointingOf(theme, ctx.features), world.pointing);
  assert.equal(pointingOf(theme, { styleWorlds: false }), undefined);
  assert.equal(worldOf(theme, { styleWorlds: false }), undefined);
  assert.equal(cameraStyleOf(world)!.endPullback, true);
  assert.ok(Math.abs(cameraStyleOf(world)!.minZoomGain! - 0.35) < 1e-9);
});
test("a turned assembly explodes with traces and dimensions and seats exactly home", () => {
  const doc = assembly();
  assert.equal(at(doc, 40, "camera").orbit, 12);
  assert.equal(at(doc, 90, "assembly.lid").y, -70 - 380);
  const built = compile(doc, ctx);
  assert.ok(built.nodes.some((n) => n.id.includes("trace")));
  assert.ok(built.nodes.some((n) => n.id.includes("dimension") && n.kind === "text"));
  for (const id of ["assembly.base", "assembly.core", "assembly.lid"]) {
    assert.equal(at(doc, 225, id).y, at(doc, 0, id).y);
    assert.equal(at(doc, 225, id).x, at(doc, 0, id).x);
  }
  assert.equal(built.events.filter((e) => e.name === "separate").length, 2);
  assert.equal(built.events.filter((e) => e.name === "snap").length, 2);
});
test("pullout defaults enlarge crisp vector primitives in screen space", () => {
  const copies = flat(evaluate(compile(detail(), ctx), 65)).filter((n) => n.id.startsWith("plate.point"));
  assert.equal(copies.length, 3);
  for (const copy of copies) {
    assert.equal(copy.kind, "path");
    assert.equal(copy.props.screen, 1);
    assert.equal(copy.props.scaleX, world.pointing.grow);
    assert.equal(copy.props.opacity, 1);
  }
});
test("automatic orbit frames successive subjects and ends on a flat overview", () => {
  const doc = overview();
  const shots = doc.steps.filter((s) => s.set?.camera).map((s) => s.set!.camera!);
  assert.ok(shots.length >= 3);
  assert.deepEqual(shots.slice(0, 2).map((s) => [s.pitch, s.tilt || 0]), [[16, 0], [16, 0]]);
  assert.equal(shots.at(-1)!.pitch, 0);
  assert.equal(shots.at(-1)!.tilt, 0);
  assert.ok(Number(shots.at(-1)!.zoom) < Number(shots[0]!.zoom));
  assert.equal(at(doc, 299, "camera").zoom, shots.at(-1)!.zoom);
});
test("telemetry cues exist and stay sparse across scene boundaries", () => {
  assert.equal(world.sound.sparse, true);
  for (const cue of world.sound.cues!) assert.ok(KIT.sfx[cue]);
  assert.deepEqual(world.sound.cues, ["number-tick", "flip-blip", "pop"]);
  const bed = defaultWorldSound(world, "assembly")!;
  assert.equal(bed.music[0]!.level, SPARSE_BED_LEVEL);
  assert.deepEqual(bed.effects, []);
  const scenes = [0, 1.5, 3, 4.5, 6].map((offset, i) => ({ id: `s${i}`, offset, words: [] }));
  const plan = { music: [], effects: scenes.map((s, i) => ({ scene: s.id, at: 0, name: world.sound.cues![i % 3]!, level: -24, why: "part seated" })) };
  assert.deepEqual(placements(plan, scenes, 9, world.sound).hits.map((h) => h.at), [0, EFFECT_GAP * 2, EFFECT_GAP * 4]);
  assert.equal(placements(plan, scenes, 9).hits.length, 5);
  assert.match(worldSoundNote(world), /3 s apart/);
});
test("assembly motion, pullout and final overview keep paths and text inside the frame", () => {
  for (const [doc, frames] of [[assembly(), Array.from({ length: 60 }, (_, i) => i * 5)], [detail(), Array.from({ length: 60 }, (_, i) => i * 5)], [overview(), [299]]] as const) {
    const scene = compile(doc, ctx);
    for (const frame of frames) {
      const visit = (n: Resolved, parent: Mat, opacity: number) => {
        const p = n.props;
        const num = (key: string, fallback: number) => typeof p[key] === "number" ? p[key] as number : fallback;
        const matrix = mul(parent, local({ x: num("x", 0), y: num("y", 0), rotate: num("rotate", 0), skew: num("skew", 0), scaleX: num("scaleX", 1), scaleY: num("scaleY", 1) }));
        opacity *= num("opacity", 1);
        if (opacity > 0.01) {
          const points: [number, number][] = [];
          if (n.kind === "path" && Array.isArray(p.points)) {
            for (let i = 0; i < p.points.length; i += 2) points.push([Number(p.points[i]), Number(p.points[i + 1])]);
          }
          if (n.kind === "text") {
            const half = num("tw", String(p.text).length * num("size", 40) * 0.65) / 2;
            const height = num("size", 40) * 0.65;
            points.push([-half, -height], [half, height]);
          }
          for (const point of points) {
            const [x, y] = apply(matrix, point);
            assert.ok(x >= 20 && x <= ctx.width - 20 && y >= 20 && y <= ctx.height - 20, `${n.id} at ${frame}: ${x}, ${y}`);
          }
        }
        for (const child of n.children) visit(child, matrix, opacity);
      };
      evaluate(scene, frame).forEach((n) => visit(n, IDENTITY, 1));
    }
  }
});
// Opt in while tuning the world; ordinary tests need no browser or image artifacts.
test("drafting scenes render inspection stills", { skip: !process.env.OPENSOURCEBOOK_WORLD_STILLS }, async () => {
  const { renderStill, selectComposition } = await import("@remotion/renderer");
  const { bundled, releaseBundles } = await import("../engine/render/bundle.ts");
  const dir = resolve(process.env.OPENSOURCEBOOK_WORLD_STILLS!);
  mkdirSync(dir, { recursive: true });
  try {
    const serveUrl = await bundled("engine/render/preview.tsx");
    for (const [name, doc, frame] of [["turned", assembly(), 40], ["exploded", assembly(), 140], ["pullout", detail(), 70], ["overview", overview(), 299]] as const) {
      const inputProps = { scene: compile(doc, ctx), theme };
      const browserExecutable = process.env.OPENSOURCEBOOK_CHROME;
      const composition = await selectComposition({ serveUrl, id: "Scene", inputProps, browserExecutable });
      const output = resolve(dir, `${name}.png`);
      await renderStill({ serveUrl, composition, inputProps, frame, imageFormat: "png", output, browserExecutable });
      assert.ok(statSync(output).size > 1000);
    }
  } finally { await releaseBundles(); }
});
