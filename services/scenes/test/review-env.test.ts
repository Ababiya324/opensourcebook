import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewFromEnv } from "../src/review-env.ts";

test("the fresh viewer is off when nothing says otherwise", () => {
  assert.deepEqual(reviewFromEnv({}), { on: false });
  assert.deepEqual(reviewFromEnv({ SCENES_REVIEW: "" }), { on: false });
  assert.deepEqual(reviewFromEnv({ SCENES_REVIEW: "off" }), { on: false });
});

test("SCENES_REVIEW=on turns it on, with its own model and effort when named", () => {
  assert.deepEqual(reviewFromEnv({ SCENES_REVIEW: "on" }), { on: true });
  assert.deepEqual(reviewFromEnv({ SCENES_REVIEW: "1", SCENES_REVIEW_MODEL: " m ", SCENES_REVIEW_EFFORT: "low" }), { on: true, model: "m", effort: "low" });
});
