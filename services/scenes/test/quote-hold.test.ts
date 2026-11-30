import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompileContext } from "../engine/core/types.ts";
import { KITS } from "../engine/kits/index.ts";
import { build, formatProblems } from "../engine/language/build.ts";
import { QUOTE, quoteHolds, quotedStretches, type Spoken } from "../src/quote-hold.ts";

// A beat that sets up a quote and then reads it, word for word, at a steady pace.
const narration = `Feynman put it simply: "The first principle is that you must not fool yourself and you are the easiest person to fool." That is the whole test.`;
const spoken: Spoken[] = narration.split(/\s+/).map((text, i) => ({ text, start: 0.2 + i * 0.4, end: 0.2 + i * 0.4 + 0.32 }));
const cite = { passageId: "p1", quote: "The first principle is that you must not fool yourself, and you are the easiest person to fool." };
const ctx: CompileContext = { fps: 30, width: 1080, height: 1920, frames: Math.ceil((spoken.at(-1)!.end + 0.5) * 30), words: spoken.map((w) => ({ start: w.start })), kits: KITS, theme: { colors: { ink: "#111111", accent: "#ff0000", paper: "#ffffff", highlight: "#ffff00", soft: "#111111" }, fonts: { title: "a", body: "b", mono: "m" }, moveFrames: 10, ease: "linear" } };
const scene = async (src: string) => {
  const r = await build(src, { ctx });
  assert.deepEqual(r.problems, [], formatProblems(r.problems));
  return r.scene!;
};
const quote = `"The first principle is that you must not fool yourself, and you are the easiest person to fool."`;

test("a quote read aloud is found by its quotation marks and by the cite's own words", () => {
  const marked = quotedStretches(spoken, []);
  assert.deepEqual(marked, [{ from: 4, to: 21, source: "in quotation marks" }]);
  const cited = quotedStretches(spoken.map((w) => ({ ...w, text: w.text.replace(/"/g, "") })), [cite]);
  assert.deepEqual(cited, [{ from: 4, to: 21, source: "the cite of p1" }]);
  // A few words shared with a cite are not a quote.
  assert.deepEqual(quotedStretches(spoken.slice(0, 8).map((w) => ({ ...w, text: w.text.replace(/"/g, "") })), [cite]), []);
  assert.ok(QUOTE.words > 5);
});

test("a long quote read over a still picture is reported, with what to do instead", async () => {
  const s = await scene(`@0\ntext q ${quote}\n`);
  const said = quoteHolds(s, spoken, [cite]);
  assert.equal(said.length, 1);
  assert.match(said[0]!, /^A long quote over a still picture: from \d+\.\d to \d+\.\d s nothing on screen changes while the voice reads 18 words \(@4 to @21, in quotation marks\): "The first principle/);
  assert.match(said[0]!, /Build it up as it is read/);
  assert.match(said[0]!, /mark the words as they are said/);
  assert.match(said[0]!, /cut to what it names/);
});

test("a long quote whose lines are marked as they are said is not reported", async () => {
  // The quote is built up line by line and a highlight sweeps under each line on the word that starts it.
  const s = await scene(`@0\ntext q ${quote}\n@4 keep\nmark highlight q.l1\n@9 keep\nmark highlight q.l2\n@13 keep\nmark highlight q.l3\n@17 keep\nmark highlight q.l4\n`);
  assert.deepEqual(quoteHolds(s, spoken, [cite]), []);
});
