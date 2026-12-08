import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Resolved, Scene } from "../core/types.ts";
import { themeFrom } from "../render/theme.ts";
import { mathKit } from "../kits/math.ts";
import { languagePrompt } from "./author.ts";
import { build, formatProblems, measureLines } from "./build.ts";
import { harvest, loadLibrary, readPiece, saveProgram, testProgram } from "./library.ts";
import { parse, tokenize } from "./syntax.ts";

const words = Array.from({ length: 60 }, (_, i) => ({ start: i * 0.5 }));
const ctx: CompileContext = { fps: 30, width: 1080, height: 1920, frames: 900, words, theme: { colors: { ink: "#111111", accent: "#ff0000", paper: "#ffffff", highlight: "#ffff00" }, fonts: { title: "a", body: "b" }, moveFrames: 10, ease: "linear" } };
const ok = async (src: string, extra = {}) => {
  const r = await build(src, { ctx, ...extra });
  assert.deepEqual(r.problems, [], formatProblems(r.problems));
  return r.scene!;
};
const bad = async (src: string, extra = {}) => {
  const r = await build(src, { ctx, ...extra });
  assert.ok(r.problems.length, "expected problems");
  return formatProblems(r.problems);
};
const find = (list: Resolved[], id: string): Resolved | undefined => {
  for (const r of list) {
    if (r.id === id) return r;
    const hit = find(r.children, id);
    if (hit) return hit;
  }
};
const at = (s: Scene, f: number, id: string) => find(evaluate(s, f), id);

test("tokens keep quoted spaces and report open quotes", () => {
  assert.deepEqual(tokenize(`text a "two words" size=big`), ["text", "a", `"two words"`, "size=big"]);
  assert.deepEqual(tokenize(`tag a "x y" color="ink"`), ["tag", "a", `"x y"`, `color="ink"`]);
  assert.equal(tokenize(`text a "oops`), null);
});

test("parse errors carry the line, the reason and a suggestion", () => {
  const { problems } = parse(`@0\n  boxx a "hi"\n  big a=1\n  text b "x" colour=ink\n@zz\n`);
  const text = formatProblems(problems);
  assert.match(text, /line 2: Unknown line\. Did you mean box\?/);
  assert.match(text, /line 3: A line of atoms needs a colon/);
  assert.match(text, /line 4: text has no setting "colour"\. Did you mean color\?/);
  assert.match(text, /line 5: "@zz" is not a moment/);
});

test("a thing with the same id travels between states", async () => {
  const s = await ok(`@0\nbig: a=1 b=2\n@2\nnormal: x=9\nbig: b=2 a=1\n`);
  const first = at(s, 15, "a")!.props.x as number;
  const later = at(s, 100, "a")!.props.x as number;
  assert.ok(later > first, `${first} then ${later}`);
  assert.equal(at(s, 100, "x")!.props.text, "9");
});

test("what a plain state does not list leaves, and it can come back", async () => {
  const s = await ok(`@0\nbig: a=1 b=2\n@2\nbig: b=2\n@6\nbig: a=1 b=2\n`);
  assert.equal(at(s, 50, "a")!.props.opacity, 0);
  // It comes back where b stood: b moves out of its way first, so it is fully in a little after its word.
  assert.equal(at(s, 115, "a")!.props.opacity, 1);
});

test("a keep state only says what changes", async () => {
  const s = await ok(`@0\nbig: a=1\n@2 keep\nnormal: b=2\n@6 keep\ndrop a\n`);
  assert.equal(at(s, 50, "a")!.props.opacity, 1);
  assert.equal(at(s, 50, "b")!.props.opacity, 1);
  assert.equal(at(s, 100, "a")!.props.opacity, 0);
  assert.equal(at(s, 100, "b")!.props.opacity, 1);
});

test("mentioning an atom in a new line of a keep state moves it there", async () => {
  const s = await ok(`@0\nbig: a=1 b=2\n@2 keep\nnormal: b=2 c=3\n`);
  assert.ok((at(s, 100, "b")!.props.y as number) > (at(s, 20, "b")!.props.y as number));
  assert.equal(at(s, 100, "a")!.props.opacity, 1);
});

test("light lasts one state; set stays", async () => {
  const s = await ok(`@0\nbox a "x"\nbig: b=1\n@2 keep\nlight b\nset a fill=highlight\n@6 keep\nnormal: c=1\n`);
  assert.equal(at(s, 60, "b")!.props.color, "#ff0000");
  assert.equal(at(s, 300, "b")!.props.color, "#111111");
  assert.equal(at(s, 300, "a.shape")!.props.fill, "#ffff00");
});

