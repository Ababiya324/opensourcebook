import { AMBIENT_PRESETS } from "../render/shaders.ts";
import { transformName } from "../motion/transforms.ts";
import { ROLES } from "../core/types.ts";

// Reads the scene language into a plain tree. It never throws: every mistake becomes a problem with a line number and a
// message exact enough for a model to fix it, and all of them are found in one pass.

export type Problem = { line: number; message: string };
export type Time = { word: number; offset: number };
export type Attrs = Record<string, string>;
export type Size = "huge" | "big" | "normal" | "small" | "note";
export type Atom = { id: string; text: string };
export type AtomPart = { type: "text"; atom: Atom } | { type: "frac"; num: Atom[]; den: Atom[] } | { type: "matrix"; rows: Atom[][]; bars: boolean };

export type Item = {
  kind: string; // row, stack, grid, ring, chain, free, board, atoms, text, code, image, graph, run, space, a shape, or a kit's kind
  id: string;
  line: number;
  attrs: Attrs;
  children: Item[];
  text?: string; // a label or a text's words
  size?: Size; // atoms
  parts?: AtomPart[]; // atoms
  lines?: string[]; // code
  edges?: { from: string; to: string; weight?: number }[]; // graph
  loose?: string[]; // graph: nodes with no edge
  program?: string; // run
  relations?: StageRelation[]; // stage: where its things are relative to each other, in the writer's words
};
// A relation line inside a stage: `cup sits on table`, `rope tied to post "top"`, `lamp above table "1 m"`.
export type StageRelation = { a: string; b: string; kind: string; words: string; at?: string; gapCm?: number; line: number };

export type Command =
  | { do: "arrow"; line: number; from: string; to: string; head: boolean; text?: string; attrs: Attrs }
  | { do: "mark"; line: number; shape: string; targets: string[]; text?: string; attrs: Attrs }
  | { do: "tag"; line: number; target: string; text: string; attrs: Attrs }
  | { do: "light" | "dim" | "focus" | "drop"; line: number; targets: string[]; attrs: Attrs }
  | { do: "set"; line: number; targets: string[]; attrs: Attrs }
  | { do: "play"; line: number; behavior: string; targets: string[]; attrs: Attrs }
  | { do: "emit"; line: number; name: string; attrs: Attrs }
  | { do: "camera"; line: number; target?: string; attrs: Attrs };

// `cut`: everything changes at once, with no fades or moves, as a film cuts.
// `relations`: where things of a stage are, written at the state's edge so a keep state can place what joins a stage.
export type State = { line: number; at: Time; keep: boolean; cut: boolean; carry?: boolean; attrs: Attrs; items: Item[]; commands: Command[]; relations?: StageRelation[] };
export type ProgramDef = { name: string; line: number; params: Attrs; doc?: string; proves?: string; source: string };
// `read` overrides the style's readability settings for this scene: text (smallest text, share of the frame) and dim.
// `withholds`: things that must not be on screen before a moment (the answer before its reveal); none names nothing,
// a declaration that this scene shows nothing of what is withheld.
export type Withhold = { line: number; targets: string[]; until: Time };
export type Document = { background?: string; backdrop?: { preset: string; intensity?: number; seed?: number }; read?: Attrs; programs: ProgramDef[]; states: State[]; withholds: Withhold[] };

