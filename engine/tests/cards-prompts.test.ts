import { describe, expect, it } from "vitest";
import { buildAssetManifestGuidance, buildMetadataFromSource } from "../src/engines/flashcards/prompts";
import type { SourceEnvelope } from "../src/types";

const source: SourceEnvelope = {
  originalText: "Docs text with a fenced code example.",
  kind: "web",
  text: "Docs text with a fenced code example.",
  references: [],
  metadata: {},
  accessLevel: "full",
  depthCap: "deep",
  limitations: [],
  fetchedAt: "2026-01-01T00:00:00.000Z",
};

describe("source guidance", () => {
  it("lists harvested assets and says a picture appears once in the set", () => {
    const manifest = buildAssetManifestGuidance({ ...source, assets: [{ id: "fig1", kind: "figure", url: "/v1/assets/fig1", caption: "Diagram", page: 3, contentType: "image/png" }] });
    expect(manifest).toContain("[asset] kind=figure page=3 url=/v1/assets/fig1 caption=Diagram");
    expect(manifest).toContain("AT MOST ONE block in the whole set");
    expect(buildAssetManifestGuidance(source)).toBe("");
  });

  it("derives fallback metadata from the source", () => {
    expect(buildMetadataFromSource({ ...source, title: undefined, text: "First line here. Second." }, "article")).toMatchObject({
      type: "article",
      title: "First line here",
      subtitle: "Saved source",
    });
    expect(buildMetadataFromSource({ ...source, kind: "recipe", author: "Ana", sourceDomain: "food.example" }, "note")).toMatchObject({
      type: "recipe",
      subtitle: "Ana · food.example",
    });
  });
});
