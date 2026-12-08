// Words that may not read on what is right behind them, measured from the scene's own geometry: a note beside each
// frame the agent sees, never a refusal.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Scene, SceneNode, Theme } from "../engine/core/types.ts";
import { wordsOnColor, wordsOnColorNotes } from "../src/craft-rules.ts";
import { measuredAt } from "../src/beat-frames.ts";

const theme: Theme = { colors: { ink: "#111111", paper: "#ffffff", accent: "#cb3b11", highlight: "#ffd43b" }, fonts: { title: "a", body: "b" }, moveFrames: 10, ease: "linear" };
const rect = (w: number, h: number) => [-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2, -w / 2, -h / 2];
const sceneOf = (nodes: SceneNode[]): Scene => ({ fps: 30, width: 1080, height: 1920, frames: 60, background: "paper", nodes, tracks: [], events: [] });
const box = (id: string, x: number, fill: string, w = 400): SceneNode[] => [
  { id, kind: "group", props: { x, y: 800 } },
  { id: `${id}.shape`, kind: "path", parent: id, props: { points: rect(w, 200), closed: 1, fill } },
];
const words = (id: string, parent: string, text: string, color: string, x = 0): SceneNode => ({ id, kind: "text", parent, props: { text, size: 60, color, x } });

test("words in a colour that reads on their fill, and words on the page, are not named", () => {
  const s = sceneOf([...box("a", 540, "accent"), words("a.label", "a", "A: 0", "paper"), { id: "t", kind: "text", props: { text: "plain words", size: 60, color: "ink", x: 540, y: 300 } }]);
  assert.deepEqual(wordsOnColor(s, 10, theme), []);
});

test("words the colour of their fill are named with the contrast, as a note", () => {
  const s = sceneOf([...box("a", 540, "accent"), words("a.label", "a", "A: 0", "accent")]);
  const found = wordsOnColor(s, 10, theme);
  assert.equal(found.length, 1);
  assert.deepEqual({ kind: found[0]!.kind, color: found[0]!.color, backs: found[0]!.backs, ratio: found[0]!.ratio }, { kind: "low", color: "accent", backs: ["accent"], ratio: 1 });
  assert.match(wordsOnColorNotes(found).join(" "), /"A: 0" is accent on accent, 1\.0 to 1/);
  assert.match(measuredAt(s, 10, theme, "s1"), /may not read on what is right behind them/);
});

test("words across the edge of a fill and the page are named with both", () => {
  // The words run from the middle of the box out past its right side.
  const s = sceneOf([...box("a", 540, "accent", 300), words("a.label", "a", "a long label here", "ink", 150)]);
  const found = wordsOnColor(s, 10, theme).filter((f) => f.kind === "edge");
  assert.equal(found.length, 1);
  assert.deepEqual(found[0]!.backs.sort(), ["accent", "paper"]);
  assert.match(wordsOnColorNotes(found).join(" "), /across the edge between two fills/);
});

test("a picture under the words, or words still fading in, are not judged", () => {
  const pic: SceneNode = { id: "p", kind: "image", props: { src: "/a.jpg", w: 1000, h: 1000, x: 540, y: 800 } };
  assert.deepEqual(wordsOnColor(sceneOf([pic, { id: "w", kind: "text", props: { text: "on a photo", size: 60, color: "paper", x: 540, y: 800 } }]), 10, theme), []);
  const faint = sceneOf([...box("a", 540, "accent"), { ...words("a.label", "a", "A: 0", "accent"), props: { text: "A: 0", size: 60, color: "accent", opacity: 0.3 } }]);
  assert.deepEqual(wordsOnColor(faint, 10, theme), []);
});
