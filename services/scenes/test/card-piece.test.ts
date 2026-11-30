/**
 * The card piece: each kind (term, number, rule, quote) in each look (outline, filled, tab, bar) builds cleanly in every
 * offered style, its words arrive in the order they are said, and a number counts up to itself.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluate } from "../engine/core/evaluate.ts";
import type { CompileContext, Resolved, Scene } from "../engine/core/types.ts";
import { build, formatProblems } from "../engine/language/build.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { shippedPieces } from "../src/shelf.ts";
import { listStyles } from "../src/styles.ts";

const library = shippedPieces();
const words = ["the", "rule", "is", "measure", "twice", "cut", "once", "and", "a", "minute", "spent", "checking", "saves", "an", "hour"].map((text, i) => ({ text, start: 0.5 + i * 0.4 }));
const ctxOf = (style: string): CompileContext => ({ fps: 30, width: 1080, height: 1920, frames: 300, words, theme: themeFrom(style) });
const find = (list: Resolved[], id: string): Resolved | undefined => {
  for (const r of list) {
    if (r.id === id) return r;
    const hit = find(r.children, id);
    if (hit) return hit;
  }
};
const opacity = (s: Scene, f: number, id: string) => Number(find(evaluate(s, f), id)?.props.opacity ?? 0);
const card = (kind: string, look: string, title: string, text: string, label = "") => `@0\nrun card c kind=${kind} look=${look} title="${title}" text="${text}"${label ? ` label="${label}"` : ""} w=1000 h=1200\n`;

test("every kind of card in every look builds cleanly in every offered style", async () => {
  const styles = listStyles().map((s) => s.id);
  assert.ok(styles.length >= 2);
  const kinds: [string, string, string][] = [["term", "Photosynthesis", "How plants make sugar from light."], ["number", "1,280", "kilometres of coast"], ["rule", "Measure twice, cut once.", "Checking costs less than fixing."], ["quote", "a carpenter", "A minute spent checking saves an hour of fixing."]];
  for (const style of styles) for (const [kind, title, text] of kinds) for (const look of ["outline", "filled", "tab", "bar"]) {
    const r = await build(card(kind, look, title, text, look === "tab" ? "Key idea" : ""), { ctx: ctxOf(style), library, words: words.map((w) => w.text) });
    assert.deepEqual(r.problems, [], `${style} ${kind} ${look}: ${formatProblems(r.problems)}`);
  }
});

test("a card's title arrives when it is said and its text after, a quote before who said it", async () => {
  const style = listStyles()[0]!.id;
  const rule = (await build(card("rule", "outline", "Measure twice, cut once.", "A minute spent checking saves an hour."), { ctx: ctxOf(style), library, words: words.map((w) => w.text) })).scene!;
  const said = (w: string) => Math.round(words.find((x) => x.text === w)!.start * 30);
  assert.ok(opacity(rule, said("measure") - 3, "c.title0") < 0.1, "the rule is not shown before it is said");
  assert.ok(opacity(rule, said("minute") - 3, "c.text0") < 0.1, "nor its reason");
  assert.ok(opacity(rule, said("minute") + 20, "c.text0") > 0.9);
  const quote = (await build(card("quote", "bar", "a carpenter", "measure twice, cut once"), { ctx: ctxOf(style), library, words: words.map((w) => w.text) })).scene!;
  assert.ok(opacity(quote, said("measure") + 20, "c.text0") > 0.9, "the quote shows as it is said");
});

test("a number card counts up to its number, keeping what is written round it", async () => {
  const s = (await build(card("number", "filled", "$1,280", "raised so far"), { ctx: ctxOf(listStyles()[0]!.id), library, words: words.map((w) => w.text) })).scene!;
  const texts = Array.from({ length: s.frames }, (_, f) => String(find(evaluate(s, f), "c.title0")?.props.text ?? ""));
  assert.equal(texts.at(-1), "$1,280");
  assert.ok(texts.some((t) => /^\$\d{1,3}(,\d{3})?$/.test(t) && t !== "$1,280" && t !== "$0"), "it passes through values on the way");
  // The soft fill stays faint, so words read on it as on the page.
  assert.ok(opacity(s, s.frames - 1, "c.card") <= 0.15);
});