test("containers, shapes, fractions and matrices place without overlapping", async () => {
  const s = await ok(`@0\nrow r\n  box a "one"\n  circle b "two"\nbig: { n=1 / d=2 }\nnormal: [ p=1 q=2 ; r2=3 s=4 ]\ngrid g cols=2\n  dot d1\n  dot d2\n  dot d3\nchain c dir=right\n  pill x "in"\n  pill y "out"\n`);
  assert.ok((at(s, 30, "b")!.props.x as number) > (at(s, 30, "a")!.props.x as number));
  assert.ok((at(s, 30, "d")!.props.y as number) > (at(s, 30, "n")!.props.y as number));
  assert.ok(at(s, 30, "bar.n"));
  assert.ok(at(s, 30, "link.x.y.head"));
});

test("arrows follow what they connect", async () => {
  // Things only move when the scene moves them (a new thing finds room without shoving), so here the row swaps them.
  const s = await ok(`@0\nrow r\n  box a "one"\n  box b "two"\narrow a -> b "goes"\n@2 keep\nrow r\n  box b "two"\n  box a "one"\n`);
  assert.ok(at(s, 20, "arrow.a.b"));
  assert.ok(at(s, 20, "arrow.a.b.label"));
  assert.notDeepEqual(at(s, 20, "arrow.a.b")!.props.points, at(s, 200, "arrow.a.b")!.props.points);
});

test("everything a mark can do resolves", async () => {
  await ok(`@0\nbig: a=1 b=2\nmark ring a\nmark box b\nmark underline a,b\nmark cross a\nmark brace a,b "sum"\ntag b "note"\n`);
});

test("a text can change how many lines it takes", async () => {
  const s = await ok(`@0\ntext a "short"\n@2 keep\ntext a "${"a much longer sentence that has to wrap ".repeat(3)}"\n@6 keep\ntext a "short again"\n`);
  assert.equal(at(s, 20, "a.l1")!.props.text, "short");
  assert.ok(at(s, 70, "a.l2"));
  assert.equal(at(s, 200, "a.l1")!.props.text, "short again");
  assert.equal(at(s, 200, "a.l2")!.props.opacity, 0);
});

test("a tag finds free space, also among a kit's parts", async () => {
  const s = await ok(`@0\ngraph g: A-B A-C B-C C-D D-E\ntag g.node.A "one label" side=right\ntag g.node.B "another label"\ntag g.node.C "a third"\n`);
  const box = (id: string) => at(s, 40, id)!.props;
  assert.ok(box("tag.g.node.A"));
  for (const n of ["A", "B", "C", "D", "E"]) {
    const node = box(`g.node.${n}`);
    const root = box("g");
    const [x, y] = [(root.x as number) + (node.x as number) * (root.scaleX as number), (root.y as number) + (node.y as number) * (root.scaleX as number)];
    for (const t of ["A", "B", "C"]) {
      const tag = box(`tag.g.node.${t}`);
      const w = (tag.text as string).length * 21;
      assert.ok(Math.abs((tag.x as number) - x) > w / 2 + 20 || Math.abs((tag.y as number) - y) > 45, `${t} on ${n}`);
    }
  }
});

test("focus keeps what is attached and dims the rest, also inside a kit", async () => {
  const s = await ok(`@0\ntext title "title"\ngraph g: A-B A-C\ntag g.node.A "start"\n@2 keep\nfocus g.node.A\n`);
  assert.equal(at(s, 60, "tag.g.node.A")!.props.opacity, 1);
  assert.equal(at(s, 60, "g.node.B")!.props.opacity, 0.45);
  assert.equal(at(s, 60, "g.node.A")!.props.opacity, 1);
  assert.equal(at(s, 60, "title")!.props.opacity, 0.45);
});

test("dimming stops where the style says the rest stays readable, and a scene can say otherwise", async () => {
  const deep = await ok(`@0
big: a=1 b=2
@2 keep
dim a amount=0.1
`);
  assert.equal(at(deep, 60, "a")!.props.opacity, 0.45);
  const style = { ...ctx, theme: { ...ctx.theme, style: { read: { text: 0.03, dim: 0.6 } } as never } };
  const r = await build(`@0
big: a=1 b=2
@2 keep
focus b
`, { ctx: style });
  assert.equal(at(r.scene!, 60, "a")!.props.opacity, 0.6);
  const own = await ok(`read dim=0.2
@0
big: a=1 b=2
@2 keep
dim a amount=0.1
`);
  assert.equal(at(own, 60, "a")!.props.opacity, 0.2);
});

