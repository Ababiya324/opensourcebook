/**
 * Long sources (engine/docs/long-sources.md), with a long source made in
 * the test: stored whole, a range reads exactly that range, and an answer at
 * the very end is found.
 */
import { describe, expect, it } from "vitest";
import { buildPassages, cutNotes } from "../src/sources/passages";
import type { NodeSource } from "../src/studio/types";
import { factOf, longEnvelope, longNodeSource, longText } from "./support/long-source";
import { createTestEngine, FakeExtractor } from "./support/engine-harness";
import { capSourceText, MAX_SOURCE_CHARS, resolveExtractionOptions } from "../src/extract/context";
import { MAP_CHARS, renderMap } from "../src/sources/reading";
import { chunkText } from "../src/sources/chunk";
import { rankPassages } from "../src/chat/retrieval";

/** The part numbers whose fact a text contains. */
function factsIn(text: string): number[] {
  return [...text.matchAll(/The marker for part (\d+) is/g)].map((match) => Number(match[1]));
}

describe("an item with a range of a long source", () => {
  it("reads exactly the passages in its range", () => {
    const whole = longNodeSource({ chars: 400_000 });
    const from = whole.chunks[300].locator!.charStart!;
    const to = whole.chunks[309].locator!.charEnd!;
    const ranged: NodeSource = { ...whole, range: { charStart: from, charEnd: to } };
    expect(buildPassages([ranged]).map((passage) => passage.id)).toEqual(whole.chunks.slice(300, 310).map((chunk) => chunk.id));
  });


  it("reads exactly the pages asked for when the source has pages", () => {
    const paged = longNodeSource({ chars: 120_000, pages: true, partChars: 3_000 });
    const pages = buildPassages([{ ...paged, range: { page: 30, endPage: 32 } }]);
    expect(new Set(pages.map((passage) => passage.locator?.page))).toEqual(new Set([30, 31, 32]));
    expect(pages.flatMap((passage) => factsIn(passage.text))).toEqual([30, 31, 32]);
  });
});

describe("storing a long source", () => {
  const url = "https://example.com/book";

  it("keeps the whole text and every chunk, located, above the old four-hundred-thousand cap", async () => {
    const text = longText({ chars: 500_000 });
    const engine = createTestEngine({ extractor: new FakeExtractor({ [url]: { text } }) });
    const { sources } = engine.deps;
    const added = await sources.add({ ownerId: "owner", url });
    const extracted = await sources.ensureExtracted(added.source);
    expect(extracted.envelope.text).toBe(text);
    expect(extracted.envelope.limitations).toEqual([]);
    expect(extracted.chunks.length).toBeGreaterThan(300);
    expect(extracted.chunks.map((chunk) => chunk.text).join("\n\n")).toBe(text);
    const last = extracted.chunks.at(-1)!;
    expect(text.slice(last.locator!.charStart, last.locator!.charEnd)).toBe(last.text);
    // Ids are written once and read back the same.
    const again = await sources.ensureExtracted(added.source);
    expect(again.chunks.map((chunk) => chunk.id)).toEqual(extracted.chunks.map((chunk) => chunk.id));
  });

  it("takes pasted text above the old four-hundred-thousand cap and refuses more than the storage bound", async () => {
    const { sources } = createTestEngine().deps;
    const text = longText({ chars: 500_000 });
    const added = await sources.add({ ownerId: "owner", text });
    const extracted = await sources.ensureExtracted(added.source);
    expect(extracted.envelope.text).toBe(text);
    expect(MAX_SOURCE_CHARS).toBeGreaterThan(400_000);
    await expect(sources.add({ ownerId: "owner", text: "x".repeat(MAX_SOURCE_CHARS + 1) })).rejects.toMatchObject({ code: "source_too_large" });
  });

  it("keeps the map of a whole book within the map budget", () => {
    const book = longNodeSource({ chars: 500_000 });
    const passages = buildPassages([book]);
    expect(renderMap(passages).length).toBeLessThan(MAP_CHARS * 2);
  });

  it("cuts a source above the bound once, at a sentence end, and says how much is used", () => {
    expect(resolveExtractionOptions()).toMatchObject({ maxTextChars: MAX_SOURCE_CHARS, readTextChars: MAX_SOURCE_CHARS });
    expect(MAX_SOURCE_CHARS).toBeGreaterThan(400_000);
    const text = longText({ chars: 600_000 });
    const cut = capSourceText({ ...longEnvelope({ chars: 1 }), text }, 400_000, 600_000);
    expect(cut.text.length).toBeLessThanOrEqual(400_000);
    expect(cut.text.length).toBeGreaterThan(400_000 * 0.8);
    expect(cut.text.endsWith(".")).toBe(true);
    expect(cut.limitations.at(-1)).toMatch(new RegExp(`^Only the first ${cut.text.length.toLocaleString("en-US")} of (more than )?${text.length.toLocaleString("en-US")} characters of this source are used \\(about \\d+%\\)`));
    expect(cut.metadata).toMatchObject({ textCut: "true", textChars: String(text.length), textUsedChars: String(cut.text.length) });
  });

  it("leaves a source stored before as it was: cut, marked, not read again", async () => {
    const extractor = new FakeExtractor({ [url]: { text: "should not be read" } });
    const engine = createTestEngine({ extractor });
    const { sources, repos } = engine.deps;
    const added = await sources.add({ ownerId: "owner", url });
    // What the 24,000-character cut stored.
    const old = { ...longEnvelope({ chars: 24_000 }), limitations: ["Only the first 23,891 of 81,370 characters of this source are used (about 29%); the rest is not read by anything made from it."], metadata: { textChars: "81370", textUsedChars: "23891", textCut: "true" } };
    await repos.sources.updateExtraction(added.source.contentHash, { status: "ready", accessLevel: "full", envelope: old });
    await repos.sources.replaceChunks(added.source.contentHash, chunkText(old.text));
    const extracted = await sources.ensureExtracted(added.source);
    expect(extractor.calls).toHaveLength(0);
    expect(extracted.extracted).toBe(false);
    expect(extracted.envelope.limitations).toEqual(old.limitations);
    // Its writers are still told the passages are only part of it.
    expect(cutNotes([{ sourceId: added.source.id, envelope: extracted.envelope, chunks: extracted.chunks }])[0]).toContain("only the first 23,891 of 81,370 characters");
  });
});

describe("the chat over a long source", () => {
  it("finds an answer that sits at the very end", () => {
    const book = longNodeSource({ chars: 400_000 });
    const parts = Math.max(...factsIn(book.envelope.text));
    const all = buildPassages([book]);
    expect(all).toHaveLength(book.chunks.length);
    const found = rankPassages(all, `What is the marker for part ${parts}?`).slice(0, 5).find(({ passage }) => passage.text.includes(factOf(parts)))?.passage;
    expect(found).toBeDefined();
    expect(book.chunks.find((chunk) => chunk.id === found!.chunkId)!.ord).toBeGreaterThan(book.chunks.length * 0.95);
  });
});
