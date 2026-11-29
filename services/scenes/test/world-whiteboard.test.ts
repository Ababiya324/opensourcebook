/**
 * Whiteboard world flagship craft & `boardKit` verification:
 * - Upgraded `styles/whiteboard.json` world contract, palette, tactile surface, and craft rules
 * - Multi-scene (3-scene) whiteboard compilation: continuous scene travel, inkDraw, red-marker label pointing,
 *   and `endPullback` camera overview
 * - `boardKit` storytelling primitives: chisel-tip highlighter sweep, directional felt-board eraser smear + ghost ink
 *   smudge, and hand-drawn organic ink connector with arrowhead draw-on
 * - Real Remotion `renderStill` PNG renders across all key paused-frame states
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { compile } from "../engine/core/compile.ts";
import { evaluate } from "../engine/core/evaluate.ts";
import type { CompileContext, Resolved, Scene, SceneDoc } from "../engine/core/types.ts";
import {
  boardKit,
  chiselBevelTipPoints,
  chiselRibbonPoints,
  connectorGeometry,
  eraserClipPolygon,
  feltPadPoints,
  smudgeStreakPoints,
} from "../engine/kits/board.ts";
import { KITS } from "../engine/kits/index.ts";
import { build } from "../engine/language/build.ts";
import { CONTINUOUS_EXIT, carry, handoff } from "../engine/language/continuity.ts";
import { planAutoCamera } from "../engine/motion/auto-camera.ts";
import { bundled } from "../engine/render/bundle.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { cameraStyleOf, pointingOf, worldOf, worldText } from "../engine/style/world.ts";
import { useChrome } from "../src/chrome.ts";
import { PROMPT_BYTES } from "../src/knowledge.ts";
import { forVideo, systemPrompt } from "../src/prompt.ts";

useChrome();

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FEATURES = {
  styleWorlds: true,
  continuity: true,
  pointing: true,
  autoCamera: true,
  transforms: true,
  craftRules: true,
};

function findNode(roots: Resolved[], id: string): Resolved | undefined {
  for (const r of roots) {
    if (r.id === id) return r;
    const hit = findNode(r.children, id);
    if (hit) return hit;
  }
  return undefined;
}

function wbContext(overrides: Partial<CompileContext> = {}): CompileContext {
  const theme = themeFrom("whiteboard");
  return {
    fps: 30,
    width: 1280,
    height: 720,
    frames: 150,
    theme,
    kits: [...KITS, boardKit],
    features: FEATURES,
    words: Array.from({ length: 12 }, (_, i) => ({ start: i * 0.4 })),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// 1. Style world craft contract

test("whiteboard style world defines a studio dry-erase canvas with generous pauses and craft rules", () => {
  const theme = themeFrom("whiteboard");
  const world = worldOf(theme, FEATURES);
  assert.ok(world, "whiteboard declares a StyleWorld");
  assert.equal(world.space, "canvas");
  assert.equal(world.transition.mode, "continuous");
  assert.equal(world.transition.neverCut, true);
  assert.equal(world.transition.direction, "right");
  assert.deepEqual(pointingOf(theme, FEATURES), { mode: "label", color: "red" });
  assert.equal(world.camera.feel, "travel");
  assert.equal(world.camera.endPullback, true);
  assert.ok(world.pacing.holdFrames >= 24, `holdFrames=${world.pacing.holdFrames}`);
  assert.ok(world.text.maxWordsPerFrame <= 12, `maxWordsPerFrame=${world.text.maxWordsPerFrame}`);
  assert.ok(world.rules.fullness.minEmptyShare >= 0.35, `minEmptyShare=${world.rules.fullness.minEmptyShare}`);
  assert.ok(world.transforms.includes("drawOn") && world.transforms.includes("eraseAndRedraw"));
  assert.ok((world.sound.beds?.length ?? 0) >= 1 && (world.sound.cues?.length ?? 0) >= 3);

  // Warm studio dry-erase enamel tone + chisel marker nib + written-on handwriting.
  assert.notEqual(theme.colors.paper?.toLowerCase(), "#ffffff", "warm studio board tone instead of harsh pure white");
  assert.equal(theme.style?.surface.kind, "board");
  assert.equal(theme.style?.line.pen, "marker");
  assert.ok((theme.style?.line.nib ?? 0) >= 0.4, "chisel-tip directional nib width");
  assert.equal(theme.style?.motion.enter, "draw");
  assert.equal(theme.style?.motion.write, 1);

  const summary = worldText(theme, FEATURES);
  assert.match(summary, /canvas space; flow continuous>right\/no-cut; cam travel\+pullback; point label;/);
  assert.ok(Buffer.byteLength(summary) <= 250, `worldText ${Buffer.byteLength(summary)}B > 250B`);
});

// ---------------------------------------------------------------------------------------------------------------------
// 2. boardKit geometry & direct primitives

test("boardKit chisel highlighter produces angled bevel ribbons and sweeps smoothly behind targets", () => {
  const pts0 = chiselRibbonPoints(300, 56, 0.01, { bevel: 22, seed: 3 });
  const ptsMid = chiselRibbonPoints(300, 56, 0.55, { bevel: 22, seed: 3 });
  const ptsFull = chiselRibbonPoints(300, 56, 1, { bevel: 22, seed: 3 });
  assert.equal(pts0.length, ptsMid.length);
  assert.equal(ptsMid.length, ptsFull.length);
  // Chisel bevel shifts top-left right of bottom-left (positive bevel angle).
  const topLeftX = ptsFull[0]!;
  const botLeftX = ptsFull[ptsFull.length - 4]!;
  assert.ok(topLeftX > botLeftX + 12, `expected chisel slant: topLeftX=${topLeftX}, botLeftX=${botLeftX}`);
  const maxX = (flat: number[]) => Math.max(...flat.filter((_, i) => i % 2 === 0));
  assert.ok(maxX(pts0) < maxX(ptsMid) && maxX(ptsMid) < maxX(ptsFull), "leading bevel sweeps strictly right");

  const tip = chiselBevelTipPoints(300, 56, 0.6, { bevel: 22 });
  assert.equal(tip.length, 10, "closed 4-corner chisel bevel lip");

  // Behavior highlightSweep behind a text target
  const ctx = wbContext({ frames: 90 });
  const doc: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          {
            id: "headline",
            kind: "text",
            props: { x: 640, y: 340, text: "Feedback Loop", size: 68, color: "ink", font: "title", tw: 390 },
          },
        ],
      },
      {
        at: 12,
        play: [{ behavior: "highlightSweep", target: "headline", args: { color: "highlight", frames: 24, blend: "multiply" } }],
      },
    ],
  };
  const scene = compile(doc, ctx);
  const hlIdx = scene.nodes.findIndex((n) => n.id === "headline.highlight");
  const textIdx = scene.nodes.findIndex((n) => n.id === "headline");
  assert.ok(hlIdx >= 0 && hlIdx < textIdx, "highlighter spawns behind target words");

  const bodyBefore = findNode(evaluate(scene, 6), "headline.highlight.body")!;
  const bodyMid = findNode(evaluate(scene, 24), "headline.highlight.body")!;
  const bodyEnd = findNode(evaluate(scene, 40), "headline.highlight.body")!;
  assert.equal(bodyBefore.props.opacity, 0);
  assert.ok(Number(bodyMid.props.opacity) > 0.5 && bodyMid.props.blend === "multiply");
  assert.ok(maxX(bodyMid.props.points as number[]) < maxX(bodyEnd.props.points as number[]));
  assert.match(String(bodyEnd.props.fill), /^linear\(90,/);
});

test("boardKit directional felt-board eraser smears target with feathered clip and trailing faint ghost smudge", () => {
  const clip0 = eraserClipPolygon({ x0: -120, y0: -40, x1: 120, y1: 40 }, 0, 0, 24);
  const clipMid = eraserClipPolygon({ x0: -120, y0: -40, x1: 120, y1: 40 }, 0, 0.5, 24);
  assert.ok(clipMid[0]! > clip0[0]! + 100, "directional clip advances along sweep axis");
  assert.ok(smudgeStreakPoints(260, 90, 0.6, 1, 3, 2).length >= 16);
  assert.ok(feltPadPoints(260, 90, 0.5, 42).length === 18);

  const ctx = wbContext({ frames: 110 });
  const doc: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          {
            id: "draft",
            kind: "text",
            props: { x: 640, y: 360, text: "Old Assumption", size: 64, color: "ink", font: "body", tw: 410 },
          },
        ],
      },
      {
        at: 15,
        play: [{ behavior: "eraseSmear", target: "draft", args: { frames: 28, angle: 0, ghost: 0.2, linger: 0.6 } }],
      },
    ],
  };
  const scene = compile(doc, ctx);
  // Before start: target intact, smudge & pad hidden.
  const preTarget = findNode(evaluate(scene, 10), "draft")!;
  const preGhost = findNode(evaluate(scene, 10), "draft.smear.ghost.0")!;
  const prePad = findNode(evaluate(scene, 10), "draft.eraser.pad")!;
  assert.equal(preTarget.props.opacity, 1);
  assert.equal(preGhost.props.opacity, 0);
  assert.equal(prePad.props.opacity, 0);

  // Mid-wipe: target has feathered clip, felt pad sweeps in front, ghost smudge appears behind.
  const midTarget = findNode(evaluate(scene, 29), "draft")!;
  const midGhost = findNode(evaluate(scene, 29), "draft.smear.ghost.0")!;
  const midPad = findNode(evaluate(scene, 29), "draft.eraser.pad")!;
  assert.ok(Array.isArray(midTarget.props.clip) && Number(midTarget.props.feather) > 0);
  assert.ok(Number(midGhost.props.opacity) > 0.1 && midGhost.props.blend === "multiply" && Number(midGhost.props.blur) > 0);
  assert.ok(Number(midPad.props.opacity) > 0.8);

  // After wipe settles: target gone, felt pad lifted, subtle faint ghost smudge lingers on the board.
  const postTarget = findNode(evaluate(scene, 80), "draft")!;
  const postGhost = findNode(evaluate(scene, 80), "draft.smear.ghost.0")!;
  const postPad = findNode(evaluate(scene, 80), "draft.eraser.pad")!;
  const residue = findNode(evaluate(scene, 80), "draft.residue")!;
  assert.equal(residue.props.text, "Old Assumption", "residue retains the actual erased ink");
  assert.ok(Number(residue.props.opacity) > 0 && Number(residue.props.opacity) < 0.04);
  assert.equal(postTarget.props.opacity, 0);
  assert.equal(postPad.props.opacity, 0);
  assert.ok(Number(postGhost.props.opacity) > 0.05 && Number(postGhost.props.opacity) < 0.18, `linger ghost=${postGhost.props.opacity}`);
});

test("boardKit hand-drawn organic ink connector anchors cleanly between elements and draws trail then arrowhead", () => {
  const geom = connectorGeometry([180, 320], [720, 380], {
    fromBox: { x0: 100, y0: 270, x1: 260, y1: 370 },
    toBox: { x0: 640, y0: 330, x1: 800, y1: 430 },
    bend: 0.16,
    wobble: 2.2,
    pad: 18,
    seed: 5,
  });
  assert.ok(geom.start[0] > 260, "trims outside source box + padding");
  assert.ok(geom.end[0] < 640, "trims outside target box + padding");
  assert.deepEqual(geom.trail[0], [Math.round(geom.start[0] * 10) / 10, Math.round(geom.start[1] * 10) / 10], "start pinned");
  assert.deepEqual(geom.trail.at(-1), [Math.round(geom.end[0] * 10) / 10, Math.round(geom.end[1] * 10) / 10], "end pinned");
  assert.equal(geom.headA.length, 3);
  assert.equal(geom.headB.length, 3);

  const ctx = wbContext({ frames: 90 });
  const doc: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          { id: "src", kind: "path", props: { x: 260, y: 340, points: [-90, -45, 90, -45, 90, 45, -90, 45, -90, -45], closed: 1, stroke: "ink", fill: "pane", strokeWidth: 5 } },
          { id: "dst", kind: "path", props: { x: 960, y: 390, points: [-90, -45, 90, -45, 90, 45, -90, 45, -90, -45], closed: 1, stroke: "accent", fill: "pane", strokeWidth: 5 } },
        ],
      },
      {
        at: 10,
        play: [{ behavior: "drawConnector", target: "src", args: { to: "dst", bend: -0.15, color: "accent", width: 6, frames: 26 } }],
      },
    ],
  };
  const scene = compile(doc, ctx);
  const trailMid = findNode(evaluate(scene, 20), "src.connector.trail")!;
  const headAMid = findNode(evaluate(scene, 20), "src.connector.head.a")!;
  const headAEnd = findNode(evaluate(scene, 36), "src.connector.head.a")!;
  const headBEnd = findNode(evaluate(scene, 36), "src.connector.head.b")!;
  assert.ok(Number(trailMid.props.drawn) > 0.1 && Number(trailMid.props.drawn) < 0.9, `trailMid=${trailMid.props.drawn}`);
  assert.equal(headAMid.props.drawn, 0, "arrowhead waits for trail arrival");
  assert.equal(headAEnd.props.drawn, 1);
  assert.equal(headBEnd.props.drawn, 1);
});

test("boardKit works cleanly via scene language build(), stays style-agnostic, and respects the 28 KB prompt budget", async () => {
  const ctx = wbContext({ frames: 120 });
  const source = [
    "@0",
    'text title "Signal Path" role=title',
    "row flow",
    '  box a "Input"',
    '  box b "Filter"',
    "@1 keep",
    "do highlightSweep title color=highlight frames=18",
    "do drawConnector a to=b bend=0.14 color=accent frames=20",
    "@4 keep",
    "do eraseSmear a frames=20 ghost=0.16",
  ].join("\n");
  const built = await build(source, { ctx });
  assert.deepEqual(built.problems, [], built.problems.map((p) => p.message).join("\n"));
  assert.ok(built.scene?.nodes.some((n) => n.id.includes("highlight")), "highlighter created through build()");
  assert.ok(built.scene?.nodes.some((n) => n.id.includes("connector")), "connector created through build()");
  assert.ok(built.scene?.nodes.some((n) => n.id.includes("smear")), "eraser smear created through build()");

  // Zero hardcoded style names in kit code.
  const src = readFileSync(new URL("../engine/kits/board.ts", import.meta.url), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const name of ["whiteboard", "blueprint", "flat", "documentary"]) {
    assert.doesNotMatch(code, new RegExp(`["'\`]${name}["'\`]`), `boardKit must not hardcode "${name}"`);
  }

  // Concise docs keep full system prompt safely below the 28,000-byte Codex Windows budget.
  const docBytes = Object.values(boardKit.docs ?? {}).reduce((sum, s) => sum + Buffer.byteLength(s), 0);
  assert.ok(docBytes < 700, `boardKit docs (${docBytes}B) should stay concise`);
  const req = {
    title: "Whiteboard check",
    brief: "",
    assumes: [],
    frame: { width: 1280, height: 720 },
    targetSeconds: 40,
    style: "whiteboard",
    passages: [{ id: "p1", sourceId: "s", sourceTitle: "Notes", text: "A clear step-by-step sketch." }],
    limits: { minScenes: 2, maxScenes: 8, narrationMaxChars: 600, visualMinChars: 20, visualMaxChars: 700, onScreenTextMax: 4 },
  } as never;
  const prompt = systemPrompt("files", [], { video: forVideo(req, "whiteboard"), style: "whiteboard", open: false });
  assert.ok(Buffer.byteLength(prompt) + docBytes <= PROMPT_BYTES, "system prompt + boardKit docs fits 28 KB budget");
});

test("board kinds retain parent transforms and support coordinate trails with no arrow", () => {
  const ctx = wbContext();
  const scene = compile({ steps: [{ at: 0, enter: "none", add: [
    { id: "region", kind: "group", props: { x: 120, y: 90, rotate: 18, scaleX: 1.3 } },
    { id: "band", kind: "highlighter", parent: "region", props: { x: 180, opacity: 0.5, scaleY: 0.8 }, data: { w: 260, progress: 0.4 } },
    { id: "wipe", kind: "eraserSmear", parent: "region", props: { y: 100, opacity: 0.6 }, data: { angle: 90, progress: 0.5 } },
    { id: "trail", kind: "inkConnector", parent: "region", props: { x: 10, rotate: -12 }, data: { from: [50, 50], to: [300, 160], arrow: false, progress: 0.5 } },
  ] }] }, ctx);
  const nodes = evaluate(scene, 0);
  assert.equal(findNode(nodes, "band")!.props.opacity, 0.5);
  assert.equal(findNode(nodes, "band")!.props.scaleY, 0.8);
  assert.equal(findNode(nodes, "wipe")!.props.opacity, 0.6);
  assert.equal(findNode(nodes, "trail")!.props.rotate, -12);
  assert.equal(findNode(nodes, "trail.trail")!.props.drawn, 0.5);
  assert.ok(!scene.nodes.some(n => n.id.startsWith("trail.head")));
});

test("eraser directions advance along their own axis under a transformed parent", () => {
  for (const angle of [0, 90, 180, 270, 37]) {
    const rad = angle * Math.PI / 180;
    const project = (p: number[]) => p[0]! * Math.cos(rad) + p[1]! * Math.sin(rad);
    const box = { x0: -120, y0: -45, x1: 120, y1: 45 };
    assert.ok(project(eraserClipPolygon(box, angle, 0.8)) > project(eraserClipPolygon(box, angle, 0.2)) + 40);
    const scene = compile({ steps: [
      { at: 0, enter: "none", add: [
        { id: "region", kind: "group", props: { x: 640, y: 360, rotate: 25, scaleX: 1.4, scaleY: 0.8 } },
        { id: "ink", kind: "text", parent: "region", props: { text: "Old idea", size: 64, tw: 240, color: "accent" } },
      ] },
      { at: 10, play: [{ behavior: "eraseSmear", target: "ink", args: { angle, frames: 24 } }] },
    ] }, wbContext());
    assert.equal(scene.nodes.find(n => n.id === "ink.smear")!.parent, "region");
    assert.equal(findNode(evaluate(scene, 22), "ink.smear")!.props.rotate, angle);
    assert.equal(findNode(evaluate(scene, 9), "ink.eraser.pad")!.props.opacity, 0);
    assert.equal(findNode(evaluate(scene, 60), "ink")!.props.opacity, 0);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// 3. Multi-scene (3 scenes) whiteboard compilation + real Remotion still renders

function buildThreeSceneWhiteboard() {
  const theme = themeFrom("whiteboard");
  const world = worldOf(theme, FEATURES)!;
  const ctx = wbContext({ width: 1280, height: 720, fps: 30, frames: 150, theme });

  // Scene 1: Hand-drawn sketch with inkDraw entrance + red-marker label pointing.
  const doc1: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          { id: "s1.heading", kind: "text", props: { x: 640, y: 105, text: "1. Heat Moves", size: 74, font: "title", color: "ink", tw: 520 } },
          { id: "s1.vessel", kind: "group", props: { x: 430, y: 405 } },
          {
            id: "s1.vessel.box",
            kind: "path",
            parent: "s1.vessel",
            props: { points: [-170, -105, 170, -105, 170, 105, -170, 105, -170, -105], closed: 1, stroke: "ink", fill: "pane", strokeWidth: 6 },
          },
          {
            id: "s1.vessel.wave",
            kind: "path",
            parent: "s1.vessel",
            props: { points: [-110, 28, -50, -28, 10, 28, 70, -28, 120, 12], smooth: 1, stroke: "accent", strokeWidth: 7, fill: "none" },
          },
          { id: "s1.vessel.cap", kind: "text", parent: "s1.vessel", props: { x: 0, y: 145, text: "Warm", size: 44, font: "body", color: "ink", tw: 195 } },
          { id: "s1.coil", kind: "group", props: { x: 870, y: 405 } },
          {
            id: "s1.coil.ring",
            kind: "path",
            parent: "s1.coil",
            props: { points: [-130, -88, 130, -88, 130, 88, -130, 88, -130, -88], closed: 1, stroke: "ink", fill: "paper", strokeWidth: 6 },
          },
          { id: "s1.coil.cap", kind: "text", parent: "s1.coil", props: { x: 0, y: 0, text: "Cool Air", size: 46, font: "body", color: "accent", tw: 160 } },
        ],
      },
      { at: 4, play: [{ behavior: "inkDraw", target: "s1.vessel", args: { frames: 42, gap: 4 } }] },
      { at: 26, play: [{ behavior: "inkDraw", target: "s1.coil", args: { frames: 28, gap: 3 } }] },
      { at: 58, play: [{ behavior: "point", target: "s1.coil", args: { mode: "label", text: "Heat leaves here", color: "red", frames: 16 } }] },
    ],
  };
  const scene1 = compile(doc1, ctx);

  // Scene 2: Continuous scene travel from Scene 1 + chisel highlighter sweep + organic connector + eraser smear.
  const doc2: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          { id: "s2.title", kind: "text", props: { x: 640, y: 105, text: "2. Balance", size: 74, font: "title", color: "ink", tw: 590 } },
          { id: "s2.key", kind: "text", props: { x: 640, y: 200, text: "Equal Flow", size: 54, font: "body", color: "ink", weight: 700, tw: 390 } },
          { id: "s2.left", kind: "group", props: { x: 290, y: 440 } },
          {
            id: "s2.left.card",
            kind: "path",
            parent: "s2.left",
            props: { points: [-135, -78, 135, -78, 135, 78, -135, 78, -135, -78], closed: 1, stroke: "ink", fill: "pane", strokeWidth: 6 },
          },
          { id: "s2.left.txt", kind: "text", parent: "s2.left", props: { x: 0, y: 0, text: "Heat In", size: 48, font: "body", color: "ink", tw: 145 } },
          { id: "s2.right", kind: "group", props: { x: 960, y: 440 } },
          {
            id: "s2.right.card",
            kind: "path",
            parent: "s2.right",
            props: { points: [-135, -78, 135, -78, 135, 78, -135, 78, -135, -78], closed: 1, stroke: "accent", fill: "pane", strokeWidth: 6 },
          },
          { id: "s2.right.txt", kind: "text", parent: "s2.right", props: { x: 0, y: 0, text: "Heat Out", size: 48, font: "body", color: "accent", tw: 165 } },
          { id: "s2.myth", kind: "text", props: { x: 640, y: 615, text: "Cold flows in", size: 50, font: "body", color: "red", tw: 270 } },
        ],
      },
      { at: 26, play: [{ behavior: "highlightSweep", target: "s2.key", args: { color: "highlight", frames: 26, blend: "multiply" } }] },
      { at: 30, play: [{ behavior: "drawConnector", target: "s2.left", args: { to: "s2.right", bend: -0.14, color: "accent", width: 6, frames: 28 } }] },
      { at: 72, play: [{ behavior: "eraseSmear", target: "s2.myth", args: { frames: 28, angle: 0, ghost: 0.16, linger: 0.65 } }] },
    ],
  };
  const rawScene2 = compile(doc2, ctx);
  const scene2 = carry(rawScene2, handoff(scene1), { mode: "continuous", frames: world.transition.frames, direction: world.transition.direction }, FEATURES);

  // Scene 3: Multi-region growing board with auto-camera travel & final overview endPullback.
  const ctx3 = wbContext({ width: 1280, height: 720, fps: 30, frames: 300, theme });
  const doc3Raw: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          { id: "s3.a", kind: "group", props: { x: 255, y: 245 } },
          { id: "s3.a.box", kind: "path", parent: "s3.a", props: { points: [-155, -80, 155, -80, 155, 80, -155, 80, -155, -80], closed: 1, stroke: "ink", fill: "pane", strokeWidth: 6 } },
          { id: "s3.a.lbl", kind: "text", parent: "s3.a", props: { x: 0, y: 0, text: "1. Source", size: 46, font: "title", color: "ink", tw: 180 } },
        ],
      },
      {
        at: 90,
        enter: "draw",
        add: [
          { id: "s3.b", kind: "group", props: { x: 640, y: 365 } },
          { id: "s3.b.box", kind: "path", parent: "s3.b", props: { points: [-155, -80, 155, -80, 155, 80, -155, 80, -155, -80], closed: 1, stroke: "accent", fill: "pane", strokeWidth: 6 } },
          { id: "s3.b.lbl", kind: "text", parent: "s3.b", props: { x: 0, y: 0, text: "2. Transfer", size: 46, font: "title", color: "accent", tw: 210 } },
        ],
      },
      {
        at: 112,
        play: [{ behavior: "drawConnector", target: "s3.a", args: { to: "s3.b", bend: 0.14, color: "ink", width: 5, frames: 22 } }],
      },
      {
        at: 180,
        enter: "draw",
        add: [
          { id: "s3.c", kind: "group", props: { x: 1025, y: 485 } },
          { id: "s3.c.box", kind: "path", parent: "s3.c", props: { points: [-155, -80, 155, -80, 155, 80, -155, 80, -155, -80], closed: 1, stroke: "green", fill: "pane", strokeWidth: 6 } },
          { id: "s3.c.lbl", kind: "text", parent: "s3.c", props: { x: 0, y: 0, text: "3. Balance", size: 46, font: "title", color: "green", tw: 205 } },
        ],
      },
      {
        at: 202,
        play: [{ behavior: "drawConnector", target: "s3.b", args: { to: "s3.c", bend: -0.14, color: "green", width: 5, frames: 22 } }],
      },
    ],
  };
  const doc3Planned = planAutoCamera(doc3Raw, ctx3, cameraStyleOf(world));
  const rawScene3 = compile(doc3Planned, ctx3);
  const scene3 = carry(rawScene3, handoff(scene2), { mode: "continuous", frames: world.transition.frames, direction: world.transition.direction }, FEATURES);

  return { theme, world, scene1, scene2, scene3, doc3Planned };
}

test("3-scene whiteboard compiles scene travel, inkDraw, red labels, and scene-local endPullback", () => {
  const { scene1, scene2, scene3, doc3Planned } = buildThreeSceneWhiteboard();

  // Scene 1: inkDraw draws mid-stroke and label pointing spawns text + leader.
  const midVessel = findNode(evaluate(scene1, 18), "s1.vessel.box")!;
  assert.ok(Number(midVessel.props.drawn) > 0 && Number(midVessel.props.drawn) < 1, `midVessel drawn=${midVessel.props.drawn}`);
  const endVessel = findNode(evaluate(scene1, 55), "s1.vessel.box")!;
  assert.equal(endVessel.props.drawn, 1);
  const labelNode = findNode(evaluate(scene1, 80), "s1.coil.point");
  assert.ok(labelNode && labelNode.props.text === "Heat leaves here", "pointing label spawned");
  assert.equal(labelNode.props.color, themeFrom("whiteboard").colors.red, "pointing label uses red marker");
  assert.ok(scene1.nodes.some((n) => n.id.startsWith("s1.coil.leader")), "pointing leader stem spawned");

  // Scene 2: continuous scene travel carries departing scene1 off right edge while scene2 arrives from left.
  assert.equal(scene2.transition?.mode, "continuous");
  assert.equal(scene2.transition?.direction, "right");
  assert.ok(scene2.nodes.some((n) => n.id === CONTINUOUS_EXIT), "departing board travels off-canvas");
  const exitMid = findNode(evaluate(scene2, 12), CONTINUOUS_EXIT)!;
  assert.ok(Number(exitMid.props.x) > 100 && Number(exitMid.props.opacity) > 0.1 && Number(exitMid.props.opacity) < 0.95);
  const s2TitleMid = findNode(evaluate(scene2, 12), "s2.title")!;
  assert.ok(Number(s2TitleMid.props.x) < 640, "arriving board slides in from opposite edge");
  const s2TitleSettled = findNode(evaluate(scene2, 30), "s2.title")!;
  assert.equal(Math.round(Number(s2TitleSettled.props.x)), 640);

  // The shared handoff currently discards departed regions; this is a scene-local overview.
  // Scene 3: continuous travel + auto-camera zooms into early region then pulls back to overview at the end.
  assert.equal(scene3.transition?.mode, "continuous");
  const camSteps = doc3Planned.steps.filter((s) => s.set?.camera);
  assert.ok(camSteps.length >= 2, `expected travel + endPullback camera moves, got ${camSteps.length}`);
  const camEarly = findNode(evaluate(scene3, 50), "camera")!;
  const camFinal = findNode(evaluate(scene3, 299), "camera")!;
  assert.ok(Number(camEarly.props.zoom) > 1.2, `expected zoom-in on first area, got ${camEarly.props.zoom}`);
  assert.ok(Number(camFinal.props.zoom) < Number(camEarly.props.zoom), "endPullback widens back out for final board overview");
  assert.ok(Math.abs(Number(camFinal.props.zoom) - 1) < 0.05, `final overview zoom=${camFinal.props.zoom}`);
});

const keepDir = process.env.KEEP_WHITEBOARD_STILLS;
const stillDir = keepDir ? (mkdirSync(keepDir, { recursive: true }), keepDir) : mkdtempSync(join(tmpdir(), "opensourcebook-wb-stills-"));
let browser: Awaited<ReturnType<typeof import("@remotion/renderer").openBrowser>> | undefined;

after(async () => {
  if (browser) await browser.close({ silent: true });
  if (!keepDir) rmSync(stillDir, { recursive: true, force: true });
});

test("renders paused studio whiteboard PNG stills across draw, highlight, erase smear, travel, and pullback", async () => {
  const { theme, scene1, scene2, scene3 } = buildThreeSceneWhiteboard();
  const { openBrowser, renderStill, selectComposition } = await import("@remotion/renderer");
  const serveUrl = await bundled(join(import.meta.dirname, "../engine/render/preview.tsx"));
  browser = await openBrowser("chrome", {
    browserExecutable: process.env.OPENSOURCEBOOK_CHROME ?? null,
    chromiumOptions: { gl: "angle" },
  });

  const shots: { name: string; scene: Scene; frame: number }[] = [
    { name: "01-mid-draw.png", scene: scene1, frame: 34 },
    { name: "01b-label-pointing.png", scene: scene1, frame: 84 },
    { name: "02-mid-highlighter.png", scene: scene2, frame: 41 },
    { name: "03-mid-eraser-smudge.png", scene: scene2, frame: 86 },
    { name: "04-continuous-travel.png", scene: scene2, frame: 10 },
    { name: "05-end-pullback.png", scene: scene3, frame: 295 },
  ];

  const buffers: Buffer[] = [];
  for (const shot of shots) {
    const inputProps = { scene: shot.scene, theme };
    const composition = await selectComposition({ serveUrl, id: "Scene", inputProps, puppeteerInstance: browser });
    const out = join(stillDir, shot.name);
    await renderStill({
      serveUrl,
      composition,
      inputProps,
      frame: shot.frame,
      imageFormat: "png",
      scale: 0.75,
      output: out,
      puppeteerInstance: browser,
    });
    assert.ok(existsSync(out), `${shot.name} written`);
    const buf = readFileSync(out);
    assert.ok(buf.length > 5_000, `${shot.name} non-empty (${buf.length} bytes)`);
    assert.deepEqual(buf.subarray(0, 8), PNG_SIG, `${shot.name} valid PNG signature`);
    buffers.push(buf);
  }
  // Every rendered paused state is visually distinct.
  for (let i = 1; i < buffers.length; i++) {
    assert.ok(!buffers[i]!.equals(buffers[i - 1]!), `${shots[i]!.name} differs from ${shots[i - 1]!.name}`);
  }
});