export const SIZES = ["huge", "big", "normal", "small", "note"];
export const SHAPES = ["box", "circle", "pill", "diamond", "dot", "tri"];
export const MARKS = ["ring", "box", "underline", "cross", "brace", "highlight", "line", "arrow", "dots", "path", "pointer"];
export const ENTERS = ["fade", "draw", "pop", "none", "slide", "slide-left", "rise", "slam"];
const CONTAINERS = ["row", "stack", "grid", "ring", "chain", "free", "stage", "board"];
const PLACING = ["at", "into", "before", "after"];
const LOOK = ["color", "fill", "stroke", "weight", "opacity", "rotate", "strokeWidth"];
const ATTRS: Record<string, string[]> = {
  row: ["gap", "align", "back", "role", "enter", ...PLACING],
  stack: ["gap", "align", "back", "role", "enter", ...PLACING],
  grid: ["cols", "gap", "back", "table", "role", "enter", ...PLACING],
  ring: ["size", "arrows", "role", "enter", ...PLACING],
  chain: ["dir", "gap", "role", "enter", ...PLACING],
  free: ["w", "h", "role", "enter", ...PLACING],
  stage: ["w", "h", "gap", "bleed", "margin", "focus", "share", "role", "enter", ...PLACING],
  // A canvas larger than the frame, w and h in screens, written over many keep states while the camera travels on it.
  board: ["w", "h", "gap", "align", "follow", "back", "role", "enter"],
  atoms: ["gap", "role", "enter", ...PLACING, ...LOOK],
  text: ["size", "w", "font", "align", "role", "enter", ...PLACING, ...LOOK],
  code: ["size", "lang", "role", "enter", ...PLACING],
  image: ["asset", "w", "h", "frame", "enter", "rotate", "cm", ...PLACING, "opacity"],
  graph: ["w", "h", "radius", ...PLACING],
  shape: ["w", "h", "size", "frame", "role", "enter", "cm", ...PLACING, ...LOOK],
  space: ["h", ...PLACING],
  arrow: ["id", "bend", "color", "strokeWidth", "both", "role"],
  mark: ["id", "color", "strokeWidth", "side", "at", "role"],
  tag: ["id", "side", "color", "size", "at", "back", "role"],
  camera: ["at", "zoom", "frames", "ease", "drift", "yaw", "orbit"],
  light: ["color"],
  dim: ["amount"],
  focus: ["color", "amount"],
  state: ["enter", "move", "ease"],
  read: ["text", "dim"],
  backdrop: ["intensity", "seed"],
  withhold: ["until"],
};
const COMMANDS = ["arrow", "link", "mark", "tag", "light", "dim", "focus", "drop", "set", "do", "emit", "camera"];
/** The language's own words, for anyone who must name what a writer can do (a reviewer naming the means of a fix). */
export const vocabulary = () => ({ containers: [...CONTAINERS], sizes: [...SIZES], commands: [...COMMANDS], leaves: [...LEAVES], attrs: { ...ATTRS } });
const LEAVES = ["text", "code", "image", "graph", "run", "space", ...SHAPES];
const WORDS = [...CONTAINERS, ...SIZES, ...COMMANDS, ...LEAVES, "program", "bg", "backdrop", "read", "withhold"];
// Every word that starts a line of the scene language (the intent language pins such lines inside a moment).
export const SCENE_WORDS: readonly string[] = WORDS;
export const ID = /^[A-Za-z0-9][\w-]*(\.[\w-]+)*$/;
const BAD_IDS = new Set(["constructor", "prototype"]);

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row.push(Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    prev = row;
  }
  return prev[b.length]!;
}
export function suggest(word: string, options: Iterable<string>): string {
  let best = "";
  let score = 3;
  for (const o of options) {
    const d = distance(word.toLowerCase(), o.toLowerCase());
    if (d < score) [best, score] = [o, d];
  }
  return best ? ` Did you mean ${best}?` : "";
}

// Splits a line into tokens. Quotes keep spaces, also after key=. Returns null when a quote is left open.
export function tokenize(line: string): string[] | null {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === " " || line[i] === "\t") {
      i++;
      continue;
    }
    let tok = "";
    while (i < line.length && line[i] !== " " && line[i] !== "\t") {
      if (line[i] === '"') {
        const end = line.indexOf('"', i + 1);
        if (end < 0) return null;
        tok += line.slice(i, end + 1);
        i = end + 1;
      } else tok += line[i++];
    }
    out.push(tok);
  }
  return out;
}

const unquote = (s: string) => (s.startsWith('"') && s.endsWith('"') && s.length > 1 ? s.slice(1, -1) : s);
const unescapeDisplayText = (s: string) => s.replace(/\\(\\|n)/g, (_, ch: string) => (ch === "\\" ? "\\" : "\n"));
const isQuoted = (s: string) => s.length > 1 && s.startsWith('"') && s.endsWith('"');
const pair = (tok: string) => {
  const at = tok.indexOf("=");
  return at > 0 && !tok.startsWith('"') ? [tok.slice(0, at), unquote(tok.slice(at + 1))] as const : null;
};

