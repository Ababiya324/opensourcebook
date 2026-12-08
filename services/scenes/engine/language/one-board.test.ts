import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Resolved, Scene } from "../core/types.ts";
import { boardKit } from "../kits/board.ts";
import { KITS } from "../kits/index.ts";
import { apply, IDENTITY, local, mul, type Mat } from "../motion/matrix.ts";
import { themeFrom } from "../render/theme.ts";
import { inventory } from "../../pipeline/lib/look.ts";
import { build, type BuildResult } from "./build.ts";
import { handoff as handoffAt, type ContinuousScene, type Handoff } from "./continuity.ts";
import * as oneBoard from "./one-board.ts";

// The whiteboard style's world is one board: one continuous canvas, joined without a break.
const FEATURES = { styleWorlds: true, continuity: true, pointing: true, autoCamera: true, transforms: true, craftRules: true };
const ctxOf = (frames = 240, words = 16): CompileContext => ({
  fps: 30,
  width: 1280,
  height: 720,
  frames,
  theme: themeFrom("whiteboard"),
  kits: [...KITS, boardKit],
  features: FEATURES,
  words: Array.from({ length: words }, (_, i) => ({ start: i * 0.3 })),
});

async function video(sources: string[], ctx = ctxOf()): Promise<BuildResult[]> {
  let previous: Handoff | undefined;
  const out: BuildResult[] = [];
  for (const [i, source] of sources.entries()) {
    const r = await build(source, { ctx, ...(previous ? { previous } : {}), final: i === sources.length - 1 });
    assert.deepEqual(r.problems, [], `scene ${i + 1}: ${r.problems.map((p) => `${p.line}: ${p.message}`).join("; ")}`);
    out.push(r);
    previous = r.handoff;
  }
  return out;
}

const find = (roots: Resolved[], id: string): Resolved | undefined => {
  for (const r of roots) {
    if (r.id === id) return r;
    const hit = find(r.children, id);
    if (hit) return hit;
  }
};
// Where a thing is on the board at a frame: its matrix below the camera.
const onBoardAt = (scene: Scene, frame: number, id: string): Mat | undefined => {
  const walk = (nodes: Resolved[], m: Mat): Mat | undefined => {
    for (const n of nodes) {
      const p = n.props;
      const here = n.id === "camera" ? IDENTITY : mul(m, local({ x: Number(p.x ?? 0), y: Number(p.y ?? 0), rotate: Number(p.rotate ?? 0), skew: Number(p.skew ?? 0), scaleX: Number(p.scaleX ?? 1), scaleY: Number(p.scaleY ?? 1) }));
      if (n.id === id) return here;
      const hit = walk(n.children, here);
      if (hit) return hit;
    }
  };
  return walk(evaluate(scene, frame), IDENTITY);
};
const camera = (scene: Scene, f: number) => find(evaluate(scene, f), "camera")!.props;
const ids = (r: BuildResult) => new Set(r.handoff!.board!.things.map((t) => t.id));
const meta = (r: BuildResult) => (r.scene as ContinuousScene).board!;

// The way the real whiteboard run wrote its scenes: a board only in the first, every later scene joined with carry and
// laid out by arrangements, with ids reused from scene to scene.
const AS_RUN = [
  `@0 enter=draw
board b1 w=1 h=1 follow=no
  box s0 "0 · Bo" size=big at=30,15
  box s1 "1 · Ana" size=big at=30,35
  box s2 "2 · Cy" size=big at=30,55
@6 keep
mark pointer s1 side=left id=p
light s1
@10 keep
text dbl "2× list, 2× wait" role=key into=b1 at=50,82`,
  `@0 carry move=24
chain flow dir=down gap=30
  text k "Mia" role=key size=huge
@9 keep enter=draw
box h "hash function" role=key into=flow
@15 keep
row bk into=flow gap=14
  box b0 "0" size=big
  box b1 "1" size=big
  box b2 "2" size=big`,
  `@0 carry move=30
stack tbl gap=18 align=left
  text kl "Leo" role=key size=big
  row r2
    box b2 "2" size=big
@5 keep enter=pop
box c1 "Mia" role=key size=big into=r2
arrow b2 -> c1`,
  `@0 carry move=30
row chn gap=40
  box c1 "Mia" role=key size=big
  box c2 "Leo" role=key size=big
@8 keep
text ans "same time, any size" role=answer size=big`,
];

