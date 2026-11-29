/**
 * The initial seed of cheap visual defaults that Open Sourcebook steers videos away from, written in plain words.
 * A video's banned list starts from these seven and grows across review rounds in the job folder (src/banned.ts).
 */

export type BannedDefaultId =
  | "ring-pointer"
  | "slide-skeleton"
  | "uniform-fade"
  | "passive-center"
  | "three-card-row"
  | "flat-screenshot-card"
  | "pale-crossing-lines"
  | (string & {});

export interface BannedDefault {
  id: BannedDefaultId;
  /** Short plain-words name of the cheap default. */
  label: string;
  /** What the cheap default looks like on screen. */
  pattern: string;
  /** Why viewers tune out or mark it down. */
  why: string;
  /** What to design instead, from the idea. */
  instead: string;
  /** Seeded with Open Sourcebook, or added after a review spotted a new cheap default. */
  origin: "seed" | "review";
  /** ISO timestamp when a review-grown entry was added. */
  addedAt?: string;
  /** Optional cut or beat note where it was first spotted. */
  spottedIn?: string;
}

export interface NewBannedDefault {
  id?: string;
  label?: string;
  pattern: string;
  why?: string;
  instead?: string;
  spottedIn?: string;
}

/** The seven initial banned cheap defaults, in plain Open Sourcebook words. */
export const INITIAL_BANNED_DEFAULTS: readonly BannedDefault[] = [
  {
    id: "ring-pointer",
    label: "Ring pointer",
    pattern: "Drawing a ring around something to point at it",
    why: "A circle slapped around an element reads like a pasted sticker instead of real visual hierarchy.",
    instead: "Guide the eye with focus, dimming the rest, contrast, scale, camera framing, or a purposeful transform on the element itself.",
    origin: "seed",
  },
  {
    id: "slide-skeleton",
    label: "Stacked slide skeleton",
    pattern: "A title, one thing, and a caption on every scene",
    why: "Repeating the same top title, middle graphic, and bottom caption turns a motion explainer into a slide deck.",
    instead: "Let each idea choose its own spatial layout: edge-to-edge subjects, split comparisons, kinetic posters, large count-ups, or one mechanism transforming in place.",
    origin: "seed",
  },
  {
    id: "uniform-fade",
    label: "Uniform fade-ins",
    pattern: "Everything fading in uniformly",
    why: "When every element dissolves in the same passive way, nothing feels caused by the voice or connected to the mechanism.",
    instead: "Match each entrance to what the thing does: draw lines on, grow quantities, slide mechanisms into place, or transform an existing object.",
    origin: "seed",
  },
  {
    id: "passive-center",
    label: "Passive centering",
    pattern: "Everything centred passively on canvas",
    why: "Dropping every subject dead-center leaves the tall phone frame underused and every beat feeling identical.",
    instead: "Place parts where the relationship lives: asymmetric balance, top-to-bottom flow, rings for mutual links, or full-height staging.",
    origin: "seed",
  },
  {
    id: "three-card-row",
    label: "Three-card row boilerplate",
    pattern: "Three cards in a row boilerplate",
    why: "Three side-by-side boxes shrink on a phone screen and flatten an idea into brochure tiles.",
    instead: "Stage the parts interacting in sequence, or transform one concrete object step by step as the voice moves.",
    origin: "seed",
  },
  {
    id: "flat-screenshot-card",
    label: "Flat screenshot on a card",
    pattern: "A screenshot pasted flat on a card",
    why: "A raw page crop sitting inside a box looks pasted in, blurs on a phone, and cannot animate part by part.",
    instead: "Rebuild the figure cleanly in the video's own style so each part can move and highlight with the voice, or integrate a tight crop directly into the frame.",
    origin: "seed",
  },
  {
    id: "pale-crossing-lines",
    label: "Thin pale crossing lines",
    pattern: "Thin, pale lines crossing labels",
    why: "Faint strokes cutting through text vanish on a phone screen and make labels hard to read.",
    instead: "Use clear stroke weight, encode importance with thickness and color, and route connectors beside labels rather than across them.",
    origin: "seed",
  },
];

/** Returns a fresh mutable copy of the seven seeded banned defaults. */
export function seedBannedDefaults(): BannedDefault[] {
  return INITIAL_BANNED_DEFAULTS.map((entry) => ({ ...entry }));
}

/** Normalized key for comparing banned default patterns without duplicate drift. */
export function normalizeDefaultText(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Builds a clean lowercase kebab-case id from a newly spotted default description. */
export function makeBannedId(text: string): string {
  const slug = normalizeDefaultText(text)
    .split(" ")
    .filter(Boolean)
    .slice(0, 6)
    .join("-")
    .slice(0, 48);
  return slug || "cheap-default";
}
