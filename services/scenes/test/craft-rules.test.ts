import { test } from "node:test";
import assert from "node:assert/strict";
import type { Scene, SceneNode } from "../engine/core/types.ts";
import { crossesLabel, measureCraftFrame, measureCraftVideo, sizeTiers } from "../src/craft-rules.ts";
import { craftLines, observe, reportText, sampleScenes, type Heard } from "../src/report.ts";
import type { CraftIssue, CraftReport } from "../src/craft-rules.ts";
import { featureEnabled } from "../engine/core/features.ts";
const scene = (nodes: SceneNode[], width = 800, height = 600): Scene => ({ nodes, width, height, fps: 30, frames: 60, tracks: [], events: [], background: "#ffffff" });
const shape = (id = "subject", width = 600, height = 400): SceneNode => ({ id, kind: "path", props: { x: 400, y: 300, points: [-width / 2, -height / 2, width / 2, -height / 2, width / 2, height / 2, -width / 2, height / 2, -width / 2, -height / 2], stroke: "#111111", strokeWidth: 6, fill: "#5588aa" } });
const line = (width: number): SceneNode => ({ id: "arrow", kind: "path", props: { points: [20, 300, 780, 300], stroke: "#111111", strokeWidth: width } });
const label = (id = "label", size = 40): SceneNode => ({ id, kind: "text", props: { x: 400, y: 300, text: "A clear label", size } });
test("stroke measurement includes parent scaling and scales to either frame orientation", () => {
  const s = scene([{ id: "g", kind: "group", props: { scaleX: 0.2, scaleY: 0.2 } }, { ...line(2), parent: "g" }]);
  const r = measureCraftFrame(s, 0, "a");
  assert.ok(Math.abs(r.metrics.minStrokePoints! - 0.24) < 1e-9);
  assert.ok(r.issues.some((i) => i.rule === "stroke" && i.blocking && i.severity === "error"));
  assert.ok(Math.abs(measureCraftFrame(scene([line(6)], 600, 800), 0, "a").metrics.minStrokePoints! - 3.6) < 1e-9);
  assert.ok(Math.abs(measureCraftFrame(scene([line(6)], 800, 600), 0, "a").metrics.minStrokePoints! - 3.6) < 1e-9);
});
test("geometry crossing uses actual segments, not a line's bounding rectangle", () => {
  const box = { x0: 40, y0: 40, x1: 60, y1: 60 };
  assert.equal(crossesLabel([0, 50], [100, 50], box), true);
  assert.equal(crossesLabel([50, 0], [50, 100], box), true);
  assert.equal(crossesLabel([0, 0], [100, 100], box), true);
  assert.equal(crossesLabel([0, 0], [100, 30], box), false);
  const r = measureCraftFrame(scene([line(6), label()]), 0, "a");
  assert.equal(r.metrics.labelCrossings, 1);
  assert.ok(r.issues.find((i) => i.rule === "label-crossing")!.blocking);
  const ring = shape();
  assert.equal(measureCraftFrame(scene([ring, label()]), 0, "a").metrics.labelCrossings, 0);
});
test("subject coverage is frame-relative, clips offscreen area and groups compound subjects", () => {
  assert.equal(measureCraftFrame(scene([shape()]), 0, "a").metrics.subjectCoverage, 0.5);
  assert.ok(!measureCraftFrame(scene([shape()]), 0, "a").issues.some((i) => i.rule === "subject"));
  const small = measureCraftFrame(scene([shape("small", 40, 40)]), 0, "a");
  assert.ok(small.issues.find((i) => i.rule === "subject")!.blocking);
  const portrait = scene([shape("subject", 400, 600)], 600, 800);
  portrait.nodes[0]!.props.x = 300; portrait.nodes[0]!.props.y = 400;
  assert.equal(measureCraftFrame(portrait, 0, "a").metrics.subjectCoverage, 0.5);
  const off = shape(); off.props.x = -100;
  assert.ok(measureCraftFrame(scene([off]), 0, "a").metrics.subjectCoverage < 1 / 3);
});
test("size tiers cluster small differences while flagging conflicting scales", () => {
  assert.equal(sizeTiers([30, 31, 32, 45, 46, 70]), 3);
  const r = measureCraftFrame(scene([20, 30, 45, 70].map((s, i) => label(`text${i}`, s))), 0, "a");
  assert.equal(r.metrics.textTiers, 4);
  assert.equal(r.issues.find((i) => i.rule === "size-tiers")!.severity, "warning");
});
test("signature uses are counted once per event across scenes, never per sampled frame", () => {
  const scenes = Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, scene: { ...scene([shape()]), events: [{ name: "signature", at: 10 }] }, offset: i * 2 }));
  const r = measureCraftVideo(scenes, { craftRules: true })!;
  assert.equal(r.signatureUses, 4);
  assert.equal(r.issues.filter((i) => i.rule === "signature").length, 2);
  assert.equal(r.issues.filter((i) => i.rule === "signature")[0]!.severity, "warning");
  assert.ok(r.blocking);
  assert.equal(measureCraftVideo(scenes.slice(0, 2), { craftRules: true })!.issues.filter((i) => i.rule === "signature").length, 0);
  assert.equal(measureCraftVideo(scenes, { craftRules: false }), undefined);
  assert.equal(featureEnabled("craftRules", { craftRules: false }), false);
});
test("viewer reports expose measured craft metrics, warnings and blocking severity; off omits them", () => {
  const heard: Heard = { durationMs: 2000, spans: [{ id: "a", startMs: 0, endMs: 2000 }], words: [], holds: [], voice: { real: true } };
  const scenes = [{ id: "a", scene: scene([line(0.4), label()]), offset: 0 }];
  const facts = sampleScenes(scenes, { craftRules: true });
  const r = observe(facts, heard);
  assert.ok(r.craft?.metrics.length);
  assert.equal(r.blocking, true);
  assert.ok(r.craft?.issues.some((o) => o.rule === "label-crossing" && o.severity === "error"));
  assert.match(reportText(r, "Test"), /render-blocking/);
  const off = sampleScenes(scenes, { craftRules: false });
  assert.equal(off.craft, undefined);
  assert.ok(!observe(off, heard).observations.some((o) => o.kind.startsWith("craft-")));
});

