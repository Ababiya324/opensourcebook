import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { compile } from "../engine/core/compile.ts";
import { handoff } from "../engine/language/continuity.ts";
import { planTransition } from "../engine/motion/transition-planner.ts";
import { bundled } from "../engine/render/bundle.ts";
import { styleNames, themeFrom } from "../engine/render/theme.ts";
import { layOut } from "../src/timeline.ts";
import { buildScene, type SceneContext } from "../src/scene.ts";
import { useChrome } from "../src/chrome.ts";

useChrome();
for (const mode of ["morph", "match-cut", "wipe"] as const) {
  test(`renders automatic ${mode} mid-transition still`, async () => {
    const folder = process.env.TRANSITION_STILLS_DIR ?? mkdtempSync(join(tmpdir(), "osb-transitions-"));
    mkdirSync(folder, { recursive: true });
    const style = styleNames()[0]!;
    const theme = themeFrom(style);
    const frame = { width: 800, height: 800 };
    const scene = (id: string, triangle: boolean, x: number) => compile({ steps: [{ at: 0, enter: "none", add: [{ id, kind: "path", props: { x, y: 320, points: triangle ? [0,0,180,0,90,160,0,0] : [0,0,180,0,180,160,0,160,0,0], closed: 1, stroke: "ink", fill: "accent", strokeWidth: 5 } }] }] }, { ...frame, fps: 30, frames: 90, theme });
    const before = scene("seed", false, 260);
    const after = scene(mode === "morph" ? "seed" : "result", mode !== "match-cut", 300);
    const transition = planTransition({ previous: { ...handoff(before), narration: { text: "A shape" } }, scene: after, narration: { text: mode === "morph" ? "The shape becomes a triangle" : mode === "wipe" ? "Next step" : "A similar shape", leadingSilence: 0.6 } });
    assert.equal(transition.mode, mode);
    const placed = [before, after].map((s, i) => ({ id: `s${i}`, scene: s, theme, spoken: { id: `s${i}`, seconds: 3, words: [] }, ...(i ? { transition } : {}) }));
    const { timeline } = layOut(placed, style, frame, []);
    const inputProps = { timeline, scenes: {}, imageCredits: {} };
    const { openBrowser, renderStill, selectComposition } = await import("@remotion/renderer");
    const serveUrl = await bundled(resolve(import.meta.dirname, "../video/index.ts"));
    const browser = await openBrowser("chrome", { browserExecutable: process.env.OPENSOURCEBOOK_CHROME ?? null, chromiumOptions: { gl: "angle" } });
    try {
      const composition = await selectComposition({ serveUrl, id: "OpenSourcebook", inputProps, puppeteerInstance: browser });
      const output = join(folder, `${mode}.png`);
      await renderStill({ serveUrl, composition, inputProps, frame: 90, imageFormat: "png", output, puppeteerInstance: browser });
      assert.ok(statSync(output).size > 1000);
    } finally {
      await browser.close({ silent: true });
      if (!process.env.TRANSITION_STILLS_DIR) rmSync(folder, { recursive: true, force: true });
    }
  });
}

test("service builds preserve boundary silence and history across scenes", async () => {
  const folder = mkdtempSync(join(tmpdir(), "osb-boundary-service-"));
  const context: SceneContext = {
    title: "Subjects", idea: "A subject continues", brief: "Follow a subject", style: styleNames()[0]!,
    frame: { width: 800, height: 800 }, scene: { id: "first", narration: "Subject", visual: "A subject", onScreenText: ["Subject"], cites: [] },
    timing: { seconds: 2, words: [{ text: "Subject", start: 0.2, end: 1.6 }] },
    features: { styleWorlds: false, autoCamera: false },
  };
  try {
    const first = await buildScene(context, '@0\ntext subject "Subject"', folder);
    assert.equal(first.ok, true, first.problems.join("; "));
    assert.ok(Math.abs(first.handoff!.narration!.trailingSilence! - 0.4) < 1e-8);
    const second = await buildScene({ ...context, previous: first.handoff, scene: { ...context.scene, id: "second" } }, '@0\ntext subject "Subject"', folder);
    assert.equal(second.ok, true, second.problems.join("; "));
    assert.equal(second.transition?.mode, "carry");
    assert.equal(second.transition?.frames, 19);
    assert.deepEqual(second.handoff?.transitionHistory, ["carry"]);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
