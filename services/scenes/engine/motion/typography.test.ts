import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Resolved } from "../core/types.ts";
import { formatCount, groupMark, TYPOGRAPHY, turns } from "./typography.ts";
import { readFileSync } from "node:fs";
import { motionDocs } from "../language/author.ts";
import { ARRIVALS, keywordSteps, parseKeywords, readableKeywordColor, selectKeywords } from "../language/keywords.ts";
import { featureEnabled } from "../core/features.ts";
const ctx = (on = true): CompileContext => ({ width: 800, height: 600, fps: 30, frames: 90, words: [{ start: 0 }, { start: 0.5 }, { start: 1 }], features: { movingType: on }, theme: { colors: {}, fonts: { body: "sans-serif", title: "sans-serif" }, moveFrames: 12, ease: "smooth" }, kits: [{ name: "test", behaviors: TYPOGRAPHY }] });
const flat = (nodes: Resolved[]): Resolved[] => nodes.flatMap((n) => [n, ...flat(n.children)]);
for (const behavior of ["split", "slide", "scale", "count"]) test(`${behavior} runs on and off`, () => {
  for (const on of [true, false]) {
    const c = ctx(on);
    const scene = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "words", kind: "text", props: { text: behavior === "count" ? "0" : "Clear moving words", size: 30, x: 200, y: 200 } }] }, { at: 10, play: [{ behavior, target: "words", args: { to: 100, frames: 12, unit: "%" } }] }] }, c);
    const nodes = flat(evaluate(scene, 40));
    assert.equal(featureEnabled("movingType", c.features), on);
    if (behavior === "count") assert.equal(nodes[0]!.props.text, on ? "100%" : "100");
    else if (!on) { assert.equal(nodes.length, 1); assert.equal(nodes[0]!.props.text, "Clear moving words"); }
    else if (behavior === "scale") { assert.equal(flat(evaluate(scene, 10))[0]!.props.scaleX, 0.7); assert.equal(nodes[0]!.props.scaleX, 1); }
    else {
      assert.equal(nodes.filter((n) => n.id !== "words").map((n) => n.props.text).join(" "), "Clear moving words");
      assert.equal(flat(evaluate(scene, 9))[0]!.props.text, "Clear moving words");
      assert.ok(flat(evaluate(scene, 9)).slice(1).every((n) => n.props.opacity === 0));
      assert.ok(nodes.slice(1).every((n) => n.props.opacity === 1));
    }
  }
});
test("line splitting and fractional count durations settle on integer frames", () => {
  for (const behavior of ["split", "slide", "count"]) {
    const scene = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "t", kind: "text", props: { text: "First\nSecond", size: 30 } }], play: [{ behavior, target: "t", args: { by: "line", frames: 5.5, to: 12.5, decimals: 1, unit: " kg" } }] }] }, ctx());
    assert.ok(scene.tracks.every((t) => t.keys.every((k) => Number.isInteger(k.at))));
    if (behavior === "count") assert.equal(flat(evaluate(scene, 6))[0]!.props.text, "12.5 kg");
    else assert.equal(scene.nodes.length, 3);
  }
});
const lettering = { font: "serif", size: 32, weight: 700, color: "#bbbbbb", alternatives: ["#111111"], backgrounds: ["#ffffff"] };
test("inline emphasis preserves clean narration and exact word anchors, including Unicode", () => {
  assert.deepEqual(parseKeywords("A *clear idea* grows *larger*."), { text: "A clear idea grows larger.", keywords: [{ text: "clear idea", word: 1 }, { text: "larger", word: 4 }] });
  assert.equal(parseKeywords("A *clear* idea", { movingType: false }).keywords.length, 0);
  assert.equal(parseKeywords("A *clear* idea", { movingType: false }).text, "A clear idea");
  assert.equal(parseKeywords("Un *café* calme").keywords[0]!.word, 1);
  assert.equal(parseKeywords("At 10.5 [pause 1.5] *units*.").keywords[0]!.word, 2);
  assert.deepEqual(selectKeywords([{ text: "A" }, { text: "clear" }, { text: "clear" }], [2, "clear", 2, 99]), [{ word: 2, text: "clear" }, { word: 1, text: "clear" }]);
});
test("keywords use readable style lettering, write at spoken frame, persist until cut", () => {
  const c = ctx();
  assert.equal(readableKeywordColor(lettering).color, "#111111");
  const steps = keywordSteps([{ text: "Clear", word: 1 }], c, lettering, { x: 100, y: 100, w: 400, h: 100 });
  const scene = compile({ steps }, c);
  assert.equal(flat(evaluate(scene, 14))[0]!.props.drawn, 0);
  assert.equal(flat(evaluate(scene, 15))[0]!.props.drawn, 0);
  assert.equal(flat(evaluate(scene, 80))[0]!.props.drawn, 1);
  assert.equal(flat(evaluate(scene, 80))[0]!.props.font, "serif");
  assert.deepEqual(keywordSteps([{ text: "Clear", word: 1 }], ctx(false), lettering, { x: 0, y: 0, w: 0, h: 0 }), []);
  assert.throws(() => keywordSteps([{ text: "Clear", word: 9 }], c, lettering, { x: 0, y: 0, w: 400, h: 100 }), /spoken/);
  assert.throws(() => readableKeywordColor({ ...lettering, alternatives: [] }), /contrast/);
  assert.throws(() => keywordSteps([{ text: "Clear", word: 1 }], c, lettering, { x: 0, y: 0, w: 1, h: 100 }), /fit/);
});

