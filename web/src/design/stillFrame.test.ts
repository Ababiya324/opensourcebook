import { expect, test } from "vitest";
import { layoutFrame } from "./stillFrame";

test("a frame the card's shape covers it; a tall frame on a wide card shows nearly whole, centred, larger than a strict fit", () => {
  expect(layoutFrame(1920, 1080, 320, 200)).toMatchObject({ mode: "cover", h: 200 });
  const tall = layoutFrame(1080, 1920, 320, 200);
  expect(tall.mode).toBe("whole");
  expect(tall.w).toBeCloseTo(1080 * (200 / 1920) * 1.5);
  expect(tall.x).toBeCloseTo((320 - tall.w) / 2);
  expect(tall.y).toBeLessThan(0);
  expect(tall.y + tall.h).toBeGreaterThan(200);
});
