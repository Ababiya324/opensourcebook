// A style world: everything beyond paint that makes a style feel like its own place — what space the frame is,
// how beats connect, which transforms, pointing and camera moves belong there, how fast it breathes, how much
// writing fits, how it sounds, and the measurable balance that keeps it true to itself.
//
// Engine code reads `design.world` generically and never names a style. Each style file declares its own world.
import { AMBIENT_PRESETS, parseBackdrop, type AmbientBackdrop, type AmbientPreset } from "../render/shaders.ts";
import { featureEnabled, type FeatureEnv, type FeatureFlags } from "../core/features.ts";
import type { Theme } from "../core/types.ts";
import { POINTING_MODES, pointingMode, type PointingMode, type PointingStyle } from "../language/pointing.ts";
import type { Design } from "./design.ts";

export const WORLD_SPACES = ["canvas", "drafting", "stage", "vector", "editorial", "slate", "panel", "sheet"] as const;
export type WorldSpace = (typeof WORLD_SPACES)[number];

// How one beat gives way to the next: one unbroken canvas, a shared subject carried across, a hard cut, a dip through
// the page color, a wipe, a cut matched on shape or position, a fast pan with motion blur, a closing and opening
// circle, or one shape becoming the next.
export const WORLD_TRANSITION_MODES = ["continuous", "carry", "cut", "dip", "wipe", "match-cut", "whip-pan", "iris", "morph"] as const;
export type WorldTransitionMode = (typeof WORLD_TRANSITION_MODES)[number];

// Which way a transition travels, for the modes that travel across the frame.
export const WORLD_TRANSITION_DIRECTIONS = ["left", "right", "up", "down", "diag"] as const;
export type WorldTransitionDirection = (typeof WORLD_TRANSITION_DIRECTIONS)[number];
export const WORLD_DIRECTED_TRANSITIONS: readonly WorldTransitionMode[] = ["continuous", "carry", "wipe", "whip-pan"];
// Modes that break the picture, which a world that never cuts cannot use.
export const WORLD_BREAKING_TRANSITIONS: readonly WorldTransitionMode[] = ["cut", "dip"];

export const WORLD_CAMERA_FEELS = ["travel", "orbit", "step", "glide", "snappy", "panel"] as const;
export type WorldCameraFeel = (typeof WORLD_CAMERA_FEELS)[number];
// Only a projected feel tips, leans and swings the camera.
export const WORLD_PROJECTED_FEELS: readonly WorldCameraFeel[] = ["orbit"];

export const WORLD_CADENCES = ["steady", "deliberate", "snappy"] as const;
export type WorldCadence = (typeof WORLD_CADENCES)[number];

export type WorldTransition = {
  mode: WorldTransitionMode;
  frames?: number;
  neverCut?: boolean;
  direction?: WorldTransitionDirection;
};

export type WorldPointing = PointingStyle & { mode: PointingMode };

export type WorldCamera = {
  feel: WorldCameraFeel;
  minZoomGain?: number;
  holdFrames?: number;
  zoomGapFrames?: number;
  endPullback?: boolean;
  maxZoom?: number;
  moveFrames?: number;
  pitch?: number; // degrees the board tips back, 0 to 40 (projected feels)
  tilt?: number; // degrees the camera leans, alternating side to side across beats, -15 to 15 (projected feels)
  orbit?: number; // degrees the camera swings around the board between beats, 0 to 35 (projected feels)
  drift?: number; // a slow push during long settled holds, as a share of zoom per second, 0 to 0.15
};

export type WorldPacing = {
  holdFrames: number;
  maxConcurrent: number;
  cadence?: WorldCadence;
};

export type WorldTextKeywords = {
  show?: boolean;
  maxPerScene?: number;
};

export type WorldText = {
  maxWordsPerFrame: number;
  titleRatio: number;
  keywords?: WorldTextKeywords;
};

export type WorldSound = {
  beds?: string[];
  cues?: string[];
  sparse?: boolean;
};

export type WorldRules = {
  lineWeight: { min: number; max: number; boldThinRatio: number };
  fullness: { maxItems: number; minEmptyShare: number };
  pacingMinHoldFrames: number;
  titleLabelRatio: number;
  maxAccentShare: number;
};

