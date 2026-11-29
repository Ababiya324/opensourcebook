/**
 * Persistent banned list of cheap visual defaults (src/defaults.ts) and automated structural checks over written
 * scenes. Starts from the seven initial defaults, grows across review rounds in the job folder (and optional project
 * folder), and flags matching patterns in review/polish notes when the `bannedDefaults` feature is enabled.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse, type Command, type Document, type Item } from "../engine/language/syntax.ts";
import {
  INITIAL_BANNED_DEFAULTS,
  makeBannedId,
  normalizeDefaultText,
  seedBannedDefaults,
  type BannedDefault,
  type BannedDefaultId,
  type NewBannedDefault,
} from "./defaults.ts";
import { featureEnabled, type FeatureEnv, type FeatureFlags } from "./features.ts";
import type { Draft } from "./tools.ts";

export { INITIAL_BANNED_DEFAULTS, makeBannedId, seedBannedDefaults, type BannedDefault, type BannedDefaultId, type NewBannedDefault };

/** File kept inside a job folder (or project folder) holding the growing list of banned defaults. */
export const BANNED_DEFAULTS_FILE = "banned-defaults.json";

export interface BannedOptions {
  flags?: Partial<FeatureFlags>;
  env?: FeatureEnv;
  /** Optional project-level folder whose banned defaults are merged ahead of the job folder's. */
  projectFolder?: string;
}

export interface SceneSourceInput {
  id: string;
  source: string;
}

export interface BannedMatch {
  id: BannedDefaultId;
  label: string;
  pattern: string;
  beats: string[];
  lines: { beat: string; line: number }[];
  detail: string;
  instead: string;
}

interface StoredBannedFile {
  version: 1;
  entries: BannedDefault[];
}

export const bannedFilePath = (folder: string): string => join(folder, BANNED_DEFAULTS_FILE);

function isBannedEntry(raw: unknown): raw is BannedDefault {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  return typeof r.id === "string" && r.id.trim().length > 0 && typeof r.pattern === "string" && r.pattern.trim().length > 0;
}

function readStoredEntries(folder: string): BannedDefault[] {
  const file = bannedFilePath(folder);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as StoredBannedFile | BannedDefault[];
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.entries) ? parsed.entries : [];
    return list
      .filter(isBannedEntry)
      .map((e) => ({
        id: e.id.trim(),
        label: typeof e.label === "string" && e.label.trim() ? e.label.trim() : e.pattern.trim(),
        pattern: e.pattern.trim(),
        why: typeof e.why === "string" ? e.why.trim() : "",
        instead: typeof e.instead === "string" ? e.instead.trim() : "",
        origin: e.origin === "seed" ? "seed" : "review",
        ...(typeof e.addedAt === "string" && e.addedAt ? { addedAt: e.addedAt } : {}),
        ...(typeof e.spottedIn === "string" && e.spottedIn ? { spottedIn: e.spottedIn } : {}),
      }));
  } catch {
    return [];
  }
}

function mergeEntries(...lists: readonly (readonly BannedDefault[])[]): BannedDefault[] {
  const out: BannedDefault[] = [];
  const seenIds = new Set<string>();
  const seenPatterns = new Set<string>();
  for (const list of lists) {
    for (const item of list) {
      const idKey = item.id.trim().toLowerCase();
      const patKey = normalizeDefaultText(item.pattern);
      if (!idKey || !patKey || seenIds.has(idKey) || seenPatterns.has(patKey)) continue;
      seenIds.add(idKey);
      seenPatterns.add(patKey);
      out.push({ ...item });
    }
  }
  return out;
}

/**
 * Reads the active banned defaults list: the seven seeded defaults plus any persisted project-level and job-level
 * entries. Returns an empty list when `bannedDefaults` is disabled.
 */
export function readBannedDefaults(folder?: string, options?: BannedOptions): BannedDefault[] {
  if (!featureEnabled("bannedDefaults", options?.flags, options?.env)) return [];
  const project = options?.projectFolder ? readStoredEntries(options.projectFolder) : [];
  const job = folder ? readStoredEntries(folder) : [];
  return mergeEntries(seedBannedDefaults(), project, job);
}

