import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Resolved, Scene } from "../core/types.ts";
import { build, formatProblems } from "../language/build.ts";
import { stepLines, truthDrawn } from "./steps.ts";
import { languagePrompt } from "../language/author.ts";
import { dijkstraKit } from "./dijkstra.ts";
import { KITS } from "./index.ts";
import { linalgKit, linalgPart } from "./linalg.ts";
import { sortKit, sortPart } from "./sort.ts";
import { truthSteps } from "./steps.ts";
import { traceKit, tracePart } from "./trace.ts";

const words = Array.from({ length: 80 }, (_, i) => ({ start: i * 0.5 }));
const ctx: CompileContext = { fps: 30, width: 1080, height: 1920, frames: 1500, words, kits: KITS, theme: { colors: { ink: "#111111", accent: "#ff0000", paper: "#ffffff", highlight: "#ffff00", soft: "#111111" }, fonts: { title: "a", body: "b", mono: "m" }, moveFrames: 10, ease: "linear" } };

const find = (list: Resolved[], id: string): Resolved | undefined => {
  for (const r of list) {
    if (r.id === id) return r;
    const hit = find(r.children, id);
    if (hit) return hit;
  }
};
const at = (s: Scene, f: number, id: string) => {
  const r = find(evaluate(s, f), id);
  if (!r) throw new Error(`no ${id} at frame ${f}`);
  return r.props;
};
const ok = async (src: string) => {
  const r = await build(src, { ctx });
  assert.deepEqual(r.problems, [], formatProblems(r.problems));
  return r.scene!;
};
const bad = async (src: string) => {
  const r = await build(src, { ctx });
  assert.ok(r.problems.length, "expected problems");
  return formatProblems(r.problems);
};
const end = (s: Scene) => s.frames - 1;

test("every truth kind and the steps behavior teach themselves", () => {
  for (const kit of [linalgKit, sortKit, traceKit, dijkstraKit]) {
    for (const name of [...Object.keys(kit.kinds ?? {}), ...Object.keys(kit.behaviors ?? {})]) {
      assert.ok(kit.docs?.[name] && kit.docs[name]!.length > 40, `${kit.name}.${name} has a doc line`);
      assert.ok(!kit.docs![name]!.includes("—"), "no em dashes");
    }
  }
  const guide = languagePrompt({ ctx });
  for (const kind of ["matrix", "det", "cramer", "matvec", "sort", "trace", "dijkstra"]) assert.ok(guide.includes(`\`${kind}\`:`), kind);
  assert.ok(guide.includes("do steps ID"));
});

test("row operations computed by rref end on the real answer, with every cell addressable", async () => {
  const s = await ok(`@0\nmatrix m data=[[2,1,-1,8],[-3,-1,2,-11],[-2,1,2,-3]] solve=rref aug=1\ndo steps m until=@40\n@50 keep\nlight m.cell.3.4\n`);
  const last = end(s);
  const got = [1, 2, 3].map((r) => [1, 2, 3, 4].map((c) => String(at(s, last, linalgPart.cell("m", r, c)).text)));
  assert.deepEqual(got, [["1", "0", "0", "2"], ["0", "1", "0", "3"], ["0", "0", "1", "−1"]]);
  // Before the first step the matrix shows the input.
  assert.equal(at(s, 1, linalgPart.cell("m", 1, 1)).text, "2");
  assert.equal(at(s, last, linalgPart.cell("m", 3, 4)).color, "#ff0000");
});

test("a swap really moves the rows and leaves each id naming its place", async () => {
  const s = await ok(`@0\nmatrix m data=[[0,1],[3,4]] ops=["R1<->R2"]\n@2 keep\ndo steps m at=@4\n`);
  const t = 4 * 15; // word 4 at 2 s
  const mid = at(s, t + 5, linalgPart.row("m", 1)).y as number;
  assert.ok(mid > 0, "row 1 travels down");
  assert.equal(at(s, end(s), linalgPart.row("m", 1)).y, 0);
  assert.equal(at(s, end(s), linalgPart.cell("m", 1, 1)).text, "3");
  assert.equal(at(s, end(s), linalgPart.cell("m", 2, 2)).text, "1");
});