// The style's world, written out here with the numbers each test needs; no style is named.
import type { Theme } from "../engine/core/types.ts";
import type { StyleWorld } from "../engine/style/world.ts";
const world = (over: { lineWeight?: Partial<StyleWorld["rules"]["lineWeight"]>; fullness?: Partial<StyleWorld["rules"]["fullness"]>; titleLabelRatio?: number; maxAccentShare?: number; maxWordsPerFrame?: number } = {}): StyleWorld => ({
  space: "canvas", transition: { mode: "carry" }, transforms: ["morph"], pointing: { mode: "dim" }, camera: { feel: "glide" },
  pacing: { holdFrames: 20, maxConcurrent: 2 },
  text: { maxWordsPerFrame: over.maxWordsPerFrame ?? 12, titleRatio: 2 },
  sound: {},
  rules: { lineWeight: { min: 2, max: 8, boldThinRatio: 2.5, ...over.lineWeight }, fullness: { maxItems: 6, minEmptyShare: 0.3, ...over.fullness }, pacingMinHoldFrames: 12, titleLabelRatio: over.titleLabelRatio ?? 2.5, maxAccentShare: over.maxAccentShare ?? 0.2 },
});
const themed = (w: StyleWorld | undefined): Theme => ({ colors: { accent: "#e63946", ink: "#111111", paper: "#ffffff" }, fonts: { title: "serif", body: "sans-serif" }, moveFrames: 12, ease: "smooth", design: w ? { world: w } : {} } as unknown as Theme);
const on = { styleWorlds: true };
const world_ = (s: Scene, w = world(), features: Partial<{ styleWorlds: boolean }> = on) => measureCraftFrame(s, 0, "a", undefined, themed(w), features);
const of = (r: ReturnType<typeof measureCraftFrame>, rule: string) => r.issues.filter((i) => i.rule === rule);
const box = (id: string, x: number, y: number, size = 40, fill = "#5588aa"): SceneNode => ({ id, kind: "path", props: { x, y, points: [-size / 2, -size / 2, size / 2, -size / 2, size / 2, size / 2, -size / 2, size / 2, -size / 2, -size / 2], fill, stroke: "none" } });
const stroke = (id: string, y: number, width: number): SceneNode => ({ id, kind: "path", props: { points: [100, y, 700, y], stroke: "#111111", strokeWidth: width } });

