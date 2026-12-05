import { describe, expect, it } from "vitest";
import { DEPTH_TARGETS } from "../src/types";

describe("depth targets", () => {
  it("enables research for standard and deeper requests only", () => {
    expect(DEPTH_TARGETS.saveOnly.research).toBe(false);
    expect(DEPTH_TARGETS.light.research).toBe(false);
    expect(DEPTH_TARGETS.standard.research).toBe(true);
    expect(DEPTH_TARGETS.deep.research).toBe(true);
  });
});
