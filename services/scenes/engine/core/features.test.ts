import test from "node:test";
import assert from "node:assert/strict";
import {
  MOTION_FEATURES,
  MOTION_FEATURE_NAMES,
  defaultFeatureFlags,
  featureEnabled,
  featuresFromEnv,
} from "./features.ts";

test("all 15 motion features exist and default to enabled", () => {
  assert.equal(MOTION_FEATURE_NAMES.length, 15);
  const steps = MOTION_FEATURE_NAMES.map((k) => MOTION_FEATURES[k].step).sort((a, b) => a - b);
  assert.deepEqual(steps, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

  const defaults = defaultFeatureFlags();
  const fromEmptyEnv = featuresFromEnv({});
  assert.deepEqual(fromEmptyEnv, defaults);
  for (const name of MOTION_FEATURE_NAMES) {
    assert.equal(fromEmptyEnv[name], true);
    assert.equal(featureEnabled(name, undefined, {}), true);
  }
});

test("SCENES_ONLY enables only the listed features", () => {
  const flags = featuresFromEnv({ SCENES_ONLY: "transforms, continuity, style-worlds, 0" });
  assert.equal(flags.toolkit, true);
  assert.equal(flags.transforms, true);
  assert.equal(flags.continuity, true);
  assert.equal(flags.styleWorlds, true);
  assert.equal(flags.autoCamera, false);
  assert.equal(flags.craftRules, false);

  const none = featuresFromEnv({ SCENES_ONLY: "none" });
  for (const name of MOTION_FEATURE_NAMES) assert.equal(none[name], false);
});

test("SCENES_DISABLE turns off named features or all", () => {
  const some = featuresFromEnv({ SCENES_DISABLE: "autoCamera, rebuilt_figures" });
  assert.equal(some.autoCamera, false);
  assert.equal(some.rebuiltFigures, false);
  assert.equal(some.transforms, true);

  assert.equal(featuresFromEnv({ SCENES_DISABLE: "teachingPlan" }).teachingPlan, false);
  assert.equal(featuresFromEnv({ SCENES_DISABLE: "teachingPlan" }).beatFrames, true);

  const allOff = featuresFromEnv({ SCENES_DISABLE: "all" });
  for (const name of MOTION_FEATURE_NAMES) assert.equal(allOff[name], false);
});

test("SCENES_STEP_* overrides SCENES_ONLY and SCENES_DISABLE", () => {
  const flags = featuresFromEnv({
    SCENES_ONLY: "toolkit",
    SCENES_DISABLE: "all",
    SCENES_STEP_TRANSFORMS: "1",
    SCENES_STEP_STYLE_WORLDS: "true",
    SCENES_STEP_6: "on",
  });
  assert.equal(flags.transforms, true);
  assert.equal(flags.styleWorlds, true);
  assert.equal(flags.pointing, true);
  assert.equal(flags.toolkit, false);

  const turnedOff = featuresFromEnv({
    SCENES_ONLY: "toolkit,movingType",
    SCENES_STEP_MOVING_TYPE: "0",
  });
  assert.equal(turnedOff.toolkit, true);
  assert.equal(turnedOff.movingType, false);
});

test("explicit flags passed to featureEnabled override env settings", () => {
  const env = { SCENES_DISABLE: "all" };
  assert.equal(featureEnabled("transforms", undefined, env), false);
  assert.equal(featureEnabled("transforms", { transforms: true }, env), true);
  assert.equal(featureEnabled("continuity", { transforms: true }, env), false);
});