test("a board written only in the first scene, with carry after, is still one board to the end", async () => {
  const run = await video(AS_RUN, ctxOf(300, 32));
  for (const [i, r] of run.entries()) if (i) assert.equal(r.transition?.mode, "continuous", `scene ${i + 1} goes on from the last without a break`);
  // Nothing is wiped: every scene's things are on the board after it, through the last scene.
  for (const id of ["s0", "s1", "s2", "dbl", "k", "h", "kl", "ans"]) assert.ok(ids(run[3]!).has(id), `${id} is on the board at the end`);
  for (const id of ["s0", "s1", "dbl"]) assert.ok(meta(run[1]!).kept.includes(id) && meta(run[3]!).kept.includes(id), `${id} from the first scene is kept by the later ones`);
  // The first scene's things stay exactly where it put them.
  const first = onBoardAt(run[0]!.scene!, 299, "s0")!;
  for (const r of run.slice(1)) assert.deepEqual(onBoardAt(r.scene!, 0, "s0")!.map((v) => Math.round(v)), first.map((v) => Math.round(v)));
  // A thing written again under its id is the same thing, from where it was: the second scene's 2 travels to the third's.
  const two = onBoardAt(run[1]!.scene!, 299, "b2")!;
  assert.deepEqual(onBoardAt(run[2]!.scene!, 0, "b2")!.map((v) => Math.round(v)), two.map((v) => Math.round(v)));
  // New writing lands where the scene put it, on top of the first scene's drawing, and the writer hears it plainly.
  assert.ok(run.slice(1).some((r) => r.notes?.some((n) => /written on top of (s0|s1|s2|dbl), which an earlier scene drew there/.test(n))), "an overlap with earlier drawings is reported");
});

// A writer that leads the board: draws on empty board, looks back at the first scene's drawing, morphs it into a new one
// and grows one out of another.
const LED = [
  `@0 enter=draw
board b1 w=1 h=1
  circle cloud "cloud" role=key at=30,40
  text c1 "water rises" role=note at=30,78
@6 keep
box rain "rain" into=b1 at=72,40
arrow cloud -> rain`,
  `@0 enter=draw
board b1 w=1 h=1
  box river "river" role=key at=150,40
  text r1 "rain gathers" role=note at=150,78
camera b1 at=1,0,2,1 frames=30
@6 keep
arrow rain -> river`,
  `@0 enter=draw
board b1 w=1 h=1
  circle sea "sea" role=key at=150,150
camera b1 at=1,1,2,2 frames=30
@5 keep
camera cloud zoom=0.6 frames=30
@10 keep
do morph cloud.shape to=sea.shape frames=40
drop cloud.label
camera b1 at=0,0,2,2 frames=30`,
  `@0
board b1 w=1 h=1
  text v "vapor" role=answer at=50,150 enter=none
camera b1 at=0,1,1,2 frames=30
do growFrom v from=sea frames=30`,
];