test("without a theme, a world or the switch, nothing changes and no world is measured", () => {
  const s = scene([shape(), label()]);
  assert.equal(measureCraftFrame(s, 0, "a").metrics.world, undefined);
  assert.equal(measureCraftFrame(s, 0, "a", undefined, themed(undefined), on).metrics.world, undefined);
  assert.equal(world_(s, world(), { styleWorlds: false }).metrics.world, undefined);
  assert.deepEqual(measureCraftFrame(s, 0, "a").issues, world_(s, world(), { styleWorlds: false }).issues);
});

test("a calm frame in a world draws no world complaint, and the measurements are there to read", () => {
  const r = world_(scene([shape(), label("title", 90), label("note", 30)].map((n, i) => (i ? { ...n, props: { ...n.props, y: 100 + i * 60 } } : n))));
  assert.ok(!r.issues.some((i) => i.rule.startsWith("world-")), JSON.stringify(r.issues));
  assert.ok(!r.issues.some((i) => i.blocking && i.rule.startsWith("world-")));
  const w = r.metrics.world!;
  assert.equal(w.items, 3);
  assert.ok(w.emptyShare > 0.3 && w.emptyShare < 1);
  assert.ok(Math.abs(w.textRatio! - 3) < 1e-9);
  assert.equal(w.words, 6);
  assert.equal(w.accentShare, 0);
});

test("lines thinner than the world's minimum are named once, as a warning", () => {
  // 3 px on an 800 by 600 frame is 1.8 points on a phone: fine for the general rule, thin for a world that wants 2.
  const r = world_(scene([stroke("a", 100, 3), stroke("b", 200, 12), stroke("c", 300, 6)]));
  const thin = of(r, "world-line-weight").filter((i) => i.limit === 2);
  assert.equal(thin.length, 1);
  assert.deepEqual(thin[0]!.ids, ["a"]);
  assert.equal(thin[0]!.severity, "warning");
  assert.equal(thin[0]!.blocking, false);
  assert.ok(Math.abs(thin[0]!.value - 1.8) < 1e-9);
  assert.ok(!of(measureCraftFrame(scene([stroke("a", 100, 3)]), 0, "a"), "world-line-weight").length);
  assert.ok(!of(world_(scene([stroke("a", 100, 3)]), world({ lineWeight: { min: 1.5 } })), "world-line-weight").length);
});

test("lines that are all one weight are flagged only with three or more and a world that wants contrast", () => {
  const flat = of(world_(scene([stroke("a", 100, 6), stroke("b", 200, 6), stroke("c", 300, 6)])), "world-line-weight");
  assert.equal(flat.length, 1);
  assert.deepEqual(flat[0]!.ids, ["a", "b", "c"]);
  assert.equal(flat[0]!.limit, 1.25);
  assert.equal(flat[0]!.blocking, false);
  assert.equal(of(world_(scene([stroke("a", 100, 6), stroke("b", 200, 6)])), "world-line-weight").length, 0);
  assert.equal(of(world_(scene([stroke("a", 100, 6), stroke("b", 200, 6), stroke("c", 300, 12)])), "world-line-weight").length, 0);
  // The limit never rises above 1.4, however bold the world asks its lines to be.
  const bold = of(world_(scene([stroke("a", 100, 6), stroke("b", 200, 6), stroke("c", 300, 6.5)]), world({ lineWeight: { boldThinRatio: 6 } })), "world-line-weight");
  assert.equal(bold[0]!.limit, 1.4);
  // A world that asks for no contrast is never short of it.
  assert.equal(of(world_(scene([stroke("a", 100, 6), stroke("b", 200, 6), stroke("c", 300, 6)]), world({ lineWeight: { boldThinRatio: 1 } })), "world-line-weight").length, 0);
});