// A world written out here, so these tests say what they measure and name no style.
import type { StyleWorld } from "../style/world.ts";
const worldWith = (over: { keywords?: { show?: boolean; maxPerScene?: number }; cadence?: "steady" | "deliberate" | "snappy" } = {}): StyleWorld => ({
  space: "canvas", transition: { mode: "carry" }, transforms: ["morph"], pointing: { mode: "dim" }, camera: { feel: "glide" },
  pacing: { holdFrames: 20, maxConcurrent: 2, ...(over.cadence ? { cadence: over.cadence } : {}) },
  text: { maxWordsPerFrame: 12, titleRatio: 2, ...(over.keywords ? { keywords: over.keywords } : {}) },
  sound: {}, rules: { lineWeight: { min: 2, max: 8, boldThinRatio: 2 }, fullness: { maxItems: 6, minEmptyShare: 0.3 }, pacingMinHoldFrames: 12, titleLabelRatio: 2.5, maxAccentShare: 0.2 },
});
const withWorld = (world: StyleWorld, on = true): CompileContext => {
  const c = ctx(on);
  return { ...c, theme: { ...c.theme, design: { world } as never }, features: { movingType: on, styleWorlds: true } };
};
const box = { x: 100, y: 100, w: 400, h: 400 };
const said = [{ text: "A" }, { text: "clear" }, { text: "idea" }, { text: "grows" }];
const spoken = (c: CompileContext): CompileContext => ({ ...c, words: [{ start: 0 }, { start: 0.5 }, { start: 1 }, { start: 1.5 }] });
const textScene = (behavior: string, args: Record<string, number | string | boolean> = {}, text = "Clear moving words", at = 10) =>
  compile({ steps: [{ at: 0, enter: "none", add: [{ id: "t", kind: "text", props: { text, size: 30, x: 200, y: 200 } }] }, { at, play: [{ behavior, target: "t", args: args as never }] }] }, ctx());
const clipsOf = (scene: ReturnType<typeof textScene>, frame: number) => flat(evaluate(scene, frame)).filter((n) => Array.isArray(n.props.clip)).map((n) => n.props.clip as number[]);

test("reveal opens a mask across each word and leaves the writing whole", () => {
  const scene = textScene("reveal");
  const before = clipsOf(scene, 9);
  assert.equal(before.length, 3);
  // Shut before it starts: a box with no width.
  assert.ok(before.every((c) => c[0] === c[2] && c[4] === c[6]));
  const after = clipsOf(scene, 60);
  assert.ok(after.every((c) => c[2]! > c[0]! && c[5]! > c[1]!));
  assert.equal(flat(evaluate(scene, 60)).filter((n) => n.kind === "text" && n.id !== "t").map((n) => n.props.text).join(" "), "Clear moving words");
  assert.equal(flat(evaluate(scene, 60))[0]!.props.text, "");
  assert.ok(scene.tracks.every((t) => t.keys.every((k) => Number.isInteger(k.at))));
  // Words open one after another, left to right.
  const mid = clipsOf(scene, 16);
  assert.ok(mid[0]![2]! - mid[0]![0]! > mid[2]![2]! - mid[2]![0]!);
  // Travel is a nudge, and it ends where the word stands.
  const moving = flat(evaluate(scene, 12)).find((n) => n.id.endsWith(".0.t"))!;
  assert.ok(Math.abs(Number(moving.props.x)) > 0 && Math.abs(Number(moving.props.x)) < 30 * 0.25);
  assert.equal(flat(evaluate(scene, 60)).find((n) => n.id.endsWith(".0.t"))!.props.x, 0);
});