// Settings written after the colon of a line of atoms (`big: a=1 b=2 role=key`) belong to the line, not to its pieces:
// trailing `name=value` tokens whose name is a setting of the line and whose value that setting accepts are taken off
// the pieces and read as settings. A piece that only shares a setting's name keeps its place when its value is not one
// the setting accepts (`weight=70kg` stays a piece) or when pieces follow it.
const NUMBER = /^-?\d*\.?\d+$/;
const ACCEPTS: Record<string, (v: string) => boolean> = {
  role: (v) => (ROLES as readonly string[]).includes(v),
  enter: (v) => ENTERS.includes(v),
  gap: (v) => NUMBER.test(v) || SIZES.includes(v),
  opacity: (v) => NUMBER.test(v),
  rotate: (v) => NUMBER.test(v),
  strokeWidth: (v) => NUMBER.test(v),
  weight: (v) => NUMBER.test(v),
  color: (v) => /^#[0-9a-f]{3,8}$/i.test(v) || /^[a-z]+$/.test(v),
  fill: (v) => /^#[0-9a-f]{3,8}$/i.test(v) || /^[a-z]+$/.test(v),
  stroke: (v) => /^#[0-9a-f]{3,8}$/i.test(v) || /^[a-z]+$/.test(v),
};
function trailingSettings(rest: string[]): string[] {
  const out: string[] = [];
  while (rest.length > 1) {
    const p = pair(rest.at(-1)!);
    if (!p || !ACCEPTS[p[0]]?.(p[1])) break;
    out.unshift(rest.pop()!);
  }
  return out;
}

// Parses a moment such as @12, @12+5 or @12-3.
export function parseTime(tok: string): Time | null {
  const m = /^@(\d+)(?:([+-])(\d+))?$/.exec(tok);
  return m ? { word: Number(m[1]), offset: m[2] ? Number(`${m[2]}${m[3]}`) : 0 } : null;
}

type Fail = (message: string) => void;

// Separates plain tokens from key=value settings, checking the settings allowed on this kind of line.
function split(toks: string[], allowed: string[] | null, what: string, fail: Fail) {
  const plain: string[] = [];
  const attrs: Attrs = {};
  for (const t of toks) {
    const p = pair(t);
    if (!p) {
      plain.push(t);
      continue;
    }
    if (allowed && !allowed.includes(p[0])) fail(`${what} has no setting "${p[0]}".${suggest(p[0], allowed)} It takes: ${allowed.join(", ")}.`);
    else if (p[0] === "role" && !(ROLES as readonly string[]).includes(p[1])) fail(`role=${p[1]} is not a role.${suggest(p[1], ROLES)} Roles: ${ROLES.join(", ")}.`);
    attrs[p[0]] = p[1];
  }
  return { plain, attrs };
}

function checkId(id: string, fail: Fail) {
  if (!ID.test(id) || BAD_IDS.has(id)) fail(`"${id}" is not a usable id. Ids use letters, digits, _ and -, with dots between parts, and start with a letter or digit.`);
}

// Parses the tokens after `big:` into atoms, fractions and matrices.
function parseAtoms(toks: string[], line: string, fail: Fail): AtomPart[] {
  const seen = new Map<string, number>();
  const atom = (tok: string): Atom => {
    if (isQuoted(tok)) tok = unescapeDisplayText(unquote(tok));
    else {
      const p = pair(tok);
      if (p && ID.test(p[0]) && !BAD_IDS.has(p[0])) return { id: p[0], text: p[1].replace(/_/g, " ") };
      if (p) tok = p[1]; // something like +=+ has no usable id, but its meaning is clear: the atom says +
    }
    // No id given: an anonymous atom keeps its identity by what it says, so it can still travel between states.
    const slug = tok.replace(/[^A-Za-z0-9]/g, (c) => c.charCodeAt(0).toString(36)) || "x";
    const n = (seen.get(slug) ?? 0) + 1;
    seen.set(slug, n);
    return { id: `t${slug}.${line}.${n}`, text: tok.replace(/_/g, " ") };
  };
  const parts: AtomPart[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    const close = t === "{" ? "}" : t === "[" ? "]" : t === "|" ? "|" : "";
    if (!close) {
      if (t === "}" || t === "]") fail(`"${t}" closes something that was never opened.`);
      else parts.push({ type: "text", atom: atom(t) });
      continue;
    }
    const inner: string[] = [];
    for (i++; i < toks.length && toks[i] !== close; i++) inner.push(toks[i]!);
    if (i >= toks.length) {
      fail(`"${t}" is never closed with "${close}". Separate these symbols with spaces.`);
      break;
    }
    if (close === "}") {
      const cut = inner.indexOf("/");
      if (cut < 1 || cut === inner.length - 1) {
        fail(`a fraction needs parts on both sides of a spaced "/", as in { a=1 / b=2 }.`);
        continue;
      }
      parts.push({ type: "frac", num: inner.slice(0, cut).map(atom), den: inner.slice(cut + 1).map(atom) });
    } else {
      const rows: Atom[][] = [[]];
      for (const x of inner) x === ";" ? rows.push([]) : rows.at(-1)!.push(atom(x));
      if (rows.some((r) => r.length !== rows[0]!.length) || !rows[0]!.length) fail(`every row of a matrix needs the same number of entries; these rows have ${rows.map((r) => r.length).join(", ")}.`);
      else parts.push({ type: "matrix", rows, bars: close === "|" });
    }
  }
  return parts;
}

