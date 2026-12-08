/**
 * A link whose server answers not found (404, 410) or with a server error (5xx) is asked about before it is
 * added, by its status code alone; a working page never is. Adding it again with `useAnyway` saves it. A link
 * from which only a little text could be read says so when it is added.
 */
import { REDDIT_TITLE_ONLY } from "../src/extract/ladders/social";
import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/index";
import { SourceExtractor } from "../src/extract";
import { PAGE_NOT_FOUND, PAGE_SERVER_ERROR, pageStatus, pageWarningFor } from "../src/extract/page-status";
import { LITTLE_TEXT } from "../src/extract/web";
import { NEEDS_A_BROWSER } from "../src/extract/ladders/web";
import type { FetchLike, SourceEnvelope } from "../src/types";
import { FakeExtractor, authed, bodyOf, createTestEngine } from "./support/engine-harness";

/** A stand-in extractor whose links answer with the given statuses (200 when not listed). */
class StatusExtractor extends FakeExtractor {
  readonly asked: string[] = [];
  constructor(readonly statuses: Record<string, number>, byURL: Record<string, Partial<SourceEnvelope>> = {}) {
    super(byURL);
  }
  async pageStatus(url: string): Promise<number | undefined> {
    this.asked.push(url);
    return this.statuses[url] ?? 200;
  }
}

const add = (body: Record<string, unknown>) => authed("/v1/sources", { method: "POST", body });

describe("pageWarningFor", () => {
  it("asks about not found and server errors, and about nothing else", () => {
    expect(pageWarningFor(404)).toEqual({ code: "page_not_found", status: 404, message: PAGE_NOT_FOUND });
    expect(pageWarningFor(410)).toMatchObject({ code: "page_not_found", status: 410 });
    expect(pageWarningFor(500)).toEqual({ code: "page_server_error", status: 500, message: PAGE_SERVER_ERROR });
    expect(pageWarningFor(503)).toMatchObject({ code: "page_server_error" });
    for (const fine of [200, 201, 204, 206, 301, 304, 401, 403, 429, undefined]) expect(pageWarningFor(fine)).toBeUndefined();
  });
});

describe("pageStatus", () => {
  it("reads the status the server answered, whatever the page says", async () => {
    const serving = (status: number, body: string): FetchLike => async () => new Response(body, { status, headers: { "content-type": "text/html" } });
    expect(await pageStatus("https://example.com/gone", serving(404, "<title>Welcome</title><p>All is well here.</p>"), 1_000)).toBe(404);
    expect(await pageStatus("https://example.com/ok", serving(200, "<title>404 Not Found</title><p>Page not found.</p>"), 1_000)).toBe(200);
    expect(await pageStatus("https://example.com/down", async () => { throw new Error("offline"); }, 1_000)).toBeUndefined();
  });

  it("is asked through the extractor's own fetch, and only for a web address", async () => {
    const extractor = new SourceExtractor();
    const seen: string[] = [];
    const fetcher: FetchLike = async (input) => { seen.push(String(input)); return new Response("", { status: 502 }); };
    expect(await extractor.pageStatus("https://example.com/a", fetcher)).toBe(502);
    expect(await extractor.pageStatus("ftp://example.com/a", fetcher)).toBeUndefined();
    expect(seen).toEqual(["https://example.com/a"]);
  });
});

describe("POST /v1/sources with a link", () => {
  it("asks before saving a page that came back as not found, and saves nothing", async () => {
    const extractor = new StatusExtractor({ "https://example.com/gone": 404 });
    const engine = createTestEngine({ extractor });
    const response = await handleRequest(add({ url: "https://example.com/gone" }), engine.deps);
    expect(response.status).toBe(409);
    expect(await bodyOf(response)).toEqual({ error: "page_not_found", message: PAGE_NOT_FOUND, pageStatus: 404 });
    expect(extractor.calls).toHaveLength(0);
    const inbox = await bodyOf(await handleRequest(authed("/v1/inbox"), engine.deps));
    expect(inbox.sources).toEqual([]);
  });

  it("asks before saving a page that came back with a server error", async () => {
    const engine = createTestEngine({ extractor: new StatusExtractor({ "https://example.com/broken": 500 }) });
    const response = await handleRequest(add({ url: "https://example.com/broken" }), engine.deps);
    expect(response.status).toBe(409);
    expect(await bodyOf(response)).toEqual({ error: "page_server_error", message: PAGE_SERVER_ERROR, pageStatus: 500 });
  });

  it("never asks about a working page", async () => {
    const extractor = new StatusExtractor({});
    const engine = createTestEngine({ extractor });
    const response = await handleRequest(add({ url: "https://example.com/fine" }), engine.deps);
    expect(response.status).toBe(201);
    const body = await bodyOf(response);
    expect(body.extraction).toMatchObject({ status: "ready" });
    expect(body.extraction.littleText).toBeUndefined();
    expect(extractor.asked).toEqual(["https://example.com/fine"]);
  });

  it("saves the page as any other link when the person says to use it anyway", async () => {
    const extractor = new StatusExtractor({ "https://example.com/gone": 404 });
    const engine = createTestEngine({ extractor });
    const response = await handleRequest(add({ url: "https://example.com/gone", useAnyway: true }), engine.deps);
    expect(response.status).toBe(201);
    expect((await bodyOf(response)).source).toMatchObject({ url: "https://example.com/gone", origin: "link" });
    expect(extractor.asked).toEqual([]);
    expect(extractor.calls).toHaveLength(1);
  });

  it("asks nothing about a link already saved in that place, and answers with the one there", async () => {
    const extractor = new StatusExtractor({ "https://example.com/was-fine": 200 });
    const engine = createTestEngine({ extractor });
    const first = await bodyOf(await handleRequest(add({ url: "https://example.com/was-fine" }), engine.deps));
    // The page has gone since it was saved.
    extractor.statuses["https://example.com/was-fine"] = 404;
    extractor.asked.length = 0;
    const again = await handleRequest(add({ url: "https://example.com/was-fine" }), engine.deps);
    expect(again.status).toBe(200);
    expect((await bodyOf(again)).source.id).toBe(first.source.id);
    expect(extractor.asked).toEqual([]);
  });

  it("asks nothing of pasted text", async () => {
    const extractor = new StatusExtractor({});
    const engine = createTestEngine({ extractor });
    expect((await handleRequest(add({ text: "Some notes." }), engine.deps)).status).toBe(201);
    expect(extractor.asked).toEqual([]);
  });

  it("says when only a little text could be read from the page", async () => {
    const extractor = new StatusExtractor({}, {
      "https://example.com/thin": { accessLevel: "partial", limitations: [LITTLE_TEXT] },
      "https://example.com/app": { accessLevel: "partial", limitations: [NEEDS_A_BROWSER] },
    });
    const engine = createTestEngine({ extractor });
    for (const url of ["https://example.com/thin", "https://example.com/app"]) {
      const body = await bodyOf(await handleRequest(add({ url }), engine.deps));
      expect(body.extraction).toMatchObject({ status: "ready", littleText: true });
    }
  });

  it("says when Reddit gave only the title of a post", async () => {
    const extractor = new StatusExtractor({}, {
      "https://www.reddit.com/r/test/comments/abc/a_post/": { accessLevel: "metadata", limitations: [REDDIT_TITLE_ONLY] },
    });
    const engine = createTestEngine({ extractor });
    const body = await bodyOf(await handleRequest(add({ url: "https://www.reddit.com/r/test/comments/abc/a_post/" }), engine.deps));
    expect(body.extraction).toMatchObject({ status: "ready", titleOnly: true });
  });
});