test("earlier drawings stay on the board, and the camera frames a first-scene drawing during the third scene", async () => {
  const run = await video(LED);
  const [s1, , s3] = run.map((r) => r.scene!);
  assert.ok(meta(run[2]!).kept.includes("cloud"), "the first scene's cloud is on the board in the third");
  assert.deepEqual(onBoardAt(s3!, 0, "cloud"), onBoardAt(s1!, 239, "cloud"), "at the very place the first scene drew it");
  // The second scene went to empty board on the right, by its own camera line.
  assert.ok(Number(camera(run[1]!.scene!, 60).panX) > 1280, `the camera went right: ${camera(run[1]!.scene!, 60).panX}`);
  // `camera cloud` in the third scene: the first scene's cloud is in view, closer than the whole frame.
  const view = camera(s3!, 100);
  assert.ok(Number(view.zoom) > 1, `closer than the whole frame (${view.zoom})`);
  const seen = inventory(s3!, 100).find((t) => t.text === "cloud")!;
  assert.ok(seen.box.x0 >= 0 && seen.box.x1 <= 1280 && seen.box.y0 >= 0 && seen.box.y1 <= 720, `the cloud is in view: ${JSON.stringify(seen.box)}`);
  assert.ok(Math.abs((seen.box.x0 + seen.box.x1) / 2 - 640) < 320, `near the middle of the view: ${JSON.stringify(seen.box)}`);
  // Each scene's camera starts where the last one left it.
  for (let i = 1; i < run.length; i++) assert.deepEqual([camera(run[i]!.scene!, 0).panX, camera(run[i]!.scene!, 0).panY], [camera(run[i - 1]!.scene!, 239).panX, camera(run[i - 1]!.scene!, 239).panY]);
});

test("a first-scene drawing morphs into a third-scene drawing, and other moves reach earlier drawings too", async () => {
  const run = await video(LED);
  const s3 = run[2]!.scene!;
  // The cloud's outline ends as the sea's, where the sea is on the board.
  const outline = (id: string, f: number) => {
    const m = onBoardAt(s3, f, id)!;
    const pts = find(evaluate(s3, f), id)!.props.points as number[];
    const at = Array.from({ length: pts.length / 2 }, (_, i) => apply(m, [pts[i * 2]!, pts[i * 2 + 1]!]));
    const xs = at.map((p) => p[0]);
    const ys = at.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => Math.round(v));
  };
  const sea = outline("sea.shape", 239);
  const before = outline("cloud.shape", 0);
  const after = outline("cloud.shape", 239);
  assert.notDeepEqual(before, sea);
  after.forEach((v, i) => assert.ok(Math.abs(v - sea[i]!) <= 3, `cloud outline ${after} ends on the sea's ${sea}`));
  // `drop` takes a part of a first-scene drawing off the board, and it does not come back.
  assert.equal(find(evaluate(s3, 239), "cloud.label")?.props.opacity, 0);
  assert.ok(!ids(run[2]!).has("cloud.label") && !meta(run[3]!).kept.includes("cloud.label"));
  // `growFrom` grows the last scene's new word out of the third scene's sea.
  const s4 = run[3]!.scene!;
  const v = (f: number) => find(evaluate(s4, f), "v")!.props;
  const seaAt = onBoardAt(s4, 0, "sea")!;
  assert.ok(Number(v(0).scaleX) < 0.5 && Math.abs(Number(v(0).x) - seaAt[4]) < 5, `vapor starts small at the sea (${v(0).scaleX} at ${v(0).x})`);
  assert.ok(Math.abs(Number(v(120).scaleX) - 1) < 0.05, `and grows to its size (${v(120).scaleX})`);
});

test("the engine places nothing: a scene's drawing is where the scene put it, whatever came before", async () => {
  const run = await video(LED);
  const alone = await build(LED[1]!.replace("\n@6 keep\narrow rain -> river", ""), { ctx: ctxOf() });
  assert.deepEqual(alone.problems, []);
  for (const id of ["river", "r1", "river.label"]) {
    assert.deepEqual(onBoardAt(run[1]!.scene!, 239, id)!.map((n) => Math.round(n)), onBoardAt(alone.scene!, 239, id)!.map((n) => Math.round(n)), `${id} is where its scene wrote it`);
  }
  // No regions, links or layout path of the engine's own.
  assert.ok(run.every((r) => !r.scene!.nodes.some((n) => n.id.startsWith("__"))), "no engine-made things on the board");
  for (const name of ["boardCell", "boardRegionOrigin", "composeCanvasBoard"]) assert.ok(!(name in oneBoard), `${name} is gone`);
});