// Reads one graph edge or node, such as A-B:4, A-B or Z.
function parseGraph(item: Item, toks: string[], fail: Fail) {
  item.edges = [];
  item.loose = [];
  for (const t of toks) {
    const m = /^([A-Za-z0-9_]+)-([A-Za-z0-9_]+)(?::(-?[\d.]+))?$/.exec(t);
    if (m) item.edges.push({ from: m[1]!, to: m[2]!, ...(m[3] ? { weight: Number(m[3]) } : {}) });
    else if (/^[A-Za-z0-9_]+$/.test(t)) item.loose.push(t);
    else fail(`"${t}" is not a graph part. Write edges as A-B or A-B:4 and lone nodes as A.`);
  }
}

export type ParseResult = { doc: Document; problems: Problem[] };

export function parse(source: string, kitKinds: Iterable<string> = []): ParseResult {
  const kits = new Set(kitKinds);
  const lines = source.replace(/\r/g, "").split("\n");
  const problems: Problem[] = [];
  const doc: Document = { programs: [], states: [], withholds: [] };
  let state: State | undefined;
  let stack: { indent: number; item: Item }[] = [];
  let auto = 0;

  for (let n = 0; n < lines.length; n++) {
    const number = n + 1;
    const raw = lines[n]!;
    const fail: Fail = (message) => problems.push({ line: number, message: `${message} The line reads: ${raw.trim().slice(0, 120)}` });
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("```")) continue;
    const indent = raw.length - raw.trimStart().length;
    const toks = tokenize(line);
    if (!toks) {
      fail(`A quote is never closed.`);
      continue;
    }
    const head = toks[0]!;

    if (head === "bg") {
      doc.background = toks[1];
      if (!toks[1]) fail(`bg needs a color name.`);
      continue;
    }

    // `backdrop PRESET` lays a living field behind the whole scene (`backdrop none` silences the style's own).
    if (head === "backdrop") {
      const { plain, attrs } = split(toks.slice(1), ATTRS.backdrop!, "backdrop", fail);
      const preset = plain[0];
      if (!preset || plain.length > 1 || !(AMBIENT_PRESETS as readonly string[]).concat("none").includes(preset)) {
        fail(`backdrop takes one of ${[...AMBIENT_PRESETS, "none"].join(", ")}, then intensity= (0 to 1) and seed= if wanted, as in backdrop depth intensity=0.8`);
        continue;
      }
      const intensity = attrs.intensity === undefined ? undefined : Number(attrs.intensity);
      const seed = attrs.seed === undefined ? undefined : Number(attrs.seed);
      if (intensity !== undefined && !(intensity >= 0 && intensity <= 1)) fail(`backdrop intensity is a share from 0 to 1, not ${attrs.intensity}.`);
      if (seed !== undefined && !(Number.isInteger(seed) && seed >= 0 && seed <= 9999)) fail(`backdrop seed is a whole number from 0 to 9999, not ${attrs.seed}.`);
      doc.backdrop = preset === "none" ? { preset: AMBIENT_PRESETS[0], intensity: 0 } : { preset, ...(intensity !== undefined ? { intensity } : {}), ...(seed !== undefined ? { seed } : {}) };
      continue;
    }

    if (head === "read") {
      const { plain, attrs } = split(toks.slice(1), ATTRS.read!, "read", fail);
      if (plain.length || !Object.keys(attrs).length) fail(`read takes settings only, as in read text=0.04 dim=0.5`);
      for (const [k, v] of Object.entries(attrs)) if (!(Number(v) > 0 && Number(v) <= 1)) fail(`read ${k} is a share between 0 and 1, not ${v}.`);
      doc.read = { ...doc.read, ...attrs };
      continue;
    }

    // Holds for the whole scene, wherever it is written, as read is.
    if (head === "withhold") {
      const { plain, attrs } = split(toks.slice(1), ATTRS.withhold!, "withhold", fail);
      const until = attrs.until ? parseTime(attrs.until) : null;
      const targets = plain.length === 1 && plain[0] === "none" ? [] : targetList(plain, fail);
      if (!plain.length) fail(`withhold needs the ids to keep off screen, as in withhold answer,a2 until=@40, or none when this scene shows nothing of it.`);
      else if (!until) fail(`withhold needs until=@N, the spoken moment before which these must not be on screen.`);
      else doc.withholds.push({ line: number, targets, until });
      continue;
    }

    if (head === "program") {
      const { plain, attrs } = split(toks.slice(1), null, "program", fail);
      const name = plain[0];
      if (!name || !/^[A-Za-z][\w-]*$/.test(name)) fail(`A program needs a name made of letters, digits and hyphens, as in: program spiral n=40`);
      if (doc.programs.some((p) => p.name === name)) fail(`There is already a program called ${name}.`);
      const body: string[] = [];
      let closed = false;
      for (n++; n < lines.length; n++) {
        if (lines[n]!.trim() === "end") {
          closed = true;
          break;
        }
        body.push(lines[n]!);
      }
      if (!closed) problems.push({ line: number, message: `The program ${name ?? ""} has no "end" line.` });
      const { doc: about, proves, ...params } = attrs;
      doc.programs.push({ name: name ?? "", line: number, params, ...(about ? { doc: about } : {}), ...(proves ? { proves } : {}), source: body.join("\n") });
      continue;
    }

    if (head.startsWith("@")) {
      const at = parseTime(head);
      if (!at) {
        fail(`"${head}" is not a moment. Write @12, or @12+5 for 5 frames after word 12.`);
        state = undefined;
        continue;
      }
      const { plain, attrs } = split(toks.slice(1), ATTRS.state!, "A state", fail);
      const extra = plain.filter((p) => p !== "keep" && p !== "cut" && p !== "carry");
      if (extra.length) fail(`A state line only takes "keep", "cut", "carry" and settings, not "${extra[0]}". Put content on the lines below it.`);
      state = { line: number, at, keep: plain.includes("keep"), cut: plain.includes("cut"), carry: plain.includes("carry"), attrs, items: [], commands: [] };
      doc.states.push(state);
      stack = [];
      auto = 0; // unnamed lines count per state, so an unnamed line in a later plain state is the same line
      continue;
    }

    if (!state) {
      fail(WORDS.includes(head.replace(/:$/, "")) ? `This is outside any state. Start a state with @WORD first.` : `Unknown line.${suggest(head, WORDS)}`);
      continue;
    }

    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
    const holder = stack.at(-1)?.item;
    const add = (item: Item, holds: boolean) => {
      (holder ? holder.children : state!.items).push(item);
      if (holds) stack.push({ indent, item });
    };

    // Inside a stage, a line that starts with a thing's id says where it is: `cup sits on table`.
    if (holder?.kind === "stage" && !WORDS.includes(head) && !kits.has(head) && ID.test(head)) {
      const r = readRelation(line);
      if (r) (holder.relations ??= []).push({ ...r, line: number });
      else fail(`Inside a stage, a line is a thing, or where one thing is relative to another: the thing's id, the words for where it is, then the other thing's id, as in cup sits on table, rope tied to post "top", lamp above table "1 m". Relation words: ${STAGE_WORDS.map(([w]) => w).join(", ")}, or at/on/in the PLACE of.`);
      continue;
    }

    // A literal line of code.
    if (head.startsWith("|") && holder?.kind === "code") {
      const text = raw.slice(raw.indexOf("|") + 1);
      holder.lines!.push(text.startsWith(" ") ? text.slice(1) : text);
      continue;
    }

    const atoms = /^(huge|big|normal|small|note)(?:\s+([^\s:]+))?((?:\s+\w+=[^\s:]+)*)\s*:\s*(.*)$/.exec(line);
    if (atoms) {
      const rest = tokenize(atoms[4]!)!;
      const { attrs } = split([...(tokenize(atoms[3]!.trim()) ?? []), ...trailingSettings(rest)], ATTRS.atoms!, "A line of atoms", fail);
      const id = atoms[2] ?? `${state.keep ? `k${doc.states.length}-` : ""}line${++auto}`;
      if (atoms[2]) checkId(id, fail);
      const parts = parseAtoms(rest, id, fail);
      if (!parts.length) fail(`This line has nothing on it. Write parts after the colon, as in big: a=1 b=+ c=2`);
      add({ kind: "atoms", id, line: number, attrs, children: [], size: atoms[1] as Size, parts }, false);
      continue;
    }

    if (CONTAINERS.includes(head)) {
      const { plain, attrs } = split(toks.slice(1), ATTRS[head]!, head, fail);
      if (plain.length > 1) fail(`${head} takes one id and settings, not "${plain[1]}". Put its contents on indented lines below.`);
      const id = plain[0] ?? `${head}${++auto}`;
      if (plain[0]) checkId(id, fail);
      add({ kind: head, id, line: number, attrs, children: [] }, true);
      continue;
    }

    if (SIZES.includes(head)) {
      fail(`A line of atoms needs a colon, as in ${head}: a=1 b=2`);
      continue;
    }

    if (COMMANDS.includes(head)) {
      if (holder) problems.push({ line: number, message: `${head} cannot sit inside ${holder.kind}. Write it at the left edge of the state. The line reads: ${line.slice(0, 120)}` });
      const c = command(head, toks.slice(1), number, fail, state);
      if (c) state.commands.push(c);
      continue;
    }

    if (LEAVES.includes(head) || kits.has(head)) {
      const item = leaf(head, toks.slice(1), number, fail, kits.has(head) && !LEAVES.includes(head), () => ++auto);
      if (item) add(item, head === "code");
      continue;
    }

    // A relation line at the state's edge places things of a stage that is on screen: `lamp hangs over table`.
    if (!holder && !WORDS.includes(head) && !kits.has(head) && ID.test(head)) {
      const r = readRelation(line);
      if (r) {
        (state.relations ??= []).push({ ...r, line: number });
        continue;
      }
    }
    fail(`Unknown line.${suggest(head, [...WORDS, ...kits])}`);
  }

  if (!doc.states.length) problems.push({ line: 1, message: `There are no states. A scene needs at least one line such as @0, with its contents below it.` });
  return { doc, problems };
}