test("too many things at once warn, and twice too many block", () => {
  const items = (n: number) => scene(Array.from({ length: n }, (_, i) => box(`item${i}`, 80 + (i % 7) * 100, 80 + Math.floor(i / 7) * 100)));
  assert.equal(of(world_(items(6)), "world-fullness").length, 0);
  const seven = of(world_(items(7)), "world-fullness").filter((i) => i.limit === 6);
  assert.equal(seven.length, 1);
  assert.equal(seven[0]!.severity, "warning");
  assert.equal(seven[0]!.blocking, false);
  assert.equal(seven[0]!.value, 7);
  assert.equal(of(world_(items(12)), "world-fullness").filter((i) => i.limit === 6)[0]!.blocking, false);
  const many = of(world_(items(13)), "world-fullness").filter((i) => i.limit === 6)[0]!;
  assert.equal(many.blocking, true);
  assert.equal(many.severity, "error");
  // Parts of one thing count once: ids that share a first dotted name are one owner.
  const parts = scene(Array.from({ length: 10 }, (_, i) => box(`chart.bar${i}`, 80 + i * 60, 300)));
  assert.equal(world_(parts).metrics.world!.items, 1);
  assert.equal(of(world_(parts), "world-fullness").filter((i) => i.limit === 6).length, 0);
  // A panel that fills the frame is the page, not one more thing.
  assert.equal(world_(scene([box("page", 400, 300, 790, "#eeeeee"), ...items(6).nodes])).metrics.world!.items, 6);
});

test("a frame filled edge to edge warns of no room, and room held for later counts as taken", () => {
  const crowded = of(world_(scene([shape("a", 740, 560)])), "world-fullness");
  assert.equal(crowded.length, 1);
  assert.equal(crowded[0]!.blocking, false);
  assert.equal(crowded[0]!.limit, 0.3);
  assert.ok(crowded[0]!.value < 0.3);
  assert.equal(of(world_(scene([box("a", 400, 300, 200)])), "world-fullness").length, 0);
  const held = { ...scene([box("a", 400, 300, 200)]), held: [{ from: 0, to: 30, boxes: [{ x: 0, y: 0, w: 800, h: 600 }] }] };
  assert.equal(of(world_(held), "world-fullness").length, 1);
  assert.equal(of(world_({ ...held, held: [{ from: 10, to: 30, boxes: held.held[0]!.boxes }] }), "world-fullness").length, 0);
  assert.equal(world_(scene([])).metrics.world!.emptyShare, 1);
});

test("a title that barely leads its labels is flagged, and sizes in one tier are not", () => {
  const sizes = (...s: number[]) => scene(s.map((v, i) => ({ ...label(`t${i}`, v), props: { ...label(`t${i}`, v).props, y: 80 + i * 90 } })));
  const close = of(world_(sizes(40, 52)), "world-title-ratio");
  assert.equal(close.length, 1);
  assert.equal(close[0]!.blocking, false);
  assert.ok(Math.abs(close[0]!.limit - 1.375) < 1e-9);
  assert.ok(Math.abs(close[0]!.value - 1.3) < 1e-9);
  assert.equal(of(world_(sizes(40, 100)), "world-title-ratio").length, 0);
  assert.equal(of(world_(sizes(40, 42)), "world-title-ratio").length, 0);
  assert.equal(of(world_(sizes(40)), "world-title-ratio").length, 0);
  assert.equal(of(world_(sizes(40, 52), world({ titleLabelRatio: 1.5 })), "world-title-ratio").length, 0);
  assert.equal(world_(sizes(40)).metrics.world!.textRatio, 1);
  assert.equal(world_(scene([])).metrics.world!.textRatio, null);
});