test("steps can be bound to spoken words one by one, or played a few at a time", async () => {
  const s = await ok(`@0\ndet d data=[[3,8],[4,6]]\n@2 keep\ndo steps d at=@3,@6,@9\n`);
  assert.equal(at(s, 3 * 15 - 2, linalgPart.line("d", 1)).opacity, 0);
  assert.equal(at(s, 6 * 15 - 1, linalgPart.line("d", 1)).opacity, 1);
  assert.equal(at(s, 6 * 15 - 1, linalgPart.total("d")).opacity, 0);
  assert.equal(at(s, end(s), linalgPart.total("d")).text, "det = 18 − 32 = −14");
  assert.equal(at(s, end(s), linalgPart.total("d")).opacity, 1);
  // Later steps alone: the earlier ones are put in place first.
  const p = await ok(`@0\ndet d data=[[3,8],[4,6]]\n@2 keep\ndo steps d from=3 to=3 at=@5\n`);
  assert.equal(at(p, end(p), linalgPart.line("d", 1)).opacity, 1);
  assert.equal(at(p, end(p), linalgPart.total("d")).opacity, 1);
});

test("wrong step timing is reported with the step list, so it can be repaired", async () => {
  const msg = await bad(`@0\ndet d data=[[3,8],[4,6]]\n@2 keep\ndo steps d at=@3,@6\n`);
  assert.match(msg, /plays 3 steps \(1 to 3\) but at= gives 2 moments/);
  assert.match(msg, /1 3 × 6 = 18; 2 8 × 4 = 32/);
  assert.match(await bad(`@0\ndet d data=[[3,8],[4,6]]\ndo steps d from=2 to=9\n`), /steps 1 to 3/);
  assert.match(await bad(`@0\nbox b "x"\ndo steps b\n`), /not one/);
  // Playing the same steps twice is caught, and the message says where to go on from.
  assert.match(await bad(`@0\ndet d data=[[3,8],[4,6]]\ndo steps d to=2 each=5\n@4 keep\ndo steps d each=5\n`), /already played steps 1 to 2.*from=3/);
  await ok(`@0\ndet d data=[[3,8],[4,6]]\ndo steps d to=2 each=5\n@4 keep\ndo steps d from=3 each=5\n`);
});

test("bad input fails loudly with a reason", async () => {
  assert.match(await bad(`@0\nmatrix m data=[[1,2],[3]]\n`), /same length/);
  assert.match(await bad(`@0\nmatrix m data=[[1,2],[3,4]] ops=["R1+R5"]\n`), /rows run from 1 to 2/);
  assert.match(await bad(`@0\ncramer c a=[[1,2],[2,4]] b=[1,2]\n`), /determinant of a is 0/);
  assert.match(await bad(`@0\nsort s data=[3,1] algo=bogo\n`), /algo must be one of/);
  assert.match(await bad(`@0\nsort s data=[3,1] colour=red\n`), /no setting "colour"/);
  assert.match(await bad(`@0\ntrace t code=["let x = y"]\n`), /y is not defined/);
  assert.match(await bad(`@0\ndijkstra g edges=A-B:1,C-D:2 from=A to=D\n`), /cannot be reached/);
});

test("Cramer's rule writes the real determinants and answers", async () => {
  const s = await ok(`@0\ncramer c a=[[2,1],[1,3]] b=[3,5]\ndo steps c until=@30\n`);
  const f = end(s);
  assert.equal(at(s, f, "c.result.1").text, "x = 4 ÷ 5 = 4/5");
  assert.equal(at(s, f, "c.result.2").text, "y = 7 ÷ 5 = 7/5");
  assert.equal(at(s, f, "c.result.2").opacity, 1);
  // The worked matrix ends with b in the second column.
  assert.equal(at(s, f, "c.w.cell.1.2").text, "3");
  assert.equal(at(s, f, "c.w.cell.1.1").text, "2");
});

test("matvec fills in each entry of the answer", async () => {
  const s = await ok(`@0\nmatvec p m=[[1,2],[3,4]] v=[5,6]\ndo steps p each=12\n`);
  assert.equal(at(s, end(s), "p.out.cell.2.1").text, "39");
  assert.equal(at(s, end(s), "p.out.cell.2.1").opacity, 1);
  assert.equal(at(s, end(s), "p.line.1").text, "3 × 5 + 4 × 6 = 39");
});

test("a sort ends with every value in its sorted place", async () => {
  for (const algo of ["bubble", "insertion", "selection", "merge", "quick"]) {
    const data = [5, 2, 8, 1, 9];
    const s = await ok(`@0\nsort s data=[${data}] algo=${algo} show=boxes\ndo steps s until=@60\n`);
    const xs = data.map((_, i) => at(s, end(s), sortPart.item("s", i + 1)).x as number);
    const order = data.map((v, i) => ({ v, x: xs[i]! })).sort((a, b) => a.x - b.x).map((o) => o.v);
    assert.deepEqual(order, [1, 2, 5, 8, 9], algo);
    for (let i = 1; i <= data.length; i++) assert.equal(at(s, end(s), sortPart.item("s", i)).y, 0, `${algo} back in the row`);
    assert.equal(at(s, end(s), sortPart.shape("s", 1)).stroke, "#ffff00", `${algo} marks finished places`);
    assert.equal(at(s, end(s), sortPart.value("s", 1)).color, "#ffff00", `${algo} keeps finished values readable`);
  }
});