test("reveal by line wipes in any direction and can lift the writing through a still mask", () => {
  const up = textScene("reveal", { by: "line", direction: "up" }, "First\nSecond");
  const shut = clipsOf(up, 9)[0]!;
  assert.ok(shut[1] === shut[5] && shut[0] !== shut[2], "an upward wipe starts as a flat strip at the bottom");
  const rise = textScene("reveal", { by: "line", mode: "rise", direction: "up" }, "First\nSecond");
  assert.deepEqual(clipsOf(rise, 9)[0], clipsOf(rise, 60)[0], "the mask stays still");
  assert.ok(Number(flat(evaluate(rise, 10)).find((n) => n.id.endsWith(".0.t"))!.props.y) > 30 * 0.75, "the writing starts below the mask");
  assert.equal(flat(evaluate(rise, 60)).find((n) => n.id.endsWith(".0.t"))!.props.y, 0);
  const left = textScene("reveal", { by: "line", direction: "left" }, "First");
  const closed = clipsOf(left, 9)[0]!;
  assert.equal(closed[0], closed[2]);
  assert.ok(closed[0]! > 0, "a leftward wipe starts at the right edge");
  assert.throws(() => compile({ steps: [{ at: 0, enter: "none", add: [{ id: "p", kind: "path", props: { points: [0, 0, 10, 10] } }], play: [{ behavior: "reveal", target: "p" }] }] }, ctx()), /text target/);
  const off = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "t", kind: "text", props: { text: "Plain words", size: 30 } }], play: [{ behavior: "reveal", target: "t" }] }] }, ctx(false));
  assert.equal(off.nodes.length, 1);
});

test("split and slide arrive in the order asked, and by letter when the text is short", () => {
  const at = (scene: ReturnType<typeof textScene>, frame: number) => flat(evaluate(scene, frame)).filter((n) => n.id !== "t").map((n) => Number(n.props.opacity));
  const forward = textScene("split", { stagger: 6 });
  const reverse = textScene("split", { stagger: 6, order: "reverse" });
  const middle = textScene("split", { stagger: 6, order: "center" });
  assert.ok(at(forward, 13)[0]! > at(forward, 13)[2]!);
  assert.ok(at(reverse, 13)[2]! > at(reverse, 13)[0]!);
  assert.ok(at(middle, 13)[1]! > at(middle, 13)[0]! && at(middle, 13)[1]! > at(middle, 13)[2]!);
  assert.equal(flat(evaluate(textScene("slide", { by: "char" }, "Hi you"), 60)).filter((n) => n.id !== "t").map((n) => n.props.text).join(""), "Hiyou");
  const long = "word ".repeat(60).trim();
  assert.equal(flat(evaluate(textScene("slide", { by: "char" }, long), 90)).filter((n) => n.id !== "t").length, 60, "a long text splits by word instead of by letter");
  assert.throws(() => textScene("split", { ease: "nope" }), /unknown ease/);
  const shuffled = textScene("split", { order: "shuffle", stagger: 5 }, "a b c d e f");
  assert.deepEqual(at(shuffled, 14), at(textScene("split", { order: "shuffle", stagger: 5 }, "a b c d e f"), 14), "a shuffle is the same every time");
});