/** Persists a list of banned defaults into `folder/banned-defaults.json`. No-op when `bannedDefaults` is disabled. */
export function writeBannedDefaults(folder: string, entries: readonly BannedDefault[], options?: BannedOptions): string | undefined {
  if (!featureEnabled("bannedDefaults", options?.flags, options?.env)) return undefined;
  const file = bannedFilePath(folder);
  mkdirSync(dirname(file), { recursive: true });
  const payload: StoredBannedFile = { version: 1, entries: mergeEntries(entries) };
  writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return file;
}

/**
 * Appends newly spotted cheap defaults to `folder/banned-defaults.json`, deduplicating against the seven seeds and
 * any previously stored entries. Returns the full updated list and only the newly added items.
 */
export function appendBannedDefaults(
  folder: string,
  additions: readonly NewBannedDefault[],
  options?: BannedOptions,
): { entries: BannedDefault[]; added: BannedDefault[] } {
  if (!featureEnabled("bannedDefaults", options?.flags, options?.env)) return { entries: [], added: [] };
  const existing = readBannedDefaults(folder, options);
  const seenIds = new Set(existing.map((e) => e.id.toLowerCase()));
  const seenPatterns = new Set(existing.map((e) => normalizeDefaultText(e.pattern)));
  const now = new Date().toISOString();
  const added: BannedDefault[] = [];

  for (const raw of additions) {
    const pattern = raw.pattern.trim();
    if (!pattern) continue;
    const patKey = normalizeDefaultText(pattern);
    if (!patKey || seenPatterns.has(patKey)) continue;
    let id = (raw.id?.trim() ? makeBannedId(raw.id) : makeBannedId(raw.label ?? pattern));
    if (seenIds.has(id)) {
      let n = 2;
      while (seenIds.has(`${id}-${n}`)) n += 1;
      id = `${id}-${n}`;
    }
    const entry: BannedDefault = {
      id,
      label: raw.label?.trim() || pattern.slice(0, 80),
      pattern,
      why: raw.why?.trim() || "Spotted in review as a generic default that weakens visual clarity.",
      instead: raw.instead?.trim() || "Design the visual structure and motion directly from the idea.",
      origin: "review",
      addedAt: now,
      ...(raw.spottedIn?.trim() ? { spottedIn: raw.spottedIn.trim() } : {}),
    };
    seenIds.add(id);
    seenPatterns.add(patKey);
    added.push(entry);
  }

  const entries = [...existing, ...added];
  if (added.length > 0 || !existsSync(bannedFilePath(folder))) {
    writeBannedDefaults(folder, entries, options);
  }
  return { entries, added };
}

/** Matches text that already describes one of the seven seeded banned defaults, so review growth does not duplicate them. */
const SEED_SIGNALS: [BannedDefaultId, RegExp][] = [
  ["ring-pointer", /\bring\b.*\b(around|point|callout|highlight)|\bcircle\b.*\b(around|point)/i],
  ["slide-skeleton", /\b(title|heading).*\b(caption|subtitle).*\b(every scene|same layout|slide)|slide skeleton/i],
  ["uniform-fade", /\b(everything|all)\b.*\bfad(e|es|ing)\b|\buniform fade/i],
  ["passive-center", /\bcent(er|re)(ed|ing)?\b.*\b(passiv|every|canvas|middle)/i],
  ["three-card-row", /\b(three|3)\s+(cards?|boxes|tiles)\b.*\b(row|side by side|boilerplate)/i],
  ["flat-screenshot-card", /\bscreenshot\b.*\b(card|box|flat|pasted)/i],
  ["pale-crossing-lines", /\b(thin|pale|faint)\s+(lines?|strokes?|arrows?)\b.*\b(cross|label|text)/i],
];

const NEW_DEFAULT_SIGNAL = /\b(boilerplate|template|cookie[- ]cutter|cheap default|every scene|every beat|same layout|generic box|generic card|bullet list|wall of bullets)\b/i;

/**
 * Extracts newly spotted cheap defaults from a viewer's review: explicit `cheapDefaults` entries plus any fault that
 * calls out a recurring generic layout or visual cliché not already covered by the seven seeded defaults.
 */
