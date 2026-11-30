import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { kokoroOption, kokoroService, kokoroVoices, kokoroInstalled, soundsIn, wordTimes, type Sounds } from "../src/kokoro.ts";
import { fitToPauses, speechOf, spread, spreadAtPauses, timeSentence, type Speech } from "../src/voice.ts";
import type { Word } from "../src/scene.ts";

/** What the real Kokoro gave for two sentences, recorded once (`fixtures/kokoro-sounds.json` says how). */
const recorded = (JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "kokoro-sounds.json"), "utf8")) as { sentences: { text: string; sounds: Sounds; speech: Speech }[] }).sentences;
const [long, numbers] = recorded as [(typeof recorded)[0], (typeof recorded)[0]];

const ordered = (words: Word[]) => words.every((w, i) => w.end > w.start && (i === 0 || w.start >= words[i - 1]!.end - 1e-6));
/** The pauses heard in a sentence, from its speech's start, long enough to be spoken pauses. */
const pausesOf = (speech: Speech) => speech.pauses.filter((p) => p.end - p.start >= 0.12).map((p) => ({ start: p.start - speech.start, end: p.end - speech.start }));
/** How many of those pauses some word is still sounding through. */
const wordsInPauses = (words: Word[], speech: Speech) => pausesOf(speech).filter((p) => words.some((w) => Math.min(w.end, p.end) - Math.max(w.start, p.start) > 0.05)).length;
const at = (words: Word[], text: string) => words.find((w) => w.text === text)!;

test("ffmpeg's quiet is read as the speech's start, its length, and the pauses inside it", () => {
  const log = ["silence_start: 0", "silence_end: 0.30 | silence_duration: 0.30", "silence_start: 1.20", "silence_end: 1.50 | silence_duration: 0.30", "silence_start: 2.80"].join("\n");
  assert.deepEqual(speechOf(log, 3), { start: 0.3, seconds: 2.5, pauses: [{ start: 1.2, end: 1.5 }] });
  assert.deepEqual(speechOf("", 2), { start: 0, seconds: 2, pauses: [] }, "no quiet heard: all of it is speech");
});

test("Kokoro's words are timed from its own sounds: every word, in order, numbers and symbols read as several words matched whole", () => {
  for (const s of recorded) {
    const words = s.text.split(" ");
    const times = wordTimes(words, s.sounds);
    assert.ok(times, s.text);
    assert.deepEqual(times.map((w) => w.text), words);
    assert.ok(ordered(times), s.text);
  }
  const times = wordTimes(numbers.text.split(" "), numbers.sounds)!;
  // "$5" is read "five dollars", "300" "three hundred", "kg" letter by letter: each written word gets all of its read words.
  assert.ok(at(times, "$5").end - at(times, "$5").start > 0.8, `"$5" is ${(at(times, "$5").end - at(times, "$5").start).toFixed(2)} s`);
  assert.ok(at(times, "300").end - at(times, "300").start > 0.6);
  assert.ok(at(times, "kg,").end - at(times, "kg,").start > 0.6);
  assert.ok(at(times, "and").end - at(times, "and").start < 0.25, "the short word after them is its own");
});

test("a word's time leaves out the pause the model holds on its punctuation", () => {
  const sounds: Sounds = { tokens: ["", "h", "ˈa", "ɪ", ",", " ", "j", "u", ".", ""], frames: [10, 10, 10, 10, 40, 0, 10, 10, 30, 10], seconds: 1.4 };
  assert.deepEqual(wordTimes(["Hi,", "you."], sounds), [{ text: "Hi,", start: 0.1, end: 0.4 }, { text: "you.", start: 0.8, end: 1 }]);
});

test("the timed words are compared with the estimate on the recorded sentences: the estimate sounds words through the pauses and drifts, the timed words do not", () => {
  for (const s of recorded) {
    const words = s.text.split(" ");
    const timed = timeSentence({ file: "", words, times: wordTimes(words, s.sounds)! }, s.speech, 0);
    const estimate = spread(words, 0, s.speech.seconds);
    assert.equal(wordsInPauses(timed, s.speech), 0, `no timed word sounds through a pause in "${s.text}"`);
    assert.ok(wordsInPauses(estimate, s.speech) >= 3, "the estimate runs words through the pauses heard");
    const drift = Math.max(...timed.map((w, i) => Math.abs(w.start - estimate[i]!.start)));
    assert.ok(drift > 0.5, `the estimate is off by up to ${drift.toFixed(2)} s`);
  }
});

test("a long sentence's last words are placed when they are spoken, from the sounds near its end", () => {
  const words = long.text.split(" ");
  const times = wordTimes(words, long.sounds)!;
  const placed = timeSentence({ file: "", words, times }, long.speech, 1);
  for (const [i, w] of placed.slice(-4).entries()) {
    const own = times[words.length - 4 + i]!;
    // Moved with the cut speech: the scene's time is the sound's time in its file, less the quiet cut before it, plus where the sentence starts.
    assert.ok(Math.abs(w.start - (own.start - long.speech.start + 1)) < 0.03, `${w.text}: ${w.start}`);
  }
  assert.ok(placed.at(-1)!.end <= 1 + long.speech.seconds + 1e-6, "the last word ends inside the speech");
  assert.ok(1 + long.speech.seconds - placed.at(-1)!.end < 0.3, "and near its end");
});