// How a frame in this world is put together, beyond what any one beat says: where its focal subject sits (in the middle,
// off to one side, or running past an edge), whether subjects may run off the frame, whether a beat grows by adding to
// what is already there or replaces it, the kinds of thing it draws with first, and its tendencies in plain words.
export const WORLD_ANCHORS = ["center", "offset", "edge"] as const;
export type WorldAnchor = (typeof WORLD_ANCHORS)[number];
export const WORLD_BUILDS = ["accrete", "replace"] as const;
export type WorldBuild = (typeof WORLD_BUILDS)[number];
export type WorldCompose = {
  anchor?: WorldAnchor;
  bleed?: boolean;
  build?: WorldBuild;
  kinds?: string[];
  // Living fields the style offers a scene (`backdrop PRESET`), never laid down by default.
  backdrops?: AmbientPreset[];
  notes?: string[];
};

// What a style is built to draw and move, as the agent will copy it: each entry is one line saying what the move does
// and a snippet of the scene language that builds as written. A snippet that opens with no state of its own (`@N`, a
// `program` or a `backdrop` line) builds on the last snippet that did, as a later keep state.
export type WorldToolkitEntry = { does: string; write: string };
// Kept small, because the whole of the current style's toolkit is given to the agent in every turn's instructions.
export const WORLD_TOOLKIT_BYTES = 1_400;

export type StyleWorld = {
  backdrop?: AmbientBackdrop;
  toolkit?: WorldToolkitEntry[];
  // Defaults for registered drawing kinds; authored node data always wins.
  kindDefaults?: Record<string, Record<string, string | number | boolean>>;
  compose?: WorldCompose;
  space: WorldSpace;
  transition: WorldTransition;
  transforms: string[];
  pointing: WorldPointing;
  camera: WorldCamera;
  pacing: WorldPacing;
  text: WorldText;
  sound: WorldSound;
  rules: WorldRules;
};

export const WORLD_KEYS = [
  "space",
  "transition",
  "transforms",
  "pointing",
  "camera",
  "pacing",
  "text",
  "sound",
  "rules",
] as const;

type Raw = Record<string, unknown>;
const IDENT = /^[a-zA-Z][a-zA-Z0-9_-]*$/;
const BASE_PALETTE_KEYS = ["paper", "ink", "accent", "highlight"];

function record(where: string, v: unknown): Raw {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`style ${where} must be an object`);
  return v as Raw;
}

function only(where: string, raw: Raw, keys: readonly string[]): void {
  for (const k of Object.keys(raw)) {
    if (!keys.includes(k)) throw new Error(`style ${where}.${k}: unknown setting. Known: ${keys.join(", ")}`);
  }
}

function pick<T extends string>(where: string, v: unknown, list: readonly T[]): T {
  if (!list.includes(v as T)) throw new Error(`style ${where}: "${String(v)}" is not one of ${list.join(", ")}`);
  return v as T;
}

function range(where: string, v: unknown, lo: number, hi: number): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) {
    throw new Error(`style ${where}: ${String(v)} must be a number from ${lo} to ${hi}`);
  }
  return v;
}

function integer(where: string, v: unknown, lo: number, hi: number): number {
  const n = range(where, v, lo, hi);
  if (!Number.isInteger(n)) throw new Error(`style ${where}: ${n} must be a whole number`);
  return n;
}

function bool(where: string, v: unknown): boolean {
  if (typeof v !== "boolean") throw new Error(`style ${where} must be true or false`);
  return v;
}

