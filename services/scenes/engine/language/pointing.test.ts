import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Resolved, SceneDoc, Value } from "../core/types.ts";
import { POINTING, POINTING_MODES, point, pointingMode, type PointingStyle } from "./pointing.ts";
import { featureEnabled } from "../core/features.ts";
const ctx = (on = true): CompileContext => ({ width: 800, height: 600, fps: 30, frames: 90, features: { pointing: on }, theme: { colors: { ink: "#111111", accent: "#cc5500" }, fonts: { body: "sans-serif", title: "sans-serif" }, moveFrames: 12, ease: "smooth" }, kits: [{ name: "test", behaviors: POINTING }] });
const doc = (mode: string): SceneDoc => ({ steps: [{ at: 0, enter: "none", add: [{ id: "subject", kind: "group", props: { x: 200, y: 200 } }, { id: "subject.shape", parent: "subject", kind: "path", props: { points: [-50, -40, 50, -40, 50, 40, -50, 40, -50, -40], stroke: "ink", strokeWidth: 6 } }, { id: "other", kind: "text", props: { x: 600, y: 400, text: "Context", size: 30 } }], set: { camera: { zoom: 1 } } }, { at: 15, play: [{ target: "subject", behavior: "point", args: { mode, text: "Detail" } }] }] });
const flat = (nodes: Resolved[]): Resolved[] => nodes.flatMap((n) => [n, ...flat(n.children)]);
for (const mode of POINTING_MODES) {
  test(`point ${mode} creates its distinct result`, () => {
    const scene = compile(doc(mode), ctx());
    const nodes = flat(evaluate(scene, 40));
    if (mode === "react") assert.equal(nodes.find((n) => n.id === "subject")!.props.scaleX, 1.06);
    if (mode === "dim") { assert.equal(nodes.find((n) => n.id === "other")!.props.opacity, 0.6); assert.equal(nodes.find((n) => n.id === "subject.shape")!.props.opacity, 1); }
    if (mode === "zoom") assert.ok(Number(nodes.find((n) => n.id === "camera")!.props.zoom) > 1);
    if (["pullout", "redraw", "label"].includes(mode)) {
      const copies = nodes.filter((n) => n.id.includes(".point"));
      assert.ok(copies.length);
      assert.ok(copies.every((n) => n.props.opacity === 1));
      assert.ok(flat(evaluate(scene, 14)).filter((n) => n.id.includes(".point")).every((n) => n.props.opacity === 0));
      if (mode === "redraw") assert.equal(copies[0]!.props.stroke, "#cc5500");
      if (mode === "label") assert.equal(copies[0]!.props.text, "Detail");
      if (mode === "pullout") assert.equal(copies[0]!.props.scaleX, 1.6);
    }
  });
  test(`point ${mode} off leaves the original scene intact`, () => {
    const input = doc(mode);
    const baseline = structuredClone(input); baseline.steps.pop();
    assert.deepEqual(compile(input, ctx(false)), compile(baseline, ctx(false)));
    assert.equal(featureEnabled("pointing", ctx(false).features), false);
  });
}
test("point mode comes from style and validates author input", () => {
  assert.equal(pointingMode(undefined, { mode: "pullout" }), "pullout");
  assert.throws(() => pointingMode("unknown"), /unknown pointing/);
});

// A kit whose point reads a style's own way of pointing, as a style's design does.
const styled = (style: PointingStyle): CompileContext => ({ ...ctx(), kits: [{ name: "test", behaviors: { point: (a) => point(a, style) } }] });
const labelled = (args: Record<string, Value>, withText = true): SceneDoc => ({
  steps: [
    { at: 0, enter: "none", add: [
      { id: "card", kind: "group", props: { x: 300, y: 250 } },
      { id: "card.box", parent: "card", kind: "path", props: { points: [-60, -30, 60, -30, 60, 30, -60, 30, -60, -30], stroke: "ink", strokeWidth: 4 } },
      ...(withText ? [{ id: "card.name", parent: "card", kind: "text", props: { text: "Queue", size: 28 } }] : []),
    ] },
    { at: 15, play: [{ target: "card", behavior: "point", args }] },
  ],
});
const copiesAt = (scene: ReturnType<typeof compile>, f: number) => flat(evaluate(scene, f)).filter((n) => n.id.includes(".point"));

test("point label on a group writes the words of the text inside it", () => {
  const copies = copiesAt(compile(labelled({ mode: "label" }), ctx()), 40);
  assert.equal(copies.length, 1);
  assert.equal(copies[0]!.kind, "text");
  assert.equal(copies[0]!.props.text, "Queue");
});