test("no text comes out below the readable size: laid-out text is reported, a kit's text and tags are raised", async () => {
  const sizes = (s: Scene) => {
    const out: number[] = [];
    const walk = (list: Resolved[], k: number) => list.forEach((r) => {
      const kk = k * Number(r.props.scaleX ?? 1);
      if (r.kind === "text") out.push(Number(r.props.size) * kk);
      walk(r.children, kk);
    });
    walk(evaluate(s, 80), 1);
    return out;
  };
  const s = await ok(`@0
graph g: A-B:4 B-C:2 C-D:7 D-A:1 A-C:3
tag g.node.A "start"
`);
  assert.ok(Math.min(...sizes(s)) >= 0.03 * 1080 - 0.5, String(Math.min(...sizes(s))));
  const big = await ok(`read text=0.05
@0
graph g: A-B:4 B-C:2
tag g.node.A "start"
`);
  assert.ok(Math.min(...sizes(big)) >= 0.05 * 1080 - 0.5, String(Math.min(...sizes(big))));
  assert.match(await bad(`read text=0.08
@0
text t "${"many words here ".repeat(30)}" size=small
`), /smallest readable is 86/);
});

const allText = (list: Resolved[]): string[] => list.flatMap((r) => [...(r.kind === "text" ? [String(r.props.text)] : []), ...allText(r.children)]);

test("an atom like +=+ just says +", async () => {
  const s = await ok(`@0\nbig: a=1 +=+ b=2\n`);
  assert.deepEqual(allText(evaluate(s, 30)), ["1", "+", "2"]);
});

test("atoms with no id on different lines stay separate things", async () => {
  const s = await ok(`@0\nbig: x + y = 5\nbig: 2x - y = 1\n@2 keep\nnormal: x = 2\n`);
  assert.deepEqual(allText(evaluate(s, 100)).filter((t) => t === "="), ["=", "=", "="]);
  const t = await ok(`@0\nbig: x + y\n@2\nbig: x + y + z\n`);
  assert.equal(t.nodes.filter((n) => n.props.text === "x").length, 1); // and still travel between plain states
});

test("a label can be read on any fill, also after the fill changes", async () => {
  const s = await ok(`@0\nbox a "dark" fill=ink\nbox b "light"\nbox c "mine" fill=ink color=highlight\n@2 keep\nset b fill=ink\n`);
  assert.equal(at(s, 20, "a.label")!.props.color, "#ffffff");
  assert.equal(at(s, 20, "b.label")!.props.color, "#111111");
  assert.equal(at(s, 100, "b.label")!.props.color, "#ffffff");
  assert.equal(at(s, 100, "c.label")!.props.color, "#ffff00");
});

test("a flow leaves no mark on its line before it starts", async () => {
  const s = await ok(`@0\ngraph g: A-B\n@8 keep\ndo flow g.edge.AB\n`);
  assert.equal(at(s, 60, "g.edge.AB")!.props.pulse, -1);
  assert.ok((at(s, 125, "g.edge.AB")!.props.pulse as number) > 0);
});

test("a line waiting to be drawn is not on screen yet", async () => {
  const s = await ok(`@0\nrow r\n  box a "x"\n  box b "y"\n@4 keep\narrow a -> b\n`);
  assert.equal(at(s, 30, "arrow.a.b")!.props.opacity, 0);
  assert.equal(at(s, 100, "arrow.a.b")!.props.opacity, 1);
  assert.equal(at(s, 100, "arrow.a.b")!.props.drawn, 1);
});

test("an arrow finds a program's part where it is at that moment", async () => {
  const s = await ok(`program mover\ngroup("m", { x: 100, y: 100 });\npath("m.dot", { parent: "m", points: circle(0, 0, 20), fill: "ink" });\nanim("m", "x", T0, T1, (t) => 100 + t * 600, 5);\nend\n@0\nrun mover p1 w=800 h=400 until=@10\ntext t "here"\n@10 keep\narrow t -> p1.m\n`);
  const end = (at(s, 200, "arrow.t.p1.m")!.props.points as number[]).slice(-2);
  const p1 = at(s, 200, "p1")!.props;
  assert.ok(Math.abs(end[0]! - ((p1.x as number) + 700)) < 40, `${end} vs ${p1.x}`);
});