function stringList(where: string, v: unknown, opts: { nonEmpty?: boolean; ident?: boolean } = {}): string[] {
  if (!Array.isArray(v)) throw new Error(`style ${where} must be a list of strings`);
  if (opts.nonEmpty && v.length === 0) throw new Error(`style ${where} must list at least one entry`);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const [i, item] of v.entries()) {
    if (typeof item !== "string" || !item.trim()) throw new Error(`style ${where}[${i}] must be a non-empty string`);
    const clean = item.trim();
    if (opts.ident && !IDENT.test(clean)) throw new Error(`style ${where}[${i}]: "${clean}" must be a name without spaces`);
    if (seen.has(clean)) throw new Error(`style ${where}[${i}]: "${clean}" is listed more than once`);
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * Validates a style's `design.world` block and returns a typed `StyleWorld`.
 * Throws with actionable messages matching `engine/style/design.ts` on unknown keys, missing required fields,
 * out-of-range numbers, or contradictory settings.
 */
export function resolveWorld(
  rawInput: unknown,
  design?: Partial<Pick<Design, "colors" | "scale" | "roles" | "surfaces" | "elements" | "pointing">>,
  palette?: Record<string, string>,
): StyleWorld {
  const raw = record("design.world", rawInput);
  only("design.world", raw, [...WORLD_KEYS, "backdrop", "kindDefaults", "compose", "toolkit"]);
  for (const key of WORLD_KEYS) {
    if (raw[key] === undefined) throw new Error(`style design.world.${key} is missing`);
  }

  const kindDefaults: NonNullable<StyleWorld["kindDefaults"]> = {};
  if (raw.kindDefaults !== undefined) {
    for (const [kind, input] of Object.entries(record("design.world.kindDefaults", raw.kindDefaults))) {
      if (!IDENT.test(kind)) throw new Error(`style design.world.kindDefaults: invalid kind ${kind}`);
      const values = record(`design.world.kindDefaults.${kind}`, input);
      kindDefaults[kind] = {};
      for (const [key, value] of Object.entries(values)) {
        if (!IDENT.test(key) || !["string", "number", "boolean"].includes(typeof value) || (typeof value === "number" && !Number.isFinite(value))) {
          throw new Error(`style design.world.kindDefaults.${kind}.${key}: use a finite number, string or boolean`);
        }
        kindDefaults[kind][key] = value as string | number | boolean;
      }
    }
  }

  const space = pick("design.world.space", raw.space, WORLD_SPACES);

  // transition
  const trRaw = record("design.world.transition", raw.transition);
  only("design.world.transition", trRaw, ["mode", "frames", "neverCut", "direction"]);
  if (trRaw.mode === undefined) throw new Error("style design.world.transition.mode is missing");
  const transition: WorldTransition = {
    mode: pick("design.world.transition.mode", trRaw.mode, WORLD_TRANSITION_MODES),
  };
  if (trRaw.frames !== undefined) transition.frames = range("design.world.transition.frames", trRaw.frames, 1, 90);
  if (trRaw.neverCut !== undefined) transition.neverCut = bool("design.world.transition.neverCut", trRaw.neverCut);
  if (transition.neverCut && WORLD_BREAKING_TRANSITIONS.includes(transition.mode)) {
    throw new Error(`style design.world.transition: neverCut cannot be true when mode is "${transition.mode}"`);
  }
  if (trRaw.direction !== undefined) {
    if (!WORLD_DIRECTED_TRANSITIONS.includes(transition.mode)) {
      throw new Error(`style design.world.transition.direction: a "${transition.mode}" transition has no direction. Only ${WORLD_DIRECTED_TRANSITIONS.join(", ")} travel one way`);
    }
    transition.direction = pick("design.world.transition.direction", trRaw.direction, WORLD_TRANSITION_DIRECTIONS);
  }

  // transforms
  const transforms = stringList("design.world.transforms", raw.transforms, { nonEmpty: true, ident: true });

  // pointing
  const ptRaw = record("design.world.pointing", raw.pointing);
  only("design.world.pointing", ptRaw, ["mode", "color", "dim", "grow"]);
  if (ptRaw.mode === undefined) {
    throw new Error(`style design.world.pointing.mode is missing. Use one of: ${POINTING_MODES.join(", ")}`);
  }
  let mode: PointingMode;
  try {
    mode = pointingMode(ptRaw.mode);
  } catch {
    throw new Error(`style design.world.pointing.mode: "${String(ptRaw.mode)}" is not one of ${POINTING_MODES.join(", ")}`);
  }
  const pointing: WorldPointing = { mode };
  if (ptRaw.color !== undefined) {
    const knownColors = palette
      ? [...new Set([...Object.keys(palette), ...Object.keys(design?.colors ?? {})])]
      : [...new Set([...BASE_PALETTE_KEYS, ...Object.keys(design?.colors ?? {})])];
    if (typeof ptRaw.color !== "string" || !knownColors.includes(ptRaw.color)) {
      throw new Error(`style design.world.pointing.color: "${String(ptRaw.color)}" is not a color name. Use one of: ${knownColors.join(", ")}`);
    }
    pointing.color = ptRaw.color;
  }
  if (ptRaw.dim !== undefined) pointing.dim = range("design.world.pointing.dim", ptRaw.dim, 0.1, 1);
  if (ptRaw.grow !== undefined) pointing.grow = range("design.world.pointing.grow", ptRaw.grow, 1, 3);

  // camera
  const camRaw = record("design.world.camera", raw.camera);
  only("design.world.camera", camRaw, ["feel", "minZoomGain", "holdFrames", "zoomGapFrames", "endPullback", "maxZoom", "moveFrames", "pitch", "tilt", "orbit", "drift"]);
  if (camRaw.feel === undefined) throw new Error("style design.world.camera.feel is missing");
  const camera: WorldCamera = {
    feel: pick("design.world.camera.feel", camRaw.feel, WORLD_CAMERA_FEELS),
  };
  if (camRaw.minZoomGain !== undefined) camera.minZoomGain = range("design.world.camera.minZoomGain", camRaw.minZoomGain, 1, 4);
  if (camRaw.holdFrames !== undefined) camera.holdFrames = range("design.world.camera.holdFrames", camRaw.holdFrames, 0, 300);
  if (camRaw.zoomGapFrames !== undefined) camera.zoomGapFrames = range("design.world.camera.zoomGapFrames", camRaw.zoomGapFrames, 0, 600);
  if (camRaw.endPullback !== undefined) camera.endPullback = bool("design.world.camera.endPullback", camRaw.endPullback);
  if (camRaw.maxZoom !== undefined) camera.maxZoom = range("design.world.camera.maxZoom", camRaw.maxZoom, 1, 6);
  if (camRaw.moveFrames !== undefined) camera.moveFrames = range("design.world.camera.moveFrames", camRaw.moveFrames, 1, 120);
  for (const key of ["pitch", "tilt", "orbit"] as const) {
    if (camRaw[key] !== undefined && !WORLD_PROJECTED_FEELS.includes(camera.feel)) {
      throw new Error(`style design.world.camera.${key}: the "${camera.feel}" feel keeps the board flat. Only ${WORLD_PROJECTED_FEELS.join(", ")} tips, leans and swings the camera`);
    }
  }
  if (camRaw.pitch !== undefined) camera.pitch = range("design.world.camera.pitch", camRaw.pitch, 0, 40);
  if (camRaw.tilt !== undefined) camera.tilt = range("design.world.camera.tilt", camRaw.tilt, -15, 15);
  if (camRaw.orbit !== undefined) camera.orbit = range("design.world.camera.orbit", camRaw.orbit, 0, 35);
  if (camRaw.drift !== undefined) camera.drift = range("design.world.camera.drift", camRaw.drift, 0, 0.15);
  if (camera.minZoomGain !== undefined && camera.maxZoom !== undefined && camera.maxZoom < camera.minZoomGain) {
    throw new Error(`style design.world.camera.maxZoom: ${camera.maxZoom} must be at least minZoomGain (${camera.minZoomGain})`);
  }

  // pacing
  const pacRaw = record("design.world.pacing", raw.pacing);
  only("design.world.pacing", pacRaw, ["holdFrames", "maxConcurrent", "cadence"]);
  if (pacRaw.holdFrames === undefined) throw new Error("style design.world.pacing.holdFrames is missing");
  if (pacRaw.maxConcurrent === undefined) throw new Error("style design.world.pacing.maxConcurrent is missing");
  const pacing: WorldPacing = {
    holdFrames: range("design.world.pacing.holdFrames", pacRaw.holdFrames, 1, 300),
    maxConcurrent: integer("design.world.pacing.maxConcurrent", pacRaw.maxConcurrent, 1, 12),
  };
  if (pacRaw.cadence !== undefined) pacing.cadence = pick("design.world.pacing.cadence", pacRaw.cadence, WORLD_CADENCES);

  // text
  const txtRaw = record("design.world.text", raw.text);
  only("design.world.text", txtRaw, ["maxWordsPerFrame", "titleRatio", "keywords"]);
  if (txtRaw.maxWordsPerFrame === undefined) throw new Error("style design.world.text.maxWordsPerFrame is missing");
  if (txtRaw.titleRatio === undefined) throw new Error("style design.world.text.titleRatio is missing");
  const text: WorldText = {
    maxWordsPerFrame: integer("design.world.text.maxWordsPerFrame", txtRaw.maxWordsPerFrame, 1, 60),
    titleRatio: range("design.world.text.titleRatio", txtRaw.titleRatio, 1.1, 6),
  };
  if (txtRaw.keywords !== undefined) {
    const kwRaw = record("design.world.text.keywords", txtRaw.keywords);
    only("design.world.text.keywords", kwRaw, ["show", "maxPerScene"]);
    const keywords: WorldTextKeywords = {};
    if (kwRaw.show !== undefined) keywords.show = bool("design.world.text.keywords.show", kwRaw.show);
    if (kwRaw.maxPerScene !== undefined) keywords.maxPerScene = integer("design.world.text.keywords.maxPerScene", kwRaw.maxPerScene, 0, 20);
    text.keywords = keywords;
  }

  // sound
  const sndRaw = record("design.world.sound", raw.sound);
  only("design.world.sound", sndRaw, ["beds", "cues", "sparse"]);
  const sound: WorldSound = {};
  if (sndRaw.beds !== undefined) sound.beds = stringList("design.world.sound.beds", sndRaw.beds);
  if (sndRaw.cues !== undefined) sound.cues = stringList("design.world.sound.cues", sndRaw.cues);
  if (sndRaw.sparse !== undefined) sound.sparse = bool("design.world.sound.sparse", sndRaw.sparse);

  // rules
  const rRaw = record("design.world.rules", raw.rules);
  only("design.world.rules", rRaw, ["lineWeight", "fullness", "pacingMinHoldFrames", "titleLabelRatio", "maxAccentShare"]);
  for (const k of ["lineWeight", "fullness", "pacingMinHoldFrames", "titleLabelRatio", "maxAccentShare"]) {
    if (rRaw[k] === undefined) throw new Error(`style design.world.rules.${k} is missing`);
  }
  const lwRaw = record("design.world.rules.lineWeight", rRaw.lineWeight);
  only("design.world.rules.lineWeight", lwRaw, ["min", "max", "boldThinRatio"]);
  for (const k of ["min", "max", "boldThinRatio"]) {
    if (lwRaw[k] === undefined) throw new Error(`style design.world.rules.lineWeight.${k} is missing`);
  }
  const lwMin = range("design.world.rules.lineWeight.min", lwRaw.min, 0.5, 20);
  const lwMax = range("design.world.rules.lineWeight.max", lwRaw.max, 1, 40);
  if (lwMax < lwMin) {
    throw new Error(`style design.world.rules.lineWeight.max: ${lwMax} must be at least min (${lwMin})`);
  }
  const boldThinRatio = range("design.world.rules.lineWeight.boldThinRatio", lwRaw.boldThinRatio, 1, 10);

  const flRaw = record("design.world.rules.fullness", rRaw.fullness);
  only("design.world.rules.fullness", flRaw, ["maxItems", "minEmptyShare"]);
  if (flRaw.maxItems === undefined) throw new Error("style design.world.rules.fullness.maxItems is missing");
  if (flRaw.minEmptyShare === undefined) throw new Error("style design.world.rules.fullness.minEmptyShare is missing");
  const fullness = {
    maxItems: integer("design.world.rules.fullness.maxItems", flRaw.maxItems, 1, 30),
    minEmptyShare: range("design.world.rules.fullness.minEmptyShare", flRaw.minEmptyShare, 0.05, 0.9),
  };

  const pacingMinHoldFrames = range("design.world.rules.pacingMinHoldFrames", rRaw.pacingMinHoldFrames, 1, 300);
  if (pacing.holdFrames < pacingMinHoldFrames) {
    throw new Error(
      `style design.world.pacing.holdFrames: ${pacing.holdFrames} is below rules.pacingMinHoldFrames (${pacingMinHoldFrames})`,
    );
  }
  const titleLabelRatio = range("design.world.rules.titleLabelRatio", rRaw.titleLabelRatio, 1.1, 8);
  const maxAccentShare = range("design.world.rules.maxAccentShare", rRaw.maxAccentShare, 0.02, 0.5);

  const rules: WorldRules = {
    lineWeight: { min: lwMin, max: lwMax, boldThinRatio },
    fullness,
    pacingMinHoldFrames,
    titleLabelRatio,
    maxAccentShare,
  };

  return {
    space, transition, transforms, pointing, camera, pacing, text, sound, rules,
    ...(raw.backdrop === undefined ? {} : { backdrop: parseBackdrop(raw.backdrop) }),
    ...(raw.kindDefaults === undefined ? {} : { kindDefaults }),
    ...(raw.compose === undefined ? {} : { compose: resolveCompose(raw.compose) }),
    ...(raw.toolkit === undefined ? {} : { toolkit: resolveToolkit(raw.toolkit) }),
  };
}

function resolveToolkit(input: unknown): WorldToolkitEntry[] {
  if (!Array.isArray(input) || input.length === 0) throw new Error("style design.world.toolkit must list at least one entry");
  if (input.length > 10) throw new Error("style design.world.toolkit: at most 10 entries; keep the moves that matter most");
  const out = input.map((item, i): WorldToolkitEntry => {
    const where = `design.world.toolkit[${i}]`;
    const raw = record(where, item);
    only(where, raw, ["does", "write"]);
    const text = (key: "does" | "write", max: number) => {
      const v = raw[key];
      if (typeof v !== "string" || !v.trim()) throw new Error(`style ${where}.${key} must be a non-empty string`);
      if (v.length > max) throw new Error(`style ${where}.${key}: ${v.length} characters; keep it to ${max}`);
      return v.trim();
    };
    const does = text("does", 240);
    if (does.includes("\n")) throw new Error(`style ${where}.does must be one line`);
    return { does, write: text("write", 600) };
  });
  const bytes = out.reduce((n, e) => n + Buffer.byteLength(e.does) + Buffer.byteLength(e.write), 0);
  if (bytes > WORLD_TOOLKIT_BYTES) throw new Error(`style design.world.toolkit: ${bytes} bytes; keep the whole toolkit to ${WORLD_TOOLKIT_BYTES}`);
  return out;
}

/** Whether a toolkit snippet stands on its own, or builds on the last one that did. */
export const toolkitStandsAlone = (write: string): boolean => /^(@\d|program |backdrop )/.test(write);

/**
 * The style's toolkit as the agent reads it: each entry's line, then its snippet indented as code. "" when the style
 * has none, or worlds are off.
 */
export function toolkitText(theme: Pick<Theme, "design"> | undefined, features?: Partial<FeatureFlags>, env?: FeatureEnv): string {
  const entries = worldOf(theme, features, env)?.toolkit;
  if (!entries?.length) return "";
  return entries.map((e) => `${e.does}\n${e.write.split("\n").map((l) => `    ${l}`).join("\n")}`).join("\n\n");
}

function resolveCompose(input: unknown): WorldCompose {
  const raw = record("design.world.compose", input);
  only("design.world.compose", raw, ["anchor", "bleed", "build", "kinds", "backdrops", "notes"]);
  const compose: WorldCompose = {};
  if (raw.anchor !== undefined) compose.anchor = pick("design.world.compose.anchor", raw.anchor, WORLD_ANCHORS);
  if (raw.bleed !== undefined) compose.bleed = bool("design.world.compose.bleed", raw.bleed);
  if (raw.build !== undefined) compose.build = pick("design.world.compose.build", raw.build, WORLD_BUILDS);
  if (raw.kinds !== undefined) compose.kinds = stringList("design.world.compose.kinds", raw.kinds, { ident: true });
  if (raw.backdrops !== undefined) {
    compose.backdrops = stringList("design.world.compose.backdrops", raw.backdrops).map((b, i) => pick(`design.world.compose.backdrops[${i}]`, b, AMBIENT_PRESETS));
  }
  if (raw.notes !== undefined) {
    const notes = stringList("design.world.compose.notes", raw.notes);
    if (notes.length > 10) throw new Error("style design.world.compose.notes: at most 10 notes; keep the ones that matter most");
    for (const [i, note] of notes.entries()) {
      if (note.length > 280) throw new Error(`style design.world.compose.notes[${i}]: ${note.length} characters; keep a note to 280`);
    }
    compose.notes = notes;
  }
  return compose;
}

/**
 * How this style's world composes a frame, as a section of the scene language's guide, or "" when the world says
 * nothing about it (or worlds are off). `kinds` are the kinds of thing the writer's engine can draw, so the guide never
 * names one the writer cannot use.
 */
export function composeGuide(theme: Pick<Theme, "design"> | undefined, features?: Partial<FeatureFlags>, kinds?: Iterable<string>, env?: FeatureEnv): string {
  const c = worldOf(theme, features, env)?.compose;
  if (!c) return "";
  const known = kinds ? new Set(kinds) : undefined;
  const drawn = (c.kinds ?? []).filter((k) => !known || known.has(k));
  const where = c.anchor ? {
    center: "Its focal subject sits in the middle of the frame, and the rest arranges around it.",
    offset: "Its focal subject sits off to one side (a third in from an edge, high or low), and the words and smaller things balance it on the other side: an asymmetric frame, never everything on the middle line.",
    edge: "Its focal subject is large and runs against or past an edge of the frame, and the rest fills the open side.",
  }[c.anchor] : "The idea decides where its subjects sit and how the composition changes.";
  const lines = [
    where,
    c.bleed ? "Large things may run off the frame's edge (in `free`, an `at=` near 0 or 100 with a large `w=`): a subject cropped by the edge reads as big and close." : "",
    c.build === "accrete"
      ? "A beat builds: its first state sets a subject, and keep states add to it (a part grows out of it, a second thing arrives beside it, words land on it) until the frame is full of the idea. Carry the subject into the next beat (`@0 carry`) rather than starting from an empty frame."
      : c.build === "replace" ? "Each beat is its own picture: a new idea replaces the last one whole." : "",
    c.backdrops?.length ? `It offers ${c.backdrops.map((b) => `\`backdrop ${b}\``).join(", ")} (a line before the first state) as an optional living background field; use one when depth or motion behind the scene serves the idea, and leave the page plain when it does not.` : "",
    drawn.length ? `It draws first with ${drawn.map((k) => `\`${k}\``).join(", ")}, before boxes and circles with words in them.` : "",
    ...(c.notes ?? []),
  ].filter(Boolean);
  return lines.map((l) => `- ${l}`).join("\n");
}

/**
 * Returns the active style's `StyleWorld` only when the `styleWorlds` feature switch is enabled,
 * and `undefined` when disabled or absent so pre-0.3 paint-only behavior stays intact.
 */
export function worldOf(
  theme: Pick<Theme, "design"> | undefined,
  features?: Partial<FeatureFlags>,
  env?: FeatureEnv,
): StyleWorld | undefined {
  if (!featureEnabled("styleWorlds", features, env)) return undefined;
  return theme?.design?.world;
}

/**
 * The style's default way of pointing. A world fills `design.pointing` when the style is read, so with worlds
 * switched off a style with a world points the way its own `design.pointing` says, or the plain way when it says
 * nothing: what only the world brought is dropped.
 */
export function pointingOf(theme: Pick<Theme, "design"> | undefined, features?: Partial<FeatureFlags>, env?: FeatureEnv): PointingStyle | undefined {
  const design = theme?.design;
  if (design?.world && !worldOf(theme, features, env)) return design.authoredPointing ? { ...design.authoredPointing } : undefined;
  return design?.pointing;
}

/**
 * The world's camera as the camera planner reads it. A world states its push-in as a ratio of zooms (1.25 is a
 * quarter closer); the planner reads the fraction over the current zoom.
 */
export function cameraStyleOf(world: StyleWorld | undefined): (Omit<WorldCamera, "feel"> & { feel?: string; bleed?: boolean }) | undefined {
  if (!world) return undefined;
  const { minZoomGain, ...rest } = world.camera;
  const bleed = world.compose?.bleed ? { bleed: true } : {};
  return minZoomGain === undefined ? { ...rest, ...bleed } : { ...rest, ...bleed, minZoomGain: minZoomGain - 1 };
}

/**
 * Ultra-concise one-line summary of the active style world (<= 250 bytes), or "" when disabled/absent.
 * Safe for prompt hooks with strict byte budgets.
 */
export function worldText(
  theme: Pick<Theme, "design"> | undefined,
  features?: Partial<FeatureFlags>,
  env?: FeatureEnv,
): string {
  const w = worldOf(theme, features, env);
  if (!w) return "";
  const flow = `${w.transition.mode}${w.transition.direction ? `>${w.transition.direction}` : ""}${w.transition.neverCut ? "/no-cut" : ""}`;
  const cam = `${w.camera.feel}${w.camera.pitch ? `@${w.camera.pitch}deg` : ""}${w.camera.drift ? "+drift" : ""}${w.camera.endPullback ? "+pullback" : ""}`;
  const moves = w.transforms.slice(0, 4).join("/");
  const line = `World: ${w.space} space; flow ${flow}; cam ${cam}; point ${w.pointing.mode}; moves ${moves}; hold>=${w.rules.pacingMinHoldFrames}f; <=${w.text.maxWordsPerFrame}w.`;
  return Buffer.byteLength(line) <= 250 ? line : `${line.slice(0, 247)}...`;
}
