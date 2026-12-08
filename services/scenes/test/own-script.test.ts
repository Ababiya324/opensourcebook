/**
 * The person's own script ("Use my script"): the agent splits it into beats and never changes a word. write_beat refuses
 * narration that is not the script's next piece, saying what differs; finish refuses beats that do not say all of it.
 * With no script nothing changes. No picture is built here, so no browser is needed.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { beatAgainstScript, scriptWords, wholeAgainstScript } from "../src/own-script.ts";
import { turnPrompt } from "../src/prompt.ts";
import { readRequest, type VideoRequest } from "../src/request.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { listStyles } from "../src/styles.ts";
import { callTool as answer, type ToolContext } from "../src/tools.ts";
import { silentVoice } from "../src/voice.ts";
import { openedDraft } from "./fixtures/opened.ts";
import { passages, seen } from "./fixtures/scenes.ts";

const folder = mkdtempSync(join(tmpdir(), "opensourcebook-scenes-own-script-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const callTool: typeof answer = (name, input, ctx) => answer(name, name === "write_beat" ? { seen, ...(input as object) } : input, ctx);

const SCRIPT = "A lever is a stiff bar that turns on one fixed point.\n\nPush down far from it, and the heavy load near it rises.";
const request = (script?: string): VideoRequest => ({ id: "o1", title: "Levers", brief: "", assumes: [], frame: { width: 1080, height: 1920 }, targetSeconds: 60, style: "auto", passages, limits: DEFAULT_LIMITS, ...(script ? { script } : {}) });
const ctxFor = (script?: string): ToolContext => ({ request: request(script), draft: openedDraft(), folder: join(folder, String(Math.random()).slice(2)), styles: listStyles(), voice: silentVoice(), step: () => undefined, save: () => undefined });
const beat = (narration: string, extra: Record<string, unknown> = {}) => ({ narration, visual: "a long bar resting on a small triangle", ...extra });

test("the script is read as the words the voice says: line breaks and spaces are not words, punctuation is kept", () => {
  assert.deepEqual(scriptWords("One  two,\n\nthree."), ["One", "two,", "three."]);
});

test("an exact split is taken, line breaks between beats or not", () => {
  assert.equal(beatAgainstScript(SCRIPT, [], "A lever is a stiff bar"), undefined);
  assert.equal(beatAgainstScript(SCRIPT, ["A lever is a stiff bar"], "that turns on one fixed point. Push down"), undefined);
  assert.equal(wholeAgainstScript(SCRIPT, [{ id: "s1", narration: "A lever is a stiff bar that turns on one fixed point." }, { id: "s2", narration: "Push down far from it, and the heavy load near it rises." }]), undefined);
});

test("a changed word is refused, saying the word and the script's own", () => {
  const wrong = beatAgainstScript(SCRIPT, [], "A lever is a rigid bar that turns on one fixed point.");
  assert.match(wrong!, /"rigid" \(word 5 here\) is "stiff" in the script/);
  assert.match(wrong!, /change, add or drop no word/);
});

test("a dropped word and an added word are refused", () => {
  assert.match(beatAgainstScript(SCRIPT, [], "A lever is a bar that turns on one fixed point.")!, /the script's word "stiff" is left out before "bar"/);
  assert.match(beatAgainstScript(SCRIPT, [], "A lever is a very stiff bar that turns on one fixed point.")!, /"very" \(word 5 here\) is added: the script goes on with "stiff"/);
  assert.match(beatAgainstScript(SCRIPT, ["A lever is a stiff bar that turns on one fixed point. Push down far from it, and the heavy load near it rises."], "And that is all.")!, /the script ends before "And"/);
});

test("a punctuation or capital change is refused", () => {
  assert.match(beatAgainstScript(SCRIPT, [], "A lever is a stiff bar that turns on one fixed point")!, /"point" \(word 12 here\) is "point\." in the script: its punctuation or capitals are changed/);
  assert.match(beatAgainstScript(SCRIPT, ["A lever is a stiff bar that turns on one fixed point."], "push down far from it, and the heavy load near it rises.")!, /punctuation or capitals/);
});

test("a beat that is not the next piece is refused where it sits", () => {
  const skipped = beatAgainstScript(SCRIPT, [], "Push down far from it, and the heavy load near it rises.");
  assert.match(skipped!, /starts with "A lever is a stiff bar/);
  assert.match(wholeAgainstScript(SCRIPT, [{ id: "s1", narration: "A lever is a stiff bar that turns on one fixed point." }])!, /the beats say 12 of the script's 24 words; the rest is not said yet: "Push down/);
});

test("write_beat refuses narration that changes the script and takes the script's own words; finish wants all of it", async () => {
  const ctx = ctxFor(SCRIPT);
  const changed = await callTool("write_beat", beat("A lever is a rigid bar that turns on one fixed point."), ctx);
  assert.equal(changed.isError, true);
  assert.match(changed.text, /^s1 was not taken[\s\S]*"rigid" \(word 5 here\) is "stiff" in the script/);
  assert.equal(ctx.draft.script?.scenes.length ?? 0, 0);
  const first = await callTool("write_beat", beat("A lever is a stiff bar [pause 0.5] that turns on *one fixed point*."), ctx);
  assert.equal(first.isError, undefined, first.text);
  const early = await callTool("finish", {}, ctx);
  assert.equal(early.isError, true);
  assert.match(early.text, /the beats say 12 of the script's 24 words/);
  const second = await callTool("write_beat", beat("Push down far from it, and the heavy load near it rises."), ctx);
  assert.equal(second.isError, undefined, second.text);
  assert.doesNotMatch(second.text, /was asked for/, "the script sets the length; no length asked for is weighed");
  // Split again: the first beat takes more of the script, and the next must then start where it ends.
  assert.equal((await callTool("write_beat", { beat: "s1", narration: "A lever is a stiff bar that turns on one fixed point. Push down" }, ctx)).isError, undefined);
  assert.match((await callTool("finish", {}, ctx)).text, /s2's narration is not the script's next words/);
  const moved = await callTool("write_beat", { beat: "s2", narration: "Push down far from it, and the heavy load near it rises." }, ctx);
  assert.match(moved.text, /starts with "far from it,/);
  assert.equal((await callTool("write_beat", { beat: "s2", narration: "far from it, and the heavy load near it rises." }, ctx)).isError, undefined);
  assert.doesNotMatch((await callTool("finish", {}, ctx)).text, /script/);
});

test("with no script, write_beat takes the agent's own words as before and the prompt says nothing of a script", async () => {
  const ctx = ctxFor();
  const own = await callTool("write_beat", beat("A lever is a rigid bar that turns on one fixed point."), ctx);
  assert.equal(own.isError, undefined, own.text);
  assert.doesNotMatch(turnPrompt(request(), listStyles()), /script/i);
  assert.match(turnPrompt(request(), listStyles()), /the person asked for about 60 seconds/);
});

test("the prompt gives the script whole and says it is split, never rewritten; the request reads it", () => {
  const prompt = turnPrompt(request(SCRIPT), listStyles());
  assert.match(prompt, /says it word for word/);
  assert.ok(prompt.includes(SCRIPT));
  assert.match(prompt, /Length: the person's script sets it, 24 words/);
  const body = { id: "o1", title: "Levers", passages: [{ id: "p1", sourceId: "x", text: "t" }] };
  const read = readRequest({ ...body, script: `  ${SCRIPT}  ` }, []);
  assert.ok("request" in read && read.request.script === SCRIPT);
  const none = readRequest({ ...body, script: "   " }, []);
  assert.ok("request" in none && !("script" in none.request));
  assert.ok("problems" in readRequest({ ...body, script: 5 }, []));
  assert.ok("problems" in readRequest({ ...body, script: "word ".repeat(2000), limits: { maxScenes: 2, narrationMaxChars: 600 } }, []));
});

test("how a word is typed is not a change: quotes, apostrophes, the ellipsis, spaces around a dash and unusual spaces", () => {
  const script = "It’s “the lever” — a bar… that turns on one point.";
  assert.equal(beatAgainstScript(script, [], "It's \"the lever\"—a bar... that turns on one point."), undefined);
  assert.equal(beatAgainstScript("It's \"the lever\"—a bar... that turns on one point.", [], script), undefined);
  assert.equal(beatAgainstScript("A long bar – the lever – turns.", [], "A long bar–the lever–turns."), undefined);
  assert.equal(wholeAgainstScript(script, [{ id: "s1", narration: "It's \"the lever\" — a bar..." }, { id: "s2", narration: "that turns on one point." }]), undefined);
});

test("a real change still counts after typing is read the same: another word, other punctuation, another dash", () => {
  const script = "It’s the lever — a bar that turns.";
  assert.match(beatAgainstScript(script, [], "It's the lever — a rod that turns.")!, /"rod" \(word 4 here\) is "bar" in the script/);
  assert.match(beatAgainstScript(script, [], "It's the lever — a bar that turns!")!, /punctuation or capitals are changed/);
  assert.ok(beatAgainstScript(script, [], "It's the lever, a bar that turns."));
  assert.ok(beatAgainstScript(script, [], "It's the lever - a bar that turns."), "a hyphen is not the dash the script has");
});

test("key-word marks are not words, even split across beats, and a script with its own * still matches", () => {
  const script = "A lever turns on one fixed point, and the load rises.";
  assert.equal(wholeAgainstScript(script, [{ id: "s1", narration: "A lever turns on *one fixed" }, { id: "s2", narration: "point*, and the load rises." }]), undefined);
  assert.equal(beatAgainstScript(script, ["A lever turns on *one fixed"], "point*, and the load rises."), undefined);
  const starred = "Five * three is fifteen, and *this* is the key step.";
  assert.equal(wholeAgainstScript(starred, [{ id: "s1", narration: "Five * three is fifteen," }, { id: "s2", narration: "and this is the *key step*." }]), undefined);
  assert.match(beatAgainstScript(starred, [], "Five * four is fifteen,")!, /"four" \(word 2 here\) is "three" in the script/);
});

test("a script too short for a video is refused when the request arrives, saying how many words it needs", () => {
  const body = { id: "o1", title: "Levers", passages: [{ id: "p1", sourceId: "x", text: "t" }] };
  const short = readRequest({ ...body, script: "A lever turns." }, []);
  assert.ok("problems" in short);
  assert.ok(short.problems.includes(`This script is too short for a video. Write at least ${DEFAULT_LIMITS.minScenes * 4} words.`), short.problems.join(" "));
  assert.ok("problems" in readRequest({ ...body, script: "* * *" }, []));
  assert.ok("request" in readRequest({ ...body, script: "A lever is a stiff bar that turns." }, []));
});