test("marks, tags and arrows leave with what they touch", async () => {
  const s = await ok(`@0\nrow r\n  box a "x"\n  box b "y"\narrow a -> b\nmark ring a\ntag b "note"\n@2 keep\ndrop b\n@6 keep\ntext t "later"\n`);
  assert.equal(at(s, 200, "arrow.a.b")!.props.opacity, 0);
  assert.equal(at(s, 200, "tag.b")!.props.opacity, 0);
  assert.equal(at(s, 200, "mark.ring.a")!.props.opacity, 1);
});

test("a line bends around what lies between its ends, unless told how", async () => {
  const s = await ok(`@0\nbox a "one"\ntext m "mid"\nbox b "two"\narrow a -> b\n@2 keep\narrow a -> b bend=0\n`);
  const bent = at(s, 20, "arrow.a.b")!.props.points as number[];
  const straight = at(s, 100, "arrow.a.b")!.props.points as number[];
  assert.notEqual(bent[16], bent[0]);
  assert.equal(straight[16], straight[0]);
});

test("a graph is laid out by code and its parts can be addressed", async () => {
  const s = await ok(`@0\ngraph g: A-B:4 A-C:2 B-C:1 C-D:8\n@2 keep\nlight g.node.A\ndo flow g.edge.AB\n`);
  assert.equal(at(s, 40, "g.node.A")!.props.stroke, "#ff0000");
  assert.equal(at(s, 40, "g.node.B")!.props.stroke, "#111111");
  const [a, b] = [at(s, 40, "g.node.A")!.props, at(s, 40, "g.node.B")!.props];
  assert.ok(Math.hypot((a.x as number) - (b.x as number), (a.y as number) - (b.y as number)) > 150);
});

test("code lines can each be addressed", async () => {
  const s = await ok(`@0\ncode c\n  | def f(x):\n  |     return x\n@2 keep\nlight c.2\n`);
  assert.equal(at(s, 40, "c.2")!.props.color, "#ff0000");
  assert.equal(at(s, 40, "c.1")!.props.color, "#111111");
  assert.ok((at(s, 40, "c.2")!.props.x as number) > (at(s, 40, "c.1")!.props.x as number));
});

test("kit kinds are written by name, and fit the space given", async () => {
  const kit = { name: "t", kinds: { blob: (n: any) => [{ id: n.id, kind: "group" }, { id: `${n.id}.a`, kind: "path", parent: n.id, props: { points: [0, 0, 5000, 3000], stroke: "ink" } }] } };
  const s = await ok(`@0\nblob b1 size=3\n@2 keep\nset b1.a stroke=accent\n`, { ctx: { ...ctx, kits: [kit] } });
  assert.ok((at(s, 30, "b1")!.props.scaleX as number) < 0.3);
  assert.equal(at(s, 100, "b1.a")!.props.stroke, "#ff0000");
});