function leaf(head: string, toks: string[], line: number, fail: Fail, isKit: boolean, next: () => number): Item | undefined {
  const colon = toks.findIndex((t) => t === ":" || t.endsWith(":"));
  if (head === "graph") {
    if (colon < 0) {
      fail(`A graph lists its parts after a colon, as in graph g: A-B:4 A-C B-C:1`);
      return;
    }
    const before = toks.slice(0, colon + 1).map((t, i) => (i === colon ? t.slice(0, -1) : t)).filter(Boolean);
    const { plain, attrs } = split(before, ATTRS.graph!, "graph", fail);
    if (!plain[0]) {
      fail(`A graph needs an id, as in graph g: A-B:4 A-C`);
      return;
    }
    checkId(plain[0], fail);
    const item: Item = { kind: "graph", id: plain[0], line, attrs, children: [] };
    parseGraph(item, toks.slice(colon + 1), fail);
    return item;
  }
  if (head === "run") {
    const { plain, attrs } = split(toks, null, "run", fail);
    if (plain.length < 2) {
      fail(`run needs a program name and an id, as in run spiral s1 n=40`);
      return;
    }
    checkId(plain[1]!, fail);
    return { kind: "run", id: plain[1]!, program: plain[0]!, line, attrs, children: [] };
  }
  const kind = SHAPES.includes(head) ? "shape" : head;
  const { plain, attrs } = split(toks, isKit ? null : ATTRS[kind] ?? null, head, fail);
  if (head === "space") return { kind: "space", id: `space${next()}`, line, attrs, children: [] };
  const quoted = plain.filter(isQuoted);
  const named = plain.filter((p) => !isQuoted(p));
  const id = named[0];
  if (!id) {
    fail(`${head} needs an id, as in ${head} a1 "words"`);
    return;
  }
  checkId(id, fail);
  if (named.length > 1) fail(`${head} takes one id, then quoted words, then settings. "${named[1]}" is not one of those. Words need quotes.`);
  if (quoted.length > 1) fail(`${head} takes one quoted text, but this has ${quoted.length}.`);
  const rawText = quoted[0] === undefined ? undefined : unquote(quoted[0]);
  const text = rawText === undefined ? undefined : (head === "text" || SHAPES.includes(head) ? unescapeDisplayText(rawText) : rawText);
  if (head === "text" && text === undefined) fail(`text needs quoted words, as in text a1 "some words"`);
  const item: Item = { kind: SHAPES.includes(head) ? head : head, id, line, attrs, children: [], ...(text === undefined ? {} : { text }) };
  if (head === "code") item.lines = [];
  return item;
}

