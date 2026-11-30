import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Props, Theme } from "../core/types.ts";
import { resolveStyle } from "./format.ts";
import { paintPath, paintSurface, paintText } from "./paint.ts";

const palette = { paper: "#f6f4ef", ink: "#18293b", accent: "#b23224", highlight: "#ffee66" };
const theme: Theme = { colors: palette, fonts: { title: "sans-serif", body: "sans-serif" }, moveFrames: 16, ease: "smooth" };
const spec = (render: Record<string, unknown>) => resolveStyle({ palette, render });
const edge: Props = { points: [0, 0, 140, 0, 140, 100], stroke: palette.ink, strokeWidth: 10 };
const card: Props = { points: [0, 0, 160, 0, 160, 100, 0, 100], closed: 1, fill: palette.accent };
const paint = (a: Props, s = spec({})) => paintPath(a, "subject", s, palette.paper, palette.accent);

test("marker outlines taper, carry at corners and overlap as translucent ink", () => {
  const s = spec({ line: { pen: "marker", wobble: 0, nib: 0, pressure: 0 } });
  const layers = paint(edge, s);
  assert.equal(layers.length, 4);
  assert.ok(layers.every((l) => l.fill === palette.ink && l.opacity > 0 && l.opacity < 1));
  const points = [...layers[0]!.d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(points.some(([x]) => x! > 140), "tiny corner carry");
  const entry = Math.abs(points[0]![1]!);
  assert.ok(points.some(([, y]) => Math.abs(y!) > entry + 0.5), "body is wider than entry");
  assert.deepEqual(paint(edge, s), layers);
  assert.deepEqual(paint({ ...edge, x: 100, rotate: 20, opacity: 0.4 }, s), layers);
  assert.deepEqual(paint({ ...edge, drawn: 0 }, s), []);
  assert.equal(paint({ ...edge, drawn: 0.3 }, s).length, 2, "no future corner");
  assert.match(paint(edge, spec({ line: { pen: "ink" } }))[0]!.d, /Z$/);
  assert.ok(paint(edge, spec({ line: { pen: "marker", grain: 0.2 } })).some((l) => l.dry), "custom marker texture is kept");
  assert.ok(paint(edge, spec({ line: { pen: "marker", glow: 0.5 } })).some((l) => l.stroke && l.width), "custom marker light is kept");
});

test("grid has quiet subdivisions, stronger major lines and registration crosses", () => {
  const grid = paintSurface(spec({ surface: { grid: 48, major: 5 } }), palette.paper, theme).grid!;
  assert.equal(grid.spacing, 48);
  assert.equal(grid.major, 5);
  assert.ok(grid.majorWidth > grid.width);
  assert.ok(grid.majorOpacity > grid.opacity);
  assert.ok(grid.tickSize < grid.spacing / 8);
  assert.match(grid.ticks, /^M.*h.*M.*v/);
  assert.equal(paintSurface(spec({}), palette.paper, theme).grid, undefined);
});

test("board and paper sheen stays faint and does not darken the surface", () => {
  for (const kind of ["board", "paper"]) {
    const s = paintSurface(spec({ surface: { kind } }), palette.paper, theme);
    assert.equal(s.color, palette.paper);
    assert.equal(s.sheen!.color, "#ffffff");
    assert.ok(s.sheen!.opacity < 0.1);
  }
  assert.equal(paintSurface(spec({}), palette.paper, theme).sheen, undefined);
});

test("elevation gives two ambient shadows and a hairline upper rim with an off switch", () => {
  const layers = paint(card);
  assert.equal(layers.filter((l) => l.blur).length, 2);
  assert.ok(layers[0]!.blur! > layers[1]!.blur!);
  assert.ok(layers.slice(0, 2).every((l) => l.opacity < 0.15));
  assert.ok(layers.some((l) => l.stroke === "#ffffff" && l.width! <= 1));
  assert.equal(paint({ ...card, elevation: 0 }).length, 1);
  assert.equal(paint({ ...card, fill: palette.paper }).length, 1);
  assert.equal(paint(edge).filter((l) => l.blur).length, 0);
  const stroked = paint({ ...card, stroke: palette.ink, strokeWidth: 5 });
  assert.equal(stroked.at(-1)!.rim, true, "rim remains visible above the outline");
  assert.equal(stroked.filter((l) => l.rim).length, 1, "one batched rim path");
  assert.ok(paint({ ...card, elevation: 9 })[0]!.blur! > layers[0]!.blur!);
});

test("grain motion is frame-pure, correlated and repeatable out of order", () => {
  const s = spec({ surface: { grain: 0.4 } });
  const at = (time: number) => paintSurface(s, palette.paper, theme, time);
  const first = JSON.stringify(at(1));
  const next = at(1 + 1 / 24);
  assert.notEqual(JSON.stringify(next), first);
  assert.equal(JSON.stringify(at(1)), first);
  assert.equal(JSON.stringify(at(1.001)), first);
  assert.equal(at(1).grain!.seed, next.grain!.seed);
  assert.ok(Math.abs(at(1).grain!.x - next.grain!.x) < 0.5);
  assert.equal(at(1).grain!.opacity, next.grain!.opacity);
});

test("paint and draw never branch on registry style identities or wall-clock randomness", () => {
  for (const file of ["paint.ts", "draw.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /whiteboard|blueprint|documentary|["']flat["']|style\.name/);
    assert.doesNotMatch(source, /Math\.random|Date\.now|performance\.now/);
  }
});

test("in a style that writes in capitals, code keeps its case and other words do not", () => {
  const style = resolveStyle({ palette, render: { type: { case: "upper", mono: "Menlo, monospace" } } });
  const t: Theme = { ...theme, fonts: { ...theme.fonts, mono: "Menlo, monospace" } };
  assert.equal(paintText({ text: "None", font: "mono" }, "c.1.1", t, style, palette.paper).text, "None");
  assert.equal(paintText({ text: "x = 1", font: "Menlo, monospace" }, "c.1", t, style, palette.paper).text, "x = 1");
  assert.equal(paintText({ text: "title", font: "title" }, "t", t, style, palette.paper).text, "TITLE");
});