test("the accent is counted by what is painted in it, shapes, lines and writing alike", () => {
  const accent = "#e63946";
  const heavy = world_(scene([box("a", 200, 300, 300, accent), box("b", 600, 300, 60, "#5588aa")]));
  assert.equal(of(heavy, "world-accent").length, 1);
  assert.equal(of(heavy, "world-accent")[0]!.blocking, false);
  assert.ok(of(heavy, "world-accent")[0]!.value > 0.8);
  assert.ok(Math.abs(heavy.metrics.world!.accentShare - 300 * 300 / (300 * 300 + 60 * 60)) < 1e-6);
  assert.equal(of(world_(scene([box("a", 200, 300, 300, "#5588aa"), box("b", 600, 300, 60, accent)])), "world-accent").length, 0);
  assert.equal(of(world_(scene([box("a", 200, 300, 300, accent), box("b", 600, 300, 60)]), world({ maxAccentShare: 0.5 })), "world-accent").length, 1);
  assert.equal(of(world_(scene([box("a", 200, 300, 300, "#E63946"), box("b", 600, 300, 60)])), "world-accent").length, 1, "colour names match whatever the case");
  const ink = { id: "ink", kind: "path" as const, props: { points: [100, 300, 700, 300], stroke: accent, strokeWidth: 20 } };
  assert.ok(world_(scene([ink, box("b", 600, 100, 60)])).metrics.world!.accentShare > 0.1);
  const words = { ...label("w", 60), props: { ...label("w", 60).props, color: accent } };
  assert.ok(world_(scene([words, box("b", 600, 100, 100)])).metrics.world!.accentShare > 0.1);
  // A mark too small to weigh does not fill the share on its own.
  assert.equal(of(world_(scene([box("dot", 400, 300, 10, accent)])), "world-accent").length, 0);
  const noAccent = { ...themed(world()), colors: { ink: "#111111" } } as Theme;
  assert.equal(of(measureCraftFrame(scene([box("a", 200, 300, 300, accent)]), 0, "a", undefined, noAccent, on), "world-accent").length, 0);
});

test("too many words on one frame warn, counting words and numbers but not marks", () => {
  const text = (t: string, id = "t") => ({ id, kind: "text" as const, props: { x: 400, y: 300, text: t, size: 30 } });
  const r = world_(scene([text("one two three four five"), text("six — 7 & !", "u")]), world({ maxWordsPerFrame: 6 }));
  assert.equal(r.metrics.world!.words, 7);
  assert.equal(of(r, "world-words").length, 1);
  assert.equal(of(r, "world-words")[0]!.value, 7);
  assert.equal(of(r, "world-words")[0]!.limit, 6);
  assert.equal(of(r, "world-words")[0]!.blocking, false);
  assert.equal(of(world_(scene([text("one two three four five six")]), world({ maxWordsPerFrame: 6 })), "world-words").length, 0);
});

test("over a video, each world rule is named once per scene, and the worse sighting wins", () => {
  const many = (n: number, late: number): Scene => {
    const nodes = Array.from({ length: n }, (_, i) => box(`item${i}`, 80 + (i % 7) * 100, 80 + Math.floor(i / 7) * 100));
    return { ...scene(nodes), tracks: nodes.slice(n - late).map((node) => ({ target: node.id, prop: "opacity", keys: [{ at: 0, value: 0 }, { at: 29, value: 0 }, { at: 30, value: 1 }] })) };
  };
  const report = measureCraftVideo([{ id: "a", scene: many(13, 6), offset: 0 }], { craftRules: true, styleWorlds: true }, themed(world()))!;
  const crowd = report.issues.filter((i) => i.rule === "world-fullness" && i.limit === 6);
  assert.equal(crowd.length, 1);
  assert.equal(crowd[0]!.blocking, true, "seven things at the start, thirteen later: the thirteen is the one reported");
  assert.equal(report.blocking, true);
  assert.ok(report.metrics.every((m) => m.world));
  // Another scene reports its own.
  const twice = measureCraftVideo([{ id: "a", scene: many(7, 0), offset: 0 }, { id: "b", scene: many(7, 0), offset: 3 }], { craftRules: true, styleWorlds: true }, themed(world()))!;
  assert.equal(twice.issues.filter((i) => i.rule === "world-fullness" && i.limit === 6).length, 2);
  assert.ok(!twice.issues.some((i) => i.blocking && i.rule.startsWith("world-")));
  // Old calls, and calls with worlds off, see none of it.
  const old = measureCraftVideo([{ id: "a", scene: many(13, 0), offset: 0 }], { craftRules: true })!;
  assert.ok(!old.issues.some((i) => i.rule.startsWith("world-")) && old.metrics.every((m) => !m.world));
  const off = measureCraftVideo([{ id: "a", scene: many(13, 0), offset: 0 }], { craftRules: true, styleWorlds: false }, themed(world()))!;
  assert.ok(!off.issues.some((i) => i.rule.startsWith("world-")));
  assert.equal(measureCraftVideo([{ id: "a", scene: many(13, 0), offset: 0 }], { craftRules: false, styleWorlds: true }, themed(world())), undefined);
});