test("turns order any number of pieces, and a shuffle visits every turn once", () => {
  assert.deepEqual(turns("forward", 4), [0, 1, 2, 3]);
  assert.deepEqual(turns("reverse", 4), [3, 2, 1, 0]);
  assert.deepEqual(turns("center", 4), [1, 0, 0, 1]);
  assert.deepEqual(turns("center", 5), [2, 1, 0, 1, 2]);
  assert.deepEqual(turns("edges", 5), [0, 1, 2, 1, 0]);
  assert.deepEqual([...turns("shuffle", 8)].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(turns("forward", 0), []);
});

test("slam drops large and hidden, squashes on landing, settles at size, and does nothing when off", () => {
  const scene = textScene("slam", { from: 2.5, frames: 10 }, "Big", 20);
  const at = (frame: number) => flat(evaluate(scene, frame))[0]!.props;
  assert.equal(at(19).opacity, 0);
  assert.equal(at(20).scaleX, 2.5);
  const landed = at(20 + Math.max(2, Math.round(10 * 0.45)));
  assert.ok(Number(landed.scaleY) < 1 && Number(landed.scaleX) > 1, "squashed tall and wide on impact");
  assert.equal(at(60).scaleX, 1);
  assert.equal(at(60).scaleY, 1);
  assert.equal(at(60).y, 200);
  assert.equal(at(60).opacity, 1);
  assert.ok(flat(evaluate(scene, 20 + 5 + 1)).some((n) => Number(n.props.y) !== 200), "the landing jolts");
  assert.ok(scene.tracks.every((t) => t.keys.every((k) => Number.isInteger(k.at))));
  const early = textScene("slam", {}, "Now", 0);
  assert.equal(flat(evaluate(early, 0))[0]!.props.opacity, 0);
  assert.equal(flat(evaluate(early, 40))[0]!.props.opacity, 1);
  const off = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "t", kind: "text", props: { text: "Big", size: 30 } }], play: [{ behavior: "slam", target: "t" }] }] }, ctx(false));
  assert.equal(off.tracks.length, 0);
  // It works on anything that can scale, not only words.
  const shape = compile({ steps: [{ at: 0, enter: "none", add: [{ id: "p", kind: "path", props: { points: [0, 0, 40, 0, 40, 40], fill: "#336699" } }], play: [{ behavior: "slam", target: "p", args: { frames: 8 } }] }] }, ctx());
  assert.equal(flat(evaluate(shape, 80))[0]!.props.scaleX, 1);
});

test("scale takes its own easing for the swell and the return", () => {
  const plain = textScene("scale", { frames: 10 }, "Pop", 0);
  const spring = textScene("scale", { frames: 10, ease: "overshoot", settle: "out" }, "Pop", 0);
  assert.equal(flat(evaluate(spring, 0))[0]!.props.scaleX, 0.7);
  assert.equal(flat(evaluate(spring, 10))[0]!.props.scaleX, 1);
  assert.notEqual(flat(evaluate(plain, 3))[0]!.props.scaleX, flat(evaluate(spring, 3))[0]!.props.scaleX);
  assert.throws(() => textScene("scale", { settle: "nope" }), /unknown ease/);
});

test("count writes sign, prefix, grouping, decimals and suffix, and can swell as it lands", () => {
  const final = (args: Record<string, number | string | boolean>, text = "0") => flat(evaluate(textScene("count", { frames: 6, ...args }, text, 0), 60))[0]!.props.text;
  assert.equal(final({ to: 1234567, sep: true }), "1,234,567");
  assert.equal(final({ to: 1234567.891, decimals: 2, sep: " " }), "1 234 567.89");
  assert.equal(final({ to: 1234.5, decimals: 1, sep: ".", point: "," }), "1.234,5");
  assert.equal(final({ to: 4200, prefix: "$", suffix: "k", sep: "true" }), "$4,200k");
  assert.equal(final({ to: 4200, sep: "off" }), "4200");
  assert.equal(final({ to: -2500, prefix: "$", sep: 1 }), "-$2,500");
  assert.equal(final({ to: 7, unit: " days" }), "7 days");
  assert.equal(final({ to: 7, from: 3, suffix: "x" }, "3"), "7x");
  // Counting down from what is showing, and never writing "-0".
  assert.equal(flat(evaluate(textScene("count", { to: 0, frames: 4 }, "1,200", 0), 60))[0]!.props.text, "0");
  const mid = flat(evaluate(textScene("count", { to: 100, frames: 10, prefix: "~", ease: "linear" }, "0", 0), 5))[0]!.props.text;
  assert.equal(mid, "~50");
  const swell = textScene("count", { to: 10, frames: 6, land: 1.2 }, "0", 0);
  assert.ok(flat(evaluate(swell, 8)).some((n) => Number(n.props.scaleX) > 1.05));
  assert.equal(flat(evaluate(swell, 60))[0]!.props.scaleX, 1);
  assert.throws(() => textScene("count", {}), /needs `to`/);
  assert.equal(flat(evaluate(textScene("count", { to: 5, frames: 6 }, "0", 0), 60))[0]!.props.scaleX, 1);
});