test("the end of the video pulls back to fit everything on the board", async () => {
  const run = await video(LED);
  const last = run[3]!.scene!;
  assert.ok(meta(run[3]!).overviewFrom !== undefined && meta(run[3]!).overviewFrom! < 239);
  assert.ok(Number(camera(last, 239).zoom) < 1, `the last view is wider than one screen (${camera(last, 239).zoom})`);
  const shown = inventory(last, 239).filter((t) => t.opacity > 0.5);
  for (const word of ["water rises", "rain", "river", "rain gathers", "sea", "vapor"]) {
    const t = shown.find((x) => x.text === word);
    assert.ok(t, `"${word}" is in the last view`);
    assert.ok(t.box.x0 >= 0 && t.box.x1 <= 1280 && t.box.y0 >= 0 && t.box.y1 <= 720, `"${word}" is inside the frame: ${JSON.stringify(t.box)}`);
  }
  // Only the last scene pulls back.
  assert.ok(run.slice(0, 3).every((r) => meta(r).overviewFrom === undefined));
});

test("a still drawing from an earlier scene is not drawn while no view reaches it, and stays on the board", async () => {
  const run = await video(LED);
  // In the second scene the camera settles on the right-hand screen: the first scene's cloud is out of every view there.
  const s2 = run[1]!.scene!;
  assert.equal(find(evaluate(s2, 0), "cloud")!.props.opacity, 1, "seen while the camera is still on it");
  assert.equal(find(evaluate(s2, 200), "cloud")!.props.opacity, 0, "not drawn out of view");
  assert.ok(ids(run[1]!).has("cloud"), "but still on the board for the next scene");
  assert.equal(find(evaluate(run[2]!.scene!, 120), "cloud")!.props.opacity, 1, "and drawn again when the camera comes back");
});

