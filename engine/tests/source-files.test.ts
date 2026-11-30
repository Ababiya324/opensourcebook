import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/index";
import type { SourceEnvelope } from "../src/types/source";
import { FakeExtractor, authed, bodyOf, createTestEngine } from "./support/engine-harness";

describe("GET /v1/sources/:id saved files and media", () => {
  const files: NonNullable<SourceEnvelope["files"]> = [{
    name: "Episode.md", url: "/v1/assets/transcript", contentType: "text/markdown", byteLength: 120, role: "text",
  }];
  const assets: NonNullable<SourceEnvelope["assets"]> = [{
    id: "episode", kind: "audio", url: "/v1/assets/episode", caption: "Episode audio", contentType: "audio/mpeg",
  }];

  it.each([
    { label: "files and assets", envelope: { files, assets } },
    { label: "only files", envelope: { files } },
    { label: "only assets", envelope: { assets } },
    { label: "an older reading with neither", envelope: {} },
    { label: "empty lists", envelope: { files: [], assets: [] } },
  ])("serves $label without empty fields", async ({ envelope }) => {
    const url = "https://example.test/episode";
    const engine = createTestEngine({ extractor: new FakeExtractor({ [url]: envelope }) });
    const added = await bodyOf(await handleRequest(authed("/v1/sources", { method: "POST", body: { url } }), engine.deps));
    const stored = await engine.deps.repos.sources.getExtraction(added.source.contentHash);
    expect(stored?.envelope).toMatchObject(envelope);

    const response = await handleRequest(authed(`/v1/sources/${added.source.id}`), engine.deps);
    expect(response.status).toBe(200);
    const { extraction } = await bodyOf(response);
    expect(extraction).toMatchObject({ status: "ready", text: `Text of ${url}`, limitations: [] });
    for (const field of ["files", "assets"] as const) {
      if (envelope[field]?.length) expect(extraction[field]).toEqual(envelope[field]);
      else expect(extraction).not.toHaveProperty(field);
    }
  });
});