test("a style's label way falls back to redraw when the target has no words", () => {
  const copies = copiesAt(compile(labelled({}, false), styled({ mode: "label", color: "accent" })), 40);
  assert.ok(copies.length);
  assert.ok(copies.every((n) => n.kind === "path" && n.props.stroke === "#cc5500"));
  // With words, the same style labels.
  assert.equal(copiesAt(compile(labelled({}), styled({ mode: "label" })), 40)[0]!.props.text, "Queue");
});

test("an explicit label with nothing to write is an error, not a quiet redraw", () => {
  assert.throws(() => compile(labelled({ mode: "label" }, false), ctx()), /point label needs text=/);
  assert.throws(() => compile(labelled({ mode: "label" }, false), styled({ mode: "label" })), /point label needs text=/);
});

test("pullout grows by the style's grow unless the author gives one", () => {
  const scale = (args: Record<string, Value>, style: PointingStyle) => copiesAt(compile(labelled(args, false), styled(style)), 40)[0]!.props.scaleX;
  assert.equal(scale({}, { mode: "pullout", grow: 2.2 }), 2.2);
  assert.equal(scale({ grow: 1.3 }, { mode: "pullout", grow: 2.2 }), 1.3);
  assert.equal(scale({}, { mode: "pullout" }), 1.6);
});

// A card of 120 x 60 at (x, y), pointed at in a frame of 800 x 600 whose edge margin is 30.
const cardAt = (x: number, y: number, args: Record<string, Value>, scale = 1): SceneDoc => ({
  steps: [
    { at: 0, enter: "none", add: [
      { id: "card", kind: "group", props: { x, y } },
      { id: "card.box", parent: "card", kind: "path", props: { points: [-60 * scale, -30 * scale, 60 * scale, -30 * scale, 60 * scale, 30 * scale, -60 * scale, 30 * scale, -60 * scale, -30 * scale], stroke: "ink", strokeWidth: 4 } },
    ] },
    { at: 15, play: [{ target: "card", behavior: "point", args }] },
  ],
});
const labelOf = (x: number, y: number, args: Record<string, Value> = {}) => {
  const scene = compile(cardAt(x, y, { mode: "label", text: "Queue", ...args }), ctx());
  const nodes = flat(evaluate(scene, 40));
  return { text: nodes.find((n) => n.kind === "text" && n.id.includes(".point"))!, stem: nodes.find((n) => n.id.endsWith(".leader") || n.id.includes(".leader")), all: nodes };
};
const MARGIN = 30; // 5% of the shorter side of the 800 x 600 frame
const edges = (t: Resolved) => { const size = Number(t.props.size); const tw = Number(t.props.tw); return { x0: Number(t.props.x) - tw / 2, x1: Number(t.props.x) + tw / 2, y0: Number(t.props.y) - size / 2, y1: Number(t.props.y) + size / 2 }; };

test("label sits clear below the part with a stem joining them", () => {
  const { text, stem } = labelOf(300, 250);
  const box = { y1: 280 };
  assert.ok(edges(text).y0 > box.y1, "the label starts below the part's lowest point");
  assert.ok(stem, "an offset label gets a stem");
  assert.equal(stem!.props.screen, 1);
  const [x0, y0, x1, y1] = stem!.props.points as number[];
  assert.equal(x0, x1);
  assert.equal(y0, 280);
  assert.ok(y1! > y0! && y1! <= edges(text).y0, "the stem runs from the part to the label, not through the words");
  assert.equal(flat(evaluate(compile(cardAt(300, 250, { mode: "label", text: "Queue" }), ctx()), 14)).filter((n) => n.id.includes(".leader")).every((n) => n.props.opacity === 0), true);
});

test("label moves above the part when there is no room below", () => {
  const { text, stem } = labelOf(300, 560);
  assert.ok(edges(text).y1 < 530, "the label ends above the part's top edge (y 530)");
  assert.ok(edges(text).y0 >= MARGIN);
  const [, from, , to] = stem!.props.points as number[];
  assert.equal(from, 530);
  assert.ok(to! < from! && to! >= edges(text).y1);
});

test("label stays inside the margins however near the edge the part is", () => {
  for (const [x, y] of [[40, 300], [770, 300], [400, 20], [400, 585], [10, 10], [795, 595]] as const) {
    const { text } = labelOf(x, y, { text: "A longer label for the part" });
    const e = edges(text);
    assert.ok(e.x0 >= MARGIN - 1e-6 && e.x1 <= 800 - MARGIN + 1e-6, `x ${x},${y}: ${e.x0}..${e.x1}`);
    assert.ok(e.y0 >= MARGIN - 1e-6 && e.y1 <= 600 - MARGIN + 1e-6, `y ${x},${y}: ${e.y0}..${e.y1}`);
  }
});

