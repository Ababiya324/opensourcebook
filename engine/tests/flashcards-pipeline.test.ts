/**
 * The deterministic parts of making a set of flashcards: tags, metric stats
 * and inline marks.
 */
import { describe, expect, it } from "vitest";
import type { Card, CardBlock, CardSet } from "../src/cards/contract";
import type { SourceEnvelope } from "../src/types";
import { enrichTags, normalizeMetricsStats, stripMarksFromPlainText } from "../src/engines/flashcards/pipeline";

const source: SourceEnvelope = {
  originalText: "A source with enough evidence to teach one compact concept.",
  kind: "text",
  text: "A source with enough evidence to teach one compact concept.",
  references: [],
  metadata: {},
  accessLevel: "full",
  depthCap: "light",
  limitations: [],
  fetchedAt: "2026-01-01T00:00:00.000Z",
};

function setWithCards(cards: Array<Pick<Card, "kind" | "front"> & Partial<Card>>): CardSet {
  return {
    schemaVersion: 3,
    id: "123e4567-e89b-42d3-a456-426614174000",
    title: "Evidence note",
    subtitle: "Source",
    sourceKind: "note",
    tags: ["test"],
    cards: cards.map((card, index) => ({ id: `c${index + 1}`, cites: [], ...card })),
  };
}

describe("tags", () => {
  const setOf = (blocks: unknown[]) => setWithCards([{ kind: "explain", front: blocks as CardBlock[] }]);

  it("enriches tags deterministically from type, domain, and content keywords", () => {
    const paper = setOf([{ type: "text", text: "We train large language models on curated data." }]);
    paper.sourceKind = "paper";
    paper.sourceDomain = "arxiv.org";
    paper.tags = ["PAPER", "preprint"];
    expect(enrichTags(paper, { ...source, kind: "pdf", sourceDomain: "arxiv.org" })).toEqual(["paper", "arxiv", "ai", "preprint"]);
  });

  it("keeps model tags after derived ones, dedupes case-insensitively, and caps at eight", () => {
    const set = setOf([{ type: "text", text: "Plain prose without signals." }]);
    set.sourceDomain = "Example.COM";
    set.tags = ["One", "two", "THREE", "four", "five", "six", "seven", "eight", "nine", "one"];
    expect(enrichTags(set, { ...source, sourceDomain: "example.com" })).toEqual(["example.com", "One", "two", "THREE", "four", "five", "six", "seven"]);
  });

  it("tags recipes as cooking and strips a leading www from domains", () => {
    const set = setOf([{ type: "text", text: "Fold the flour into the eggs." }]);
    set.sourceKind = "recipe";
    set.tags = [];
    expect(enrichTags(set, { ...source, sourceDomain: "www.bbcgoodfood.com" })).toEqual(["cooking", "bbcgoodfood.com"]);
  });

  it("tags a video set only when it carries clips", () => {
    const withClips = setOf([{ type: "clip", url: "https://www.youtube.com/watch?v=abc123", startSeconds: 1, endSeconds: 9 }]);
    withClips.sourceKind = "video";
    withClips.tags = [];
    expect(enrichTags(withClips, source)).toEqual(["video"]);
    const withoutClips = setOf([{ type: "text", text: "A calm summary of the talk." }]);
    withoutClips.sourceKind = "video";
    withoutClips.tags = [];
    expect(enrichTags(withoutClips, source)).toEqual([]);
  });
});

describe("normalizeMetricsStats", () => {
  it("assigns ids and folds detail into delta", () => {
    const blocks = [
      { type: "metrics", stats: [{ label: "BLEU", value: "28.4", detail: "+2.0 vs prior" }, { id: "kept", label: "Params", value: "65M" }] },
      { type: "reveal", title: "More", blocks: [{ type: "metrics", stats: [{ label: "x", value: "1", detail: "d" }] }] },
    ] as never;
    normalizeMetricsStats(blocks);
    const stats = (blocks[0] as { stats: Array<Record<string, unknown>> }).stats;
    expect(stats[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(stats[0].delta).toBe("+2.0 vs prior");
    expect(stats[0].detail).toBeUndefined();
    expect(stats[1].id).toBe("kept");
    expect((blocks[1] as { blocks: Array<{ stats: Array<Record<string, unknown>> }> }).blocks[0].stats[0].delta).toBe("d");
  });
});

describe("inline marks", () => {
  it("drops marks from kickers and headings and keeps them in body text", () => {
    const blocks = [
      { type: "heading", text: "The **sequential** bottleneck" },
      { type: "kicker", text: "*Why* it matters" },
      { type: "text", text: "Printed on **paper** at 2 * 3 sheets" },
    ] as never[];
    stripMarksFromPlainText(blocks);
    expect(blocks).toEqual([
      { type: "heading", text: "The sequential bottleneck" },
      { type: "kicker", text: "Why it matters" },
      { type: "text", text: "Printed on **paper** at 2 * 3 sheets" },
    ]);
  });
});
