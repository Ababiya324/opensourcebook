import { expect, test } from "vitest";
import type { Providers } from "../../api/types";
import { reviewOf } from "./makers";

const withPicks = (picks: Record<string, unknown>) => ({ providers: [], picks }) as unknown as Providers;

test("a shape with no reviewer picked is reviewed by nobody", () => {
  expect(reviewOf(undefined, "video")).toEqual({ kind: "off" });
  expect(reviewOf(withPicks({ video: { agent: "zeta" } }), "video")).toEqual({ kind: "off" });
});

test("a saved reviewer pick is kept, and a saved off stays off", () => {
  expect(reviewOf(withPicks({ "video.review": { agent: "zeta", model: "z-big" } }), "video")).toEqual({ kind: "own", pick: { agent: "zeta", model: "z-big" } });
  expect(reviewOf(withPicks({ "video.review": { off: true } }), "video")).toEqual({ kind: "off" });
});