test("sounds that do not match the words are not trusted: the sentence falls back to the estimate", () => {
  const words = long.text.split(" ");
  assert.equal(wordTimes(numbers.text.split(" "), long.sounds), undefined, "another sentence's sounds");
  assert.equal(wordTimes(words, { ...long.sounds, frames: long.sounds.frames.slice(1) }), undefined, "frames and sounds of different counts");
  assert.equal(wordTimes(words, { ...long.sounds, seconds: 0 }), undefined);
  assert.equal(wordTimes([], long.sounds), undefined);
  // Without the words read alone, letters stand in for sounds and the plain sentence still matches one to one.
  assert.deepEqual(wordTimes(words, { ...long.sounds, words: undefined }), wordTimes(words, long.sounds));
  const placed = timeSentence({ file: "", words, times: undefined }, long.speech, 0);
  assert.deepEqual(placed.map((w) => w.text), words);
  assert.ok(ordered(placed));
});

test("a word read letter by letter is counted as more sounds than one read whole", () => {
  assert.ok(soundsIn("kg") > soundsIn("go"));
  assert.ok(soundsIn("HTML") > soundsIn("home"));
  assert.ok(soundsIn("NASA") > soundsIn("Nasa"), "a few capitals are read letter by letter");
  assert.ok(soundsIn("1990") > soundsIn("year"));
  assert.equal(soundsIn("—"), 0);
});

test("with no word times, the estimate is held to the pauses heard after clause ends, and a pause far from one is left alone", () => {
  const words = ["One", "lever", "turns,", "and", "the", "load", "lifts."];
  const held = spreadAtPauses(words, 3, [{ start: 1.2, end: 1.6 }]);
  assert.equal(at(held, "turns,").end, 1.2);
  assert.equal(at(held, "and").start, 1.6);
  assert.ok(Math.abs(held.at(-1)!.end - 3) < 1e-3);
  assert.ok(ordered(held));
  // A short quiet inside a clause (a stop consonant) is not a clause end: the words keep their estimate.
  assert.deepEqual(spreadAtPauses(["A", "stiff", "bar", "turns."], 2, [{ start: 0.5, end: 0.6 }]), spread(["A", "stiff", "bar", "turns."], 0, 2));
  // On the recorded sentences, holding the estimate to the pauses puts it nearer the real times than sharing the time alone.
  for (const s of recorded) {
    const ws = s.text.split(" ");
    const timed = timeSentence({ file: "", words: ws, times: wordTimes(ws, s.sounds)! }, s.speech, 0);
    const off = (words: Word[]) => words.reduce((sum, w, i) => sum + Math.abs(w.start - timed[i]!.start), 0) / words.length;
    const plain = spread(ws, 0, s.speech.seconds);
    const atPauses = timeSentence({ file: "", words: ws }, s.speech, 0);
    assert.ok(off(atPauses) < off(plain), `held to pauses ${off(atPauses).toFixed(2)} s off on average, shared alone ${off(plain).toFixed(2)} s`);
  }
});

test("word times are fitted to the pauses at their edges, never cut at a pause inside a word", () => {
  const words: Word[] = [
    { text: "push", start: 0.1, end: 0.6 },
    { text: "down,", start: 0.65, end: 1.15 },
    { text: "kg", start: 1.7, end: 2.6 },
  ];
  const fitted = fitToPauses(words, [{ start: 1.0, end: 1.6 }, { start: 2.0, end: 2.2 }], 2.7);
  assert.equal(fitted[0]!.start, 0, "the first word starts with the speech");
  assert.equal(at(fitted, "down,").end, 1.0, "a word running into a pause ends where it starts");
  assert.equal(at(fitted, "kg").start, 1.6, "a word starting just after a pause starts where it ends");
  assert.equal(at(fitted, "kg").end, 2.7, "the last word ends with the speech");
  assert.ok(ordered(fitted));
});

test("Kokoro's voices are listed in Settings > Voice, best first, each named with its accent and grade", async () => {
  const voices = kokoroVoices();
  assert.ok(voices.length >= 20);
  assert.equal(voices[0]!.id, "af_heart", "its best-graded voice, the one it speaks with by default, first");
  assert.equal(new Set(voices.map((v) => v.id)).size, voices.length);
  assert.ok(voices.every((v) => /^[ab][fm]_[a-z]+$/.test(v.id) && v.name && v.accent && v.gender && v.grade));
  assert.deepEqual(kokoroOption({ id: "bf_emma", name: "Emma", accent: "British", gender: "female", grade: "B-" }, true), { id: "bf_emma", label: "Emma", description: "Female, graded B-", language: "British English", sample: true });
  const listed = await kokoroService().listVoices!(undefined);
  assert.deepEqual(listed.map((v) => v.id), voices.map((v) => v.id));
  assert.ok(listed.every((v) => v.sample === kokoroInstalled()), "a sample can be heard only once it is installed: it is spoken here");
  assert.deepEqual(kokoroVoices("/no/such/folder"), []);
});