// Where things are: relation words, longest first, each to the one kind of placement the staging solver carries out.
// Words before them say how the thing is there ("sits", "tied", "hangs") and are kept as the writer's words.
export const STAGE_WORDS: [string, string][] = [
  ["in front of", "front"], ["on top of", "on"], ["to the left of", "left"], ["to the right of", "right"], ["left of", "left"], ["right of", "right"],
  ["next to", "beside"], ["close to", "beside"], ["beside", "beside"], ["alongside", "beside"], ["near", "beside"], ["by", "beside"], ["against", "against"],
  ["behind", "behind"], ["underneath", "under"], ["beneath", "under"], ["below", "under"], ["under", "under"], ["above", "over"], ["over", "over"],
  ["onto", "on"], ["upon", "on"], ["atop", "on"], ["on", "on"], ["inside", "in"], ["within", "in"], ["into", "in"], ["in", "in"], ["around", "around"],
  ["to", "to"], ["from", "to"], ["at", "at"],
];
const PLACE_OF = /\b(at|on|in) the ([\p{L}\p{N} -]+?) of$/u; // "at the end of", "on the edge of", "in the middle of"
const LENGTH = /^\s*(\d+(?:\.\d+)?)\s*(mm|cm|m|km|in|ft)\s*$/i;
const LENGTH_CM: Record<string, number> = { mm: 0.1, cm: 1, m: 100, km: 100000, in: 2.54, ft: 30.48 };