export function extractReviewDefaults(
  review: { faults?: readonly { at?: string; what: string }[]; cheapDefaults?: readonly string[] },
  cutNumber?: number,
): NewBannedDefault[] {
  const out: NewBannedDefault[] = [];
  const seen = new Set<string>();
  const spot = cutNumber !== undefined ? `cut ${cutNumber}` : undefined;

  const push = (pattern: string, spottedIn?: string) => {
    const clean = pattern.trim().replace(/^[-*•\d.)\s]+/, "").trim();
    if (clean.length < 6) return;
    const key = normalizeDefaultText(clean);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ pattern: clean, ...(spottedIn ? { spottedIn } : {}) });
  };

  for (const item of review.cheapDefaults ?? []) {
    if (typeof item === "string") push(item, spot);
  }

  for (const fault of review.faults ?? []) {
    const what = fault.what?.trim() ?? "";
    if (!what || !NEW_DEFAULT_SIGNAL.test(what)) continue;
    if (SEED_SIGNALS.some(([, re]) => re.test(what))) continue;
    const at = fault.at?.trim();
    push(what, [spot, at].filter(Boolean).join(" ") || undefined);
  }

  return out;
}

/** Extracts newly spotted cheap defaults from a review and persists them to the job folder. */
export function recordReviewDefaults(
  folder: string,
  review: { faults?: readonly { at?: string; what: string }[]; cheapDefaults?: readonly string[] },
  cutNumber?: number,
  options?: BannedOptions,
): { entries: BannedDefault[]; added: BannedDefault[] } {
  if (!featureEnabled("bannedDefaults", options?.flags, options?.env)) return { entries: [], added: [] };
  const candidates = extractReviewDefaults(review, cutNumber);
  return appendBannedDefaults(folder, candidates, options);
}

// ---------------------------------------------------------------------------------------------------------------------
// Automated structural detection over written scenes

function walkItems(items: readonly Item[], visit: (item: Item, parent?: Item) => void, parent?: Item): void {
  for (const item of items) {
    visit(item, parent);
    if (item.children.length) walkItems(item.children, visit, item);
  }
}

function allCommands(doc: Document): Command[] {
  return doc.states.flatMap((s) => s.commands);
}