test("on a tall frame merge sort is drawn by level: halves go down a level, merges come back, the tree stays drawn", async () => {
  const data = [7, 3, 6, 4, 2, 1, 8, 5];
  const s = await ok(`@0\nsort s data=[${data}] algo=merge order=levels show=boxes\ndo steps s until=@60\n`);
  const item = (k: number, f: number) => at(s, f, sortPart.item("s", k));
  // Part way through, the values stand on four different levels, each further down.
  // (Heights where values rest, not the ones they pass through while moving.)
  const count = new Map<number, number>();
  for (let f = 0; f < end(s); f++) for (let i = 1; i <= data.length; i++) count.set(Math.round(item(i, f).y as number), (count.get(Math.round(item(i, f).y as number)) ?? 0) + 1);
  const levels = [...count].filter(([, c]) => c > 40).map(([y]) => y).sort((p, q) => p - q);
  assert.equal(levels.length, 4, `levels at ${levels}`);
  assert.ok(levels[0] === 0 && levels.every((y, i) => !i || y > levels[i - 1]!));
  const end1 = end(s);
  const order = data.map((v, i) => ({ v, x: item(i + 1, end1).x as number })).sort((a, b) => a.x - b.x).map((o) => o.v);
  assert.deepEqual(order, [1, 2, 3, 4, 5, 6, 7, 8]);
  for (let i = 1; i <= data.length; i++) assert.equal(item(i, end1).y, 0, "back at the first level");
  // The places values left show as faint outlines only on the levels being worked: the last level while its pairs merge,
  // and not once the work has moved up.
  const outlined = (f: number) => Number(at(s, f, sortPart.place("s", 3, 0)).opacity);
  assert.ok(Array.from({ length: end1 }, (_, f) => outlined(f)).some((o) => o > 0), "the last level is outlined while it is worked");
  assert.equal(outlined(end1), 0, "and quiet once the work has moved up");
  // Across: the levels side by side, the values of a level in a column; sorted top to bottom.
  const a = await ok(`@0\nsort s data=[${data}] algo=merge show=boxes form=across\ndo steps s until=@60\n`);
  const down = data.map((v, i) => ({ v, y: at(a, end(a), sortPart.item("s", i + 1)).y as number })).sort((p, q) => p.y - q.y).map((o) => o.v);
  assert.deepEqual(down, [1, 2, 3, 4, 5, 6, 7, 8]);
  // The steps are the same in every form, so a scene's from= and to= mean the same thing whatever the frame.
  const says = (form: string) => truthSteps("sort", "s", { data, algo: "merge", show: "boxes", form }, ctx);
  assert.deepEqual(says("down"), says("row"));
  assert.deepEqual(says("across"), says("row"));
  assert.match(await bad(`@0\nsort s data=[3,1] algo=bubble form=down\n`), /form=down draws a merge sort of boxes/);
});

test("a trace lights each line and shows the real variables and output", async () => {
  const code = `["function sum(xs) {","  let total = 0","  for (const n of xs) {","    total += n","  }","  return total","}","console.log(sum([3, 5, 2]))"]`;
  const s = await ok(`@0\ntrace t code=${code}\ndo steps t until=@70\n`);
  assert.equal(at(s, end(s), tracePart.out("t", 1)).text, "10");
  assert.equal(at(s, end(s), tracePart.out("t", 1)).opacity, 1);
  assert.equal(at(s, end(s), tracePart.variable("t", "total")).opacity, 0, "locals leave with their call");
  // Somewhere in the middle total really is 8 and the call is on the stack.
  const frames = Array.from({ length: end(s) }, (_, f) => f);
  assert.ok(frames.some((f) => at(s, f, tracePart.variable("t", "total")).text === "total = 8"));
  assert.ok(frames.some((f) => at(s, f, tracePart.frame("t", 2)).text === "sum(xs=[3, 5, 2])"));
  assert.ok(frames.some((f) => at(s, f, tracePart.variable("t", "n")).text === "n = 5"), "loop variables show too");
});