// A relation line: a thing, the writer's words ending in a relation, another thing (or a part of it, as b.part), then
// an optional quoted place on the other thing or a distance.
export function readRelation(line: string): Omit<StageRelation, "line"> | undefined {
  const q = /"([^"]*)"/.exec(line)?.[1];
  const toks = line.replace(/"[^"]*"/g, " ").trim().split(/\s+/).filter(Boolean);
  if (toks.length < 3) return undefined;
  const a = toks[0]!;
  const [b, ...part] = toks.at(-1)!.split(".");
  if (!ID.test(a) || !ID.test(b!)) return undefined;
  const words = toks.slice(1, -1).join(" ").toLowerCase();
  let kind: string | undefined;
  let at = part.length ? part.join(".").replace(/[_-]+/g, " ") : undefined;
  const place = PLACE_OF.exec(words);
  if (place) {
    kind = place[1] === "at" ? "at" : place[1] === "on" ? "on" : "in";
    at ??= place[2]!.trim();
  } else kind = STAGE_WORDS.find(([w]) => words === w || words.endsWith(` ${w}`))?.[1];
  if (!kind) return undefined;
  const len = q !== undefined ? LENGTH.exec(q) : null;
  const gapCm = len ? Number(len[1]) * LENGTH_CM[len[2]!.toLowerCase()]! : undefined;
  if (q !== undefined && !len && q.trim()) at = q.trim().replace(/^(at|on|in|by) the /i, "").replace(/^the /i, "");
  return { a, kind, b: b!, words, ...(at ? { at } : {}), ...(gapCm !== undefined ? { gapCm } : {}) };
}

function targetList(toks: string[], fail: Fail): string[] {
  const out = toks.flatMap((t) => t.split(",")).filter(Boolean);
  for (const t of out) checkId(t, fail);
  return out;
}