test("writing out of view is written where it was put, and the writer hears it", async () => {
  const run = await video([LED[0]!, `@0 enter=draw\nboard b1 w=1 h=1\n  box far "far away" at=250,50\n@4 keep\ncamera far zoom=0.5`]);
  assert.ok(run[1]!.notes?.some((n) => /"far away" \(line 3\) is written out of the camera's view/.test(n)), JSON.stringify(run[1]!.notes));
  const far = onBoardAt(run[1]!.scene!, 239, "far")!;
  assert.ok(far[4] > 2560, `it is two screens over, where it was written (${far[4]})`);
});

test("erase and redraw, lift out, split and merge all reach drawings from an earlier scene", async () => {
  const run = await video([
    `@0 enter=draw
board b1 w=1 h=1
  box a "old idea" at=20,30
  box b "part" at=50,30
  circle c "whole" at=80,30
  box d "left" at=30,75
  box e "right" at=70,75`,
    `@0
board b1 w=1 h=1
  box a2 "new idea" at=20,30 enter=none
  box de "together" at=50,75 enter=none
@1 keep
do eraseAndRedraw a into=a2 frames=30
do liftOut b rise=60
do split c.shape parts=3 spread=60
do merge d e into=de frames=30`,
  ]);
  const s = run[1]!.scene!;
  const at = (f: number, id: string) => find(evaluate(s, f), id)?.props;
  assert.equal(at(200, "a.label")!.opacity, 0, "the old idea is erased");
  assert.equal(at(200, "a2")!.opacity, 1, "and the new one drawn in its place");
  assert.ok(Number(at(200, "b")!.y) < Number(at(0, "b")!.y) - 40, "the part is lifted out");
  assert.equal(at(200, "c.shape.part.0")!.opacity, 1, "the whole is split into parts");
  assert.deepEqual([at(200, "d")!.opacity, at(200, "e")!.opacity, at(200, "de")!.opacity], [0, 0, 1], "two become one");
  // What was erased or merged away is off the board for the next scene; what was written over on purpose is not reported.
  for (const id of ["a", "d", "e"]) assert.ok(!ids(run[1]!).has(id), `${id} has left the board`);
  assert.ok(!run[1]!.notes?.some((n) => /written on top of a,/.test(n)), "writing over a drawing the scene erases is the plan");
});

test("the guide's one-board example builds clean on a board an earlier scene drew", async () => {
  const guide = readFileSync(new URL("../../prompts/engine-language.md", import.meta.url), "utf8");
  const section = guide.slice(guide.indexOf("# One board for the whole video"), guide.indexOf("[[/oneBoard]]"));
  const block = section.slice(section.lastIndexOf("    @0"));
  const src = block.split("\n").filter((l) => l.startsWith("    ")).map((l) => l.slice(4)).join("\n");
  const run = await video([LED[0]!, src], ctxOf(240, 24));
  assert.ok(Number(camera(run[1]!.scene!, 239).zoom) < 1, "it ends on a view of both screens");
  assert.ok(meta(run[1]!).kept.includes("rain"));
});

test("dropping an earlier scene's drawing takes the marks, arrows and tags on it, or on anything in it, along", async () => {
  const run = await video([
    `@0 enter=draw
board b1 w=1 h=1
  box rain "rain" role=key at=30,40
  box sea "sea" role=key at=70,40
  box sun "sun" role=key at=50,75
@6 keep
mark underline rain
mark highlight sun.label id=glow
arrow rain -> sea
tag sea "deep"`,
    `@0
board b1 w=1 h=1
  text n "later" at=50,90
@4 keep
drop rain
drop sun`,
  ]);
  const shown = (id: string) => {
    let o = 1;
    const walk = (nodes: Resolved[], up: number): boolean => nodes.some((n) => (n.id === id ? ((o = up * Number(n.props.opacity ?? 1)), true) : walk(n.children, up * Number(n.props.opacity ?? 1))));
    return walk(evaluate(run[1]!.scene!, 239), 1) ? o : 0;
  };
  for (const id of ["mark.underline.rain", "arrow.rain.sea", "arrow.rain.sea.head", "glow"]) assert.ok(meta(run[1]!).kept.includes(id), `${id} came from the first scene`);
  for (const id of ["rain", "sun", "mark.underline.rain", "arrow.rain.sea", "arrow.rain.sea.head", "glow"]) assert.equal(shown(id), 0, `${id} left the board`);
  for (const id of ["sea", "tag.sea"]) assert.equal(shown(id), 1, `${id} stays`);
  for (const id of ["rain", "mark.underline.rain", "arrow.rain.sea", "glow"]) assert.ok(!ids(run[1]!).has(id), `${id} is not handed on`);
});

// ---------- What an earlier scene wrote, asked for by a later one ----------
const MAP = "dijkstra d edges=S-A:4,S-B:1,B-A:2,B-C:10,A-C:5,C-D:3 from=S to=D";
const tall = (): CompileContext => ({ ...ctxOf(480, 42), width: 1080, height: 1920 });

test("a later scene that names an earlier scene's thing is told once to write its line again under carry", async () => {
  const ctx = tall();
  const first = await build(`@0\n${MAP}\ndo steps d from=1 to=2 at=@2,@6`, { ctx });
  assert.deepEqual(first.problems, []);
  const later = (source: string) => build(source, { ctx, previous: first.handoff! });
  // Six lines name its parts: one answer, and it says what to write.
  const parts = await later(`@0\ndo steps d from=3 to=3 at=@0\n@9 keep\nlight d.dist.S\n@13 keep\ntag d.dist.S "from S" side=bottom\n@22 keep\nlight d.dist.A\n@30 keep\ndim d.dist.A d.dist.B`);
  assert.equal(parts.problems.length, 1, parts.problems.map((p) => p.message).join("\n"));
  assert.match(parts.problems[0]!.message, /d was written by an earlier scene/);
  assert.match(parts.problems[0]!.message, /Write d's line again in this scene \(dijkstra d … with the same settings and done=2/);
  assert.match(parts.problems[0]!.message, /"@0 carry"/);
  // Carry alone brings nothing back: it is said the same way, whether a part is named or the steps are played.
  for (const source of [`@0 carry\ndo steps d from=3 to=3 at=@0\n@10 keep\nlight d.node.S`, `@0 carry\ndo steps d from=3 to=3 at=@0`, `@0 carry\nlight d.node.S`]) {
    const r = await later(source);
    assert.equal(r.problems.length, 1, r.problems.map((p) => p.message).join("\n"));
    assert.match(r.problems[0]!.message, /written by an earlier scene.*Write d's line again in this scene.*"@0 carry"/s);
    assert.doesNotMatch(r.problems[0]!.message, /is not one|not on the board/);
  }
  // Doing what it says builds, and the thing is where the last scene left it.
  const again = await later(`@0 carry\n${MAP} done=2\ndo steps d from=3 to=3 at=@0\n@10 keep\nlight d.dist.S`);
  assert.deepEqual(again.problems, []);
  const was = first.handoff!.elements.find((e) => e.id === "d.node.S")!.matrix;
  const now = handoffAt(again.scene!, 0).elements.find((e) => e.id === "d.node.S")!.matrix;
  assert.ok(Math.abs(was[4] - now[4]) < 2 && Math.abs(was[5] - now[5]) < 2, `d.node.S moved from ${was[4]},${was[5]} to ${now[4]},${now[5]}`);
  // A name no scene wrote is still a plain miss, with the nearest name.
  const typo = await later(`@0 carry\n${MAP} done=2\n@10 keep\nlight d.nod.S`);
  assert.match(typo.problems[0]!.message, /"d.nod.S" is not on the board at this state/);
});

test("a camera that cuts what it frames says why and gives a zoom that passes", async () => {
  const ctx = tall();
  const scene = (first: string, second = "") => `@0\n${MAP}\n@17 keep\ncamera d.node.S ${first} frames=25\n@20 keep\ndo pulse d.node.S size=1.25\n@25 keep\ncamera d.node.D ${second} frames=25\n@31 keep\ncamera d frames=40`;
  // Closer than the view that fits it: the fix is to leave zoom out.
  const close = await build(scene("zoom=0.5", "zoom=1.2"), { ctx });
  assert.equal(close.problems.length, 1);
  assert.match(close.problems[0]!.message, /zoom=1.2 goes 1.2 times closer than the view that just fits d.node.D/);
  assert.match(close.problems[0]!.message, /Leave zoom out of this camera line/);
  // The thing grows after the camera lands: with or without a zoom, the zoom it names builds.
  for (const zoom of ["zoom=1.15", ""]) {
    const grown = await build(scene(zoom), { ctx });
    assert.equal(grown.problems.length, 1, grown.problems.map((p) => p.message).join("\n"));
    assert.match(grown.problems[0]!.message, /d.node.S is larger then than the view was made for/);
    const advised = /(zoom=0\.\d+) on this camera line keeps all of d.node.S in view/.exec(grown.problems[0]!.message);
    assert.ok(advised, grown.problems[0]!.message);
    assert.deepEqual((await build(scene(advised[1]!), { ctx })).problems, []);
  }
  // A drift is named as the cause, and the wider start it gives holds to the end of the view.
  const drift = await build(`@0\n${MAP}\n@17 keep\ncamera d.node.S drift=0.05 frames=25`, { ctx });
  assert.match(drift.problems[0]!.message, /drift=0.05 keeps pushing closer/);
  const wider = /or keep it and start wider: (zoom=0\.\d+)/.exec(drift.problems[0]!.message);
  assert.ok(wider, drift.problems[0]!.message);
  assert.deepEqual((await build(`@0\n${MAP}\n@17 keep\ncamera d.node.S ${wider[1]} drift=0.05 frames=25`, { ctx })).problems, []);
});

test("a behavior written without do is told where it goes", async () => {
  const r = await build(`@0\n${MAP}\n@8 keep\npulse d.node.A d.node.B`, { ctx: tall() });
  assert.equal(r.problems[0]!.message, `Unknown line. pulse is something a thing does, so it is written after "do": do pulse d.node.A d.node.B`);
  assert.deepEqual((await build(`@0\n${MAP}\n@8 keep\ndo pulse d.node.A d.node.B`, { ctx: tall() })).problems, []);
});
