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
import { boardOf, finishBoard, onBoard, type BoardState } from "../engine/language/one-board.ts";
import { inventory } from "../pipeline/lib/look.ts";
import { measureCraftFrame } from "../src/craft-rules.ts";
import { bundled } from "../engine/render/bundle.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { pointingOf, worldOf, worldText } from "../engine/style/world.ts";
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
// 3. Multi-scene (4 scenes) whole-video whiteboard compilation + real Remotion still renders
//
// The whole video is one board. The test plays the writer: it puts each scene's drawing where it chooses on the board
// (`placed`) and moves the camera there (`look`); the engine only keeps what is drawn and pulls back at the very end.

// Moves a scene's drawing to a place on the board the writer chose: its top-level things, by dx and dy.
const placed = (doc: SceneDoc, dx: number, dy: number): SceneDoc => ({
  ...doc,
  steps: doc.steps.map((st) => (st.add ? { ...st, add: st.add.map((n) => (n.parent ? n : { ...n, props: { ...n.props, x: Number(n.props?.x ?? 0) + dx, y: Number(n.props?.y ?? 0) + dy } })) } : st)),
});
// The writer's camera: to the screen whose top left is (dx, dy), over `frames`.
const look = (dx: number, dy: number, frames = 24, at = 0, zoom = 1) => ({ at, move: { frames, ease: "smooth" as const }, set: { camera: { panX: 640 + dx, panY: 360 + dy, zoom } } });