test("exact errors: bad ids, words, colors, behaviors and duplicates", async () => {
  assert.match(await bad(`@999\nbig: a=1\n`), /There is no spoken word @999: this beat's words are @0 to @59, as write_beat's answer numbers them/);
  // A later state past the narration is said at its own line, not thrown as a failure of the service.
  assert.match(await bad(`@0\nbig: a=1\n@80\nnormal: b=2\n`), /line 3[\s\S]*no spoken word @80: this beat's words are @0 to @59/);
  assert.match(await bad(`@0\nbig: a=1\nlight ab\n`), /"ab" is not on the board/);
  assert.match(await bad(`@0\nbox a "x" fill=purple\n`), /"purple" is not a color here/);
  assert.match(await bad(`@0\nbig: a=1\ndo levitate a\n`), /no behavior called levitate/);
  assert.match(await bad(`@0\nbig: a=1\nnormal: a=2\n`), /on the board twice/);
  assert.match(await bad(`@0\nimage p asset=x\n`), /assets/);
  assert.match(await bad(`@0\nset a src=http://x\nbig: a=1\n`), /set cannot change "src"/);
});

test("too much on screen is reported instead of drawn too small", async () => {
  const rows = Array.from({ length: 40 }, (_, i) => `normal: a${i}=${"long words here ".repeat(4).replace(/ /g, "_")}`).join("\n");
  assert.match(await bad(`@0\n${rows}\n`), /does not fit|too small/);
});

const orbit = `program orbit n=3 r=200
for (let i = 0; i < args.n; i++) {
  const id = path("p" + i, { points: circle(0, 0, 18), fill: "accent" });
  anim(id, "x", T0, T1, (t) => W / 2 + Math.cos(t * TAU + i) * args.r, 10);
  anim(id, "y", T0, T1, (t) => H / 2 + Math.sin(t * TAU + i) * args.r, 10);
}
emit("spin", T0);
end
`;

test("a program draws in a box, moves on spoken time, and its parts are addressable", async () => {
  const s = await ok(`${orbit}@2\ntext t "above"\nrun orbit o1 n=2 w=800 h=600 until=@40\n@2 keep\nlight o1.p0\n`);
  const a = at(s, 60, "o1.p0")!.props;
  const b = at(s, 100, "o1.p0")!.props;
  assert.notEqual(a.x, b.x);
  assert.equal(b.fill, "#ff0000");
  assert.ok(find(evaluate(s, 60), "o1")!.children.length === 2);
  assert.equal(at(s, 3, "o1")!.props.opacity, 0); // not visible before it starts
  assert.equal(s.events[0]!.name, "spin");
});

test("a program can animate things already on the board", async () => {
  const s = await ok(`program lift\nfor (const id of Object.keys(on)) anim(id, "y", T0, T1, (t) => on[id].y - t * 100, 5);\nend\n@0\nbig: a=1\n@2 keep\nrun lift l1 on=a until=@6\n`);
  const start = at(s, 31, "a")!.props.y as number;
  const end = at(s, 95, "a")!.props.y as number;
  assert.ok(Math.abs(start - end - 100) < 8, `${start} ${end}`);
});

test("a state can act on what it brings in", async () => {
  const s = await ok(`${orbit}@0\nrow r\n  box a "x"\n  box b "y"\nrun orbit o1 h=300\narrow a -> b id=ar\ndo flow ar\nlight o1.p0\n`);
  assert.ok(at(s, 40, "ar"));
});

test("a failed program is one problem, not a list of its missing parts", async () => {
  const text = await bad(`program broke\nnope();\nend\n@0\nrun broke b1\nlight b1.sun\ntag b1.sun "hi"\n`);
  assert.equal(text.split("\n").length, 1, text);
});

test("program failures come back with the document's line", async () => {
  const text = await bad(`program broke\nconst a = 1;\nnope();\nend\n@0\nrun broke b1\n`);
  assert.match(text, /line 3: The program broke failed: nope is not defined/);
  assert.match(await bad(`program syntax\nconst = 1;\nend\n@0\nrun syntax b1\n`), /line 2: The program syntax failed/);
  assert.match(await bad(`program looped\nfor (;;) {}\nend\n@0\nrun looped b1\n`), /limit/);
  assert.match(await bad(`@0\nrun missing b1\n`), /no program called missing/);
  assert.match(await bad(`${orbit}@0\nrun orbit o1 wings=2\n`), /has no setting "wings"\. It takes: n, r/);
});

test("nothing a program returns can reach outside the video", async () => {
  const hijack = (node: string) => `program h\n}); globalThis.__run = () => JSON.stringify({ nodes: [${node}], tracks: [], events: [] }); (function () {\nend\n@0\nrun h h1\n`;
  assert.match(await bad(hijack(`{ id: "x", kind: "image", props: { src: "http://evil.example/a.png" } }`)), /may only make group, path and text/);
  assert.match(await bad(hijack(`{ id: "x", kind: "path", props: { points: [0, 0, 1, 1], fill: "url(http://evil.example/a.svg#b)" } }`)), /color names/);
  assert.match(await bad(hijack(`{ id: "x", kind: "text", props: { text: "a", font: "evil" } }`)), /not allowed/);
  assert.match(await bad(hijack(`{ id: "__proto__", kind: "text", props: { text: "a" } }`)), /bad id/);
  assert.match(await bad(hijack(`{ id: "x", kind: "text", props: { text: "a", __proto__x: 1 } }`)), /not allowed/);
});

test("a property a part does not read, and a shape helper given an id, are refused with the form that works", async () => {
  const run = (body: string) => `program p\n${body}\nend\n@0\nrun p p1 w=600 h=600\n`;
  // Before, each of these was dropped without a word and the part showed nothing of it, or did not show at all.
  assert.match(await bad(run(`text("t", { text: "hi", size: 40, fill: "accent" });`)), /a text has no property "fill".*color: "accent"/);
  assert.match(await bad(run(`path("d", { points: circle(0, 0, 20), fill: "accent", scale: 0.001 });`)), /a path has no property "scale".*scaleX and scaleY/);
  assert.match(await bad(run(`path("d", { points: circle(0, 0, 20), color: "accent" });`)), /a path has no property "color".*fill: "accent"/);
  assert.match(await bad(run(`const id = path("d", { points: circle(0, 0, 20), fill: "accent" }); key(id, "scale", T0, 1);`)), /key\(\) on d: a path has no property "scale"/);
  assert.match(await bad(run(`path("d", { points: [0, 0, 10, 10], stroke: "ink", wobble: 2 });`)), /a path has no property "wobble".*takes x, y, .*points, smooth, closed, fill, stroke/);
  assert.match(await bad(run(`circle("c", { x: 10, y: 10, r: 20, fill: "accent" });`)), /circle\(\) gives a list of points and draws nothing by itself.*path\("id", \{ points: circle\(cx, cy, r\), closed: true, fill: "accent" \}\)/);
  assert.match(await bad(run(`path("a", { points: arc("a", { r: 20 }), stroke: "ink" });`)), /arc\(\) gives a list of points.*arc\(cx, cy, r, from, to\), stroke: "ink"/);
  // Everything a part really reads still passes, including the shared looks.
  await ok(run(`const g = group("g", { x: 300, y: 300, rotate: 10, opacity: 0.9, glow: 4 });\npath("d", { parent: g, points: circle(0, 0, 40), closed: true, fill: "accent", stroke: "ink", strokeWidth: 4, fillOpacity: 0.8, trimEnd: 1, shadowY: 3 });\ntext("t", { parent: g, text: "hi", size: 40, color: "ink", weight: 700, anchor: "middle", tracking: 1 });\nkey("d", "scaleX", T0, 0.5); key("d", "scaleY", T0, 0.5); key("t", "opacity", T0, 1);`));
});

test("the same document always gives the same scene", async () => {
  const src = `${orbit}@0\nrun orbit o1\n`;
  assert.equal(JSON.stringify(await ok(src)), JSON.stringify(await ok(src)));
});

test("the library takes a tested program and refuses a bad one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lib-"));
  try {
    const good = { name: "ripple-rings", doc: "Rings spreading from the center of the box.", params: { n: "4" }, source: `for (let i = 0; i < args.n; i++) { const id = path("r" + i, { x: W / 2, y: H / 2, points: circle(0, 0, 40), stroke: "accent" }); anim(id, "scaleX", T0, T1, (t) => 1 + t * 2, 10); }` };
    assert.deepEqual(await testProgram(good), []);
    assert.ok((await saveProgram(good, dir)).endsWith("ripple-rings.json"));
    assert.equal(loadLibrary(dir)[0]!.name, "ripple-rings");
    await assert.rejects(saveProgram({ name: "shaky", doc: "Gives a different result sometimes.", params: {}, source: `text("x", { text: String(args.missing.y) });` }, dir), /was not saved/);
    await assert.rejects(saveProgram({ name: "wide", doc: "Ignores the box it was given.", params: {}, source: `path("x", { points: [0, 0, 5000, 5000], stroke: "ink" });` }, dir), /outside its box/);
    assert.equal(loadLibrary(dir).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every word in the language builds together", async () => {
  await ok(`bg paper
read text=0.025 dim=0.3
program bars n=3 doc="Some bars."
  for (let i = 0; i < args.n; i++) path("b" + i, { points: rect(i * 50, 0, 40, H), fill: "accent" });
end
@0 enter=pop move=20 ease=spring
huge: a=1
big b1: { p=1 / q=2 } [ m=1 ; n=2 ] | u=3 ; v=4 |
normal: x=x y=y
small: "two words"
note: z
text t1 "words here" size=small color=accent align=left font=mono weight=700 opacity=0.8
row r1 gap=20 align=top
  stack s1 gap=10 align=left
    box c1 "a" w=200 h=100 fill=highlight stroke=accent
    pill c2 "b"
  grid g1 cols=2 gap=8
    circle c3 "c"
    diamond c4 "d"
    tri c5
    dot c6 w=40
ring r2 arrows=1
  dot d1
  dot d2
  dot d3
chain ch1 dir=right gap=40
  box e1 "x"
  box e2 "y"
free f1 w=600 h=200
  dot g1a at=20,50
  text g1b "here" at=70,50 size=small
space h=30
code c9
  | a = 1
  |   b = 2
arrow c1 -> c2 "go" bend=0.2 color=accent both=1
link c3 -- c4
mark ring c1 color=accent strokeWidth=4
mark box c2 id=m2
mark underline c3 "under"
mark cross c4
mark brace e1,e2 "both"
tag c5 "tag" side=bottom color=accent
light a p color=accent
dim x
set c1 rotate=5 opacity=0.9
do pulse c1 size=1.1 frames=10
do shake c2 size=4
emit hello kind=one
@6 keep
drop a
run bars b9 n=2 w=300 h=100 until=@9 seed=4
focus c1 amount=0.3
`);
});

