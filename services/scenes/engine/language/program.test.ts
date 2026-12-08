// What a program may set on its parts follows what the renderer really reads, so nothing that draws is refused.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkOutput, PART_PROPS } from "./program.ts";
import type { RawOutput } from "./sandbox.ts";

const engine = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = (...parts: string[]) => readFileSync(join(engine, ...parts), "utf8");

// Read by the renderer but not for programs, each for a reason: pictures and fonts could reach outside the video, a
// raw path string and a matte naming another part have a checked form (points; none), roles and callouts are the
// build's own, and the rest belong to pictures, which programs cannot make.
const NOT_FOR_PROGRAMS = new Set([
  "src", "font", "d", "mask", "maskMode", "role", "calloutLine",
  "w", "h", "crop", "fit", "srcW", "srcH", "border", "borderWidth", "shader", "time", "params", "density", "colorA", "colorB", "colorC",
]);

// The property names read off a part's props in one stretch of code.
const READ = /\b(?:a|props|r\.props|given\.props|p\.r\.props|n\.props)\.([a-z][A-Za-z0-9]*)\b/g;
const NOT_PROPS = new Set(["props", "length", "map", "at", "push", "id", "kind", "parent", "children", "r"]);
const readsIn = (code: string) => new Set([...code.matchAll(READ)].map((m) => m[1]!).filter((p) => !NOT_PROPS.has(p)));
// One top-level function or constant, from its start to the next top-level declaration.
const section = (code: string, start: string) => {
  const at = code.indexOf(start);
  assert.ok(at >= 0, `${start} not found`);
  const rest = code.slice(at + start.length);
  const end = rest.search(/\n(export |function |const |type )/);
  return start + (end < 0 ? rest : rest.slice(0, end));
};

const paint = source("style", "paint.ts");
const draw = source("style", "draw.tsx");
const view = source("render", "SceneView.tsx");
const effects = source("render", "effects.ts");
const compile = source("core", "compile.ts");

const reads = {
  path: new Set([...readsIn(section(paint, "export function paintPath(")), ...readsIn(section(draw, "export const StyledPath")), ...readsIn(section(view, "function pathBody("))]),
  text: new Set([...readsIn(section(paint, "export function paintText(")), ...readsIn(section(draw, "export const StyledText")), ...readsIn(section(view, "function textBody("))]),
  group: new Set([...readsIn(effects), ...readsIn(section(view, "const Item:")), ...readsIn(section(view, "function Clip(")), ...readsIn(section(view, "function Matte(")), ...readsIn(section(view, "function survey("))]),
};
// The compiler reads a few of its own (screen, tw), on whichever kind has them.
const compiled = readsIn(compile);

test("the reads are found, so the checks below are not empty", () => {
  for (const p of ["elevation", "strokeWidth", "pulse", "points"]) assert.ok(reads.path.has(p), `path reads ${p}`);
  for (const p of ["size", "weight", "halo", "tw"]) assert.ok(reads.text.has(p), `text reads ${p}`);
  for (const p of ["x", "shadowBlur", "glow", "clip", "layer"]) assert.ok(reads.group.has(p), `every part reads ${p}`);
  for (const p of ["screen", "tw"]) assert.ok(compiled.has(p), `the compiler reads ${p}`);
});

for (const kind of ["group", "path", "text"] as const) {
  test(`every property the renderer reads on a ${kind} is allowed on a program's ${kind}, or listed as not for programs`, () => {
    const own = kind === "group" ? reads.group : new Set([...reads[kind], ...reads.group]);
    const missing = [...own].filter((p) => !PART_PROPS[kind].has(p) && !NOT_FOR_PROGRAMS.has(p));
    assert.deepEqual(missing, [], `read by the renderer on a ${kind} but refused for programs: ${missing.join(", ")}`);
  });
}

test("every property the compiler reads is allowed on some kind of part, or listed as not for programs", () => {
  const missing = [...compiled].filter((p) => !Object.values(PART_PROPS).some((s) => s.has(p)) && !NOT_FOR_PROGRAMS.has(p));
  assert.deepEqual(missing, [], `read by the compiler but refused for programs: ${missing.join(", ")}`);
});

const scope = { mount: "m", on: [], offset: { x: 0, y: 0 }, frames: 300, colors: new Set(["ink", "accent"]) };
const one = (kind: string, props: Record<string, unknown>): RawOutput => ({ nodes: [{ id: "p", kind, props }], tracks: [], events: [] });
const errors = (raw: RawOutput) => checkOutput(raw, scope).errors.join(" ");

test("elevation on a path is accepted", () => {
  const r = checkOutput(one("path", { points: [0, 0, 100, 0, 100, 100], closed: true, fill: "accent", elevation: 12 }), scope);
  assert.deepEqual(r.errors, []);
  assert.equal(r.checked!.parts[0]!.props.elevation, 12);
});

test("the shared colors take color names, and a tint does not take none", () => {
  assert.equal(errors(one("group", { shadowColor: "ink", glowColor: "accent", tint: "accent", tintAmount: 0.5 })), "");
  assert.match(errors(one("group", { tint: "none" })), /tint must be one of the color names ink, accent, not "none"/);
  assert.match(errors(one("group", { shadowColor: "#ff0000" })), /shadowColor must be one of the color names/);
});

test("dashes, clips, line ends and blends take their checked forms", () => {
  assert.equal(errors(one("path", { points: [0, 0, 10, 10], stroke: "ink", dash: [6, 4], lineCap: "butt", lineJoin: "bevel", fillRule: "evenodd" })), "");
  assert.equal(errors(one("group", { clip: [0, 0, 10, 0, 10, 10], feather: 2, blend: "multiply" })), "");
  assert.match(errors(one("group", { blend: "url(x)" })), /blend has a bad value/);
  assert.match(errors(one("path", { points: [0, 0, 10, 10], dash: ["a"] })), /dash holds a/);
  assert.match(errors(one("group", { clip: [0, 0, 10] })), /clip must be a flat list of x, y pairs/);
});

test("words take the color they sit on by name", () => {
  assert.equal(errors(one("text", { text: "hi", on: "accent" })), "");
  assert.match(errors(one("text", { text: "hi", on: "#000000" })), /on must be one of the color names/);
});
