/**
 * Notes on a built beat that name the moves of its style's toolkit (`design.world.toolkit`) fitting what the beat shows
 * but left unused: given at the moment of writing, where the agent acts, as one or two short lines, never a verdict.
 *
 * Nothing here knows a style. What each move is for is read from its own snippet (the words of the scene language it
 * uses: a picture it marks, a quote it clips, a program's actions, a camera); what a beat shows is read from its source
 * as written, the beat before it, and the build's measure of how much of the frame its biggest thing covers. A beat that
 * already uses a fitting move hears nothing about it.
 */
import { toolkitStandsAlone, type WorldToolkitEntry } from "../engine/style/world.ts";

/** What a beat shows that a toolkit move can draw. */
export type Need = "carry" | "mechanism" | "picture" | "quote" | "close";

/** Below this share of the usable frame covered by its biggest thing, a beat's subject is small (about half the frame). */
export const SMALL_SUBJECT = 0.45;

/** Words that only declare what is drawn, never a move on it. */
const PLAIN = new Set(["image", "text", "circle", "box", "row", "column", "run", "program", "arrow", "end", "path", "line", "group"]);

/** The scene language's words a source uses: line kinds (`image`, `mark`, `camera`), `do` verbs, `carry`, and a program's `action` and `key`. */
export function wordsOf(source: string): Set<string> {
  const out = new Set<string>();
  let inProgram = false;
  for (const raw of source.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    if (inProgram) {
      if (line === "end") inProgram = false;
      if (/\baction\s*\(/.test(line)) out.add("action");
      if (/\b(key|anim)\s*\(/.test(line)) out.add("key");
      continue;
    }
    if (/^program\s/.test(line)) {
      inProgram = true;
      out.add("program");
      continue;
    }
    if (/^@\S+/.test(line)) {
      if (/(^|\s)carry(\s|$)/.test(line)) out.add("carry");
      continue;
    }
    for (const m of line.matchAll(/\bdo\s+([A-Za-z]+)/g)) out.add(`do ${m[1]}`);
    const first = /^([A-Za-z]+)\b/.exec(line)?.[1];
    if (first && first !== "do") out.add(first);
  }
  return out;
}

/** One move of the toolkit as notes use it: what it does, the words it adds, and what it draws. */
interface Move {
  does: string;
  words: string[];
  needs: Set<Need>;
}

/** The toolkit's moves, each with the needs it answers, read from its snippet (and the snippet it builds on). */
export function movesOf(toolkit: WorldToolkitEntry[]): Move[] {
  let ground = new Set<string>();
  return toolkit.map((e) => {
    const own = wordsOf(e.write);
    if (toolkitStandsAlone(e.write)) ground = own;
    const all = new Set([...own, ...(toolkitStandsAlone(e.write) ? [] : ground)]);
    const words = [...own].filter((w) => !PLAIN.has(w) && w !== "key");
    const needs = new Set<Need>();
    if ((all.has("image") || all.has("liftout")) && words.length) needs.add("picture");
    if (own.has("clipping") || own.has("liftout")) needs.add("quote");
    if (own.has("action") || own.has("do act")) needs.add("mechanism").add("carry");
    // A move that brings a thing closer: the camera, or pointing that pulls a part out bigger.
    if (own.has("camera") || /\bdo point\b[^\n]*\bmode=pullout\b/.test(e.write)) needs.add("close");
    return { does: e.does, words, needs };
  });
}

/** Words that already draw a need, whatever the style: a beat using one hears nothing about that need. */
const DRAWN: Record<Need, string[]> = {
  carry: ["carry"],
  mechanism: ["action", "do act"],
  picture: ["mark", "camera", "liftout", "clipping", "do point", "do highlight"],
  quote: ["clipping", "liftout", "do highlight"],
  close: ["camera"],
};

/** The programs a source runs, by name. */
const runs = (source: string) => new Set([...source.matchAll(/^\s*run\s+([A-Za-z][\w-]*)\s/gm)].map((m) => m[1]!));

/** A beat's text, lowercased to its words, for finding a quote in it. */
const plainWords = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export interface Beat {
  source: string;
  /** The beat before it's source, when it has one. */
  previous?: string;
  /** The beat comes in carried from the one before (its style's own way, or `@0 carry`). */
  carried?: boolean;
  /** The quotes it cites from the sources. */
  quotes?: string[];
  /** Share of the usable frame its biggest thing covers, on settled frames (the fill instrument's `largest`). */
  largest?: number;
}

/** What the beat shows that a move could draw, in order of what matters most, each with why in a few words. */
export function needsOf(beat: Beat): { need: Need; why: string }[] {
  const words = wordsOf(beat.source);
  const out: { need: Need; why: string }[] = [];
  const again = beat.previous ? [...runs(beat.source)].filter((p) => runs(beat.previous!).has(p)) : [];
  if (again.length && !beat.carried) out.push({ need: "carry", why: `This beat runs ${again[0]} again from its start` });
  if (words.has("program") && words.has("key") && !words.has("action") && !words.has("do act")) out.push({ need: "mechanism", why: "This beat's program moves only by frame numbers" });
  if (words.has("image")) out.push({ need: "picture", why: "This beat shows a picture with nothing done to it" });
  const said = plainWords([...beat.source.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join(" "));
  const quoted = (beat.quotes ?? []).map(plainWords).filter((q) => q.split(" ").length >= 5).some((q) => said.includes(q.split(" ").slice(0, 5).join(" ")));
  if (quoted) out.push({ need: "quote", why: "This beat writes the source's own words as plain text" });
  const subject = words.has("image") || words.has("program") || words.has("run");
  if (subject && beat.largest !== undefined && beat.largest < SMALL_SUBJECT) out.push({ need: "close", why: `Its subject covers ${Math.round(beat.largest * 100)}% of the frame` });
  return out.filter((n) => !DRAWN[n.need].some((w) => words.has(w)));
}

/** A move's line said short: its first sentence, without what its brackets explain. */
const short = (does: string) => does.replace(/\s*\([^)]*\)/g, "").split(/(?<=\.)\s/)[0]!.replace(/\.$/, "");

/** The language's own move for a mechanism, for a style whose toolkit has none. */
const LANGUAGE: Partial<Record<Need, string>> = {
  carry: "start it with `@0 carry` and the same run line to keep where it stood, then play its actions with `do act`.",
  mechanism: "give it `action`s and play each with `do act` on the word that causes it.",
};

/**
 * At most two short lines naming the toolkit's moves that fit what this beat shows and that it does not use; none
 * when it uses them, or when the style's toolkit has no move for it (only a program's actions and carry, which every
 * style has, are said then in the language's own words).
 */
export function toolkitNotes(toolkit: WorldToolkitEntry[] | undefined, beat: Beat): string[] {
  const moves = movesOf(toolkit ?? []);
  const words = wordsOf(beat.source);
  const out: string[] = [];
  for (const { need, why } of needsOf(beat)) {
    const fitting = moves.filter((m) => m.needs.has(need));
    // Quiet when the beat already uses a fitting move of its own style (a beat carries on only by carrying).
    if (need !== "carry" && fitting.some((m) => m.words.some((w) => words.has(w)))) continue;
    const move = fitting[0];
    // Carrying a program on is the language's own, the same in every style.
    if (move && need !== "carry") out.push(`${why}: your style's toolkit has "${short(move.does)}" (${move.words.slice(0, 3).map((w) => `\`${w}\``).join(", ")}).`);
    else if (LANGUAGE[need]) out.push(`${why}: ${LANGUAGE[need]}`);
    if (out.length === 2) break;
  }
  return out;
}

/**
 * A mechanism carried across two beats, as written: the program and an action played with `do act` in one beat, then
 * `@0 carry` and the same run line in the next, which starts where the first ended. Each beat's source holds its own
 * program block. Built in every style by test/style-toolkit.test.ts.
 */
export const CARRIED_MECHANISM = {
  program: `program valve doc="A flap that opens and shuts on its hinge."
  state({open:0});
  group("flap", {x:W/2, y:H/2});
  path("leaf", {parent:"flap", points:rect(0,-12,W*0.4,24), fill:"accent"});
  action("open", [{target:"flap", behavior:"settle", args:{dr:-60, frames:18}}], {open:1});
  action("shut", [{target:"flap", behavior:"settle", args:{dr:60, frames:18}}], {open:0});
end`,
  first: "@0\nrun valve v w=900 h=900\n@3 keep\ndo act v verb=open",
  next: "@0 carry\nrun valve v w=900 h=900\n@2 keep\ndo act v verb=shut",
};

const indented = (text: string) => text.split("\n").map((l) => `    ${l}`).join("\n");

/** The carried mechanism as the agent reads it. */
export function carriedMechanismText(): string {
  const { program, first, next } = CARRIED_MECHANISM;
  return [
    "A mechanism across two beats, as written (each beat's source holds its own program block): an action played with `do act` on its word, then the next beat carried on from where it stood.",
    "Beat 1:",
    indented(`${program}\n${first}`),
    "Beat 2, the same program block, then:",
    indented(next),
  ].join("\n");
}
