/** A drawing or a word placed inside the caption strip fails the scene, named with its seconds and the fix; what is behind the captions by nature does not. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { useChrome } from "../src/chrome.ts";
import { closeRenderer } from "../pipeline/stages/scene.ts";
import { buildScene, CAPTION_STRIP } from "../src/scene.ts";
import { estimate } from "../src/voice.ts";

useChrome();
const folder = mkdtempSync(join(tmpdir(), "opensourcebook-scenes-captions-"));
after(async () => {
  await closeRenderer();
  rmSync(folder, { recursive: true, force: true });
});
const narration = "The ground shakes here, and the waves spread out from this one point for a while.";
let n = 0;
const build = (source: string) => buildScene({ title: "t", idea: "i", brief: "", style: "flat", frame: { width: 1080, height: 1920 }, scene: { id: "s1", narration, onScreenText: [], visual: "v", cites: [] }, timing: estimate(narration) }, source, join(folder, String(n++)));
// A program places by hand, so layout keeps nothing clear for it: y is from the top of its own box, which fills the frame here.
const program = (body: string) => `program p\n${body}\nend\n@0\nrun p a w=1080 h=1920\ncamera zoom=1\n`;

test("the strip is where the video writes its captions", () => {
  assert.deepEqual([Math.round(CAPTION_STRIP.top * 1920), Math.round(CAPTION_STRIP.bottom * 1920)], [1640, 1810]);
});

test("a drawing or a word placed in the caption strip fails the build, with the thing, the seconds and the fix", async () => {
  const burst = await build(program(`  path("burst", { points: [440, 1660, 640, 1660, 640, 1790, 440, 1790], closed: 1, fill: "accent" });\n  path("house", { points: [400, 600, 680, 600, 680, 900, 400, 900], closed: 1, fill: "ink" });`));
  assert.equal(burst.ok, false);
  assert.equal(burst.problems.length, 1, burst.problems.join("\n"));
  assert.match(burst.problems[0]!, /^line \d+: a, its a\.burst is inside the caption strip from 0\.5 s to \d+\.\d s \(y 0\.85–0\.94 of the frame, where the captions are written over the picture\), so the captions cover it\. Move it up, above y 0\.81 of the frame, or frame it higher with the camera\.$/);
  const word = await build(program(`  text("note", { x: 540, y: 1720, text: "Epicentre", size: 60 });`));
  assert.equal(word.ok, false);
  // A word there was already refused by the engine's own measure of words against the captions; it still is, once.
  assert.equal(word.problems.length, 1, word.problems.join("\n"));
  assert.match(word.problems[0]!, /"Epicentre" runs into the captions at the bottom/);
  // Moved up, both build.
  const up = await build(program(`  path("burst", { points: [440, 1260, 640, 1260, 640, 1390, 440, 1390], closed: 1, fill: "accent" });\n  text("note", { x: 540, y: 1100, text: "Epicentre", size: 60 });`));
  assert.deepEqual(up.problems, []);
});

test("what is behind the captions by nature is not a thing in the strip", async () => {
  // A background that covers the frame, ground that runs off its left, right and bottom, a tall body that runs
  // through the strip and out of the frame, and a large thing whose lower edge only reaches the strip.
  const fine = await build(program([
    `  path("sky", { points: [0, 0, 1080, 0, 1080, 1920, 0, 1920], closed: 1, fill: "soft" });`,
    `  path("ground", { points: [-20, 1700, 1100, 1700, 1100, 1940, -20, 1940], closed: 1, fill: "ink" });`,
    `  path("pole", { points: [200, 400, 240, 400, 240, 1960, 200, 1960], closed: 1, fill: "accent" });`,
    `  path("hill", { points: [400, 700, 1000, 700, 1000, 1700, 400, 1700], closed: 1, fill: "accent" });`,
  ].join("\n")));
  assert.deepEqual(fine.problems, []);
  // A thing that only passes through on its way out is not counted either.
  const passing = await build(`program p\n  const b = path("ball", { points: [500, 800, 580, 800, 580, 880, 500, 880], closed: 1, fill: "accent" });\n  anim(b, "y", 30, 50, (v, f) => (f - 30) * 60);\nend\n@0\nrun p a w=1080 h=1920\ncamera zoom=1\n`);
  assert.deepEqual(passing.problems.filter((p) => /caption strip/.test(p)), []);
});
