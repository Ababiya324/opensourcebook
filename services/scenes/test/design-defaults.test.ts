/**
 * Steps 1-3 (ideaDesign, bannedDefaults, buildingBlocks):
 * - Design-from-idea skill & knowledge loading gated on `ideaDesign`
 * - All 7 initial banned cheap defaults, persistent growth across review rounds, structural detection,
 *   review/polish integration, and clean bypass when `bannedDefaults` is OFF
 * - Shelf pieces framed as inspectable building blocks and fallbacks when `buildingBlocks` is ON vs OFF
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  appendBannedDefaults,
  bannedDefaultsPromptSection,
  bannedFilePath,
  detectBannedDefaults,
  detectBannedDefaultsInDraft,
  INITIAL_BANNED_DEFAULTS,
  readBannedDefaults,
  recordReviewDefaults,
} from "../src/banned.ts";
import { useChrome } from "../src/chrome.ts";
import type { Cut } from "../src/cut.ts";
import { featureEnabled } from "../src/features.ts";
import { build, formatProblems } from "../engine/language/build.ts";
import { DESIGN_FROM_IDEA_PAGE, givenPages, knowledgeText, sectionsOf, shelfIntro } from "../src/knowledge.ts";
import { forVideo, notGiven } from "../src/prompt.ts";
import { polishText, reviewBannedDefaults, reviewFromText, viewerCall, viewerPrompt, type Review, type ViewerSession } from "../src/review.ts";
import { pieceAnatomy, shippedPieces } from "../src/shelf.ts";
import { anatomyText, findPiece, findPieceDescription, shelfForIdea, shelfToolFraming } from "../src/shelf-tools.ts";
import { readSkill } from "../src/skills.ts";
import { listStyles } from "../src/styles.ts";
import { emptyDraft, type Draft, type ToolContext } from "../src/tools.ts";
import { passages } from "./fixtures/scenes.ts";

useChrome();

const root = mkdtempSync(join(tmpdir(), "opensourcebook-design-defaults-"));
after(() => rmSync(root, { recursive: true, force: true }));

const makeRequest = (style = listStyles()[0]!.id) =>
  ({
    id: "r-b1",
    title: "How attention connects words",
    brief: "show how words attend to each other",
    assumes: [],
    frame: { width: 1080, height: 1920 },
    targetSeconds: 45,
    style,
    passages,
    limits: { minScenes: 2, maxScenes: 12, narrationMaxChars: 600, visualMinChars: 20, visualMaxChars: 700, onScreenTextMax: 4 },
  }) as never;

const sampleCut: Cut = {
  key: "k1",
  file: "video.mp4",
  bytes: 1,
  durationMs: 12_000,
  spans: [
    { id: "s1", startMs: 0, endMs: 6_000 },
    { id: "s2", startMs: 6_000, endMs: 12_000 },
  ],
  words: [
    { text: "Each", start: 0.2, end: 0.5, beat: "s1" },
    { text: "word", start: 0.55, end: 0.9, beat: "s1" },
    { text: "connects.", start: 0.95, end: 1.4, beat: "s1" },
    { text: "Energy", start: 6.2, end: 6.6, beat: "s2" },
    { text: "drains.", start: 6.7, end: 7.2, beat: "s2" },
  ],
  holds: [],
  voice: { id: "silent", label: "No voice", real: false },
  number: 1,
  renderMs: 1,
  at: "",
};

const sampleReview: Review = {
  taught: "Every word weighs the other words directly. Stronger links carry thicker lines.",
  worked: { strengths: ["clear ring layout"], bestMoment: "0:03, the link weights lighting up" },
  faults: [{ at: "0:07", what: "The scene repeats a cookie-cutter bullet list on every beat.", lens: "picture" }],
  weakestMoment: "0:07, static card row",
  topChange: "Replace the card row with one mechanism changing in place.",
  cheapDefaults: ["Putting a drop-shadow badge behind every number"],
  via: "tool",
};

// ---------------------------------------------------------------------------------------------------------------------
// Step 1: ideaDesign — Design from the idea, not from a shelf piece

test("design-from-idea.md teaches planning, mechanisms, animated sources, motion and worlds, with examples that say they are one of many", () => {
  const style = listStyles()[0]!.id;
  const video = forVideo(makeRequest(style), style);
  const doc = readSkill("make-a-video", "references/design-from-idea.md", video);
  assert.ok(doc, "design-from-idea.md should be readable via readSkill");
  assert.deepEqual(sectionsOf(doc), [
    "Plan the video's inventions",
    "From idea to motion: the thinking, on unrelated topics",
    "Drawing a mechanism from shapes, with parts that move",
    "What the sources cite, built and animated",
    "Motion design",
    "How a style's world colors these choices",
    "Questions before a beat",
  ]);
  // Examples are framed as one of many, never as the spec.
  assert.match(doc, /Every example on this page is one example\. The right design depends entirely on what this idea needs to show, and may look nothing like any of them\. None is enough on its own/);
  // The thinking goes idea, mechanism, parts, motion, what to notice, over several unrelated topics.
  const worked = [...doc.matchAll(/^### (.+)$/gm)];
  assert.ok(worked.length >= 5, "several worked examples, so no one topic anchors the page");
  for (const step of ["Idea:", "Mechanism:", "Parts:", "Motion:", "Notice:", "Further:"]) {
    assert.equal(doc.split(`**${step}**`).length - 1, worked.length, `each worked example has ${step}`);
  }
  // Motion design and animated sources are covered, by what they do.
  for (const word of ["Anticipation", "Overshoot", "Follow-through", "Stagger", "Cause, then effect", "Holding while the voice lands", "**Tables.**", "**Graphs.**", "**Equations and derivations.**", "**Figures.**"]) {
    assert.ok(doc.includes(word), `the page covers ${word}`);
  }
  assert.match(doc, /ready-made icon/);
  assert.match(doc, /moving background is optional/i);
});

test("design-from-idea.md's scenes and programs build as written", async () => {
  const style = listStyles()[0]!.id;
  const video = forVideo(makeRequest(style), style);
  const doc = readSkill("make-a-video", "references/design-from-idea.md", video)!;
  const blocks = [...doc.matchAll(/\n\n((?: {4}.*\n)+)/g)].map((m) => m[1]!.replace(/^ {4}/gm, "")).filter((b) => b.startsWith("program ") || b.startsWith("@0"));
  assert.ok(blocks.length >= 3);
  const words = Array.from({ length: 30 }, (_, i) => ({ start: i * 0.5 }));
  const ctx = { fps: 30, width: 1080, height: 1920, frames: 600, words, theme: { colors: { ink: "#111111", accent: "#ff0000", paper: "#ffffff", highlight: "#ffff00" }, fonts: { title: "a", body: "b" }, moveFrames: 10, ease: "linear" as const } };
  for (const block of blocks) {
    const built = await build(block, { ctx });
    assert.deepEqual(built.problems, [], formatProblems(built.problems));
  }
});

test("knowledge.ts points to design-from-idea.md, with its parts and when to open it, while ideaDesign is on; it is never given whole", () => {
  const style = listStyles()[0]!.id;
  const video = forVideo(makeRequest(style), style);
  const doc = readSkill("make-a-video", "references/design-from-idea.md", video)!;

  // Never a given page, whichever way the switch is.
  for (const flags of [{ ideaDesign: true }, { ideaDesign: false }]) {
    assert.ok(!givenPages(flags).includes(DESIGN_FROM_IDEA_PAGE));
    assert.ok(!knowledgeText(video, { style, open: false, features: flags }).includes(`<page file="skills/${DESIGN_FROM_IDEA_PAGE}">`));
    assert.ok(notGiven(video, { features: flags }).includes(DESIGN_FROM_IDEA_PAGE), "listed among the files to open");
  }

  // ON: its few essentials and a short pointer that says when to open it and what is in it.
  const textOn = knowledgeText(video, { style, open: false, features: { ideaDesign: true } });
  const pointer = textOn.slice(textOn.indexOf("## Designing from the idea"), textOn.indexOf("## Making an Open Sourcebook video"));
  assert.ok(pointer.startsWith("## Designing from the idea"));
  assert.match(pointer, /read_skill make-a-video references\/design-from-idea\.md/);
  assert.match(pointer, /Open its page before the first beat, and again for a beat that shows a mechanism or something the sources cite \(read_skill make-a-video references\/design-from-idea\.md.*\); write_beat takes no beat until it is opened once\./);
  // The essentials an agent acts on without opening the page.
  assert.match(pointer, /designPlan/);
  assert.match(pointer, /parts really move/);
  assert.match(pointer, /Rebuild what the sources cite/);
  assert.match(pointer, /Cause, then effect/);
  assert.ok(pointer.includes(`Its parts: ${sectionsOf(doc).join("; ")}.`));
  assert.ok(Buffer.byteLength(pointer) < 1_600, `the essentials and the pointer stay short (${Buffer.byteLength(pointer)} bytes)`);

  // OFF: no pointer section, via flags and via env.
  assert.ok(!knowledgeText(video, { style, open: false, features: { ideaDesign: false } }).includes("## Designing from the idea"));
  assert.ok(!knowledgeText(video, { style, open: false, env: { SCENES_DISABLE: "ideaDesign" } }).includes("## Designing from the idea"));

  // Matches active process.env switch
  assert.equal(knowledgeText(video, { style, open: false }).includes("## Designing from the idea"), featureEnabled("ideaDesign"));
});

// ---------------------------------------------------------------------------------------------------------------------
// Step 2: bannedDefaults — Persistent banned list of cheap defaults that grows

test("INITIAL_BANNED_DEFAULTS seeds all 7 cheap defaults in plain words", () => {
  assert.equal(INITIAL_BANNED_DEFAULTS.length, 7);
  const ids = INITIAL_BANNED_DEFAULTS.map((d) => d.id);
  assert.deepEqual(ids, [
    "ring-pointer",
    "slide-skeleton",
    "uniform-fade",
    "passive-center",
    "three-card-row",
    "flat-screenshot-card",
    "pale-crossing-lines",
  ]);
  const patterns = INITIAL_BANNED_DEFAULTS.map((d) => d.pattern).join("\n");
  assert.match(patterns, /ring around something to point at it/i);
  assert.match(patterns, /title, one thing, and a caption on every scene/i);
  assert.match(patterns, /Everything fading in uniformly/i);
  assert.match(patterns, /Everything centred passively on canvas/i);
  assert.match(patterns, /Three cards in a row boilerplate/i);
  assert.match(patterns, /screenshot pasted flat on a card/i);
  assert.match(patterns, /Thin, pale lines crossing labels/i);
});

test("banned defaults persist and grow cleanly across review rounds without duplicates", () => {
  const projectDir = mkdtempSync(join(root, "project-"));
  const jobDir = mkdtempSync(join(root, "job-"));
  const on = { flags: { bannedDefaults: true } };

  // Starts with the 7 seeded defaults
  const initial = readBannedDefaults(jobDir, on);
  assert.equal(initial.length, 7);
  assert.ok(initial.every((d) => d.origin === "seed"));

  // Round 1 review adds a newly spotted default and persists to disk
  const r1 = appendBannedDefaults(
    jobDir,
    [{ pattern: "Repeating the same two-column box split on every beat", spottedIn: "cut 1" }],
    on,
  );
  assert.equal(r1.added.length, 1);
  assert.equal(r1.entries.length, 8);
  assert.ok(existsSync(bannedFilePath(jobDir)));

  // Round 2: duplicate is ignored while a fresh default grows the list to 9
  const r2 = appendBannedDefaults(
    jobDir,
    [
      { pattern: "repeating the same two-column box split on every beat!" },
      { pattern: "Drawing a ring around something to point at it" },
      { pattern: "Leaving a floating icon in the top-right corner of every beat", spottedIn: "cut 2" },
    ],
    on,
  );
  assert.equal(r2.added.length, 1);
  assert.equal(r2.entries.length, 9);

  // Reading fresh from disk restores all 9
  const reloaded = readBannedDefaults(jobDir, on);
  assert.equal(reloaded.length, 9);
  assert.equal(reloaded.filter((d) => d.origin === "review").length, 2);

  // Project-level banned defaults merge ahead of job-level defaults
  appendBannedDefaults(projectDir, [{ pattern: "Giant watermark header bar on every beat" }], on);
  const merged = readBannedDefaults(jobDir, { ...on, projectFolder: projectDir });
  assert.equal(merged.length, 10);
  assert.ok(merged.some((d) => /Giant watermark header bar/.test(d.pattern)));

  // Review extraction records both explicit cheapDefaults and novel recurring faults
  const jobDir2 = mkdtempSync(join(root, "job-review-"));
  const rec = recordReviewDefaults(jobDir2, sampleReview, 1, on);
  assert.equal(rec.added.length, 2);
  assert.equal(readBannedDefaults(jobDir2, on).length, 9);
  const savedJson = JSON.parse(readFileSync(bannedFilePath(jobDir2), "utf8"));
  assert.equal(savedJson.version, 1);
  assert.equal(savedJson.entries.length, 9);
});

test("automated heuristic detection flags all 7 banned defaults and stays quiet on idea-driven scenes", () => {
  const on = { flags: { bannedDefaults: true } };

  // 1. Ring pointer
  const ring = detectBannedDefaults(
    [{ id: "s1", source: `@0\nbox a "Input"\nmark ring a color=accent` }],
    on,
  );
  assert.ok(ring.some((m) => m.id === "ring-pointer"), JSON.stringify(ring));

  // 2. Slide skeleton repeated across scenes
  const slideScene = `@0\ntext h "Heading" role=title\nbox mid "Diagram"\ntext cap "Summary line" role=caption`;
  const slide = detectBannedDefaults(
    [
      { id: "s1", source: slideScene },
      { id: "s2", source: slideScene },
    ],
    on,
  );
  assert.ok(slide.some((m) => m.id === "slide-skeleton"), JSON.stringify(slide));
  // Single scene alone is not "on every scene"
  assert.ok(!detectBannedDefaults([{ id: "s1", source: slideScene }], on).some((m) => m.id === "slide-skeleton"));

  // 3. Uniform fade-ins
  const fade = detectBannedDefaults(
    [
      {
        id: "s1",
        source: `@0 enter=fade\ntext a "One" enter=fade\nbox b "Two" enter=fade\ntext c "Three" enter=fade`,
      },
    ],
    on,
  );
  assert.ok(fade.some((m) => m.id === "uniform-fade"), JSON.stringify(fade));

  // 4. Passive centering
  const centered = detectBannedDefaults(
    [
      { id: "s1", source: `@0\nstack s align=center\n  text a "One" align=center` },
      { id: "s2", source: `@0\nstack s align=center\n  text b "Two" align=center` },
    ],
    on,
  );
  assert.ok(centered.some((m) => m.id === "passive-center"), JSON.stringify(centered));

  // 5. Three cards in a row boilerplate
  const cards = detectBannedDefaults(
    [
      {
        id: "s1",
        source: `@0\nrow cards gap=20\n  box c1 "Step 1"\n  box c2 "Step 2"\n  box c3 "Step 3"`,
      },
    ],
    on,
  );
  assert.ok(cards.some((m) => m.id === "three-card-row"), JSON.stringify(cards));

  // 6. Flat screenshot pasted on a card
  const shot = detectBannedDefaults(
    [
      {
        id: "s1",
        source: `@0\nstack card role=panel\n  image fig asset=screenshot-1 w=800 h=500`,
      },
    ],
    on,
  );
  assert.ok(shot.some((m) => m.id === "flat-screenshot-card"), JSON.stringify(shot));

  // 7. Thin, pale lines crossing labels
  const pale = detectBannedDefaults(
    [
      {
        id: "s1",
        source: `@0\nring w size=600\n  text w1 "River"\n  text w2 "Bank"\narrow w1 -> w2 strokeWidth=1 color=muted`,
      },
    ],
    on,
  );
  assert.ok(pale.some((m) => m.id === "pale-crossing-lines"), JSON.stringify(pale));

  // Idea-driven scene: ring of words with bold weighted links and varied motion -> zero banned matches
  const clean = detectBannedDefaults(
    [
      {
        id: "s1",
        source: `@0\nring words size=640\n  text w1 "River" enter=pop\n  text w2 "Bank" enter=rise\n  text w3 "Flow" enter=draw\narrow w1 -> w2 strokeWidth=6 color=accent\nfocus w1`,
      },
    ],
    on,
  );
  assert.deepEqual(clean, []);
});

test("review.ts flags banned defaults and grows the list when bannedDefaults is ON, and bypasses cleanly when OFF", async () => {
  const dirOn = mkdtempSync(join(root, "review-on-"));
  const dirOff = mkdtempSync(join(root, "review-off-"));
  const draft: Draft = {
    ...emptyDraft(),
    script: {
      title: "Attention",
      idea: "Words connect directly",
      scenes: [
        { id: "s1", narration: "Each word connects.", onScreenText: [], visual: "ring of words", cites: [] },
        { id: "s2", narration: "Energy drains.", onScreenText: [], visual: "draining battery", cites: [] },
      ],
    },
    scenes: {
      s1: { source: `@0\nrow r\n  box c1 "A"\n  box c2 "B"\n  box c3 "C"\nmark ring c1`, built: true, looked: true, writes: 1, looks: 1 },
      s2: { source: `@0\ntext h "Loss" role=title\nbox m "Chart"\ntext f "30%" role=caption`, built: true, looked: true, writes: 1, looks: 1 },
    },
  };

  // ON: viewerPrompt lists banned defaults, submit_review persists new cheapDefaults, polishText flags matches
  const sessionOn: ViewerSession = {
    request: makeRequest(),
    cut: sampleCut,
    video: "",
    folder: dirOn,
    features: { bannedDefaults: true },
    watched: 0,
    framesShown: 0,
  };
  const vpOn = viewerPrompt(sessionOn);
  assert.match(vpOn, /Cheap visual defaults to watch out for/);
  assert.match(vpOn, /Drawing a ring around something to point at it/);

  const submitOn = await viewerCall("submit_review", sampleReview, sessionOn);
  assert.ok(!submitOn.isError);
  assert.ok(existsSync(bannedFilePath(dirOn)), "submit_review persists new cheap defaults when enabled");
  assert.ok(readBannedDefaults(dirOn, { flags: { bannedDefaults: true } }).length >= 9);

  const polishOn = polishText(sampleReview, draft, sampleCut, { folder: dirOn, flags: { bannedDefaults: true } });
  assert.match(polishOn, /# Cheap defaults spotted/);
  assert.match(polishOn, /Drawing a ring around something to point at it/);
  assert.match(polishOn, /Three cards in a row boilerplate/);

  // Text fallback review parses Cheap defaults heading cleanly
  const fromText = reviewFromText("Taught: words link.\nFaults: none\nCheap defaults:\n- Decorative badge on every beat\nTop change: keep it direct.");
  assert.deepEqual(fromText?.cheapDefaults, ["Decorative badge on every beat"]);

  // OFF: everything bypasses cleanly with zero disk writes and zero prompt noise
  const off = { flags: { bannedDefaults: false } };
  assert.deepEqual(readBannedDefaults(dirOff, off), []);
  assert.equal(bannedDefaultsPromptSection(dirOff, off), "");
  assert.deepEqual(appendBannedDefaults(dirOff, [{ pattern: "Some new default" }], off), { entries: [], added: [] });
  assert.ok(!existsSync(bannedFilePath(dirOff)));
  assert.deepEqual(detectBannedDefaultsInDraft(draft, off), []);
  assert.deepEqual(reviewBannedDefaults(draft, sampleReview, { folder: dirOff, ...off }, 1), { active: [], matches: [], added: [] });

  const sessionOff: ViewerSession = { ...sessionOn, folder: dirOff, features: { bannedDefaults: false }, review: undefined };
  assert.doesNotMatch(viewerPrompt(sessionOff), /Cheap visual defaults to watch out for/);
  await viewerCall("submit_review", sampleReview, sessionOff);
  assert.ok(!existsSync(bannedFilePath(dirOff)), "submit_review does not write banned-defaults.json when disabled");
  const polishOff = polishText(sampleReview, draft, sampleCut, { folder: dirOff, ...off });
  assert.doesNotMatch(polishOff, /# Cheap defaults spotted/);
  assert.doesNotMatch(polishOff, /# Added to this video's banned defaults/);

  // Active process.env check
  const envActive = featureEnabled("bannedDefaults");
  assert.equal(readBannedDefaults(undefined).length > 0, envActive);
});

// ---------------------------------------------------------------------------------------------------------------------
// Step 3: buildingBlocks — Shelf pieces become building blocks

test("buildingBlocks gates shelf framing in knowledge.ts and shelf-tools.ts (ON vs OFF)", async () => {
  const style = listStyles()[0]!.id;
  const video = forVideo(makeRequest(style), style);

  // knowledge.ts shelfIntro & knowledgeText
  const introOn = shelfIntro({ buildingBlocks: true, ideaDesign: true });
  assert.match(introOn, /building block/i);
  assert.match(introOn, /fallback/i);
  assert.match(introOn, /not.*template|rather than finished full-scene templates/i);

  const introOff = shelfIntro({ buildingBlocks: false, ideaDesign: false });
  assert.doesNotMatch(introOff, /building block/i);
  assert.match(introOff, /program you run by name/i);

  const ktOn = knowledgeText(video, { style, open: false, features: { buildingBlocks: true, ideaDesign: true } });
  assert.ok(ktOn.includes(introOn));
  const ktOff = knowledgeText(video, { style, open: false, features: { buildingBlocks: false, ideaDesign: false } });
  assert.ok(ktOff.includes(introOff));

  // shelf-tools.ts helpers
  assert.match(findPieceDescription({ flags: { buildingBlocks: true, ideaDesign: true } }), /building blocks/i);
  assert.match(findPieceDescription({ flags: { buildingBlocks: true, ideaDesign: true } }), /fallbacks/i);
  assert.doesNotMatch(findPieceDescription({ flags: { buildingBlocks: false, ideaDesign: false } }), /building blocks/i);

  assert.match(shelfToolFraming(10, { flags: { buildingBlocks: true, ideaDesign: true } }), /building blocks/i);
  assert.doesNotMatch(shelfToolFraming(10, { flags: { buildingBlocks: false, ideaDesign: false } }), /building blocks/i);

  const ideaSheetOn = await shelfForIdea(join(root, "sheet-on"), { flags: { buildingBlocks: true, ideaDesign: true } });
  assert.ok(ideaSheetOn);
  assert.match(ideaSheetOn.text, /building blocks/i);
  assert.match(ideaSheetOn.text, /never as finished scene templates/i);

  const ideaSheetOff = await shelfForIdea(join(root, "sheet-off"), { flags: { buildingBlocks: false, ideaDesign: false } });
  assert.ok(ideaSheetOff);
  assert.doesNotMatch(ideaSheetOff.text, /building blocks/i);
  assert.match(ideaSheetOff.text, /The shelf has \d+ pieces/);

  // findPiece.run respects active buildingBlocks feature switch
  const ctx = { draft: { scenes: {} }, folder: join(root, "find-piece") } as unknown as ToolContext;
  const savedDisable = process.env.SCENES_DISABLE;
  try {
    process.env.SCENES_DISABLE = "";
    const allOn = await findPiece.run({}, ctx);
    assert.match(allOn.text, /building blocks/i);
    const hitOn = await findPiece.run({ want: "compare amounts" }, ctx);
    assert.match(hitOn.text, /Building blocks that fit/i);
    assert.match(findPiece.description, /building blocks/i);

    process.env.SCENES_DISABLE = "buildingBlocks,ideaDesign";
    const allOff = await findPiece.run({}, ctx);
    assert.doesNotMatch(allOff.text, /building blocks/i);
    assert.match(allOff.text, /The shelf: \d+ pieces/);
    const hitOff = await findPiece.run({ want: "compare amounts" }, ctx);
    assert.match(hitOff.text, /Pieces that fit/i);
    assert.doesNotMatch(findPiece.description, /building blocks/i);
  } finally {
    if (savedDisable === undefined) delete process.env.SCENES_DISABLE;
    else process.env.SCENES_DISABLE = savedDisable;
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Building-block anatomy and the on-demand composition handbook

test("pieceAnatomy reads parts, helpers, settings and timing from real shipped pieces", () => {
  const pieces = shippedPieces();
  assert.ok(pieces.length >= 10);
  let withParts = 0;
  let timed = 0;
  for (const p of pieces) {
    const a = pieceAnatomy(p);
    assert.deepEqual(a.params.map((x) => x.name), Object.keys(p.params));
    for (const x of a.params) {
      assert.equal(x.defaultValue, p.params[x.name]);
      assert.equal(x.about, p.about?.[x.name]);
    }
    for (const part of a.parts) assert.match(part, /^[^\s]+ \((path|text|group)\)$/);
    assert.equal(a.composable, a.parts.length > 0 && /\b[WH]\b/.test(p.source));
    if (a.parts.length) withParts++;
    if (a.timed) timed++;
  }
  assert.ok(withParts >= pieces.length * 0.9, "nearly every piece draws addressable parts");
  assert.ok(timed >= 1);
});

test("pieceAnatomy ignores comments and names families with a star", () => {
  const entry = {
    name: "probe",
    doc: "x",
    params: { n: "3" },
    about: { n: "how many" },
    source: [
      '// path("commented", {}) text("also-commented", {})',
      'const at = beats(3, args.when, []);',
      'const g = group("holder", {});',
      'for (let i = 0; i < 3; i++) {',
      '  path("dot" + i, { points: circle(0, 0, W / 10) });',
      '  text(`name${i}-${i}`, { text: "x", size: fitSize("x", 10, W) });',
      '  appear("dot0", at[i]);',
      '}',
      'path("ring", { points: arc(0, 0, 5, 0, TAU) }); // text("trailing", {})',
    ].join("\n"),
  } as never;
  const a = pieceAnatomy(entry);
  assert.deepEqual(a.parts, ["holder (group)", "dot* (path)", "name*-* (text)", "ring (path)"]);
  assert.ok(a.helpers.includes("circle") && a.helpers.includes("arc") && a.helpers.includes("fitSize") && a.helpers.includes("beats") && a.helpers.includes("appear"));
  assert.deepEqual(a.params, [{ name: "n", defaultValue: "3", about: "how many" }]);
  assert.equal(a.timed, true);
  assert.equal(a.composable, true);
});

test("find_piece with a name adds the Building-block anatomy only when buildingBlocks is on", async () => {
  const ctx = { draft: { scenes: {} }, folder: join(root, "anatomy") } as unknown as ToolContext;
  const p = shippedPieces()[0]!;
  const saved = process.env.SCENES_DISABLE;
  try {
    process.env.SCENES_DISABLE = "";
    const on = await findPiece.run({ name: p.name }, ctx);
    assert.match(on.text, /Building-block anatomy/);
    assert.ok(on.text.indexOf("Building-block anatomy") < on.text.indexOf(`program my-${p.name}`));
    assert.ok(on.text.includes(anatomyText(p)));
    assert.match(on.text, /Addressable parts:/);
    assert.match(on.text, /Settings that bend it:/);
    for (const k of Object.keys(p.params)) assert.ok(on.text.includes(k));

    process.env.SCENES_DISABLE = "buildingBlocks";
    const off = await findPiece.run({ name: p.name }, ctx);
    assert.doesNotMatch(off.text, /Building-block anatomy/);
    assert.ok(off.text.includes(`program my-${p.name}`));
  } finally {
    if (saved === undefined) delete process.env.SCENES_DISABLE;
    else process.env.SCENES_DISABLE = saved;
  }
});

test("visual-composition.md is read on demand, not given with every video", () => {
  const style = listStyles()[0]!.id;
  const video = forVideo(makeRequest(style), style);
  const file = "references/visual-composition.md";
  const doc = readSkill("make-a-video", file, video);
  assert.ok(doc, "visual-composition.md should be readable via readSkill");
  assert.match(doc, /radial web/i);
  assert.match(doc, /draining vessel/i);
  assert.match(doc, /Building-block anatomy/);
  assert.match(doc, /@0 carry/);
  assert.ok(doc.length >= 8_000 && doc.length <= 14_000);
  assert.ok(!givenPages({ ideaDesign: true, buildingBlocks: true }).some((f) => f.endsWith("visual-composition.md")));
  assert.ok(notGiven(video, { features: { ideaDesign: true, buildingBlocks: true } }).some((f) => f.endsWith("visual-composition.md")));
});

test("design-from-idea.md is opened on demand and points at the other references", () => {
  const style = listStyles()[0]!.id;
  const video = forVideo(makeRequest(style), style);
  const doc = readSkill("make-a-video", "references/design-from-idea.md", video)!;
  assert.ok(Buffer.byteLength(doc) <= 32_000, "deep, but one page an agent reads whole");
  for (const ref of ["visual-composition.md", "style-worlds.md", "worked-math.md", "simulation.md", "depicting.md", "scene-language.md"]) {
    assert.ok(doc.includes(`references/${ref}`), `points at ${ref}`);
  }
});