test("count formatting helpers read separators and never write minus zero", () => {
  assert.equal(groupMark(true as never), ",");
  assert.equal(groupMark(1), ",");
  assert.equal(groupMark(0), "");
  assert.equal(groupMark("space"), " ");
  assert.equal(groupMark("false"), "");
  assert.equal(groupMark("'"), "'");
  assert.equal(formatCount(-0.2, { decimals: 0 }), "0");
  assert.equal(formatCount(-1234.5, { decimals: 1, sep: "," }), "-1,234.5");
  assert.equal(formatCount(999, { sep: "," }), "999");
  assert.equal(formatCount(1000, { sep: "," }), "1,000");
});

test("typography docs follow the settings convention the guide reads", () => {
  const source = readFileSync(new URL("./typography.ts", import.meta.url), "utf8");
  for (const name of ["split", "slide", "reveal", "scale", "slam", "count"]) assert.match(source, new RegExp(`(?:^ {2}//.*\\n)+^ {2}${name}: `, "m"), name);
  for (const name of ["reveal", "slam"]) assert.ok(motionDocs()[name]?.includes("Settings:"), `${name} is documented for the guide`);
});

test("key words arrive their own way, with the newest leading and the one before stepping back", () => {
  const c = spoken(ctx());
  const keywords = [{ text: "clear", word: 1 }, { text: "grows", word: 3 }];
  const steps = keywordSteps(keywords, c, lettering, box);
  const scene = compile({ steps }, c);
  const node = (frame: number, i: number) => flat(evaluate(scene, frame)).find((n) => n.id === `keywords.${i}`)!.props;
  assert.equal(node(10, 0).opacity, 0);
  assert.ok(Number(node(80, 0).opacity) < 1 && Number(node(80, 0).opacity) > 0.5, "the earlier word has stepped back");
  assert.equal(node(80, 1).opacity, 1);
  assert.equal(node(80, 1).scaleX, 1);
  assert.equal(node(80, 1).drawn, 1);
  assert.equal(node(10, 1).opacity, 0);
  const equal = compile({ steps: keywordSteps(keywords, c, { ...lettering, recede: 1 }, box) }, c);
  assert.equal(flat(evaluate(equal, 80)).find((n) => n.id === "keywords.0")!.props.opacity, 1);
  // The earlier word is whichever is said first, however the list is ordered.
  const swapped = compile({ steps: keywordSteps([...keywords].reverse(), c, lettering, box) }, c);
  assert.equal(flat(evaluate(swapped, 80)).find((n) => n.id === "keywords.1")!.props.opacity, node(80, 0).opacity);
  assert.equal(flat(evaluate(swapped, 80)).find((n) => n.id === "keywords.0")!.props.opacity, 1);
});

test("every arrival writes a different path to the same resting place", () => {
  const c = spoken(ctx());
  const rested = new Map<string, unknown>();
  const early = new Map<string, unknown>();
  for (const arrival of ARRIVALS) {
    const scene = compile({ steps: keywordSteps([{ text: "clear", word: 1 }], c, { ...lettering, arrival }, box) }, c);
    const at = (frame: number) => flat(evaluate(scene, frame))[0]!.props;
    rested.set(arrival, [at(90).opacity, at(90).scaleX, at(90).scaleY, at(90).drawn, at(90).y]);
    early.set(arrival, JSON.stringify([at(17).opacity, at(17).scaleX, at(17).y, at(17).drawn]));
    assert.equal(at(14).opacity, 0, `${arrival} is hidden until its word`);
  }
  assert.equal(new Set([...rested.values()].map((v) => JSON.stringify(v))).size, 1, "all rest the same way");
  assert.equal(new Set(early.values()).size, ARRIVALS.length, "no two arrive alike");
  const slam = compile({ steps: keywordSteps([{ text: "clear", word: 1 }], c, { ...lettering, arrival: "slam" }, box) }, c);
  assert.ok(slam.tracks.some((t) => t.prop === "x"), "a slam jolts when it lands");
  assert.ok(!compile({ steps: keywordSteps([{ text: "clear", word: 1 }], c, { ...lettering, arrival: "pop" }, box) }, c).tracks.some((t) => t.prop === "x"));
});

