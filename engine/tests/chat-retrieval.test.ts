/** How passages are ranked for a search, and how words are split (src/chat/retrieval.ts). */
import { describe, expect, it } from "vitest";
import { rankPassages, words } from "../src/chat/retrieval";
import { buildPassages } from "../src/sources/passages";
import type { NodeSource } from "../src/studio/types";

function source(id: string, texts: string[]): NodeSource {
  let at = 0;
  return {
    sourceId: id,
    envelope: { kind: "text", text: texts.join("\n\n"), references: [], metadata: {}, accessLevel: "full", depthCap: "medium", limitations: [], fetchedAt: "" } as never,
    chunks: texts.map((text, ord) => {
      const chunk = { id: `${id}-${ord}`, ord, text, locator: { charStart: at, charEnd: at + text.length } };
      at += text.length + 2;
      return chunk;
    }),
  };
}

describe("ranking passages", () => {
  const sources = [
    source("a", ["Photosynthesis turns light into sugar in the chloroplast.", "Cells divide by mitosis into two identical cells."]),
    source("b", ["The chloroplast holds chlorophyll, which absorbs light.", "Rivers carry sediment to the sea."]),
  ];

  it("puts the passages that share the asked words first", () => {
    const ranked = rankPassages(buildPassages(sources), "How does the chloroplast use light?");
    expect(ranked.slice(0, 2).map(({ passage }) => passage.chunkId).sort()).toEqual(["a-0", "b-0"]);
  });

  it("splits words in scripts without spaces too", () => {
    expect(words("Hello, World")).toEqual(["hello", "world"]);
    expect(words("光合作用は葉緑体で起こる").length).toBeGreaterThan(1);
  });
});