test("the viewer report carries the world's measurements when it is given the theme", () => {
  const heard: Heard = { durationMs: 2000, spans: [{ id: "a", startMs: 0, endMs: 2000 }], words: [], holds: [], voice: { real: true } };
  const crowded = [{ id: "a", scene: scene(Array.from({ length: 8 }, (_, i) => box(`item${i}`, 80 + i * 90, 300))), offset: 0 }];
  const facts = sampleScenes(crowded, { craftRules: true, styleWorlds: true }, themed(world()));
  const r = observe(facts, heard);
  assert.ok(r.craft?.issues.some((i) => i.rule === "world-fullness"));
  assert.equal(r.blocking, facts.craft!.blocking);
  assert.match(reportText(r, "Test"), /8 separate things are on screen at once/);
  assert.ok(!sampleScenes(crowded, { craftRules: true, styleWorlds: true }).craft!.issues.some((i) => i.rule.startsWith("world-")));
  assert.ok(!sampleScenes(crowded, { craftRules: true }).craft!.issues.some((i) => i.rule.startsWith("world-")));
});

test("world composition reports centred subjects and accepts horizontal or vertical offsets and edge bleed", () => {
  const offset: StyleWorld = { ...world(), compose: { anchor: "offset", bleed: true } };
  const centre = scene([box("subject", 400, 300, 200)]);
  const warning = of(world_(centre, offset), "world-anchor");
  assert.equal(warning.length, 1);
  assert.equal(warning[0]!.blocking, false);
  for (const [x, y] of [[200, 300], [400, 150]]) {
    assert.equal(of(world_(scene([box("subject", x!, y!, 200)]), offset), "world-anchor").length, 0);
  }
  const edge: StyleWorld = { ...world(), compose: { anchor: "edge" } };
  assert.equal(of(world_(centre, edge), "world-anchor").length, 1);
  assert.equal(of(world_(scene([box("subject", 20, 300, 200)]), edge), "world-anchor").length, 0);
  assert.equal(of(world_(centre, offset, { styleWorlds: false }), "world-anchor").length, 0);
});

const issue = (at: number, blocking: boolean, text = blocking ? "A label crosses a line." : "A line is a little thin."): CraftIssue => ({ rule: blocking ? "label-crossing" : "stroke", beat: "s1", at, ids: [], value: 1, limit: 2, severity: blocking ? "error" : "warning", blocking, text });
const craftOf = (issues: CraftIssue[]): CraftReport => ({ metrics: [], signatureUses: 0, issues, blocking: issues.some((i) => i.blocking) });
test("craft warnings are called warnings; only blocking issues are called render-blocking, and come first", () => {
  const warnings = craftLines(craftOf(Array.from({ length: 169 }, (_, i) => issue(i / 2, false))));
  assert.equal(warnings[0], "Craft warnings (169), which do not block the render:");
  assert.ok(!warnings.some((l) => /render-blocking/.test(l)));
  assert.equal(warnings.filter((l) => /^- 0:\d\d\.\d \(s1\): A line is a little thin\.$/.test(l)).length, 6);
  assert.equal(warnings.at(-1), "…and 163 more craft issues (viewer_report gives all of them).");
  // Blocking issues lead under their own heading even when warnings come earlier in the video; warnings follow under theirs.
  const mixed = craftLines(craftOf([issue(0.5, false), issue(1, false), issue(9, true)]));
  assert.deepEqual(mixed.slice(0, 2), ["Craft measurements flag 1 render-blocking issue:", "- 0:09.0 (s1): A label crosses a line."]);
  assert.equal(mixed[2], "Craft warnings (2), which do not block the render:");
  assert.ok(mixed.slice(3).every((l) => /^- 0:\d\d\.\d \(s1\): A line is a little thin\.$/.test(l)));
  assert.deepEqual(craftLines(undefined), []);
  // The full report says the same.
  const heard: Heard = { durationMs: 2000, spans: [{ id: "s1", startMs: 0, endMs: 2000 }], words: [], holds: [], voice: { real: true } };
  const text = reportText({ ...observe({ width: 800, height: 600, step: 0.5, samples: [] }, heard), craft: craftOf([issue(0.5, false)]), blocking: false }, "Test");
  assert.doesNotMatch(text, /render-blocking/);
  assert.match(text, /Craft warnings \(1\), which do not block the render:/);
});
