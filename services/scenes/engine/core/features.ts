export const MOTION_FEATURES = {
  toolkit: { step: 0, description: "Scene-maker inspection toolkit (osb pdf/img/chart CLI)" },
  ideaDesign: { step: 1, description: "Design-from-idea prompt and per-scene design thinking" },
  bannedDefaults: { step: 2, description: "Banned generic layout defaults and visual rejection checks" },
  buildingBlocks: { step: 3, description: "Building-block helpers, library pieces, and art-direction craft" },
  transforms: { step: 4, description: "Element and group transform primitives and behaviors" },
  continuity: { step: 5, description: "Cross-scene element carry-over and visual continuity" },
  pointing: { step: 6, description: "Target pointing, highlight focus, and smooth zoom helpers" },
  styleWorlds: { step: 7, description: "Style world definitions (palette, light, depth, camera, transition)" },
  movingType: { step: 8, description: "Kinetic typography behaviors and keyword emphasis" },
  autoCamera: { step: 9, description: "Automatic camera framing and motion choreography" },
  rebuiltFigures: { step: 10, description: "Traced and rebuilt editable vector figures" },
  autoTransitions: { step: 12, description: "Automatic explanation-led scene transitions" },
  craftRules: { step: 11, description: "Craft rule checks and diagnostic feedback in scene reports" },
  beatFrames: { step: 13, description: "Each taken beat answered with its frames and words, judged in seen before the next" },
  teachingPlan: { step: 14, description: "The whole video, then each scene, planned before any scene is written; each plan shown back as its scene is written" },
} as const;

export type MotionFeature = keyof typeof MOTION_FEATURES;
export type FeatureFlags = Record<MotionFeature, boolean>;
export type FeatureEnv = Record<string, string | undefined>;

export const MOTION_FEATURE_NAMES = Object.keys(MOTION_FEATURES) as MotionFeature[];

const FEATURE_ALIASES = new Map<string, MotionFeature>();
for (const name of MOTION_FEATURE_NAMES) {
  const { step } = MOTION_FEATURES[name];
  FEATURE_ALIASES.set(name.toLowerCase(), name);
  FEATURE_ALIASES.set(String(step), name);
  FEATURE_ALIASES.set(`step${step}`, name);
}

function normalizeToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/[-_\s]/g, "");
}

function resolveFeatureToken(raw: string): MotionFeature | undefined {
  return FEATURE_ALIASES.get(normalizeToken(raw));
}

function toSnakeUpper(name: string): string {
  return name.replace(/[A-Z]/g, (m) => `_${m}`).toUpperCase();
}

function parseBoolEnv(raw: string | undefined): boolean | undefined {
  if (raw === undefined) return undefined;
  const v = raw.trim().toLowerCase();
  if (!v) return undefined;
  if (v === "1" || v === "true" || v === "yes" || v === "on") return true;
  if (v === "0" || v === "false" || v === "no" || v === "off") return false;
  return undefined;
}

function defaultEnv(): FeatureEnv {
  return typeof process !== "undefined" && process.env ? process.env : {};
}

export function defaultFeatureFlags(): FeatureFlags {
  const flags = {} as FeatureFlags;
  for (const name of MOTION_FEATURE_NAMES) flags[name] = true;
  return flags;
}

/**
 * Resolve all motion feature switches from environment variables:
 *   1. All features default to enabled (`true`).
 *   2. `SCENES_ONLY=a,b` enables only those named features (or steps).
 *   3. `SCENES_DISABLE=a,b` (or `all` / `*`) disables listed features.
 *   4. `SCENES_STEP_<NAME>=0|1` (or `SCENES_STEP_<N>=0|1`) overrides individual switches.
 */
export function featuresFromEnv(env: FeatureEnv = defaultEnv()): FeatureFlags {
  const flags = defaultFeatureFlags();

  const onlyRaw = env.SCENES_ONLY;
  if (onlyRaw !== undefined && onlyRaw.trim() !== "") {
    for (const name of MOTION_FEATURE_NAMES) flags[name] = false;
    for (const tok of onlyRaw.split(/[\s,]+/).filter(Boolean)) {
      const lowered = tok.trim().toLowerCase();
      if (lowered === "none" || lowered === "off") continue;
      if (lowered === "all" || lowered === "*") {
        for (const name of MOTION_FEATURE_NAMES) flags[name] = true;
        continue;
      }
      const feature = resolveFeatureToken(tok);
      if (feature) flags[feature] = true;
    }
  }

  const disableRaw = env.SCENES_DISABLE;
  if (disableRaw !== undefined && disableRaw.trim() !== "") {
    for (const tok of disableRaw.split(/[\s,]+/).filter(Boolean)) {
      const lowered = tok.trim().toLowerCase();
      if (lowered === "all" || lowered === "*") {
        for (const name of MOTION_FEATURE_NAMES) flags[name] = false;
        continue;
      }
      const feature = resolveFeatureToken(tok);
      if (feature) flags[feature] = false;
    }
  }

  for (const name of MOTION_FEATURE_NAMES) {
    const snake = toSnakeUpper(name);
    const upper = name.toUpperCase();
    const step = MOTION_FEATURES[name].step;
    const raw =
      env[`SCENES_STEP_${snake}`] ??
      env[`SCENES_STEP_${upper}`] ??
      env[`SCENES_STEP_${step}`];
    const parsed = parseBoolEnv(raw);
    if (parsed !== undefined) flags[name] = parsed;
  }

  return flags;
}

export function featureEnabled(
  name: MotionFeature,
  flags?: Partial<FeatureFlags>,
  env: FeatureEnv = defaultEnv(),
): boolean {
  if (flags && flags[name] !== undefined) return Boolean(flags[name]);
  return featuresFromEnv(env)[name];
}
