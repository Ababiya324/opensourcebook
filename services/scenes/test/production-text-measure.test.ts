import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../engine/core/compile.ts";
import { evaluate } from "../engine/core/evaluate.ts";
import { measure } from "../engine/kits/text-browser.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { sceneContext } from "../pipeline/stages/scene.ts";
import type { Project } from "../schemas/project.ts";
import { useChrome } from "../src/chrome.ts";
useChrome();


test("production typography uses the rendered font to size reveal masks", () => {
  const look = themeFrom("flat");
  const context = sceneContext({ input: { style: "flat" }, narration: { seconds: 6, words: [{ text: "Wide", start: 0 }] } } as Project, look);
  assert.equal(context.measure, measure);
  const text = "WWWWWW", size = 90, font = look.fonts.body, weight = 700;
  const width = measure({ clusters: [...text], font, weight }).edges.at(-1)! * size;
  assert.ok(width > text.length * 0.55 * size + size * 0.15, "wide letters expose the estimate's clipping");
  const scene = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "label", kind: "text", props: { text, size, font, weight } }], play: [{ target: "label", behavior: "reveal", args: { frames: 20 } }] }] }, context);
  const flatten = (nodes: ReturnType<typeof evaluate>): ReturnType<typeof evaluate> => nodes.flatMap(n => [n, ...flatten(n.children)]);
  const mask = flatten(evaluate(scene, 30)).find(n => n.id === "label.type.0")!;
  assert.ok(mask, "reveal creates its word mask");
  const points = mask.props.clip as number[];
  assert.ok(Math.max(...points.filter((_, i) => i % 2 === 0)) - Math.min(...points.filter((_, i) => i % 2 === 0)) >= width);
});
