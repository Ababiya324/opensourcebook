/** Passages on a video request: no count cap, and many of them stay compact in the turn prompt. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { PASSAGE_PREVIEW_LIMIT, passagesForPrompt, turnPrompt } from "../src/prompt.ts";
import { readRequest } from "../src/request.ts";
import { MAX_BODY } from "../src/server.ts";
import { listStyles } from "../src/styles.ts";

const styles = listStyles().map((s) => s.id);

function passage(i: number, sourceId = "s1", locator?: string) {
  return {
    id: `p${i}`,
    sourceId,
    sourceTitle: sourceId === "s1" ? "Textbook" : "RFC 9110",
    ...(locator ? { locator } : {}),
    text: `Passage ${i} of the source.`,
  };
}

test("the request body may be large enough for a full textbook of passages", () => {
  assert.ok(MAX_BODY >= 64_000_000);
});

test("a video may carry more than 200 passages; each is kept for reading and citation", () => {
  const many = Array.from({ length: 250 }, (_, i) => passage(i, "s1", `page ${i + 1}`));
  const read = readRequest({ id: "long", title: "A long source", passages: many }, styles);
  assert.ok("request" in read);
  assert.equal(read.request.passages.length, 250);
  assert.equal(read.request.passages[249]?.locator, "page 250");
});

test("few passages still get a preview line each in the turn prompt", () => {
  const few = Array.from({ length: 3 }, (_, i) => passage(i, "s1", `page ${i + 1}`));
  const text = passagesForPrompt(few);
  assert.match(text, /^Passages \(read them with read_passages\):/);
  assert.match(text, /- p0: Textbook, page 1 \(\d+ characters\): "/);
  assert.match(text, /- p2: Textbook, page 3/);
  assert.doesNotMatch(text, /across \d+ source/);
});

test("many passages become one compact line per source with count and locator range", () => {
  const many = [
    ...Array.from({ length: PASSAGE_PREVIEW_LIMIT }, (_, i) => passage(i, "s1", `page ${i + 1}`)),
    ...Array.from({ length: 10 }, (_, i) => passage(100 + i, "s2", `§${i + 1}`)),
  ];
  assert.ok(many.length > PASSAGE_PREVIEW_LIMIT);
  const text = passagesForPrompt(many);
  assert.match(text, new RegExp(`Passages \\(${many.length} across 2 sources; read them with read_passages; every passage is there to read\\):`));
  assert.match(text, /- Textbook: 40 passages, page 1–page 40 \(\d+ characters\)/);
  assert.match(text, /- RFC 9110: 10 passages, §1–§10 \(\d+ characters\)/);
  assert.doesNotMatch(text, /characters\): "/);
  // The request still holds every passage for read_passages.
  const read = readRequest({ id: "many", title: "Many", passages: many }, styles);
  assert.ok("request" in read);
  assert.equal(read.request.passages.length, many.length);
  const prompt = turnPrompt(read.request, listStyles());
  assert.match(prompt, /Textbook: 40 passages/);
  assert.doesNotMatch(prompt, /- p0: Textbook/);
});