test("label never overlaps the part's own strokes when there is room", () => {
  for (const [x, y] of [[300, 250], [100, 100], [700, 300], [400, 560], [400, 60]] as const) {
    const e = edges(labelOf(x, y).text);
    const apart = e.y0 > y + 30 || e.y1 < y - 30 || e.x0 > x + 60 || e.x1 < x - 60;
    assert.ok(apart, `label at ${x},${y} is clear of the card`);
  }
});

test("an author's label position is kept but still held inside the frame", () => {
  const given = labelOf(300, 250, { x: 200, y: 400 }).text;
  assert.equal(given.props.x, 200);
  assert.equal(given.props.y, 400);
  const off = labelOf(300, 250, { x: -500, y: 9000 }).text;
  const e = edges(off);
  assert.ok(e.x0 >= MARGIN - 1e-6 && e.y1 <= 600 - MARGIN + 1e-6);
});

const reach = (scene: ReturnType<typeof compile>) => {
  const copies = copiesAt(scene, 40).filter((n) => n.kind === "path");
  const pts = copies.flatMap((n) => { const p = n.props.points as number[]; return Array.from({ length: p.length / 2 }, (_, i) => [Number(n.props.x) + p[i * 2]! * Number(n.props.scaleX), Number(n.props.y) + p[i * 2 + 1]! * Number(n.props.scaleY)]); });
  return { x0: Math.min(...pts.map((p) => p[0]!)), x1: Math.max(...pts.map((p) => p[0]!)), y0: Math.min(...pts.map((p) => p[1]!)), y1: Math.max(...pts.map((p) => p[1]!)) };
};

test("pullout keeps the enlarged copy inside the frame margins", () => {
  for (const [x, y, args] of [[700, 300, {}], [100, 300, {}], [400, 40, {}], [400, 570, {}], [780, 580, { grow: 3 }], [400, 300, { x: 790, y: -50, grow: 2.5 }]] as const) {
    const e = reach(compile(cardAt(x, y, { mode: "pullout", ...args }), ctx()));
    assert.ok(e.x0 >= MARGIN - 1e-6 && e.x1 <= 800 - MARGIN + 1e-6, `${x},${y} ${JSON.stringify(args)} x ${e.x0}..${e.x1}`);
    assert.ok(e.y0 >= MARGIN - 1e-6 && e.y1 <= 600 - MARGIN + 1e-6, `${x},${y} ${JSON.stringify(args)} y ${e.y0}..${e.y1}`);
  }
});

test("pullout shrinks its growth rather than overflow a frame the part nearly fills", () => {
  const scene = compile(cardAt(400, 300, { mode: "pullout", grow: 4 }, 5), ctx());
  const copy = copiesAt(scene, 40)[0]!;
  assert.ok(Number(copy.props.scaleX) < 4);
  const e = reach(scene);
  assert.ok(e.x0 >= MARGIN - 1e-6 && e.x1 <= 800 - MARGIN + 1e-6 && e.y0 >= MARGIN - 1e-6 && e.y1 <= 600 - MARGIN + 1e-6);
});

test("pullout measures SVG sections and preserves hidden and translucent surfaces", () => {
  const source: SceneDoc = { steps: [
    { at: 0, enter: "none", add: [
      { id: "section", kind: "group", props: { x: 200, y: 200 } },
      { id: "wall", parent: "section", kind: "path", props: { d: "M-50 -40 L50 -40 L50 40 L-50 40 Z", opacity: 0.4, fill: "ink" } },
      { id: "cap", parent: "section", kind: "path", props: { d: "M-50 -40 L50 -40 L50 40 Z", opacity: 0 } },
    ] },
    { at: 15, play: [{ target: "section", behavior: "point", args: { mode: "pullout", x: 600, y: 200 } }] },
  ] };
  const scene = compile(source, ctx());
  const copies = flat(evaluate(scene, 40)).filter(n => n.id.startsWith("section.point"));
  assert.equal(copies.length, 2);
  assert.deepEqual(copies.map(n => n.props.opacity), [0.4, 0]);
  assert.deepEqual(copies.map(n => n.props.scaleX), [1.6, 1.6]);
  assert.equal(copies[0]!.props.d, source.steps[0]!.add![1]!.props!.d);
});