function buildFourSceneWhiteboard() {
  const theme = themeFrom("whiteboard");
  const world = worldOf(theme, FEATURES)!;
  const ctx = wbContext({ width: 1280, height: 720, fps: 30, frames: 150, theme });
  // Each scene goes on the board under the last, and leaves the board for the next.
  const next = (doc: SceneDoc, board: BoardState | undefined, c: CompileContext, final = false) => {
    const on = onBoard(doc, board);
    return finishBoard(compile(on.doc, c), { kept: on.kept, final, moveFrames: 34, holdFrames: 42 });
  };

  // Scene 1, on the board's first screen: hand-drawn sketch with inkDraw entrance + red-marker label pointing.
  const doc1: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          { id: "s1.heading", kind: "text", props: { x: 640, y: 105, text: "1. Heat Moves", size: 76, font: "title", color: "ink", tw: 480 } },
          { id: "s1.vessel", kind: "group", props: { x: 420, y: 410 } },
          {
            id: "s1.vessel.box",
            kind: "path",
            parent: "s1.vessel",
            props: { points: [-175, -108, 175, -108, 175, 108, -175, 108, -175, -108], closed: 1, stroke: "ink", fill: "pane", strokeWidth: 7 },
          },
          {
            id: "s1.vessel.wave",
            kind: "path",
            parent: "s1.vessel",
            props: { points: [-115, 28, -55, -28, 10, 28, 70, -28, 125, 14], smooth: 1, stroke: "accent", strokeWidth: 8, fill: "none" },
          },
          { id: "s1.vessel.cap", kind: "text", parent: "s1.vessel", props: { x: 0, y: 152, text: "Warm Mug", size: 48, font: "body", color: "ink", tw: 210 } },
          { id: "s1.coil", kind: "group", props: { x: 880, y: 410 } },
          {
            id: "s1.coil.ring",
            kind: "path",
            parent: "s1.coil",
            props: { points: [-135, -90, 135, -90, 135, 90, -135, 90, -135, -90], closed: 1, stroke: "ink", fill: "paper", strokeWidth: 7 },
          },
          { id: "s1.coil.cap", kind: "text", parent: "s1.coil", props: { x: 0, y: 0, text: "Cool Air", size: 48, font: "body", color: "accent", tw: 170 } },
        ],
      },
      { at: 4, play: [{ behavior: "inkDraw", target: "s1.vessel", args: { frames: 42, gap: 4 } }] },
      { at: 26, play: [{ behavior: "inkDraw", target: "s1.coil", args: { frames: 28, gap: 3 } }] },
      { at: 58, play: [{ behavior: "point", target: "s1.coil", args: { mode: "label", text: "Heat leaves here", color: "red", frames: 16 } }] },
    ],
  };
  const scene1 = next(doc1, undefined, ctx);

  // Scene 2, on empty board to the right: the camera travels there + chisel highlighter sweep + organic connector + eraser smear.
  const doc2: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          { id: "s2.title", kind: "text", props: { x: 640, y: 105, text: "2. Equal Flow", size: 76, font: "title", color: "ink", tw: 460 } },
          { id: "s2.key", kind: "text", props: { x: 640, y: 205, text: "Energy Out Only", size: 54, font: "body", color: "ink", weight: 700, tw: 380 } },
          { id: "s2.left", kind: "group", props: { x: 295, y: 445 } },
          {
            id: "s2.left.card",
            kind: "path",
            parent: "s2.left",
            props: { points: [-140, -82, 140, -82, 140, 82, -140, 82, -140, -82], closed: 1, stroke: "ink", fill: "pane", strokeWidth: 7 },
          },
          { id: "s2.left.txt", kind: "text", parent: "s2.left", props: { x: 0, y: 0, text: "Hot Source", size: 48, font: "body", color: "ink", tw: 215 } },
          { id: "s2.right", kind: "group", props: { x: 965, y: 445 } },
          {
            id: "s2.right.card",
            kind: "path",
            parent: "s2.right",
            props: { points: [-140, -82, 140, -82, 140, 82, -140, 82, -140, -82], closed: 1, stroke: "accent", fill: "pane", strokeWidth: 7 },
          },
          { id: "s2.right.txt", kind: "text", parent: "s2.right", props: { x: 0, y: 0, text: "Room Air", size: 48, font: "body", color: "accent", tw: 185 } },
          { id: "s2.myth", kind: "text", props: { x: 640, y: 618, text: "Cold flows in", size: 50, font: "body", color: "red", tw: 270 } },
        ],
      },
      { at: 26, play: [{ behavior: "highlightSweep", target: "s2.key", args: { color: "highlight", frames: 26, blend: "multiply" } }] },
      { at: 30, play: [{ behavior: "drawConnector", target: "s2.left", args: { to: "s2.right", bend: -0.14, color: "accent", width: 7, frames: 28 } }] },
      { at: 72, play: [{ behavior: "eraseSmear", target: "s2.myth", args: { frames: 28, angle: 0, ghost: 0.16, linger: 0.65 } }] },
    ],
  };
  const on2 = placed(doc2, 1500, 0);
  const scene2 = next({ ...on2, steps: [look(1500, 0, world.transition.frames), ...on2.steps] }, scene1.board.state, ctx);

  // Scene 3, on empty board below scene 2: the camera travels down + sketched exponential cooling curve.
  const doc3: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          { id: "s3.title", kind: "text", props: { x: 640, y: 105, text: "3. Cooling Curve", size: 76, font: "title", color: "ink", tw: 520 } },
          { id: "s3.axes", kind: "group", props: { x: 0, y: 0 } },
          { id: "s3.axis.y", kind: "path", parent: "s3.axes", props: { points: [230, 560, 230, 225], stroke: "ink", strokeWidth: 7, fill: "none" } },
          { id: "s3.axis.x", kind: "path", parent: "s3.axes", props: { points: [230, 560, 1050, 560], stroke: "ink", strokeWidth: 7, fill: "none" } },
          { id: "s3.lbl.y", kind: "text", parent: "s3.axes", props: { x: 145, y: 275, text: "Temp", size: 46, font: "body", color: "ink", tw: 110 } },
          { id: "s3.lbl.x", kind: "text", parent: "s3.axes", props: { x: 1010, y: 615, text: "Time", size: 46, font: "body", color: "ink", tw: 105 } },
          {
            id: "s3.asymptote",
            kind: "path",
            props: { points: [245, 505, 1035, 505], stroke: "green", strokeWidth: 7, fill: "none", dash: [18, 12] },
          },
          { id: "s3.room", kind: "text", props: { x: 890, y: 425, text: "Room Temp", size: 46, font: "body", color: "green", tw: 215 } },
          {
            id: "s3.curve",
            kind: "path",
            props: { points: [245, 250, 385, 360, 565, 442, 780, 480, 1020, 496], smooth: 1, stroke: "accent", strokeWidth: 9, fill: "none" },
          },
          { id: "s3.note", kind: "text", props: { x: 695, y: 270, text: "Drops fast, then slows", size: 48, font: "body", color: "red", tw: 430 } },
        ],
      },
      { at: 26, play: [{ behavior: "inkDraw", target: "s3.curve", args: { frames: 42 } }] },
    ],
  };
  const on3 = placed(doc3, 1500, 900);
  const scene3 = next({ ...on3, steps: [look(1500, 900, world.transition.frames), ...on3.steps] }, scene2.board.state, ctx);

  // Scene 4, below scene 1: equilibrium synthesis (twin circular gauges + balance bridge), then the whole-board pullback.
  const circlePts = (r: number) =>
    Array.from({ length: 25 }, (_, i) => [
      Math.round(Math.cos((i / 24) * Math.PI * 2) * r * 10) / 10,
      Math.round(Math.sin((i / 24) * Math.PI * 2) * r * 10) / 10,
    ]).flat();
  const ctx4 = wbContext({ width: 1280, height: 720, fps: 30, frames: 300, theme });
  const doc4Raw: SceneDoc = {
    steps: [
      {
        at: 0,
        enter: "none",
        add: [
          { id: "s4.title", kind: "text", props: { x: 640, y: 105, text: "4. Equilibrium", size: 76, font: "title", color: "ink", tw: 460 } },
          { id: "s4.mug", kind: "group", props: { x: 350, y: 385 } },
          { id: "s4.mug.ring", kind: "path", parent: "s4.mug", props: { points: circlePts(124), closed: 1, stroke: "green", fill: "pane", strokeWidth: 8 } },
          { id: "s4.mug.lbl", kind: "text", parent: "s4.mug", props: { x: 0, y: -18, text: "Mug", size: 46, font: "body", color: "ink", tw: 100 } },
          { id: "s4.mug.val", kind: "text", parent: "s4.mug", props: { x: 0, y: 34, text: "22°C", size: 54, font: "title", color: "green", tw: 130 } },
        ],
      },
      {
        at: 78,
        enter: "draw",
        add: [
          { id: "s4.air", kind: "group", props: { x: 930, y: 385 } },
          { id: "s4.air.ring", kind: "path", parent: "s4.air", props: { points: circlePts(124), closed: 1, stroke: "green", fill: "pane", strokeWidth: 8 } },
          { id: "s4.air.lbl", kind: "text", parent: "s4.air", props: { x: 0, y: -18, text: "Air", size: 46, font: "body", color: "ink", tw: 85 } },
          { id: "s4.air.val", kind: "text", parent: "s4.air", props: { x: 0, y: 34, text: "22°C", size: 54, font: "title", color: "green", tw: 130 } },
        ],
      },
      {
        at: 102,
        enter: "draw",
        add: [
          { id: "s4.eq", kind: "text", props: { x: 640, y: 385, text: "=", size: 96, font: "title", color: "green", tw: 70 } },
        ],
      },
      {
        at: 132,
        enter: "draw",
        add: [
          { id: "s4.summary", kind: "text", props: { x: 640, y: 595, text: "Zero Net Flow", size: 56, font: "title", color: "ink", tw: 340 } },
        ],
      },
      {
        at: 146,
        play: [{ behavior: "highlightSweep", target: "s4.summary", args: { color: "highlight", frames: 24, blend: "multiply" } }],
      },
    ],
  };
  // Back to the first scene's drawing to set the last one beside it, under it on the board.
  const on4 = placed(doc4Raw, 0, 900);
  const scene4 = next({ ...on4, steps: [look(0, 0, world.transition.frames), look(0, 900, 30, 40), ...on4.steps] }, scene3.board.state, ctx4, true);

  return { theme, world, scene1, scene2, scene3, scene4 };
}