function command(head: string, toks: string[], line: number, fail: Fail, state: State): Command | undefined {
  if (head === "arrow" || head === "link") {
    const { plain, attrs } = split(toks, ATTRS.arrow!, head, fail);
    const sign = head === "arrow" ? "->" : "--";
    const words = plain.filter((p) => !isQuoted(p));
    if (words.length !== 3 || words[1] !== sign) {
      fail(`${head} is written as ${head} a ${sign} b, with spaces around ${sign}, then an optional "label".`);
      return;
    }
    checkId(words[0]!, fail);
    checkId(words[2]!, fail);
    const label = plain.find(isQuoted);
    return { do: "arrow", line, from: words[0]!, to: words[2]!, head: head === "arrow", attrs, ...(label ? { text: unescapeDisplayText(unquote(label)) } : {}) };
  }
  if (head === "mark") {
    const { plain, attrs } = split(toks, ATTRS.mark!, "mark", fail);
    const words = plain.filter((p) => !isQuoted(p));
    const shape = words[0];
    if (!shape || !MARKS.includes(shape)) {
      fail(`mark needs a shape first: ${MARKS.join(", ")}.${shape ? suggest(shape, MARKS) : ""}`);
      return;
    }
    const targets = targetList(words.slice(1), fail);
    if (!targets.length) fail(`mark ${shape} needs something to mark, as in mark ${shape} a1`);
    if (attrs.at !== undefined && targets.length !== 1) fail(`mark with at= marks a place inside one thing, so it takes one id, as in mark ${shape} photo at=0.2,0.3,0.4,0.5`);
    if (shape === "pointer" && attrs.at !== undefined) fail(`mark pointer points at a whole thing from one side, as in mark pointer a side=top; for a place inside a picture use mark arrow photo at=...`);
    if (attrs.side !== undefined && !["top", "bottom", "left", "right"].includes(attrs.side)) fail(`side must be top, bottom, left or right.`);
    if (attrs.at === undefined && ["line", "arrow", "dots", "path"].includes(shape)) fail(`mark ${shape} needs at= with points inside the thing, as in mark ${shape} photo at=0.2,0.3,0.6,0.5`);
    const label = plain.find(isQuoted);
    return { do: "mark", line, shape, targets, attrs, ...(label ? { text: unescapeDisplayText(unquote(label)) } : {}) };
  }
  if (head === "tag") {
    const { plain, attrs } = split(toks, ATTRS.tag!, "tag", fail);
    const target = plain.find((p) => !isQuoted(p));
    const label = plain.find(isQuoted);
    if (!target || !label) {
      fail(`tag is written as tag a1 "words".`);
      return;
    }
    checkId(target, fail);
    return { do: "tag", line, target, text: unescapeDisplayText(unquote(label)), attrs };
  }
  if (head === "light" || head === "dim" || head === "focus" || head === "drop") {
    const { plain, attrs } = split(toks, ATTRS[head] ?? [], head, fail);
    const targets = targetList(plain, fail);
    if (!targets.length) fail(`${head} needs at least one id.`);
    if (head === "drop" && !state.keep) fail(`drop only works in a keep state. In a plain state, anything you do not list leaves by itself.`);
    return { do: head, line, targets, attrs };
  }
  if (head === "set") {
    const { plain, attrs } = split(toks, null, "set", fail);
    const targets = targetList(plain, fail);
    if (!targets.length || !Object.keys(attrs).length) fail(`set is written as set a1 prop=value, as in set a1 opacity=0.4`);
    return { do: "set", line, targets, attrs };
  }
  if (head === "do") {
    const { plain, attrs } = split(toks, null, "do", fail);
    if (plain.length < 2) {
      fail(`do is written as do BEHAVIOR target, as in do pulse a1`);
      return;
    }
    return { do: "play", line, behavior: transformName(plain[0]!), targets: targetList(plain.slice(1), fail), attrs };
  }
  if (head === "camera") {
    const { plain, attrs } = split(toks, ATTRS.camera!, "camera", fail);
    if (plain.length > 1) fail(`camera takes at most one id to frame, then settings, as in camera photo at=0.2,0.3,0.6,0.5 zoom=1.1`);
    if (plain[0]) checkId(plain[0], fail);
    if (attrs.at !== undefined && !plain[0]) fail(`camera at= frames a place inside one thing, so it needs that thing's id, as in camera photo at=0.2,0.3,0.6,0.5`);
    return { do: "camera", line, ...(plain[0] ? { target: plain[0] } : {}), attrs };
  }
  const { plain, attrs } = split(toks, null, "emit", fail);
  if (!plain[0]) {
    fail(`emit needs an event name, as in emit click`);
    return;
  }
  return { do: "emit", line, name: plain[0], attrs };
}
