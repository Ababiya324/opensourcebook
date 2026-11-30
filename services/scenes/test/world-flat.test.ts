/**
 * The flat world's flagship suite:
 * - `styles/flat.json` validates as a world that composes frames (off-centre subjects that may run past the edge, beats
 *   that build), offers the depth backdrop without laying it down, and teaches all of it in the scene language's guide.
 * - One 3-way set-associative cache across three causal beats: address 42 broadcasts to parallel comparators and misses,
 *   memory is fetched and copied up a connected fill bus into way 2 while the original stays in memory, then a faster
 *   repeat request matches in parallel, opens way 2's output gate with HIT, and returns data along the return bus into
 *   the processor's receiving register.
 * - Renders sequential stills of the live motion and settled states; FLAT_STILLS_DIR keeps them, and FLAT_MOTION_DIR
 *   optionally renders sequential frames and stitches an animated GIF proof.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { evaluate } from "../engine/core/evaluate.ts";
import type { CompileContext, Resolved, Scene } from "../engine/core/types.ts";
import { KITS } from "../engine/kits/index.ts";
import { measure as measureText } from "../engine/kits/text-browser.ts";
import { languagePrompt } from "../engine/language/author.ts";
import { build } from "../engine/language/build.ts";
import type { ContinuousScene } from "../engine/language/continuity.ts";
import { fontMeasure } from "../engine/language/measure.ts";
import { bundled } from "../engine/render/bundle.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { checkStyleFile } from "../engine/style/format.ts";
import { fontBook } from "../engine/style/shipped.ts";
import { cameraStyleOf, composeGuide, pointingOf, resolveWorld, worldOf, worldText } from "../engine/style/world.ts";
import { inventory } from "../pipeline/lib/look.ts";
import { useChrome } from "../src/chrome.ts";
import { measureCraftFrame } from "../src/craft-rules.ts";
import { KIT, worldSoundNote } from "../src/sound.ts";
import { layOut, type Placed } from "../src/timeline.ts";
import { estimate } from "../src/voice.ts";

useChrome();

const tempDir = mkdtempSync(join(tmpdir(), "opensourcebook-world-flat-"));
after(() => rmSync(tempDir, { recursive: true, force: true }));

const FRAME = { width: 1080, height: 1920 };
const FPS = 30;
const FEATURES = { styleWorlds: true, continuity: true, autoCamera: true, movingType: true, pointing: true, craftRules: true, transforms: true };

const flatten = (nodes: Resolved[]): Resolved[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);
const at = (scene: Scene, frame: number, id: string) => flatten(evaluate(scene, frame)).find((n) => n.id === id);

const eventAt = (scene: Scene, name: string): number => {
  const hit = scene.events.find((e) => e.name === name);
  assert.ok(hit && typeof hit.at === "number", `missing causal event ${name}`);
  return hit.at;
};

// Shared 3-way set-associative cache geometry across all three beats.
// Every bus rail and moving packet reads the same centerline constants, so nothing drifts off its route.
// Yellow = address request & parallel tag broadcast, vermilion = mismatch & locked gate, teal = payload & match/release.
const MACHINE = `
program memory mode=1 doc="A 3-way set-associative cache with parallel comparators, physical output gates, connected fetch/fill/return buses, and a CPU receiving register."
  const mode = Number(args.mode), u = W / 1000;
  const END = Math.max(T0 + 40, T1 - 14);
  const rr = (x, y, w, h, r = 16) => {
    const o = [], rad = Math.min(r, w / 2, h / 2);
    const q = (cx, cy, a0) => { for (let i = 0; i <= 5; i++) { const a = a0 + i / 5 * Math.PI / 2; o.push((cx + Math.cos(a) * rad) * u, (cy + Math.sin(a) * rad) * u); } };
    q(x + w - rad, y + rad, -Math.PI / 2); q(x + w - rad, y + h - rad, 0); q(x + rad, y + h - rad, Math.PI / 2); q(x + rad, y + rad, Math.PI);
    return o;
  };
  const box = (id, x, y, w, h, fill, parent, r = 16, extra = {}) => path(id, { parent, points: rr(x, y, w, h, r), fill, closed: 1, ...extra });
  const rail = (id, pts, color = "block", width = 22, parent) => {
    group(id, { parent });
    for (let i = 2; i < pts.length; i += 2) {
      const x0 = pts[i - 2], y0 = pts[i - 1], x1 = pts[i], y1 = pts[i + 1];
      box(id + "s" + i, Math.min(x0, x1) - width / 2, Math.min(y0, y1) - width / 2, Math.abs(x1 - x0) + width, Math.abs(y1 - y0) + width, color, id, width / 2);
    }
  };
  const trace = (id, pts, color, width = 16, parent, extra = {}) => path(id, { parent, points: pts.map(v => v * u), stroke: color, strokeWidth: width * u, fill: "none", ...extra });
  const label = (id, value, x, y, size = 48, color = "ink", parent, extra = {}) => text(id, { parent, text: value, x: x * u, y: y * u, size: size * u, color, anchor: "middle", weight: 800, ...extra });
  const go = (id, prop, at, value, ease = "smooth") => key(id, prop, clamp(Math.round(at), T0, T1), value, ease);
  const atWord = (word, fallback, after) => {
    const hit = said(word, after);
    return clamp(Math.round(hit === undefined ? fallback : hit), T0, END);
  };
  // Moves a packet strictly along an orthogonal polyline (one axis per leg, never diagonally off-bus).
  const followOrthogonal = (id, pts, t0, t1, finalEase = "out") => {
    const legs = [];
    let total = 0;
    for (let i = 2; i < pts.length; i += 2) {
      const len = Math.abs(pts[i] - pts[i - 2]) + Math.abs(pts[i + 1] - pts[i - 1]);
      if (len > 0) { legs.push([pts[i - 2], pts[i - 1], pts[i], pts[i + 1], len]); total += len; }
    }
    if (!legs.length || total <= 0) return;
    let cur = t0;
    go(id, "x", t0, pts[0] * u, "step");
    go(id, "y", t0, pts[1] * u, "step");
    for (let i = 0; i < legs.length; i++) {
      const [x0, y0, x1, y1, len] = legs[i];
      const next = i === legs.length - 1 ? t1 : Math.round(cur + (t1 - t0) * (len / total));
      const ease = i === legs.length - 1 ? finalEase : "smooth";
      if (x1 !== x0) { go(id, "x", cur, x0 * u); go(id, "x", next, x1 * u, ease); go(id, "y", next, y1 * u, "step"); }
      else { go(id, "y", cur, y0 * u); go(id, "y", next, y1 * u, ease); go(id, "x", next, x1 * u, "step"); }
      cur = next;
    }
  };
  // Filled capsule bar that grows cleanly along one axis (used under labeled tickets so no stroke ever crosses text).
  const fillPulse = (id, x0, y0, x1, y1, color, width, t0, t1, fadeAt) => {
    const horiz = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
    const len = horiz ? Math.abs(x1 - x0) : Math.abs(y1 - y0);
    const dir = horiz ? (x1 >= x0 ? 1 : -1) : (y1 >= y0 ? 1 : -1);
    group(id, { x: x0 * u, y: y0 * u, opacity: 0 });
    if (horiz) box(id + "bar", dir > 0 ? -width / 2 : -len - width / 2, -width / 2, len + width, width, color, id, width / 2);
    else box(id + "bar", -width / 2, dir > 0 ? -width / 2 : -len - width / 2, width, len + width, color, id, width / 2);
    const prop = horiz ? "scaleX" : "scaleY";
    go(id, "opacity", T0, 0, "step");
    go(id, "opacity", t0, 1, "step");
    go(id, prop, t0, 0.01, "step");
    go(id, prop, t1, 1, "out");
    if (fadeAt !== undefined) { go(id, "opacity", fadeAt, 1); go(id, "opacity", fadeAt + 8, 0, "smooth"); }
  };

  // Shared geometry constants (1000x1450 design grid)
  const REQ_X = 116, MANIFOLD_X = 188, COMP_X = 320, TAG_X = 449, DIV_X = 548, DATA_X = 668, GATE_X = 812, RET_X = 946;
  const CPU_OUT_Y = 206, RET_TOP_Y = 121, REG_X = 296;
  const ROW_Y = [496, 646, 796];
  const MISS_Y = 1020, FETCH_Y = 1072, MEM_IN_X = 600, MEM_OUT_X = 668, MEM_TOP_Y = 1170, MEM_CENTER_X = 635;
  const CACHE_X = 244, CACHE_Y = 344, CACHE_W = 642, CACHE_H = 548, CACHE_BOT_Y = CACHE_Y + CACHE_H;

  // Distinct 3-bar payload signatures so data identity is legible without reading text.
  const WAY_PATTERNS = [[16, 30, 44], [44, 16, 30], [20, 44, 20]];
  const DATA_42 = [44, 18, 44]; // twin pillars: distinct from way 2's initial center spire [20, 44, 20]
  const MEM_PATTERNS = [[18, 36, 26], [42, 22, 18], [24, 24, 42], [38, 16, 32], DATA_42, [18, 42, 30], [34, 34, 18]];

  const payload = (id, x, y, bars, parent, extra = {}) => {
    group(id, { parent, x: x * u, y: y * u, ...extra });
    box(id + "body", -74, -35, 148, 70, "teal", id, 11);
    for (let k = 0; k < 3; k++) {
      const h = bars[k];
      box(id + "bit" + k, -48 + k * 36, -h / 2, 24, h, "paper", id, 3);
    }
  };
  const ticket = (id, x, y, extra = {}) => {
    group(id, { x: x * u, y: y * u, ...extra });
    box(id + "body", -60, -42, 120, 84, "highlight", id, 13);
    label(id + "address", "42", 0, 0, 48, "ink", id);
  };

  // --- Static structural bus conduits (exact shared coordinates) ---
  rail("requestRail", [REQ_X, CPU_OUT_Y, REQ_X, MISS_Y], "block", 22);
  rail("manifoldTap", [REQ_X, ROW_Y[1], MANIFOLD_X, ROW_Y[1]], "block", 22);
  rail("manifoldSpine", [MANIFOLD_X, ROW_Y[0], MANIFOLD_X, ROW_Y[2]], "block", 22);
  for (let i = 0; i < 3; i++) {
    rail("branchRail" + i, [MANIFOLD_X, ROW_Y[i], COMP_X - 34, ROW_Y[i]], "block", 20);
    rail("exitRail" + i, [CACHE_X + CACHE_W - 22, ROW_Y[i], RET_X, ROW_Y[i]], "block", 20);
  }
  rail("returnRail", [RET_X, ROW_Y[2], RET_X, RET_TOP_Y, 396, RET_TOP_Y], "block", 22);

  // --- CPU housing + receiving register bay ---
  group("cpuGroup", { x: 0, y: 0 });
  box("cpuShadow", 50, 52, 360, 170, "block", "cpuGroup", 22);
  box("cpu", 36, 36, 360, 170, "ink", "cpuGroup", 22);
  box("cpuOutPort", REQ_X - 18, CPU_OUT_Y - 8, 36, 16, "slate", "cpuGroup", 4);
  box("cpuInPort", 388, RET_TOP_Y - 18, 16, 36, "slate", "cpuGroup", 4);
  label("cpuName", "CPU", 130, RET_TOP_Y, 48, "paper", "cpuGroup");
  box("register", REG_X - 72, RET_TOP_Y - 42, 144, 84, "slate", "cpuGroup", 12);
  box("registerInner", REG_X - 62, RET_TOP_Y - 32, 124, 64, "ink", "cpuGroup", 8);
  box("regLed", REG_X - 72, RET_TOP_Y + 48, 144, 10, "slate", "cpuGroup", 5);

  // --- Selected 3-way Cache Set housing ---
  box("cacheShadow", CACHE_X + 14, CACHE_Y + 16, CACHE_W, CACHE_H, "block", undefined, 26);
  box("case", CACHE_X, CACHE_Y, CACHE_W, CACHE_H, "ink", undefined, 26);
  label("cacheName", "CACHE SET", 412, CACHE_Y + 52, 48, "paper");
  // Bottom fill write-port collar directly aligned with DATA_X / MEM_OUT_X
  box("fillPort", DATA_X - 24, CACHE_BOT_Y - 10, 48, 20, "slate", undefined, 6);

  // Three ways with parallel comparators, tags, dividers, payloads, and physical output gates
  for (let i = 0; i < 3; i++) {
    const y = ROW_Y[i];
    box("row" + i, 266, y - 54, 598, 108, "slate", undefined, 12);
    // Comparator probe linking comparator to tag cell
    box("probeLink" + i, COMP_X + 30, y - 6, 32, 12, "ink", undefined, 4);
    // Parallel comparator chassis + mechanical symbol bars (= or X)
    group("comp" + i, { x: COMP_X * u, y: y * u });
    box("compBox" + i, -34, -34, 68, 68, "ink", "comp" + i, 12);
    group("compBarA" + i, { parent: "comp" + i, x: 0, y: -9 * u, rotate: 0 });
    box("compBarAShape" + i, -18, -4, 36, 8, "slate", "compBarA" + i, 4);
    group("compBarB" + i, { parent: "comp" + i, x: 0, y: 9 * u, rotate: 0 });
    box("compBarBShape" + i, -18, -4, 36, 8, "slate", "compBarB" + i, 4);

    // Tag faceplate
    box("tag" + i, TAG_X - 73, y - 38, 146, 76, "paper", undefined, 10);
    label("address" + i, i === 2 && mode === 3 ? "42" : ["08", "17", "31"][i], TAG_X, y, 48);
    // Thin structural divider (7u stroke, paired with 16u active traces for clear bold/thin line hierarchy)
    trace("divider" + i, [DIV_X, y - 32, DIV_X, y + 32], "ink", 7);

    // Stored payload (way 2 carries DATA_42 once mode === 3; in mode 2 it transitions after copy arrival)
    payload("stored" + i, DATA_X, y, i === 2 && mode === 3 ? DATA_42 : WAY_PATTERNS[i]);

    // Physical output gate at right edge of each way (jaws open vertically on HIT to release payload)
    box("gateChan" + i, 754, y - 16, 110, 32, "ink", undefined, 6);
    group("gateTop" + i, { x: GATE_X * u, y: (y - 21) * u });
    box("gateTopBody" + i, -16, -22, 32, 40, "ink", "gateTop" + i, 6);
    box("gateTopLed" + i, -10, 6, 20, 7, "slate", "gateTop" + i, 3);
    group("gateBot" + i, { x: GATE_X * u, y: (y + 21) * u });
    box("gateBotBody" + i, -16, -18, 32, 40, "ink", "gateBot" + i, 6);
    box("gateBotLed" + i, -10, -13, 20, 7, "slate", "gateBot" + i, 3);
  }

  // Helper to animate a comparator clamping for comparison, then resolving to match (=) or mismatch (X),
  // with explicit hold keyframes so colors never bleed before their causal trigger.
  const animateComparator = (i, tCompare, tResolve, matched) => {
    go("compBox" + i, "fill", T0, "ink", "step");
    go("compBox" + i, "fill", tCompare - 3, "ink", "step");
    go("compBox" + i, "fill", tCompare, "highlight", "smooth");
    go("compBox" + i, "fill", tResolve - 3, "highlight", "step");

    go("probeLink" + i, "fill", T0, "ink", "step");
    go("probeLink" + i, "fill", tCompare - 3, "ink", "step");
    go("probeLink" + i, "fill", tCompare, "highlight", "smooth");
    go("probeLink" + i, "fill", tResolve - 3, "highlight", "step");

    go("compBarAShape" + i, "fill", T0, "slate", "step");
    go("compBarAShape" + i, "fill", tCompare - 1, "slate", "step");
    go("compBarAShape" + i, "fill", tCompare, "ink", "step");
    go("compBarBShape" + i, "fill", T0, "slate", "step");
    go("compBarBShape" + i, "fill", tCompare - 1, "slate", "step");
    go("compBarBShape" + i, "fill", tCompare, "ink", "step");

    // Tactile clamp inward while comparing
    go("compBarA" + i, "y", tCompare, -9 * u, "step"); go("compBarA" + i, "y", tCompare + 4, -6 * u, "out");
    go("compBarB" + i, "y", tCompare, 9 * u, "step"); go("compBarB" + i, "y", tCompare + 4, 6 * u, "out");
    go("comp" + i, "scaleX", tCompare, 1, "step"); go("comp" + i, "scaleX", tCompare + 4, 1.07, "out"); go("comp" + i, "scaleX", tCompare + 9, 1, "smooth");
    go("comp" + i, "scaleY", tCompare, 1, "step"); go("comp" + i, "scaleY", tCompare + 4, 1.07, "out"); go("comp" + i, "scaleY", tCompare + 9, 1, "smooth");

    if (matched) {
      go("compBox" + i, "fill", tResolve, "teal", "smooth");
      go("probeLink" + i, "fill", tResolve, "teal", "smooth");
      go("compBarAShape" + i, "fill", tResolve - 1, "ink", "step");
      go("compBarAShape" + i, "fill", tResolve, "paper", "step");
      go("compBarBShape" + i, "fill", tResolve - 1, "ink", "step");
      go("compBarBShape" + i, "fill", tResolve, "paper", "step");
      go("compBarA" + i, "y", tResolve - 2, -6 * u, "step");
      go("compBarA" + i, "y", tResolve + 2, -9 * u, "out");
      go("compBarB" + i, "y", tResolve - 2, 6 * u, "step");
      go("compBarB" + i, "y", tResolve + 2, 9 * u, "out");
      go("compBarA" + i, "scaleX", tResolve, 1, "step"); go("compBarA" + i, "scaleX", tResolve + 4, 1.18, "out"); go("compBarA" + i, "scaleX", tResolve + 9, 1, "smooth");
      go("compBarB" + i, "scaleX", tResolve, 1, "step"); go("compBarB" + i, "scaleX", tResolve + 4, 1.18, "out"); go("compBarB" + i, "scaleX", tResolve + 9, 1, "smooth");
    } else {
      go("compBox" + i, "fill", tResolve, "accent", "smooth");
      go("probeLink" + i, "fill", tResolve, "accent", "smooth");
      go("compBarAShape" + i, "fill", tResolve - 1, "ink", "step");
      go("compBarAShape" + i, "fill", tResolve, "paper", "step");
      go("compBarBShape" + i, "fill", tResolve - 1, "ink", "step");
      go("compBarBShape" + i, "fill", tResolve, "paper", "step");
      go("compBarA" + i, "y", tResolve - 2, -6 * u, "step");
      go("compBarA" + i, "y", tResolve + 2, 0, "out");
      go("compBarB" + i, "y", tResolve - 2, 6 * u, "step");
      go("compBarB" + i, "y", tResolve + 2, 0, "out");
      go("compBarA" + i, "rotate", tResolve, 0, "step"); go("compBarA" + i, "rotate", tResolve + 5, 45, "out");
      go("compBarB" + i, "rotate", tResolve, 0, "step"); go("compBarB" + i, "rotate", tResolve + 5, -45, "out");
      // Output gate clamps tight on mismatch
      go("gateTopLed" + i, "fill", T0, "slate", "step");
      go("gateTopLed" + i, "fill", tResolve - 1, "slate", "step");
      go("gateTopLed" + i, "fill", tResolve, "accent", "step");
      go("gateBotLed" + i, "fill", T0, "slate", "step");
      go("gateBotLed" + i, "fill", tResolve - 1, "slate", "step");
      go("gateBotLed" + i, "fill", tResolve, "accent", "step");
      go("gateTop" + i, "y", tResolve, (ROW_Y[i] - 21) * u, "step"); go("gateTop" + i, "y", tResolve + 4, (ROW_Y[i] - 18) * u, "out");
      go("gateBot" + i, "y", tResolve, (ROW_Y[i] + 21) * u, "step"); go("gateBot" + i, "y", tResolve + 4, (ROW_Y[i] + 18) * u, "out");
    }
  };

  // --- Mode 1: Request 42 broadcasts to all 3 parallel comparators, holds legibly, misses, and drops to bypass ---
  if (mode === 1) {
    const tDispatch = atWord("asks", T0 + 10);
    const tAtSplitter = Math.max(tDispatch + 14, atWord("forty", tDispatch + 16));
    const tFanDone = tAtSplitter + 8;
    const tReject = Math.min(END - 24, Math.max(tFanDone + 22, atWord("none", tFanDone + 24)));
    const tBypassStart = tReject + 6;
    const tMissLand = Math.min(END - 6, tBypassStart + 14);
    emit("dispatch", tDispatch);
    emit("compare.start", tFanDone);
    emit("compare.miss", tReject);
    emit("miss.settled", tMissLand);

    // Subtle CPU dispatch impulse
    go("cpuGroup", "y", tDispatch, 0, "step"); go("cpuGroup", "y", tDispatch + 3, 5 * u, "out"); go("cpuGroup", "y", tDispatch + 8, 0, "smooth");
    go("cpuOutPort", "fill", T0, "slate", "step");
    go("cpuOutPort", "fill", tDispatch - 1, "slate", "step");
    go("cpuOutPort", "fill", tDispatch, "highlight", "step");
    go("cpuOutPort", "fill", tAtSplitter - 2, "highlight", "step");
    go("cpuOutPort", "fill", tAtSplitter + 4, "slate", "smooth");

    // Yellow request trace down trunk (filled capsule so no stroke crosses moving ticket text)
    fillPulse("reqTrunkPulse", REQ_X, CPU_OUT_Y, REQ_X, ROW_Y[1], "highlight", 14, tDispatch, tAtSplitter, tReject);
    // Parallel broadcast fan-out: tap + vertical spine + 3 simultaneous stroked branches into comparators
    fillPulse("tapPulse", REQ_X, ROW_Y[1], MANIFOLD_X, ROW_Y[1], "highlight", 14, tAtSplitter, tAtSplitter + 3, tReject + 6);
    fillPulse("spineUpPulse", MANIFOLD_X, ROW_Y[1], MANIFOLD_X, ROW_Y[0], "highlight", 14, tAtSplitter + 2, tAtSplitter + 5, tReject + 6);
    fillPulse("spineDnPulse", MANIFOLD_X, ROW_Y[1], MANIFOLD_X, ROW_Y[2], "highlight", 14, tAtSplitter + 2, tAtSplitter + 5, tReject + 6);
    for (let i = 0; i < 3; i++) {
      // Leave opacity at default 1 so compile's settle() hides the line while drawn=0 and shows it once drawn>0
      trace("branchPulse" + i, [MANIFOLD_X, ROW_Y[i], COMP_X - 34, ROW_Y[i]], "highlight", 16, undefined, { drawn: 0 });
      go("branchPulse" + i, "drawn", T0, 0, "step");
      go("branchPulse" + i, "drawn", tAtSplitter + 3, 0, "step");
      go("branchPulse" + i, "drawn", tFanDone, 1, "out");
      go("branchPulse" + i, "stroke", T0, "highlight", "step");
      go("branchPulse" + i, "stroke", tReject - 2, "highlight", "step");
      go("branchPulse" + i, "stroke", tReject + 1, "accent", "smooth");
      animateComparator(i, tFanDone, tReject, false);
    }

    // Miss bypass pulse down the left trunk after rejection
    fillPulse("missTrunkPulse", REQ_X, ROW_Y[1], REQ_X, MISS_Y, "accent", 14, tBypassStart, tMissLand);

    // Request ticket 42 travels strictly along REQ_X: CPU port -> set splitter -> miss junction
    ticket("request", REQ_X, 250);
    go("request", "opacity", T0, 0, "step");
    go("request", "opacity", tDispatch, 1, "step");
    followOrthogonal("request", [REQ_X, 250, REQ_X, ROW_Y[1]], tDispatch, tAtSplitter, "out");
    go("request", "y", tBypassStart, ROW_Y[1] * u, "step");
    go("request", "y", tMissLand, MISS_Y * u, "out");

    // MISS callout appears strictly as the bypass lands (96u = 2.0x label size for clean 2-tier hierarchy)
    label("miss", "MISS", 380, MISS_Y, 96, "accent", undefined, { opacity: 0 });
    go("miss", "opacity", T0, 0, "step");
    go("miss", "opacity", tMissLand - 3, 0, "step");
    go("miss", "opacity", tMissLand + 2, 1, "out");
    go("miss", "x", tMissLand - 3, 356 * u, "step");
    go("miss", "x", tMissLand + 3, 380 * u, "out");
  }

  // --- Mode 2 & 3: Connected Main Memory Bank below the cache ---
  let m3Timing = null;
  if (mode >= 2) {
    // Structural fetch and fill buses connecting Cache Set <-> Memory Bank
    group("memBuses", { opacity: 1 });
    rail("fetchRail", [REQ_X, MISS_Y, REQ_X, FETCH_Y, MEM_IN_X, FETCH_Y, MEM_IN_X, MEM_TOP_Y], "block", 22, "memBuses");
    rail("fillRail", [MEM_OUT_X, MEM_TOP_Y, MEM_OUT_X, CACHE_BOT_Y], "block", 22, "memBuses");

    // Unified Memory Bank group (slides smoothly up as a whole in mode 2)
    group("memoryBank", { x: 0, y: 0 });
    box("memoryShadow", 34, MEM_TOP_Y + 16, 952, 224, "block", "memoryBank", 24);
    box("memoryBody", 20, MEM_TOP_Y, 952, 224, "ink", "memoryBank", 24);
    label("memoryName", "MEMORY", 844, MEM_TOP_Y - 42, 48, "ink", "memoryBank");

    // 7 distinct memory slots; slot 4 is address 42 spanning x = 572..698 (center 635)
    const slotXs = [44, 176, 308, 440, 572, 718, 846];
    const slotWs = [114, 114, 114, 114, 126, 110, 108];
    for (let i = 0; i < 7; i++) {
      const sx = slotXs[i], sw = slotWs[i], cx = sx + sw / 2, isTarget = i === 4;
      box("slot" + i, sx, MEM_TOP_Y + 24, sw, 176, isTarget ? "teal" : "slate", "memoryBank", 10);
      const bars = MEM_PATTERNS[i];
      for (let k = 0; k < 3; k++) {
        const h = Math.round(bars[k] * 0.85);
        box("memBit" + i + "x" + k, cx - 34 + k * 25, MEM_TOP_Y + 72 - h / 2, 18, h, isTarget ? "paper" : "block", "memoryBank", 3);
      }
    }
    // Target slot 4 top intake (x=600) and copy-out (x=668) ports + persistent original label 42
    box("memInPort", MEM_IN_X - 16, MEM_TOP_Y - 8, 32, 16, "slate", "memoryBank", 4);
    box("memOutPort", MEM_OUT_X - 16, MEM_TOP_Y - 8, 32, 16, "teal", "memoryBank", 4);
    box("slot4Flash", 572, MEM_TOP_Y + 24, 126, 176, "highlight", "memoryBank", 10, { opacity: 0 });
    label("originalAddress", "42", MEM_CENTER_X, MEM_TOP_Y + 158, 48, "paper", "memoryBank");

    if (mode === 2) {
      const tMemReady = T0 + 16;
      const tFetchStart = Math.max(tMemReady + 2, atWord("address", tMemReady + 4));
      const tFetchArrive = Math.max(tFetchStart + 22, atWord("memory", tFetchStart + 24));
      const tCopyStart = Math.max(tFetchArrive + 6, atWord("copy", tFetchArrive + 8));
      const tCopyArrive = Math.min(END - 14, Math.max(tCopyStart + 26, atWord("tag", tCopyStart + 28)));
      const tTagWrite = tCopyArrive + 4;
      const tEvict = tCopyArrive - 10;
      emit("memory.ready", tMemReady);
      emit("fetch.start", tFetchStart);
      emit("fetch.arrive", tFetchArrive);
      emit("copy.start", tCopyStart);
      emit("copy.mid", Math.round((tCopyStart + tCopyArrive) / 2));
      emit("copy.arrive", tCopyArrive);
      emit("cache.write", tTagWrite);

      // Unified memory drawer slides up smoothly into place; buses connect as it docks
      go("memoryBank", "y", T0, 150 * u, "step");
      go("memoryBank", "y", tMemReady, 0, "out");
      go("memBuses", "opacity", T0, 0, "step");
      go("memBuses", "opacity", tMemReady - 6, 0, "step");
      go("memBuses", "opacity", tMemReady, 1, "smooth");

      // Active yellow fetch pulse segments (filled capsules under moving 42 ticket)
      const fetchPts = [REQ_X, MISS_Y, REQ_X, FETCH_Y, MEM_IN_X, FETCH_Y, MEM_IN_X, MEM_TOP_Y];
      const leg1End = Math.round(lerp(tFetchStart, tFetchArrive, 0.1));
      const leg2End = Math.round(lerp(tFetchStart, tFetchArrive, 0.82));
      fillPulse("fetchPulse1", REQ_X, MISS_Y, REQ_X, FETCH_Y, "highlight", 14, tFetchStart, leg1End, tCopyStart + 4);
      fillPulse("fetchPulse2", REQ_X, FETCH_Y, MEM_IN_X, FETCH_Y, "highlight", 14, leg1End, leg2End, tCopyStart + 4);
      fillPulse("fetchPulse3", MEM_IN_X, FETCH_Y, MEM_IN_X, MEM_TOP_Y, "highlight", 14, leg2End, tFetchArrive, tCopyStart + 4);

      // Request ticket 42 continues from Beat 1's miss junction strictly along fetchRail into slot 4's intake port
      ticket("request", REQ_X, MISS_Y);
      followOrthogonal("request", fetchPts, tFetchStart, tFetchArrive, "out");
      go("request", "opacity", tFetchArrive, 1, "step");
      go("request", "opacity", tFetchArrive + 4, 0, "smooth");

      // Slot 4 acknowledges arrival strictly on contact; original stays completely intact in memory!
      go("memInPort", "fill", T0, "slate", "step");
      go("memInPort", "fill", tFetchArrive - 3, "slate", "step");
      go("memInPort", "fill", tFetchArrive - 1, "highlight", "step");
      go("memInPort", "fill", tCopyStart + 2, "highlight", "step");
      go("memInPort", "fill", tCopyStart + 8, "slate", "smooth");
      go("slot4Flash", "opacity", T0, 0, "step");
      go("slot4Flash", "opacity", tFetchArrive - 2, 0, "step");
      go("slot4Flash", "opacity", tFetchArrive + 2, 0.35, "out");
      go("slot4Flash", "opacity", tCopyStart + 6, 0, "smooth");

      // Bold stroked teal fill trace climbs the connected fill bus straight into Way 2's bottom write port
      trace("fillTrace", [MEM_OUT_X, MEM_TOP_Y, MEM_OUT_X, CACHE_BOT_Y], "teal", 16, undefined, { drawn: 0 });
      go("fillTrace", "drawn", T0, 0, "step");
      go("fillTrace", "drawn", tCopyStart, 0, "step");
      go("fillTrace", "drawn", tCopyArrive - 4, 1, "smooth");
      go("fillPort", "fill", T0, "slate", "step");
      go("fillPort", "fill", tCopyArrive - 10, "slate", "step");
      go("fillPort", "fill", tCopyArrive - 6, "teal", "smooth");

      // Copy of DATA_42 lifts out of slot 4 onto the connected fill bus at x=MEM_OUT_X (= DATA_X = 668) straight into Way 2
      payload("copy", MEM_OUT_X, MEM_TOP_Y, DATA_42, undefined, { opacity: 0 });
      go("copy", "opacity", T0, 0, "step");
      go("copy", "opacity", tCopyStart, 1, "step");
      followOrthogonal("copy", [MEM_OUT_X, MEM_TOP_Y, DATA_X, ROW_Y[2]], tCopyStart, tCopyArrive, "smooth");
      // Mechanical seating squash-settle on arrival in Way 2
      go("copy", "scaleX", tCopyArrive - 1, 1, "step"); go("copy", "scaleX", tCopyArrive + 2, 1.08, "out"); go("copy", "scaleX", tCopyArrive + 6, 1, "smooth");
      go("copy", "scaleY", tCopyArrive - 1, 1, "step"); go("copy", "scaleY", tCopyArrive + 2, 0.92, "out"); go("copy", "scaleY", tCopyArrive + 6, 1, "smooth");

      // Old Way 2 payload (31's center spire) clears right as the incoming copy enters the write port
      go("stored2", "opacity", tEvict, 1, "step");
      go("stored2", "opacity", tCopyArrive - 3, 0, "smooth");
      go("stored2", "scaleY", tEvict, 1, "step");
      go("stored2", "scaleY", tCopyArrive - 3, 0.35, "in");

      // Saved DATA_42 replaces copy seamlessly in Way 2 AFTER arrival
      payload("saved2", DATA_X, ROW_Y[2], DATA_42, undefined, { opacity: 0 });
      go("saved2", "opacity", T0, 0, "step");
      go("saved2", "opacity", tTagWrite, 1, "step");
      go("copy", "opacity", tTagWrite, 1, "step");
      go("copy", "opacity", tTagWrite + 2, 0, "step");

      // Tag 2 updates from "31" to "42" strictly AFTER copy arrival with a write-enable highlight flash
      go("address2", "text", T0, "31", "step");
      go("address2", "text", tTagWrite, "42", "step");
      go("tag2", "fill", T0, "paper", "step");
      go("tag2", "fill", tTagWrite - 1, "paper", "step");
      go("tag2", "fill", tTagWrite, "highlight", "step");
      go("tag2", "fill", tTagWrite + 4, "highlight", "step");
      go("tag2", "fill", tTagWrite + 14, "paper", "smooth");
    }

    if (mode === 3) {
      // Repeat lookup timed cleanly to narration: brisker parallel compare -> match opens Gate 2 + shows HIT -> return -> latch
      const tRepDispatch = atWord("forty", T0 + 18);
      const tTagWord = atWord("tag", tRepDispatch + 18);
      const tRepAtSplitter = Math.max(tRepDispatch + 12, tTagWord - 2);
      const tRepFanDone = tRepAtSplitter + 5;
      // Brisker compare hold (12 frames) than Beat 1's readable first-time hold (>=22 frames), landing on "matches"
      const tMatch = Math.min(END - 56, Math.max(tRepFanDone + 10, Math.min(tRepFanDone + 14, atWord("matches", tRepFanDone + 8))));
      const tGateOpen = tMatch + 4;
      const tHitShow = tMatch + 4; // HIT appears when matching causes release, NOT after data arrives!
      const tReturnStart = Math.max(tGateOpen + 6, Math.min(tGateOpen + 20, atWord("returns", tGateOpen + 6)));
      const tReturnArrive = Math.min(END - 10, Math.max(tReturnStart + 36, atWord("processor", tReturnStart + 36)));
      const tLatch = tReturnArrive + 4;
      m3Timing = { tReturnArrive, tLatch };
      emit("repeat.dispatch", tRepDispatch);
      emit("repeat.compare", tRepFanDone);
      emit("compare.match", tMatch);
      emit("gate.open", tGateOpen);
      emit("hit.show", tHitShow);
      emit("return.start", tReturnStart);
      emit("return.mid", Math.round((tReturnStart + tReturnArrive) / 2));
      emit("return.arrive", tReturnArrive);
      emit("register.latch", tLatch);

      // Brisk CPU dispatch impulse
      go("cpuGroup", "y", tRepDispatch, 0, "step"); go("cpuGroup", "y", tRepDispatch + 2, 4 * u, "out"); go("cpuGroup", "y", tRepDispatch + 6, 0, "smooth");
      go("cpuOutPort", "fill", T0, "slate", "step");
      go("cpuOutPort", "fill", tRepDispatch - 1, "slate", "step");
      go("cpuOutPort", "fill", tRepDispatch, "highlight", "step");
      go("cpuOutPort", "fill", tRepAtSplitter, "highlight", "step");
      go("cpuOutPort", "fill", tRepAtSplitter + 5, "slate", "smooth");

      // Fast yellow request broadcast to all 3 comparators in parallel
      fillPulse("repTrunkPulse", REQ_X, CPU_OUT_Y, REQ_X, ROW_Y[1], "highlight", 14, tRepDispatch, tRepAtSplitter, tMatch + 4);
      fillPulse("repTapPulse", REQ_X, ROW_Y[1], MANIFOLD_X, ROW_Y[1], "highlight", 14, tRepAtSplitter, tRepAtSplitter + 2, tMatch + 4);
      fillPulse("repSpineUp", MANIFOLD_X, ROW_Y[1], MANIFOLD_X, ROW_Y[0], "highlight", 14, tRepAtSplitter + 1, tRepAtSplitter + 4, tMatch + 4);
      fillPulse("repSpineDn", MANIFOLD_X, ROW_Y[1], MANIFOLD_X, ROW_Y[2], "highlight", 14, tRepAtSplitter + 1, tRepAtSplitter + 4, tMatch + 4);
      for (let i = 0; i < 3; i++) {
        trace("repBranch" + i, [MANIFOLD_X, ROW_Y[i], COMP_X - 34, ROW_Y[i]], "highlight", 16, undefined, { drawn: 0 });
        go("repBranch" + i, "drawn", T0, 0, "step");
        go("repBranch" + i, "drawn", tRepAtSplitter + 2, 0, "step");
        go("repBranch" + i, "drawn", tRepFanDone, 1, "out");
        go("repBranch" + i, "stroke", T0, "highlight", "step");
        go("repBranch" + i, "stroke", tMatch - 2, "highlight", "step");
        go("repBranch" + i, "stroke", tMatch + 1, i === 2 ? "teal" : "accent", "smooth");
        animateComparator(i, tRepFanDone, tMatch, i === 2);
      }

      // Repeat ticket 42 travels CPU -> set splitter and is absorbed into the match
      ticket("repeat", REQ_X, 250);
      go("repeat", "opacity", T0, 0, "step");
      go("repeat", "opacity", tRepDispatch, 1, "step");
      followOrthogonal("repeat", [REQ_X, 250, REQ_X, ROW_Y[1]], tRepDispatch, tRepAtSplitter, "out");
      go("repeat", "opacity", tMatch, 1, "step");
      go("repeat", "opacity", tMatch + 4, 0, "smooth");

      // Way 2 tag confirms match + Gate 2 physically slides OPEN to release payload
      go("tag2", "fill", T0, "paper", "step");
      go("tag2", "fill", tMatch - 1, "paper", "step");
      go("tag2", "fill", tMatch, "highlight", "step");
      go("tag2", "fill", tMatch + 4, "highlight", "step");
      go("tag2", "fill", tMatch + 12, "paper", "smooth");
      go("gateChan2", "fill", T0, "ink", "step");
      go("gateChan2", "fill", tGateOpen - 2, "ink", "step");
      go("gateChan2", "fill", tGateOpen + 1, "teal", "smooth");
      go("gateTopLed2", "fill", T0, "slate", "step");
      go("gateTopLed2", "fill", tGateOpen - 1, "slate", "step");
      go("gateTopLed2", "fill", tGateOpen, "teal", "step");
      go("gateBotLed2", "fill", T0, "slate", "step");
      go("gateBotLed2", "fill", tGateOpen - 1, "slate", "step");
      go("gateBotLed2", "fill", tGateOpen, "teal", "step");
      go("gateTop2", "y", tMatch, (ROW_Y[2] - 21) * u, "step");
      go("gateTop2", "y", tGateOpen + 4, (ROW_Y[2] - 40) * u, "out");
      go("gateBot2", "y", tMatch, (ROW_Y[2] + 21) * u, "step");
      go("gateBot2", "y", tGateOpen + 4, (ROW_Y[2] + 40) * u, "out");

      // HIT appears right when Way 2 matches and opens Gate 2 (before data reaches CPU!)
      label("hit", "HIT", 640, 248, 96, "teal", undefined, { opacity: 0 });
      go("hit", "opacity", T0, 0, "step");
      go("hit", "opacity", tHitShow - 2, 0, "step");
      go("hit", "opacity", tHitShow + 2, 1, "out");
      go("hit", "y", tHitShow - 2, 264 * u, "step");
      go("hit", "y", tHitShow + 3, 248 * u, "out");

      // Bold stroked teal return bus trace aligned strictly with Way 2 (ROW_Y[2] = 796) -> RET_X (946) -> RET_TOP_Y (121) -> CPU port (396)
      const returnTracePts = [CACHE_X + CACHE_W - 22, ROW_Y[2], RET_X, ROW_Y[2], RET_X, RET_TOP_Y, 396, RET_TOP_Y];
      trace("returnTrace", returnTracePts, "teal", 16, undefined, { drawn: 0 });
      go("returnTrace", "drawn", T0, 0, "step");
      go("returnTrace", "drawn", tReturnStart, 0, "step");
      go("returnTrace", "drawn", tReturnArrive - 2, 1, "smooth");

      // Cached payload leaves Way 2 through open Gate 2 strictly along the return rail centerlines into CPU register (REG_X, RET_TOP_Y)
      const answerPts = [DATA_X, ROW_Y[2], RET_X, ROW_Y[2], RET_X, RET_TOP_Y, REG_X, RET_TOP_Y];
      payload("answer", DATA_X, ROW_Y[2], DATA_42, undefined, { opacity: 0 });
      go("answer", "opacity", T0, 0, "step");
      go("answer", "opacity", tReturnStart, 1, "step");
      followOrthogonal("answer", answerPts, tReturnStart, tReturnArrive, "smooth");
      go("answer", "scaleX", tReturnArrive - 8, 1, "step"); go("answer", "scaleX", tReturnArrive, 0.78, "out");
      go("answer", "scaleY", tReturnArrive - 8, 1, "step"); go("answer", "scaleY", tReturnArrive, 0.78, "out");

      // CPU receiving register shutters open to receive answer, then latch closed with teal status & subtle recoil
      go("cpuInPort", "fill", T0, "slate", "step");
      go("cpuInPort", "fill", tReturnArrive - 6, "slate", "step");
      go("cpuInPort", "fill", tReturnArrive - 4, "teal", "step");
      go("regLed", "fill", T0, "slate", "step");
      go("regLed", "fill", tLatch - 2, "slate", "step");
      go("regLed", "fill", tLatch + 1, "teal", "smooth");
      go("cpuGroup", "x", tReturnArrive, 0, "step"); go("cpuGroup", "x", tReturnArrive + 3, -5 * u, "out"); go("cpuGroup", "x", tReturnArrive + 9, 0, "smooth");
    }
  }

  // CPU register mechanical shutter jaws rendered on top so they physically frame the latched payload
  group("regJawTop", { x: REG_X * u, y: (RET_TOP_Y - 38) * u });
  box("regJawTopBar", -52, -4, 104, 8, "paper", "regJawTop", 3);
  group("regJawBot", { x: REG_X * u, y: (RET_TOP_Y + 38) * u });
  box("regJawBotBar", -52, -4, 104, 8, "paper", "regJawBot", 3);
  if (m3Timing) {
    const { tReturnArrive, tLatch } = m3Timing;
    // Open jaws as answer approaches CPU, then clamp onto seated payload
    go("regJawTop", "y", tReturnArrive - 8, (RET_TOP_Y - 38) * u, "step");
    go("regJawTop", "y", tReturnArrive - 2, (RET_TOP_Y - 46) * u, "out");
    go("regJawTop", "y", tLatch, (RET_TOP_Y - 33) * u, "out");
    go("regJawBot", "y", tReturnArrive - 8, (RET_TOP_Y + 38) * u, "step");
    go("regJawBot", "y", tReturnArrive - 2, (RET_TOP_Y + 46) * u, "out");
    go("regJawBot", "y", tLatch, (RET_TOP_Y + 33) * u, "out");
    go("regJawTopBar", "fill", T0, "paper", "step");
    go("regJawTopBar", "fill", tLatch - 2, "paper", "step");
    go("regJawTopBar", "fill", tLatch + 1, "teal", "smooth");
    go("regJawBotBar", "fill", T0, "paper", "step");
    go("regJawBotBar", "fill", tLatch - 2, "paper", "step");
    go("regJawBotBar", "fill", tLatch + 1, "teal", "smooth");
  }
end
`;
const SCENES = [
  ["The processor asks for address forty two. None of these cache tags match.", `${MACHINE}\n@0-8 enter=none\nrun memory r mode=1 w=1000 h=1450\ncamera zoom=1`],
  ["Fetch that address from memory, then save a copy beside its tag in the cache.", `${MACHINE}\n@0-8 carry move=10\nrun memory r mode=2 w=1000 h=1450\ncamera zoom=1`],
  ["Ask for forty two again. The tag matches, and cached data returns straight to the processor.", `${MACHINE}\n@0-8 carry move=10\nrun memory r mode=3 w=1000 h=1450\ncamera zoom=1`],
] as const;

async function compileShowcase() {
  const theme = themeFrom("flat");
  const measure = fontMeasure(theme);
  const parts = [];
  let previous: Awaited<ReturnType<typeof build>>["handoff"];
  for (const [i, [narration, source]] of SCENES.entries()) {
    const timing = estimate(narration);
    const ctx: CompileContext = {
      fps: FPS, width: FRAME.width, height: FRAME.height, frames: Math.ceil(timing.seconds * FPS) + 20,
      words: timing.words.map((w) => ({ start: w.start })), theme, measure: measureText, kits: KITS, features: FEATURES,
    };
    const part = await build(source, { measure, ctx, previous, words: timing.words.map((w) => w.text), features: FEATURES });
    assert.deepEqual(part.problems, [], `s${i + 1} problems: ${JSON.stringify(part.problems)}`);
    assert.ok(part.scene && part.handoff);
    previous = part.handoff;
    parts.push({ part, scene: part.scene, timing });
  }
  const placed: Placed[] = parts.map(({ scene, timing }, i) => ({ id: `s${i + 1}`, scene, theme, spoken: { id: `s${i + 1}`, seconds: scene.frames / FPS, words: timing.words } }));
  const laid = layOut(placed, "flat", FRAME, [], [], "A cache lookup", true);
  return { theme, parts, laid };
}

let showcase: ReturnType<typeof compileShowcase> | undefined;
const buildShowcase = () => showcase ??= compileShowcase();

test("styles/flat.json is a world that composes its frames and teaches it in the scene guide", () => {
  const raw = JSON.parse(readFileSync(new URL("../styles/flat.json", import.meta.url), "utf8"));
  const checked = checkStyleFile(raw, fontBook());
  assert.equal(checked.style.line.pen, "vector");
  assert.equal(checked.style.fill.kind, "solid");
  assert.equal(checked.style.motion.feel, "springy");
  assert.equal(checked.style.caption?.kind, "plain", "a caption band is not the default");
  assert.ok(!KITS.some(kit => Object.hasOwn(kit.kinds ?? {}, "icon")), "no icon pack");

  const theme = themeFrom("flat");
  const world = resolveWorld(raw.design.world, checked.design, raw.palette);
  assert.deepEqual(worldOf(theme, { styleWorlds: true }), world);
  assert.equal(world.space, "stage");
  assert.equal(world.transition.mode, "cut", "no camera flourish between unrelated scenes by default");
  assert.ok(world.transforms.includes("morph") && world.transforms.includes("growFrom") && world.transforms.includes("split"));
  assert.equal(world.camera.feel, "snappy");
  assert.equal(world.camera.drift, 0, "a reading hold need not drift");
  assert.equal(world.pointing.mode, "react");
  assert.deepEqual(pointingOf(theme, { styleWorlds: true }), world.pointing);

  // How a frame is put together: off to one side, running past the edge, built up beat by beat.
  assert.equal(world.compose?.anchor, undefined, "the idea chooses the layout");
  assert.equal(world.compose?.bleed, true);
  assert.equal(world.compose?.build, undefined, "the idea chooses how a beat develops");
  // The depth field is offered for a scene to choose, never laid down by default.
  assert.equal(world.backdrop, undefined);
  assert.deepEqual(world.compose?.backdrops, ["depth"]);
  assert.equal(cameraStyleOf(world)?.bleed, true, "the camera lets subjects run off the frame");
  for (const note of world.compose?.notes ?? []) assert.doesNotMatch(note, /\bicons?\b|caption/i, `no ready-made pictures or caption bands in the tendencies: ${note}`);

  // Bold lines, room to breathe, words kept few.
  assert.ok(world.rules.lineWeight.boldThinRatio >= 2.5);
  assert.ok(world.rules.fullness.minEmptyShare >= 0.25 && world.rules.fullness.maxItems >= 6);
  assert.ok(world.text.maxWordsPerFrame <= 12);
  assert.ok(world.pacing.holdFrames >= world.rules.pacingMinHoldFrames);

  for (const bed of world.sound.beds ?? []) assert.ok(KIT.music[bed], `missing music bed: ${bed}`);
  for (const cue of world.sound.cues ?? []) assert.ok(KIT.sfx[cue], `missing sfx cue: ${cue}`);
  assert.match(worldSoundNote(world), /whoosh/);

  const summary = worldText(theme, { styleWorlds: true });
  assert.ok(Buffer.byteLength(summary) <= 250, `worldText too long: ${Buffer.byteLength(summary)}B`);
  assert.match(summary, /stage space/);
  assert.match(summary, /flow cut/);

  // The writer reads the composing rules in its scene language guide, and only with worlds on.
  const guide = languagePrompt({ ctx: { fps: FPS, width: FRAME.width, height: FRAME.height, frames: 90, theme, kits: KITS, features: { styleWorlds: true } } });
  assert.match(guide, /# How this style composes a frame/);
  assert.match(guide, /The idea decides/);
  assert.match(guide, /`backdrop depth`/);
  assert.match(guide, /`program` draws and animates it/);
  assert.equal(composeGuide(theme, { styleWorlds: false }), "");
  const off = languagePrompt({ ctx: { fps: FPS, width: FRAME.width, height: FRAME.height, frames: 90, theme, kits: KITS, features: { styleWorlds: false } } });
  assert.doesNotMatch(off, /# How this style composes a frame/);
});

test("one address misses in parallel, copies from memory along connected buses, then hits and returns", async () => {
  const { theme, parts, laid } = await buildShowcase();
  const [miss, fetch, hit] = parts.map(p => p.scene);
  for (const scene of [miss!, fetch!, hit!]) assert.equal(scene.backdrop, undefined);

  // Beat 1: Parallel comparison across all 3 ways with readable hold before miss rejection
  const mDispatch = eventAt(miss!, "dispatch");
  const mCompStart = eventAt(miss!, "compare.start");
  const mCompMiss = eventAt(miss!, "compare.miss");
  const mSettled = eventAt(miss!, "miss.settled");
  assert.ok(mDispatch < mCompStart && mCompStart < mCompMiss && mCompMiss < mSettled, "beat 1 causal event order");
  const firstCompareHold = mCompMiss - mCompStart;
  assert.ok(firstCompareHold >= 18, `first parallel comparison needs a readable hold, got ${firstCompareHold} frames`);
  for (let i = 0; i < 3; i++) {
    assert.equal(at(miss!, mDispatch + 4, `r.compBox${i}`)!.props.fill, theme.colors.ink, `way ${i} stays idle before fan-out arrives`);
    assert.equal(at(miss!, mCompStart + 4, `r.compBox${i}`)!.props.fill, theme.colors.highlight, `way ${i} compares in parallel`);
    assert.equal(at(miss!, mCompMiss + 6, `r.compBox${i}`)!.props.fill, theme.colors.accent, `way ${i} rejects on miss`);
    assert.equal(Math.abs(Number(at(miss!, mCompMiss + 6, `r.compBarA${i}`)!.props.rotate)), 45, `way ${i} comparator forms X on miss`);
    assert.equal(at(miss!, mCompMiss + 6, `r.branchPulse${i}`)!.props.drawn, 1, `way ${i} parallel branch trace drew`);
  }
  assert.equal(at(miss!, mCompMiss, "r.miss")!.props.opacity, 0, "MISS waits until bypass lands");
  assert.equal(at(miss!, miss!.frames - 1, "r.miss")!.props.opacity, 1);
  assert.equal(at(miss!, miss!.frames - 1, "r.address2")!.props.text, "31");

  // Beat 2: Connected fetch + vertical fill bus; tag & payload update AFTER arrival; original stays in memory
  const fFetchArrive = eventAt(fetch!, "fetch.arrive");
  const fCopyStart = eventAt(fetch!, "copy.start");
  const fCopyMid = eventAt(fetch!, "copy.mid");
  const fCopyArrive = eventAt(fetch!, "copy.arrive");
  const fCacheWrite = eventAt(fetch!, "cache.write");
  assert.ok(fFetchArrive < fCopyStart && fCopyStart < fCopyArrive && fCopyArrive < fCacheWrite, "beat 2 causal event order");
  // Before arrival: way 2 still holds old tag "31" and old payload
  assert.equal(at(fetch!, fCopyMid, "r.address2")!.props.text, "31", "tag stays 31 until copy arrives");
  assert.equal(at(fetch!, fCopyMid, "r.saved2")!.props.opacity, 0, "new payload waits for copy arrival");
  // Connected vertical fill bus: copy rises straight up with constant x matching saved2
  const savedX = Number(at(fetch!, fCacheWrite + 2, "r.saved2")!.props.x);
  for (let f = fCopyStart; f <= fCopyArrive; f++) {
    const cx = Number(at(fetch!, f, "r.copy")!.props.x);
    assert.ok(Math.abs(cx - savedX) < 1.5, `copy drifted off vertical fill bus at frame ${f}: x=${cx} vs ${savedX}`);
  }
  assert.ok(Number(at(fetch!, fCopyStart, "r.copy")!.props.y) > Number(at(fetch!, fCopyArrive, "r.copy")!.props.y), "copy rises out of memory along fill bus");
  // After arrival: BOTH tag and payload update, while original 42 remains intact in memory
  assert.equal(at(fetch!, fCacheWrite + 2, "r.fillTrace")!.props.drawn, 1, "connected fill bus trace drew into cache");
  assert.equal(at(fetch!, fCacheWrite + 2, "r.address2")!.props.text, "42", "tag updates to 42 after arrival");
  assert.equal(at(fetch!, fCacheWrite + 2, "r.saved2")!.props.opacity, 1, "new payload stored after arrival");
  assert.equal(at(fetch!, fCacheWrite + 2, "r.stored2")!.props.opacity, 0, "old payload evicted");
  for (const f of [fFetchArrive, fCopyMid, fetch!.frames - 1]) {
    assert.equal(at(fetch!, f, "r.originalAddress")!.props.text, "42", "original 42 stays in memory");
    assert.equal(Number(at(fetch!, f, "r.slot4")!.props.opacity ?? 1), 1, "original memory slot remains intact");
  }

  // Beat 3: Faster repeat compare -> match opens Gate 2 & shows HIT immediately -> orthogonal return -> register latch
  const hCompStart = eventAt(hit!, "repeat.compare");
  const hMatch = eventAt(hit!, "compare.match");
  const hGateOpen = eventAt(hit!, "gate.open");
  const hHitShow = eventAt(hit!, "hit.show");
  const hRetStart = eventAt(hit!, "return.start");
  const hRetArrive = eventAt(hit!, "return.arrive");
  const hLatch = eventAt(hit!, "register.latch");
  assert.ok(hCompStart < hMatch && hMatch < hGateOpen && hGateOpen < hRetStart && hRetStart < hRetArrive && hRetArrive < hLatch, "beat 3 causal event order");
  assert.ok(hMatch - hCompStart < firstCompareHold, `repeat comparison (${hMatch - hCompStart}f) should be brisker than first (${firstCompareHold}f)`);
  // HIT appears right when matching opens Gate 2, well BEFORE data arrives at CPU
  assert.ok(hHitShow < hRetArrive - 15, `HIT (${hHitShow}) must appear on match/release before return arrival (${hRetArrive})`);
  assert.equal(at(hit!, hHitShow + 3, "r.hit")!.props.opacity, 1, "HIT is visible when matching releases data");
  assert.equal(at(hit!, hHitShow + 3, "r.compBox2")!.props.fill, theme.colors.teal, "way 2 comparator matches in teal");
  assert.equal(at(hit!, hHitShow + 3, "r.compBox0")!.props.fill, theme.colors.accent, "way 0 still rejects in parallel");
  assert.equal(at(hit!, hHitShow + 3, "r.compBox1")!.props.fill, theme.colors.accent, "way 1 still rejects in parallel");
  assert.ok(
    Number(at(hit!, hGateOpen + 4, "r.gateTop2")!.props.y) < Number(at(hit!, hMatch, "r.gateTop2")!.props.y) - 10,
    "way 2 output gate physically slides open on match",
  );
  // Orthogonal return bus alignment: answer NEVER cuts diagonally off the bus
  const way2Y = Number(at(hit!, hRetStart, "r.answer")!.props.y);
  const regX = Number(at(hit!, hRetArrive, "r.answer")!.props.x);
  const regY = Number(at(hit!, hRetArrive, "r.answer")!.props.y);
  const retRailX = Number(at(hit!, Math.round((hRetStart + hRetArrive) / 2), "r.answer")!.props.x);
  assert.ok(way2Y > regY + 300, "cached data travels upward from way 2 to CPU");
  for (let f = hRetStart; f <= hRetArrive; f++) {
    const ax = Number(at(hit!, f, "r.answer")!.props.x);
    const ay = Number(at(hit!, f, "r.answer")!.props.y);
    const onBottomLeg = Math.abs(ay - way2Y) < 1.5;
    const onVerticalLeg = Math.abs(ax - retRailX) < 1.5;
    const onTopLeg = Math.abs(ay - regY) < 1.5;
    assert.ok(onBottomLeg || onVerticalLeg || onTopLeg, `answer moved diagonally off return bus at frame ${f}: (${ax.toFixed(1)}, ${ay.toFixed(1)})`);
  }
  assert.equal(at(hit!, hLatch + 4, "r.returnTrace")!.props.drawn, 1, "return bus trace drew to CPU");
  assert.ok(Math.abs(Number(at(hit!, hLatch + 4, "r.answer")!.props.x) - regX) < 1.5);
  assert.equal(at(hit!, hLatch + 6, "r.regLed")!.props.fill, theme.colors.teal, "CPU register latches in teal");
  assert.equal(at(hit!, hit!.frames - 1, "r.address2")!.props.text, "42");
  assert.equal((hit as ContinuousScene).transition?.mode, "carry");
  assert.equal(laid.timeline.clips.length, 3);

  // Readability & craft checks across every beat
  for (const [i, scene] of parts.map(p => p.scene).entries()) {
    for (let f = 0; f < scene.frames; f += 2) {
      for (const word of inventory(scene, f).filter(t => t.opacity >= 0.6 && t.kind === "text")) {
        assert.ok(word.size! >= FRAME.width * 0.03, `s${i + 1} frame ${f}: ${word.id} is too small`);
        assert.ok(word.box.x0 >= 0 && word.box.x1 <= FRAME.width && word.box.y0 >= 0 && word.box.y1 <= FRAME.height * 0.84, `s${i + 1} frame ${f}: ${word.id} leaves the reading area`);
      }
      const craft = measureCraftFrame(scene, f, `s${i + 1}`, f / FPS, theme, FEATURES);
      assert.equal(craft.metrics.labelCrossings, 0, `s${i + 1} frame ${f}: ${JSON.stringify(craft.issues.filter(x => x.rule === "label-crossing"))}`);
    }
    const craft = measureCraftFrame(scene, scene.frames - 10, `s${i + 1}`, 0, theme, FEATURES);
    assert.ok(craft.metrics.subjectCoverage >= 1 / 3);
    assert.ok(craft.metrics.textTiers <= 3);
    assert.deepEqual(craft.issues, [], `s${i + 1} settled craft issues: ${JSON.stringify(craft.issues)}`);
  }
});

test("renders sequential stills of live motion and settled states (and optional GIF proof)", async () => {
  const { theme, parts, laid } = await buildShowcase();
  const stillsDir = join(tempDir, "stills");
  mkdirSync(stillsDir, { recursive: true });
  const inputProps = { timeline: laid.timeline, scenes: {}, imageCredits: {} };
  const serveUrl = await bundled(resolve(import.meta.dirname, "../video/index.ts"));
  const { openBrowser, renderStill, selectComposition } = await import("@remotion/renderer");
  const browser = await openBrowser("chrome", { browserExecutable: process.env.OPENSOURCEBOOK_CHROME ?? null, chromiumOptions: { gl: "angle" } });
  try {
    const composition = await selectComposition({ serveUrl, id: "OpenSourcebook", inputProps, puppeteerInstance: browser });
    const [c1, c2, c3] = laid.timeline.clips;
    const [s1, s2, s3] = parts.map(p => p.scene);
    const clipFrame = (clip: typeof c1, local: number) => clip!.from + Math.max(0, Math.min(clip!.frames - 1, local));
    const settle = (clip: typeof c1) => clip!.from + clip!.frames - 10;

    // 12 sequential stills capturing live causal motion across time as well as settled outcomes
    const targets: { name: string; frame: number }[] = [
      { name: "20-s1-dispatch.png", frame: clipFrame(c1, Math.round((eventAt(s1!, "dispatch") + eventAt(s1!, "compare.start")) / 2)) },
      { name: "21-s1-parallel-compare.png", frame: clipFrame(c1, eventAt(s1!, "compare.start") + 8) },
      { name: "22-s1-miss-reject.png", frame: clipFrame(c1, eventAt(s1!, "compare.miss") + 10) },
      { name: "23-s1-miss-settled.png", frame: settle(c1) },
      { name: "24-s2-fetch-rail.png", frame: clipFrame(c2, Math.round((eventAt(s2!, "fetch.start") + eventAt(s2!, "fetch.arrive")) / 2)) },
      { name: "25-s2-copy-fill-bus.png", frame: clipFrame(c2, eventAt(s2!, "copy.mid")) },
      { name: "26-s2-cache-write.png", frame: clipFrame(c2, eventAt(s2!, "cache.write") + 2) },
      { name: "27-s2-saved-settled.png", frame: settle(c2) },
      { name: "28-s3-repeat-compare.png", frame: clipFrame(c3, eventAt(s3!, "repeat.compare") + 4) },
      { name: "29-s3-match-hit-gate-open.png", frame: clipFrame(c3, eventAt(s3!, "hit.show") + 4) },
      { name: "30-s3-return-bus.png", frame: clipFrame(c3, eventAt(s3!, "return.mid")) },
      { name: "31-s3-register-latched.png", frame: settle(c3) },
    ];

    const exportDir = process.env.FLAT_STILLS_DIR;
    if (exportDir) {
      mkdirSync(exportDir, { recursive: true });
      writeFileSync(join(exportDir, "compiled-showcase.json"), JSON.stringify({
        sources: SCENES.map(([, source]) => source),
        events: parts.map(({ scene }, i) => ({ beat: `s${i + 1}`, frames: scene.frames, events: scene.events })),
        targets,
        craft: parts.map(({ scene }, i) => measureCraftFrame(scene, scene.frames - 10, `s${i + 1}`, (scene.frames - 10) / FPS, theme, FEATURES)),
      }, null, 2));
    }
    for (const { name, frame } of targets) {
      const output = join(stillsDir, name);
      await renderStill({ serveUrl, composition, inputProps, frame, imageFormat: "png", scale: 0.5, output, puppeteerInstance: browser });
      assert.ok(existsSync(output), `${name} rendered`);
      assert.ok(statSync(output).size > 4000, `${name} too small`);
      assert.deepEqual([...readFileSync(output).subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${name} is a valid PNG`);
      if (exportDir) copyFileSync(output, join(exportDir, name));
    }

    // Optional animated GIF proof from sequentially rendered stills when FLAT_MOTION_DIR is set
    const motionDir = process.env.FLAT_MOTION_DIR;
    if (motionDir) {
      mkdirSync(motionDir, { recursive: true });
      const framesDir = join(motionDir, "frames");
      mkdirSync(framesDir, { recursive: true });
      const step = 6; // 5 fps sample across the 30 fps timeline (~95 frames across all 3 beats)
      const lastFrame = c3!.from + c3!.frames - 1;
      let idx = 0;
      for (let f = c1!.from; f <= lastFrame; f += step) {
        const out = join(framesDir, `frame-${String(idx).padStart(4, "0")}.png`);
        await renderStill({ serveUrl, composition, inputProps, frame: f, imageFormat: "png", scale: 0.35, output: out, puppeteerInstance: browser });
        idx++;
      }
      const gifPath = join(motionDir, "flat-cache-motion.gif");
      const ff = spawnSync("ffmpeg", [
        "-y", "-framerate", String(FPS / step), "-i", join(framesDir, "frame-%04d.png"),
        "-vf", "split[s0][s1];[s0]palettegen=max_colors=96:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3",
        gifPath,
      ], { encoding: "utf8" });
      assert.equal(ff.status, 0, `ffmpeg GIF stitch failed: ${ff.stderr}`);
      assert.ok(existsSync(gifPath) && statSync(gifPath).size > 20_000, "animated GIF proof created");
    }
  } finally {
    await browser.close({ silent: true });
  }
});
