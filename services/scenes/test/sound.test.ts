import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { defaultWorldSound, EFFECT_GAP, graph, KIT, mix, placements, SPARSE_BED_LEVEL, WORLD_BED_LEVEL, worldSoundNote } from "../src/sound.ts";
import type { StyleWorld } from "../engine/style/world.ts";

const dir = mkdtempSync(join(tmpdir(), "opensourcebook-scenes-sound-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const scenes = [
  { id: "s1", offset: 0, words: [0.25, 0.6, 1.0, 1.4, 1.9].map((start) => ({ start })) },
  { id: "s2", offset: 3, words: [0.25, 0.7, 1.2, 1.6].map((start) => ({ start })) },
];

test("every kit sound has its source", () => {
  assert.ok(Object.keys(KIT.music).length >= 1 && Object.keys(KIT.sfx).length >= 1);
  for (const name of [...Object.keys(KIT.music), ...Object.keys(KIT.sfx)]) assert.ok(existsSync(join(import.meta.dirname, "..", "audio", "kit", "src", `${name}.mp3`)), name);
});

test("placements land on scene words, drop what does not exist, keep effects apart and levels in range", () => {
  const { hits, music } = placements({
    music: [{ scene: "s1", at: 2, name: "focus", level: 5, why: "" }, { scene: "s2", at: 0, name: "nope", level: -4, why: "" }],
    effects: [
      { scene: "s1", at: 4, name: "pop", level: -10, why: "" },
      { scene: "s2", at: 0, name: "pop", level: -30, why: "too close to the one before" },
      { scene: "s2", at: 3, name: "whoosh", level: -60, why: "" },
      { scene: "s9", at: 0, name: "pop", level: -20, why: "" },
      { scene: "s2", at: 9, name: "pop", level: -20, why: "" },
    ],
  }, scenes, 10);
  assert.deepEqual(hits.map((h) => [h.name, h.at, h.level]), [["pop", 1.9, -18], ["whoosh", 4.6, -40]]);
  assert.deepEqual(music.map((m) => [m.name, m.at, m.level]), [["focus", 0, -80], ["focus", 1, 0]]);
});

test("with no music the graph still mixes the voice and fades out at the end", () => {
  const g = graph([], [], 8, "anull");
  assert.match(g, /\[sc\]anullsink/);
  assert.match(g, /afade=t=out:st=6\.000:d=2\.000/);
});

test("the voice with a bed and an effect is mastered to -14 LUFS", async () => {
  const voice = join(dir, "voice.wav");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=300:duration=6", "-af", "volume=0.3,apad=pad_dur=3", "-ar", "48000", "-ac", "1", voice]);
  const { hits, music } = placements({ music: [{ scene: "s1", at: 0, name: Object.keys(KIT.music)[0]!, level: -2, why: "" }], effects: [{ scene: "s2", at: 1, name: Object.keys(KIT.sfx)[0]!, level: -20, why: "" }] }, scenes, 9);
  const out = await mix({ voice, hits, music, seconds: 9, folder: dir, kitDir: join(dir, "kit") });
  assert.ok(Math.abs(out.lufs + 14) < 0.6, `${out.lufs} LUFS`);
  assert.ok(out.truePeak <= -1, `${out.truePeak} dBTP`);
  const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", out.file], { encoding: "utf8" }));
  assert.ok(Math.abs(seconds - 9) < 0.05, `${seconds} s`);
});

// A world written out here, drawing its names from the kit so no sound is named twice.
const bedNames = Object.keys(KIT.music);
const cueNames = Object.keys(KIT.sfx);
const worldOf = (sound: StyleWorld["sound"]): StyleWorld => ({
  space: "canvas", transition: { mode: "carry" }, transforms: ["morph"], pointing: { mode: "dim" }, camera: { feel: "glide" },
  pacing: { holdFrames: 20, maxConcurrent: 2 }, text: { maxWordsPerFrame: 12, titleRatio: 2 }, sound,
  rules: { lineWeight: { min: 2, max: 8, boldThinRatio: 2 }, fullness: { maxItems: 6, minEmptyShare: 0.3 }, pacingMinHoldFrames: 12, titleLabelRatio: 2.5, maxAccentShare: 0.2 },
});

test("a sparse world keeps effects twice as far apart, and anything else keeps the usual gap", () => {
  const short = cueNames.find((n) => KIT.sfx[n]!.seconds < EFFECT_GAP)!;
  assert.ok(short, "the kit has an effect shorter than the gap");
  const effects = [
    { scene: "s1", at: 0, name: short, level: -20, why: "" },
    { scene: "s1", at: 4, name: short, level: -20, why: "1.9 s later" },
    { scene: "s2", at: 3, name: short, level: -20, why: "4.6 s in" },
    { scene: "s2", at: 1, name: short, level: -20, why: "3.7 s in" },
  ];
  const at = (opts?: { sparse?: boolean }) => placements({ music: [], effects }, scenes, 10, opts).hits.map((h) => h.at);
  assert.deepEqual(at(), [0, 1.9, 3.7]);
  assert.deepEqual(at({ sparse: false }), at());
  assert.deepEqual(at({}), at());
  // Usually 4.6 s is too close to 3.7 s. Sparse: 1.9 s after the first is too close, and 3.7 s is far enough.
  assert.deepEqual(at({ sparse: true }), [0, 3.7]);
  const exact = placements({ music: [], effects: [{ scene: "s1", at: 0, name: short, level: -20, why: "" }, { scene: "s2", at: 0, name: short, level: -20, why: "exactly 3 s later" }] }, scenes, 10, { sparse: true });
  assert.deepEqual(exact.hits.map((h) => h.at), [0, 3], "a gap of exactly twice the usual one is allowed");
  // Music is not thinned.
  const beds = { music: [{ scene: "s1", at: 0, name: bedNames[0]!, level: -4, why: "" }, { scene: "s2", at: 0, name: bedNames[0]!, level: -8, why: "" }], effects: [] };
  assert.deepEqual(placements(beds, scenes, 10, { sparse: true }).music, placements(beds, scenes, 10).music);
});

test("a long effect still holds its own length when it is longer than the sparse gap", () => {
  const long = cueNames.find((n) => KIT.sfx[n]!.seconds > EFFECT_GAP)!;
  assert.ok(long);
  const plan = { music: [], effects: [{ scene: "s1", at: 0, name: long, level: -20, why: "" }, { scene: "s1", at: 1, name: long, level: -20, why: "0.25 s in" }] };
  assert.equal(placements(plan, scenes, 10).hits.length, 1);
  assert.equal(placements(plan, scenes, 10, { sparse: true }).hits.length, 1);
});

test("a world with a bed the kit has gives a plan with that bed from the first word, and an agent's own choice is never replaced by it", () => {
  const plan = defaultWorldSound(worldOf({ beds: ["no-such-bed", bedNames[0]!, bedNames.at(-1)!], cues: [cueNames[0]!] }), "s1")!;
  assert.deepEqual(plan.music, [{ scene: "s1", at: 0, name: bedNames[0], level: WORLD_BED_LEVEL, why: "the style's own bed" }]);
  assert.deepEqual(plan.effects, []);
  const placed = placements(plan, scenes, 9);
  assert.deepEqual(placed.music.map((m) => [m.name, m.at, m.level]), [[bedNames[0], 0, WORLD_BED_LEVEL]]);
  assert.deepEqual(placed.hits, []);
  assert.ok(SPARSE_BED_LEVEL < WORLD_BED_LEVEL);
  assert.equal(defaultWorldSound(worldOf({ beds: [bedNames[0]!], sparse: true }), "s1")!.music[0]!.level, SPARSE_BED_LEVEL);
  // What produce does: the agent's plan wins, even a plan of silence.
  const chosen = { music: [], effects: [] };
  const resolve = (draft: typeof chosen | undefined) => draft ?? defaultWorldSound(worldOf({ beds: [bedNames[0]!] }), "s1") ?? { music: [], effects: [] };
  assert.equal(resolve(chosen), chosen);
  assert.equal(resolve(undefined).music.length, 1);
});

test("nothing is made up without a world, a bed the kit has, or a first scene", () => {
  assert.equal(defaultWorldSound(undefined, "s1"), undefined);
  assert.equal(defaultWorldSound(worldOf({ beds: [bedNames[0]!] }), undefined), undefined);
  assert.equal(defaultWorldSound(worldOf({ beds: [bedNames[0]!] }), ""), undefined);
  assert.equal(defaultWorldSound(worldOf({}), "s1"), undefined);
  assert.equal(defaultWorldSound(worldOf({ beds: [] }), "s1"), undefined);
  assert.equal(defaultWorldSound(worldOf({ beds: ["no-such-bed"], cues: [cueNames[0]!] }), "s1"), undefined);
});

test("the note says what a world leans toward in sound, and only names what the kit has", () => {
  assert.equal(worldSoundNote(undefined), "");
  assert.equal(worldSoundNote(worldOf({})), "");
  assert.equal(worldSoundNote(worldOf({ beds: ["no-such-bed"], cues: ["no-such-cue"] })), "");
  const note = worldSoundNote(worldOf({ beds: [bedNames[0]!, "no-such-bed"], cues: [cueNames[0]!, cueNames[1]!], sparse: true }));
  assert.ok(note.includes(bedNames[0]!) && note.includes(cueNames[0]!) && note.includes(cueNames[1]!));
  assert.ok(!note.includes("no-such"));
  assert.match(note, new RegExp(`at least ${EFFECT_GAP * 2} s apart`));
  assert.ok(!/at least/.test(worldSoundNote(worldOf({ beds: [bedNames[0]!], sparse: false }))));
  assert.ok(worldSoundNote(worldOf({ cues: [cueNames[0]!] })).includes(cueNames[0]!));
});