function hasTextContent(doc: Document): boolean {
  let found = false;
  for (const s of doc.states) {
    if (s.commands.some((c) => c.do === "tag" || (c.do === "arrow" && c.text) || (c.do === "mark" && c.text))) return true;
    walkItems(s.items, (item) => {
      if (item.kind === "text" || item.kind === "atoms" || Boolean(item.text)) found = true;
    });
    if (found) return true;
  }
  return doc.programs.some((p) => /\btext\s*\(/.test(p.source));
}

function isTitleItem(item: Item): boolean {
  if (item.attrs.role === "title") return true;
  if (item.kind === "text" && (item.attrs.size === "big" || item.attrs.size === "huge" || /title|head/i.test(item.id))) return true;
  return false;
}

function isCaptionItem(item: Item): boolean {
  if (item.attrs.role === "caption" || item.attrs.role === "note") return true;
  if ((item.kind === "text" || item.kind === "box") && (item.attrs.size === "small" || item.attrs.size === "note" || /caption|footer|sub/i.test(item.id))) {
    return true;
  }
  if (item.kind === "stack" && item.children.length === 1 && isCaptionItem(item.children[0]!)) return true;
  return false;
}

function isSlideSkeletonDoc(doc: Document): number | undefined {
  const first = doc.states[0];
  if (!first) return undefined;
  let list = first.items;
  // Unwrap a single root vertical stack wrapper if present.
  if (list.length === 1 && list[0]!.kind === "stack" && list[0]!.children.length >= 3) {
    list = list[0]!.children;
  }
  const visible = list.filter((i) => i.kind !== "space");
  if (visible.length !== 3) return undefined;
  const [top, middle, bottom] = visible;
  if (!top || !middle || !bottom) return undefined;
  if (!isTitleItem(top)) return undefined;
  if (!isCaptionItem(bottom)) return undefined;
  if (middle.kind === "text" && (middle.attrs.role === "title" || middle.attrs.role === "caption")) return undefined;
  return top.line;
}

function isCardLike(item: Item): boolean {
  if (item.kind === "box") return true;
  if (item.attrs.role === "card" || item.attrs.role === "panel") return true;
  if ((item.kind === "stack" || item.kind === "free") && Boolean(item.attrs.back)) return true;
  return false;
}

const SCREENSHOT_ASSET = /(?:^|[-_/])(screenshot|screen[-_]?shot|slide[-_]?\d*|page[-_]?\d*|capture)(?:[-_.]|$)/i;
const PALE_COLOR = /^(muted|soft|faint|pale|gray|grey|light|subtle)$/i;
const SPATIAL_CONTAINERS = new Set(["row", "grid", "ring", "chain", "stage", "board"]);

function seedById(id: BannedDefaultId): BannedDefault {
  return INITIAL_BANNED_DEFAULTS.find((d) => d.id === id)!;
}

/**
 * Runs lightweight structural checks across one or more scene sources and flags any of the seven initial banned
 * defaults found. Returns an empty array when `bannedDefaults` is disabled.
 */
export function detectBannedDefaults(
  scenes: readonly SceneSourceInput[],
  options?: BannedOptions & { folder?: string },
): BannedMatch[] {
  if (!featureEnabled("bannedDefaults", options?.flags, options?.env)) return [];
  const activeScenes = scenes.filter((s) => s.source.trim().length > 0);
  if (!activeScenes.length) return [];

  const parsed = activeScenes.map((s) => ({ ...s, doc: parse(s.source).doc }));
  const matches: BannedMatch[] = [];

  // 1. Drawing a ring around something to point at it
  {
    const hits: { beat: string; line: number }[] = [];
    for (const { id, doc } of parsed) {
      for (const cmd of allCommands(doc)) {
        if (cmd.do === "mark" && cmd.shape === "ring") {
          hits.push({ beat: id, line: cmd.line });
        }
      }
      for (const s of doc.states) {
        walkItems(s.items, (item) => {
          if (
            item.kind === "circle" &&
            (item.attrs.fill === "none" || item.attrs.fill === "transparent") &&
            /(ring|pointer|callout|highlight|focus)/i.test(item.id)
          ) {
            hits.push({ beat: id, line: item.line });
          }
        });
      }
    }
    if (hits.length) {
      const def = seedById("ring-pointer");
      const beats = [...new Set(hits.map((h) => h.beat))];
      matches.push({
        id: def.id,
        label: def.label,
        pattern: def.pattern,
        beats,
        lines: hits,
        detail: `${hits.length} ring pointer${hits.length === 1 ? "" : "s"} (${beats.join(", ")})`,
        instead: def.instead,
      });
    }
  }

  // 2. A title, one thing, and a caption on every scene (repetitive stacked slide skeleton)
  {
    const hits: { beat: string; line: number }[] = [];
    for (const { id, doc } of parsed) {
      const line = isSlideSkeletonDoc(doc);
      if (line !== undefined) hits.push({ beat: id, line });
    }
    if (hits.length >= 2 && hits.length / parsed.length >= 0.6) {
      const def = seedById("slide-skeleton");
      const beats = hits.map((h) => h.beat);
      matches.push({
        id: def.id,
        label: def.label,
        pattern: def.pattern,
        beats,
        lines: hits,
        detail: `${hits.length} of ${parsed.length} scenes repeat the same title + single middle item + caption stack (${beats.join(", ")})`,
        instead: def.instead,
      });
    }
  }

  // 3. Everything fading in uniformly
  {
    const perSceneHits: { beat: string; line: number }[] = [];
    const allEnters: { beat: string; line: number; value: string }[] = [];
    let anyRichMotion = false;
    for (const { id, doc } of parsed) {
      const sceneEnters: { line: number; value: string }[] = [];
      let sceneMotion = false;
      for (const s of doc.states) {
        if (s.attrs.enter) sceneEnters.push({ line: s.line, value: s.attrs.enter.toLowerCase() });
        if (s.commands.some((c) => c.do === "play" || c.do === "camera")) {
          sceneMotion = true;
          anyRichMotion = true;
        }
        walkItems(s.items, (item) => {
          if (item.attrs.enter) sceneEnters.push({ line: item.line, value: item.attrs.enter.toLowerCase() });
        });
      }
      for (const e of sceneEnters) allEnters.push({ beat: id, line: e.line, value: e.value });
      if (sceneEnters.length >= 3 && !sceneMotion && sceneEnters.every((e) => e.value === "fade")) {
        perSceneHits.push({ beat: id, line: sceneEnters[0]!.line });
      }
    }
    if (perSceneHits.length) {
      const def = seedById("uniform-fade");
      const beats = [...new Set(perSceneHits.map((h) => h.beat))];
      matches.push({
        id: def.id,
        label: def.label,
        pattern: def.pattern,
        beats,
        lines: perSceneHits,
        detail: `Every entrance uses enter=fade uniformly (${beats.join(", ")})`,
        instead: def.instead,
      });
    } else if (allEnters.length >= 4 && !anyRichMotion && allEnters.every((e) => e.value === "fade")) {
      const def = seedById("uniform-fade");
      const beats = [...new Set(allEnters.map((h) => h.beat))];
      matches.push({
        id: def.id,
        label: def.label,
        pattern: def.pattern,
        beats,
        lines: allEnters.slice(0, 6).map(({ beat, line }) => ({ beat, line })),
        detail: `All ${allEnters.length} explicit entrances across scenes use enter=fade (${beats.join(", ")})`,
        instead: def.instead,
      });
    }
  }

  // 4. Everything centred passively on canvas
  {
    const passiveBeats: { beat: string; line: number }[] = [];
    const pinnedCenterHits: { beat: string; line: number }[] = [];
    for (const { id, doc } of parsed) {
      let hasSpatial = false;
      let centeredExplicit = 0;
      let totalPlaced = 0;
      let firstLine = doc.states[0]?.line ?? 1;
      for (const s of doc.states) {
        if (s.commands.some((c) => c.do === "camera")) hasSpatial = true;
        walkItems(s.items, (item) => {
          if (SPATIAL_CONTAINERS.has(item.kind)) hasSpatial = true;
          const at = item.attrs.at?.trim().toLowerCase();
          const align = item.attrs.align?.trim().toLowerCase();
          if (at) {
            totalPlaced += 1;
            if (at === "center" || at === "50%,50%" || at === "0.5,0.5") centeredExplicit += 1;
            else hasSpatial = true;
          }
          if (align) {
            totalPlaced += 1;
            if (align === "center") centeredExplicit += 1;
            else hasSpatial = true;
          }
        });
      }
      if (!hasSpatial && centeredExplicit >= 3 && centeredExplicit === totalPlaced) {
        pinnedCenterHits.push({ beat: id, line: firstLine });
      } else if (!hasSpatial && centeredExplicit >= 1 && centeredExplicit === totalPlaced) {
        passiveBeats.push({ beat: id, line: firstLine });
      }
    }
    const hits = pinnedCenterHits.length ? pinnedCenterHits : passiveBeats.length >= 2 && passiveBeats.length === parsed.length ? passiveBeats : [];
    if (hits.length) {
      const def = seedById("passive-center");
      const beats = [...new Set(hits.map((h) => h.beat))];
      matches.push({
        id: def.id,
        label: def.label,
        pattern: def.pattern,
        beats,
        lines: hits,
        detail: `Elements stay passively centered with no directional or spatial staging (${beats.join(", ")})`,
        instead: def.instead,
      });
    }
  }

  // 5. Three cards in a row boilerplate
  {
    const hits: { beat: string; line: number }[] = [];
    for (const { id, doc } of parsed) {
      for (const s of doc.states) {
        walkItems(s.items, (item) => {
          if (item.kind === "row") {
            const cards = item.children.filter(isCardLike);
            if (cards.length >= 3) hits.push({ beat: id, line: item.line });
          } else if (item.kind === "grid" && Number(item.attrs.cols) === 3) {
            const cards = item.children.filter(isCardLike);
            if (cards.length >= 3) hits.push({ beat: id, line: item.line });
          }
        });
      }
    }
    if (hits.length) {
      const def = seedById("three-card-row");
      const beats = [...new Set(hits.map((h) => h.beat))];
      matches.push({
        id: def.id,
        label: def.label,
        pattern: def.pattern,
        beats,
        lines: hits,
        detail: `Three-card row layout found (${beats.join(", ")})`,
        instead: def.instead,
      });
    }
  }

  // 6. A screenshot pasted flat on a card
  {
    const hits: { beat: string; line: number }[] = [];
    for (const { id, doc } of parsed) {
      for (const s of doc.states) {
        walkItems(s.items, (item, parent) => {
          if (item.kind !== "image") return;
          const onCard = Boolean(parent && isCardLike(parent));
          const cardFrame = /^(card|box|panel|shadow)$/i.test(item.attrs.frame ?? "");
          const screenshotAsset = SCREENSHOT_ASSET.test(item.attrs.asset ?? "");
          if (onCard || cardFrame || screenshotAsset) {
            hits.push({ beat: id, line: item.line });
          }
        });
      }
    }
    if (hits.length) {
      const def = seedById("flat-screenshot-card");
      const beats = [...new Set(hits.map((h) => h.beat))];
      matches.push({
        id: def.id,
        label: def.label,
        pattern: def.pattern,
        beats,
        lines: hits,
        detail: `Flat image/screenshot placed on a card instead of rebuilt or integrated cleanly (${beats.join(", ")})`,
        instead: def.instead,
      });
    }
  }

  // 7. Thin, pale lines crossing labels
  {
    const hits: { beat: string; line: number }[] = [];
    for (const { id, doc } of parsed) {
      if (!hasTextContent(doc)) continue;
      for (const cmd of allCommands(doc)) {
        const isLine = cmd.do === "arrow" || (cmd.do === "mark" && (cmd.shape === "line" || cmd.shape === "path" || cmd.shape === "arrow"));
        if (!isLine) continue;
        const sw = cmd.attrs.strokeWidth !== undefined ? Number(cmd.attrs.strokeWidth) : undefined;
        const thin = sw !== undefined && Number.isFinite(sw) && sw <= 2;
        const pale =
          PALE_COLOR.test(cmd.attrs.color ?? "") ||
          cmd.attrs.role === "muted" ||
          (cmd.attrs.opacity !== undefined && Number(cmd.attrs.opacity) <= 0.5);
        if (thin && pale) hits.push({ beat: id, line: cmd.line });
      }
      for (const prog of doc.programs) {
        const hasThinStroke = /strokeWidth\s*:\s*(?:0?\.\d+|1(?:\.\d+)?|2(?:\.0+)?)\b/.test(prog.source);
        const hasPaleStroke =
          /stroke\s*:\s*["'](?:muted|soft|faint|pale|gray|grey|light)["']/i.test(prog.source) ||
          /opacity\s*:\s*0?\.[0-4]\d*/.test(prog.source);
        if (hasThinStroke && hasPaleStroke && /\b(?:path|line)\s*\(/.test(prog.source)) {
          hits.push({ beat: id, line: prog.line });
        }
      }
    }
    if (hits.length) {
      const def = seedById("pale-crossing-lines");
      const beats = [...new Set(hits.map((h) => h.beat))];
      matches.push({
        id: def.id,
        label: def.label,
        pattern: def.pattern,
        beats,
        lines: hits,
        detail: `Thin, pale connector lines in scenes with text labels (${beats.join(", ")})`,
        instead: def.instead,
      });
    }
  }

  return matches;
}

/** Runs `detectBannedDefaults` across all written scenes in a `Draft`. */
export function detectBannedDefaultsInDraft(draft: Draft, options?: BannedOptions & { folder?: string }): BannedMatch[] {
  const orderedIds = draft.script?.scenes.map((s) => s.id) ?? Object.keys(draft.scenes);
  const scenes: SceneSourceInput[] = [];
  for (const id of orderedIds) {
    const source = draft.scenes[id]?.source;
    if (source?.trim()) scenes.push({ id, source });
  }
  return detectBannedDefaults(scenes, options);
}

/** Formats the active banned defaults list as concise plain-words lines for prompts or reviews. */
export function formatBannedDefaultsList(entries: readonly BannedDefault[]): string {
  if (!entries.length) return "";
  return entries
    .map((e, i) => `${i + 1}. ${e.pattern}${e.instead ? ` — instead: ${e.instead}` : ""}${e.origin === "review" ? " (added from review)" : ""}`)
    .join("\n");
}

/** Formats detected banned default matches into concise, actionable review notes. */
export function formatBannedFindings(matches: readonly BannedMatch[]): string {
  if (!matches.length) return "";
  return matches
    .map((m, i) => `${i + 1}. ${m.pattern} — ${m.detail}. Instead: ${m.instead}`)
    .join("\n");
}

/**
 * Ready-made section for system prompts or polish notes naming the active banned cheap defaults.
 * Returns an empty string when `bannedDefaults` is disabled.
 */
export function bannedDefaultsPromptSection(folder?: string, options?: BannedOptions): string {
  const entries = readBannedDefaults(folder, options);
  if (!entries.length) return "";
  const lines = entries.map((e, i) =>
    `${i + 1}. ${e.pattern}${e.origin === "review" && e.instead ? ` — instead: ${e.instead}` : ""}`
  );
  return [
    "# Cheap defaults to avoid",
    "Design each scene from the idea instead of falling into:",
    ...lines,
  ].join("\n");
}