test("a style's pacing picks the arrival, and an explicit arrival wins", () => {
  const keywordsAt = (world: StyleWorld, arrival?: (typeof ARRIVALS)[number]) => {
    const c = spoken(withWorld(world));
    const scene = compile({ steps: keywordSteps([{ text: "clear", word: 1 }], c, { ...lettering, ...(arrival ? { arrival } : {}) }, box) }, c);
    return JSON.stringify(flat(evaluate(scene, 17))[0]!.props);
  };
  const [steady, snappy, deliberate] = [keywordsAt(worldWith()), keywordsAt(worldWith({ cadence: "snappy" })), keywordsAt(worldWith({ cadence: "deliberate" }))];
  assert.equal(new Set([steady, snappy, deliberate]).size, 3);
  assert.equal(keywordsAt(worldWith({ cadence: "snappy" }), "rise"), steady);
});

test("a world decides whether key words show and how many a scene keeps, even if the caller did not trim", () => {
  const list = [{ text: "clear", word: 1 }, { text: "idea", word: 2 }, { text: "grows", word: 3 }];
  const run = (world?: StyleWorld) => keywordSteps(list, spoken(world ? withWorld(world) : ctx()), lettering, box);
  const adds = (steps: ReturnType<typeof run>) => steps.flatMap((s) => s.add ?? []).map((n) => n.props?.text);
  assert.deepEqual(adds(run()), ["clear", "idea", "grows"]);
  assert.deepEqual(adds(run(worldWith({ keywords: { maxPerScene: 2 } }))), ["clear", "idea"]);
  assert.deepEqual(run(worldWith({ keywords: { show: false } })), []);
  assert.deepEqual(run(worldWith({ keywords: { maxPerScene: 0 } })), []);
  assert.deepEqual(adds(run(worldWith({ keywords: { show: true, maxPerScene: 5 } }))), ["clear", "idea", "grows"]);
  // With worlds switched off a world means nothing.
  const off = { ...withWorld(worldWith({ keywords: { show: false } })), features: { movingType: true, styleWorlds: false } };
  assert.equal(keywordSteps(list, spoken(off), lettering, box).length > 0, true);
  // A cap leaves room for fewer words: a box too short for all of them is fine for the ones kept.
  assert.doesNotThrow(() => keywordSteps(list, spoken(withWorld(worldWith({ keywords: { maxPerScene: 1 } }))), lettering, { ...box, h: 50 }));
  assert.throws(() => keywordSteps(list, spoken(ctx()), lettering, { ...box, h: 50 }), /too short/);
});

test("key words can leave before the cut, fading or dropping away, and stay when told nothing", () => {
  const c = spoken(ctx());
  const keywords = [{ text: "clear", word: 1 }];
  const at = (exit: "fade" | "drop" | "none" | undefined, frame: number) => {
    const scene = compile({ steps: keywordSteps(keywords, c, { ...lettering, ...(exit ? { exit, exitFrames: 6 } : {}) }, box) }, c);
    return flat(evaluate(scene, frame))[0]!.props;
  };
  assert.equal(at(undefined, 89).opacity, 1);
  assert.equal(at("none", 89).opacity, 1);
  assert.equal(at("fade", 70).opacity, 1);
  assert.equal(at("fade", 89).opacity, 0);
  assert.ok(Number(at("drop", 89).y) > Number(at(undefined, 89).y), "dropped keywords end lower");
  assert.equal(at("drop", 89).opacity, 0);
});

test("keyword steps keep their words on the screen, whatever the camera does", () => {
  const steps = keywordSteps([{ text: "Clear", word: 1 }], spoken(ctx()), lettering, box);
  assert.equal(steps.flatMap((s) => s.add ?? [])[0]!.props!.screen, 1);
});