test("images use only named assets, and their real source is filled in by the engine", async () => {
  const s = await ok(`@0\nimage p asset=photo w=300 h=200\n`, { assets: { photo: "/assets/a.png" } });
  assert.equal(at(s, 30, "p")!.props.src, "/assets/a.png");
  assert.match(await bad(`@0\nimage p asset=http://evil.example/a.png\n`, { assets: { photo: "/assets/a.png" } }), /assets list/);
});

test("the guide has every blank filled, teaches what exists, and its own example builds", async () => {
  const kit = { name: "t", kinds: { blob: () => [] }, behaviors: { spin: () => [] }, docs: { blob: "a soft shape", spin: "turns a thing" } };
  const guide = languagePrompt({ ctx: { ...ctx, kits: [kit] }, library: [{ name: "dots", doc: "A row of dots.", params: { n: "2" }, source: "" }] });
  assert.doesNotMatch(guide, /\{\{/);
  for (const word of ["a soft shape", "turns a thing", "`dots` (n)", "ink, accent, paper, highlight"]) assert.ok(guide.includes(word), word);
  const example = guide.slice(guide.indexOf("# Example of the form")).split("\n").filter((l) => l.startsWith("    ")).map((l) => l.slice(4)).join("\n");
  assert.ok(example.includes("@33 keep"));
  await ok(example);
});

test("harvest tests what a scene invented", async () => {
  const src = `program good n=2 doc="Dots along the middle of the box."\nfor (let i = 0; i < args.n; i++) path("d" + i, { points: circle((i + 1) * W / 3, H / 2, 10), fill: "ink" });\nend\nprogram broke doc="This one always fails when run."\nnope();\nend\n@0\ndot a\n`;
  const out = await harvest(src, (s) => parse(s).doc.programs);
  assert.deepEqual(out.map((o) => [o.entry.name, o.problems.length > 0]), [["good", false], ["broke", true]]);
});

test("a program can show a number it worked out, changing over time", async () => {
  const s = await ok(`program counter\ntext("n", { x: W / 2, y: H / 2, text: "0", size: 60 });\nfor (let i = 1; i <= 3; i++) key("n", "text", T0 + i * 10, String(i * i), "step");\nend\n@0\nrun counter c1 w=300 h=200\n`);
  assert.equal(at(s, 45, "c1.n")!.props.text, "9");
});

test("a saved program runs by name", async () => {
  const library = [{ name: "dots", doc: "A row of dots.", params: { n: "2" }, source: `for (let i = 0; i < args.n; i++) path("d" + i, { points: circle(i * 50, 20, 10), fill: "ink" });` }];
  const s = await ok(`@0\nrun dots d1 n=3 w=400 h=100\n`, { library });
  assert.ok(at(s, 40, "d1.d2"));
});

test("a piece's data.json reaches its program as pieceData, and a program of the scene's own sees null", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-piece-data-"));
  try {
    mkdirSync(join(dir, "labels"));
    writeFileSync(join(dir, "labels", "piece.json"), JSON.stringify({ about: "Words it carries with it, one per line.", params: {} }));
    writeFileSync(join(dir, "labels", "piece.js"), `pieceData.words.forEach((w, i) => text("w" + i, { x: W / 2, y: 40 + i * 50, text: w, size: 40 }));\n`);
    writeFileSync(join(dir, "labels", "data.json"), JSON.stringify({ words: ["north", "south"] }));
    const piece = readPiece(join(dir, "labels"));
    assert.deepEqual(piece.data, { words: ["north", "south"] });
    const s = await ok(`program mine\ntext("t", { x: W / 2, y: H / 2, text: String(pieceData), size: 40 });\nend\n@0\nrun labels l1 w=400 h=200\nrun mine m1 w=400 h=200\n`, { library: [piece] });
    assert.equal(at(s, 40, "l1.w1")!.props.text, "south");
    assert.equal(at(s, 40, "m1.t")!.props.text, "null");
    writeFileSync(join(dir, "labels", "data.json"), "{ not json");
    assert.throws(() => readPiece(join(dir, "labels")), /data\.json is not valid JSON/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a program's measures come back with what it claims to prove, as plain lines", async () => {
  const src = `program decay doc="A number falling by rule." proves="the value falls every second and never below zero"
  let v = 100;
  for (let f = T0; f <= T1; f += fps) { v = v * 0.5; measure("value", f, v); }
  text("t", { x: W / 2, y: H / 2, text: String(Math.round(v)), size: 60, color: "ink" });
end
@0
  run decay d w=600 h=600 until=@20`;
  const r = await build(src, { ctx });
  assert.deepEqual(r.problems, [], formatProblems(r.problems));
  assert.equal(r.measures?.length, 1);
  assert.equal(r.measures![0]!.proves, "the value falls every second and never below zero");
  assert.ok(r.measures![0]!.series.length >= 5);
  const lines = measureLines(r, ctx.fps);
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /The program decay \(run as d\) says it proves "the value falls/);
  assert.match(lines[0]!, /value: 50 at 0\.0 s, lowest/);
  const silent = await build(src.replace(/measure\("value", f, v\);/, ""), { ctx });
  assert.match(measureLines(silent, ctx.fps)[0]!, /measured nothing/);
});

test("escape newlines render as real line breaks in uppercase styles while LaTeX attributes stay intact", async () => {
  const src = `@0
  text t1 "alpha\\nbeta" role=title
  box b1 "top\\nbottom"
  box b2 "target"
  arrow b1 -> b2 "go\\nhere"
  tag b2 "one\\ntwo"
  math m1 latex="\\nabla"`;
  const parsed = parse(src, ["math"]);
  assert.deepEqual(parsed.problems, []);
  const mathItem = parsed.doc.states[0]!.items.find((i) => i.id === "m1");
  assert.equal(mathItem?.attrs.latex, "\\nabla");

  const blueprintCtx: CompileContext = { ...ctx, theme: themeFrom("blueprint"), kits: [mathKit] };
  const r = await build(src, { ctx: blueprintCtx });
  assert.deepEqual(r.problems, [], formatProblems(r.problems));

  const rendered = evaluate(r.scene!, 40);
  const texts: string[] = [];
  const walk = (nodes: Resolved[]) => {
    for (const node of nodes) {
      if (node.kind === "text" && typeof node.props.text === "string") texts.push(node.props.text);
      walk(node.children);
    }
  };
  walk(rendered);

  assert.ok(!texts.some((t) => /\\[nN]/.test(t)), `unexpected literal backslash-n in texts: ${JSON.stringify(texts)}`);
  assert.ok(texts.includes("ALPHA"));
  assert.ok(texts.includes("BETA"));
  assert.ok(texts.includes("TOP"));
  assert.ok(texts.includes("BOTTOM"));
  assert.ok(texts.includes("GO"));
  assert.ok(texts.includes("HERE"));
  assert.ok(texts.includes("ONE"));
  assert.ok(texts.includes("TWO"));
});

test("backdrop commands build scene metadata, can silence a world, and reject invalid settings", async () => {
  const source = '@0\nbox a "A"';
  assert.deepEqual((await ok(`backdrop depth intensity=0.6 seed=42\n${source}`)).backdrop, { preset: "depth", intensity: 0.6, seed: 42 });
  assert.equal((await ok(`backdrop none\n${source}`)).backdrop?.intensity, 0);
  assert.equal((await ok(source)).backdrop, undefined);
  for (const command of ["backdrop", "backdrop fog", "backdrop depth extra", "backdrop depth intensity=-1", "backdrop depth intensity=NaN", "backdrop depth intensity=2", "backdrop depth seed=1.5", "backdrop depth seed=10000", "backdrop depth seed=-1", "backdrop depth speed=2"]) {
    assert.ok(parse(`${command}\n${source}`).problems.length, command);
  }
});

test("flat prompt avoids recipe leanings and middle-stack prescriptions, and program anim deforms points arrays", async () => {
  const flatTheme = themeFrom("flat");
  const guide = languagePrompt({ ctx: { ...ctx, theme: flatTheme, kits: [{ name: "toolbox" }] } });
  assert.doesNotMatch(guide, /This style leans toward these moves/);
  assert.doesNotMatch(guide, /sits at the middle, with a title above/);
  assert.match(guide, /numbers, colors or `points` arrays/);

  const s = await ok(`program bend
path("beam", { points: [0, 100, 100, 100, 200, 100], stroke: "ink", strokeWidth: 8 });
anim("beam", "points", T0, T1, (t) => [0, 100, 100, 100 + t * 80, 200, 100], 5);
end
@0
run bend b1 w=400 h=300 until=@10
`);
  const startPts = at(s, 0, "b1.beam")!.props.points as number[];
  const endPts = at(s, 150, "b1.beam")!.props.points as number[];
  assert.ok(endPts[3]! > startPts[3]! + 60, `${startPts[3]} -> ${endPts[3]}`);
});