test("a trace of code in another language draws the steps recorded from its own run", async () => {
  const code = `["def total(xs):","    s = 0","    for n in xs:","        s += n","    return s","print(total([3, 5, 2]))"]`;
  const steps = JSON.stringify([
    { line: 6, vars: {} },
    { line: 2, vars: { xs: "[3, 5, 2]" }, stack: ["total(xs=[3, 5, 2])"] },
    { line: 4, vars: { xs: "[3, 5, 2]", s: 0, n: 3 }, stack: ["total(xs=[3, 5, 2])"] },
    { line: 4, vars: { xs: "[3, 5, 2]", s: 3, n: 5 }, stack: ["total(xs=[3, 5, 2])"] },
    { line: 5, vars: { xs: "[3, 5, 2]", s: 10, n: 2 }, stack: ["total(xs=[3, 5, 2])"], returns: 10 },
    { line: 6, vars: {}, out: "10" },
  ]);
  const s = await ok(`@0\ntrace t lang=python code=${code} steps=${steps}\ndo steps t until=@40\n`);
  assert.deepEqual(truthSteps("trace", "t", { code: JSON.parse(code), lang: "python", steps: JSON.parse(steps) }, ctx), ["line 6: print(total([3, 5, 2]))", "line 2: s = 0", "line 4: s += n", "line 4: s += n", "total returns 10", "line 6: print(total([3, 5, 2]))", "the program ends"]);
  assert.equal(at(s, end(s), tracePart.out("t", 1)).text, "10");
  assert.equal(at(s, end(s), tracePart.out("t", 1)).opacity, 1);
  assert.equal(at(s, end(s), tracePart.variable("t", "s")).opacity, 0, "locals leave with their call");
  const frames = Array.from({ length: end(s) }, (_, f) => f);
  assert.ok(frames.some((f) => at(s, f, tracePart.variable("t", "s")).text === "s = 3"));
  assert.ok(frames.some((f) => at(s, f, tracePart.variable("t", "xs")).text === "xs = [3, 5, 2]"), "values show as the run printed them");
  assert.ok(frames.some((f) => at(s, f, tracePart.frame("t", 2)).text === "total(xs=[3, 5, 2])"));
  assert.match(await bad(`@0\ntrace t lang=python code=${code}\n`), /run the program yourself and pass what each step showed as steps=/);
  assert.match(await bad(`@0\ntrace t lang=c code=["int x = 1;"] steps=[{"line":3}]\n`), /line=, the line about to run, a whole number from 1 to 1/);
  assert.match(await bad(`@0\ntrace t lang=c code=["int x = 1;"] steps=[{"line":1,"value":2}]\n`), /has "value"; a step takes line, vars, out, stack, returns/);
});

test("dijkstra is callable like the others and ends on the real shortest path", async () => {
  const s = await ok(`@0\ndijkstra d edges=A-B:4,A-C:2,B-C:1,B-D:5,C-E:8,C-F:10,D-E:2,E-F:3 from=A to=F\ndo steps d until=@60\n`);
  assert.equal(at(s, end(s), "d.total").text, "A → C → F = 12");
  assert.equal(at(s, end(s), "d.dist.F").text, "12");
  assert.equal(at(s, end(s), "d.dist.B").text, "3");
  assert.equal(at(s, end(s), "d.edge.CF").stroke, "#ff0000");
});

test("truth kinds also compile directly, outside the language", () => {
  const s = compile({ steps: [{ at: 0, add: [{ id: "m", kind: "matrix", data: { data: [[1, 2], [3, 4]], ops: ["R2-3R1"] } }] }, { at: 5, play: [{ behavior: "steps", target: "m" }] }] }, { ...ctx, frames: 90 });
  assert.equal(at(s, 89, linalgPart.cell("m", 2, 2)).text, "−2");
});

test("every step played is an event with its moment and its words, and the report reads them against the voice", async () => {
  const s = await ok(`@0\ndet d data=[[3,8],[4,6]]\n@2 keep\ndo steps d at=@3,@6,@9\n`);
  const played = s.events.filter((e) => e.name === "step");
  assert.equal(played.length, 3);
  assert.deepEqual(played.map((e) => (e.data as { step: number }).step), [1, 2, 3]);
  assert.equal(played[1]!.at, 6 * 15);
  const words = Array.from({ length: 12 }, (_, i) => ({ text: `w${i}`, start: i * 0.5 }));
  const lines = stepLines(s.events, words, 30);
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /^d played step 1 \(.*\) at 1\.5 s under "w3 w4 w5 w6"; step 2/);
  assert.match(lines[0]!, /give it that moment with at=/);
});