test("4-scene whiteboard is one board: every drawing stays where its scene put it, the camera goes on from where it was, and the end fits everything", () => {
  const { theme, scene1, scene2, scene3, scene4 } = buildFourSceneWhiteboard();

  // Scene 1: inkDraw draws mid-stroke and label pointing spawns text + leader.
  const midVessel = findNode(evaluate(scene1, 18), "s1.vessel.box")!;
  assert.ok(Number(midVessel.props.drawn) > 0 && Number(midVessel.props.drawn) < 1, `midVessel drawn=${midVessel.props.drawn}`);
  const endVessel = findNode(evaluate(scene1, 55), "s1.vessel.box")!;
  assert.equal(endVessel.props.drawn, 1);
  const labelNode = findNode(evaluate(scene1, 80), "s1.coil.point");
  assert.ok(labelNode && labelNode.props.text === "Heat leaves here", "pointing label spawned");
  assert.equal(labelNode.props.color, theme.colors.red, "pointing label uses red marker");
  assert.ok(scene1.nodes.some((n) => n.id.startsWith("s1.coil.leader")), "pointing leader stem spawned");

  // Scene 2 starts with scene 1's drawing under it, by its own ids, at exactly the same place, and nothing dimmed.
  for (const id of ["s1.heading", "s1.vessel", "s1.vessel.box", "s1.coil.cap"]) assert.ok(scene2.board.kept.includes(id), `${id} is on the board in scene 2`);
  const was = findNode(evaluate(scene1, 149), "s1.vessel")!;
  const still = findNode(evaluate(scene2, 0), "s1.vessel")!;
  assert.deepEqual([still.props.x, still.props.y, still.props.opacity], [was.props.x, was.props.y, was.props.opacity]);
  // The camera goes on from scene 1's view to where scene 2 draws, and nothing else decides where that is.
  const cam = (scene: Scene, f: number) => findNode(evaluate(scene, f), "camera")!.props;
  assert.equal(cam(scene2, 0).panX, cam(scene1, 149).panX);
  assert.ok(Number(cam(scene2, 12).panX) > 640 && Number(cam(scene2, 12).panX) < 2140, `mid-travel ${cam(scene2, 12).panX}`);
  assert.equal(Math.round(Number(cam(scene2, 30).panX)), 2140);
  assert.ok(!scene2.nodes.some((n) => n.id.startsWith("__")), "no engine-made regions or links");

  // Scene 3 and 4 keep everything; scene 4 looks back at scene 1's drawing before it draws below it.
  for (const id of ["s1.vessel", "s2.left", "s2.key"]) assert.ok(scene3.board.kept.includes(id) && scene4.board.kept.includes(id), `${id} kept`);
  assert.equal(Math.round(Number(cam(scene4, 30).panX)), 640);
  assert.equal(Math.round(Number(cam(scene4, 30).panY)), 360);

  // The end of the video fits everything on the board inside the frame.
  const camFinal = cam(scene4, 295);
  assert.ok(Number(camFinal.zoom) < 0.6 && Number(camFinal.zoom) > 0.3, `whole-board pullback zoom=${camFinal.zoom}`);
  const visibleTexts = inventory(scene4, 295).filter((t) => t.kind === "text" && t.opacity >= 0.8);
  for (const title of ["1. Heat Moves", "2. Equal Flow", "3. Cooling Curve", "4. Equilibrium"]) {
    const hit = visibleTexts.find((t) => t.text === title);
    assert.ok(hit, `final overview includes "${title}"`);
    assert.ok(hit.box.x0 >= 15 && hit.box.x1 <= 1265, `"${title}" horizontally inside frame: [${hit.box.x0}, ${hit.box.x1}]`);
    assert.ok(hit.box.y0 >= 15 && hit.box.y1 <= 705, `"${title}" vertically inside frame: [${hit.box.y0}, ${hit.box.y1}]`);
  }
  const craftEnd = measureCraftFrame(scene4, 295, "scene4", 295 / 30, theme, FEATURES);
  assert.equal(craftEnd.metrics.labelCrossings, 0, `no label crossings on final overview: ${craftEnd.issues.map((i) => i.text).join("; ")}`);
  assert.equal(craftEnd.issues.filter((i) => i.blocking).length, 0, `no blocking craft errors on final overview: ${craftEnd.issues.filter((i) => i.blocking).map((i) => i.text).join("; ")}`);
});

const keepDir = process.env.KEEP_WHITEBOARD_STILLS;
const stillDir = keepDir ? (mkdirSync(keepDir, { recursive: true }), keepDir) : mkdtempSync(join(tmpdir(), "opensourcebook-wb-stills-"));
let browser: Awaited<ReturnType<typeof import("@remotion/renderer").openBrowser>> | undefined;

after(async () => {
  if (browser) await browser.close({ silent: true });
  if (!keepDir) rmSync(stillDir, { recursive: true, force: true });
});

test("renders paused studio whiteboard PNG stills across draw, highlight, erase smear, travel, a look back, and whole-board pullback", async () => {
  const { theme, scene1, scene2, scene3, scene4 } = buildFourSceneWhiteboard();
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
    { name: "04-mid-travel-horizontal.png", scene: scene2, frame: 12 },
    { name: "04b-mid-travel-vertical.png", scene: scene3, frame: 12 },
    { name: "04c-back-at-scene-1.png", scene: scene4, frame: 30 },
    { name: "05-end-pullback.png", scene: scene4, frame: 295 },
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
