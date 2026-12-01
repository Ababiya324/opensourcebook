import { expect, test } from "vitest";
import { findDrawing, layoutFrame, type Drawing } from "./stillFrame";

/** A drawing on `n` samples a side, busy where the ranges say (in samples, end not included). */
function drawing(rows: number, cols: number, busyRows: [number, number][], busyCols: [number, number][]): Drawing {
  const mark = (n: number, ranges: [number, number][]) => Array.from({ length: n }, (_, i) => ranges.some(([a, b]) => i >= a && i < b));
  return { rows: mark(rows, busyRows), cols: mark(cols, busyCols) };
}

/** Which frame pixels along one side the box shows, from a placement's offset and scale. */
const shown = (offset: number, scale: number, box: number): [number, number] => [-offset / scale, (box - offset) / scale];

test("with nothing known of its drawing, a frame near the card's shape covers it and a tall one is shown whole", () => {
  expect(layoutFrame(1920, 1080, 320, 200)).toMatchObject({ h: 200 });
  expect(layoutFrame(1920, 1080, 320, 200).w).toBeGreaterThan(320);
  const tall = layoutFrame(1080, 1920, 320, 200);
  expect(tall.h).toBeCloseTo(200);
  expect(tall.x).toBeCloseTo((320 - tall.w) / 2);
});

test("a tall frame's drawing is zoomed to fill a wide card, cutting only between its lines", () => {
  // 1080 by 1920, sampled 54 by 96: a title (rows 10-14), a picture (30-49), a caption (60-64), centre columns.
  const d = drawing(96, 54, [[10, 15], [30, 50], [60, 65]], [[8, 46]]);
  const fit = layoutFrame(1080, 1920, 320, 200, d);
  const k = fit.w / 1080;
  // It fills the card's width with the drawing, not a thin strip.
  const [left, right] = shown(fit.x, k, 320);
  expect(right - left).toBeLessThan(1080 * 0.9);
  // Its top and bottom cuts fall on empty rows, so no line is cut.
  const [top, bottom] = shown(fit.y, k, 200);
  const row = (px: number) => Math.floor((px / 1920) * 96);
  for (const edge of [top, bottom]) if (edge > 0 && edge < 1920) expect(d.rows[row(edge)]).toBe(false);
});

test("a drawing whose every row holds a line it would have to cut eases off until it is whole", () => {
  const d = drawing(96, 54, [[5, 91]], [[20, 34]]);
  const fit = layoutFrame(1080, 1920, 320, 200, d);
  const k = fit.w / 1080;
  const [top, bottom] = shown(fit.y, k, 200);
  expect(top).toBeLessThanOrEqual((5 / 96) * 1920 + 0.5);
  expect(bottom).toBeGreaterThanOrEqual((91 / 96) * 1920 - 0.5);
});

test("a small bright drawing on a dark page is zoomed in, never past the most a frame may grow", () => {
  const d = drawing(54, 96, [[24, 30]], [[40, 56]]);
  const fit = layoutFrame(1920, 1080, 320, 200, d);
  expect(fit.w).toBeGreaterThan(320 * 2);
  expect(fit.w).toBeLessThanOrEqual(1920 * Math.min(320 / 1920, 200 / 1080) * 4 + 0.01);
});

test("a photograph running off every edge is cropped like any picture", () => {
  const d = drawing(54, 96, [[0, 54]], [[0, 96]]);
  const fit = layoutFrame(1080, 1920, 320, 200, d);
  expect(fit.w).toBeCloseTo(320);
  expect(fit.y).toBeCloseTo((200 - fit.h) / 2);
});

test("the drawing is found against the colour its corners share", () => {
  const w = 4;
  const h = 6;
  const px = new Uint8ClampedArray(w * h * 4).fill(250);
  px.set([20, 20, 20, 255], (2 * w + 1) * 4);
  px.set([20, 20, 20, 255], (3 * w + 2) * 4);
  expect(findDrawing(px, w, h)).toEqual({ rows: [false, false, true, true, false, false], cols: [false, true, true, false] });
});