test("a sort says how it is drawn and which way its merges move, and the writer can set the form", async () => {
  const tall = { ...ctx, width: 1080, height: 1920 };
  const spec = { data: [5, 1, 7, 3, 6, 2, 8, 4], algo: "merge", show: "boxes", order: "levels" };
  const auto = truthDrawn("sort", "s", spec, tall)!;
  assert.match(auto, /^drawn as levels (stacked downward \(form=down\)|side by side \(form=across\))/);
  assert.match(truthDrawn("sort", "s", { ...spec, form: "down" }, tall)!, /merged values travel upward/);
  assert.match(truthDrawn("sort", "s", { ...spec, form: "across" }, tall)!, /merged values travel leftward/);
  assert.match(truthDrawn("sort", "s", { ...spec, form: "row" }, tall)!, /moves down out of the row into the merged run below/);
  assert.match(truthDrawn("sort", "s", { data: [3, 1, 2], algo: "bubble" }, tall)!, /a swap exchanges two places/);
  const r = await build(`@0\nsort s data=[5,1,7,3] algo=merge show=boxes form=down\n@2 keep\ndo steps s until=@20\n`, { ctx: tall });
  assert.deepEqual(r.problems, [], formatProblems(r.problems));
  assert.match(r.truth![0]!.drawn!, /form=down/);
});

test("a graph's own labels keep clear of each other, of the roads and of the places", async () => {
  const { weightSpots, labelBox, boxToBox, boxToSeg } = await import("./graph.ts");
  const maps = [
    "S-A:4,S-B:1,B-A:2,B-C:10,A-C:5,C-D:3", // the distance over B once landed on the weight of the road from B to A
    "S-A:4,S-B:1,B-A:2,B-C:10,S-C:9,A-C:5,C-D:3,A-D:9",
    "S-A:4,S-B:1,B-A:2,B-D:10,A-D:5",
    "A-B:7,A-C:9,A-F:14,B-C:10,B-D:15,C-D:11,C-F:2,D-E:6,E-F:9",
  ];
  for (const edges of maps) {
    const ends = edges.split(",").map((e) => e.split(":")[0]!.split("-"));
    const s = await ok(`@0\ndijkstra d edges=${edges} from=${ends[0]![0]} to=${ends.at(-1)![1]}\ndo steps d until=@60\n`);
    const names = [...new Set(ends.flat())];
    const place = (n: string) => at(s, 0, `d.node.${n}`) as { x: number; y: number };
    const roads = ends.map(([a, b]) => ({ id: `${a}${b}`, line: [place(a!).x, place(a!).y, place(b!).x, place(b!).y] as [number, number, number, number] }));
    // Each label at its widest: a distance as long as the longest it ever shows.
    const longest = Math.max(1, ...Array.from({ length: 1500 / 30 }, (_, i) => Math.max(...names.map((n) => String(at(s, i * 30, `d.dist.${n}`).text).length))));
    const dists = names.map((n) => ({ id: `d.dist.${n}`, box: labelBox(Number(at(s, 0, `d.dist.${n}`).x), Number(at(s, 0, `d.dist.${n}`).y), "8".repeat(longest), 50) }));
    const weights = roads.map((r) => ({ id: `d.weight.${r.id}`, box: labelBox(Number(at(s, 0, `d.weight.${r.id}`).x), Number(at(s, 0, `d.weight.${r.id}`).y), String(at(s, 0, `d.weight.${r.id}`).text), 50) }));
    const labels = [...dists, ...weights];
    for (const [i, a] of labels.entries()) {
      for (const b of labels.slice(i + 1)) assert.ok(boxToBox(a.box, b.box) > 0, `${edges}: ${a.id} and ${b.id} are written on top of each other`);
      for (const r of roads) assert.ok(boxToSeg(a.box, r.line) > 0, `${edges}: ${a.id} sits on the road ${r.id}`);
      for (const n of names) assert.ok(Math.hypot(Math.max(0, Math.abs(place(n).x - a.box.x) - a.box.w / 2), Math.max(0, Math.abs(place(n).y - a.box.y) - a.box.h / 2)) >= 62, `${edges}: ${a.id} sits on the place ${n}`);
    }
  }
  // A plain graph with places the scene gives: the weights still take the clear side of their roads.
  const spots = weightSpots({ nodes: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 300, y: 0 }, { id: "c", x: 150, y: 110 }], edges: [{ id: "ab", from: "a", to: "b", weight: 3 }, { id: "ac", from: "a", to: "c", weight: 4 }, { id: "cb", from: "c", to: "b", weight: 5 }] });
  assert.ok(spots.get("ab")!.y < 0, "the weight of the top road sits above it, away from the place under it");
});
