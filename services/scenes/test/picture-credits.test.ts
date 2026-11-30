import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { shownAssets } from "../src/produce.ts";
import { DEFAULT_LIMITS } from "../src/script.ts";
import { listStyles } from "../src/styles.ts";
import { callTool, emptyDraft, type ToolContext } from "../src/tools.ts";
import { creditLine, normalizePictures, type Pictures } from "../src/toolbox/assets.ts";
import { internetArchiveHit, searchArchives, smithsonianHits } from "../src/toolbox/archives.ts";
import type { Toolbox } from "../src/toolbox/index.ts";
import { decodeHtmlEntities, plainHtml } from "../src/toolbox/text.ts";
import { silentVoice } from "../src/voice.ts";
import { cardLines } from "../video/end-card.ts";
import { passages, script } from "./fixtures/scenes.ts";

const timedScript = { ...script, scenes: script.scenes.map((s, i) => ({ ...s, id: `s${i + 1}` })) };
const folder = mkdtempSync(join(tmpdir(), "opensourcebook-picture-credits-"));
after(() => rmSync(folder, { recursive: true, force: true }));

test("plainHtml and decodeHtmlEntities decode named, numeric and hex entities and strip tags once without double-decoding", () => {
  assert.equal(plainHtml(`<a href="https://example.org">Lock &amp; Whitfield</a> / Adam Cuerden`), "Lock & Whitfield / Adam Cuerden");
  assert.equal(plainHtml(`&quot;Great Stink&quot; &#39;58 &apos;s &#x2014; &mdash; &ndash; &hellip; &nbsp;`), `"Great Stink" '58 's — — – …`);
  assert.equal(plainHtml(`&lt;tag&gt; &copy; 1858 &eacute; &Eacute; &#146; &#x27;`), `<tag> © 1858 é É ’ '`);
  // Non-tag angle brackets stay intact.
  assert.equal(plainHtml(`A < B &amp; C > D`), "A < B & C > D");
  // Block tags and breaks separate words cleanly rather than gluing them.
  assert.equal(plainHtml(`<p>Lock &amp; Whitfield</p><p>London</p>`), "Lock & Whitfield London");
  assert.equal(plainHtml(`Line one<br/>Line two`), "Line one Line two");
  // Single pass: encoded entities representing literal entity text are decoded once, not twice.
  assert.equal(decodeHtmlEntities(`&amp;amp; &amp;quot; &amp;lt;b&amp;gt;`), `&amp; &quot; &lt;b&gt;`);
  assert.equal(plainHtml(`1 &amp;lt; 2`), `1 &lt; 2`);
  // Out-of-range numeric code points and unknown named entities never throw and stay untouched.
  assert.equal(decodeHtmlEntities(`&#999999999; &#x110000; &#0; &unknownentity;`), `&#999999999; &#x110000; &#0; &unknownentity;`);
});

test("plainHtml leaves out what the snippet hides, so Wikimedia Commons' hidden copy of the author is not doubled", () => {
  // As the Commons API gives the Artist of a file by an unknown author.
  assert.equal(plainHtml(`Unknown author<span style="display: none;">Unknown author</span>`), "Unknown author");
  assert.equal(plainHtml(`<div class="fn value">\nUnknown author<span style="display: none;">Unknown author</span></div>`), "Unknown author");
  assert.equal(creditLine({ source: "Wikimedia Commons", license: "Public domain", author: plainHtml(`Unknown author<span style="display: none;">Unknown author</span>`) }), "Unknown author, Wikimedia Commons (Public domain)");
  // Nested tags of the same name, either quote style, a hidden void element, and what follows all stay right.
  assert.equal(plainHtml(`<span>Ann <span style='display:none'><span>x</span> y</span>Lee</span> &amp; co`), "Ann Lee & co");
  assert.equal(plainHtml(`Ann<img style="display:none" src="a.png"> Lee`), "Ann Lee");
  assert.equal(plainHtml(`<span style="color: red">Shown</span>`), "Shown");
  assert.equal(plainHtml(`Shown<span style="display:none">never closed`), "Shown");
});

test("archive search decodes HTML entities and tags in metadata at ingestion and save_image keeps clean credits", async () => {
  const jpgPath = join(folder, "sample.jpg");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=gray:size=800x600", "-frames:v", "1", jpgPath], { timeout: 30_000 });
  const jpg = readFileSync(jpgPath);
  const web = new Map<string, { body: Buffer | string; type: string }>([
    [
      "https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=24&gsrsearch=bazalgette&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=2048",
      {
        type: "application/json",
        body: JSON.stringify({
          query: {
            pages: {
              1: {
                index: 1,
                title: "File:Joseph Bazalgette by Lock &amp; Whitfield.jpg",
                imageinfo: [
                  {
                    mime: "image/jpeg",
                    width: 800,
                    height: 600,
                    thumburl: "https://upload.wikimedia.org/thumb/2048px-Bazalgette.jpg",
                    descriptionurl: "https://commons.wikimedia.org/wiki/File:Bazalgette.jpg",
                    extmetadata: {
                      LicenseShortName: { value: "Public domain &amp; open" },
                      Artist: { value: `<div class="fn"><a href="//commons.wikimedia.org">Lock &amp; Whitfield</a> / &quot;Adam&#39;s&quot; Studio</div>` },
                    },
                  },
                ],
              },
              2: {
                index: 2,
                title: "File:Literal &amp;amp; entity.jpg",
                imageinfo: [
                  {
                    mime: "image/jpeg",
                    width: 800,
                    height: 600,
                    thumburl: "https://upload.wikimedia.org/thumb/2048px-Literal.jpg",
                    descriptionurl: "https://commons.wikimedia.org/wiki/File:Literal.jpg",
                    extmetadata: {
                      LicenseShortName: { value: "Public domain" },
                      Artist: { value: "A &amp;amp; B" },
                    },
                  },
                ],
              },
            },
          },
        }),
      },
    ],
    ["https://upload.wikimedia.org/thumb/500px-Bazalgette.jpg", { body: jpg, type: "image/jpeg" }],
    ["https://upload.wikimedia.org/thumb/2048px-Bazalgette.jpg", { body: jpg, type: "image/jpeg" }],
    ["https://upload.wikimedia.org/thumb/500px-Literal.jpg", { body: jpg, type: "image/jpeg" }],
    ["https://upload.wikimedia.org/thumb/2048px-Literal.jpg", { body: jpg, type: "image/jpeg" }],
  ]);

  const fakeFetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    const hit = web.get(url);
    if (!hit) return new Response("missing", { status: 404 });
    return new Response(typeof hit.body === "string" ? hit.body : new Uint8Array(hit.body), { status: 200, headers: { "content-type": hit.type } });
  }) as typeof fetch;

  const box: Toolbox = { fetch: fakeFetch, web: { resolve: async () => ["93.184.216.34"], connect: fakeFetch }, env: {} };
  const { hits } = await searchArchives("bazalgette", 2, { web: box.web, env: {} }, ["commons"]);
  assert.equal(hits.length, 2);
  assert.equal(hits[0]!.title, "Joseph Bazalgette by Lock & Whitfield");
  assert.equal(hits[0]!.origin.author, `Lock & Whitfield / "Adam's" Studio`);
  assert.equal(hits[0]!.origin.license, "Public domain & open");
  assert.equal(hits[1]!.origin.author, "A &amp; B", "decoded once at ingestion, not double-decoded");

  const ctx: ToolContext = {
    request: { id: "t-credits", title: "Sewers", brief: "brief", assumes: [], frame: { width: 1080, height: 1920 }, targetSeconds: 12, style: "documentary", passages, limits: DEFAULT_LIMITS },
    draft: emptyDraft(),
    folder,
    styles: listStyles(),
    voice: silentVoice(),
    step: () => undefined,
    save: () => undefined,
    toolbox: box,
  };
  const found = await callTool("find_images", { query: "bazalgette", sources: ["commons"], n: 2 }, ctx);
  assert.equal(found.isError, undefined, found.text);
  assert.match(found.text, /Lock & Whitfield/);
  assert.doesNotMatch(found.text, /Lock &amp; Whitfield/);

  const saved = await callTool("save_image", { from: "c1", name: "bazalgette" }, ctx);
  assert.equal(saved.isError, undefined, saved.text);
  const asset = ctx.draft.pictures!.assets.bazalgette!;
  assert.equal(asset.origin.author, `Lock & Whitfield / "Adam's" Studio`);
  assert.equal(asset.credit, `Lock & Whitfield / "Adam's" Studio, Wikimedia Commons (Public domain & open)`);

  // Second hit has a literal "&amp;" after single-pass ingestion: saving and reading it must NOT double-decode.
  const savedLiteral = await callTool("save_image", { from: "c2", name: "literal" }, ctx);
  assert.equal(savedLiteral.isError, undefined, savedLiteral.text);
  assert.equal(ctx.draft.pictures!.assets.literal!.origin.author, "A &amp; B");
  assert.equal(ctx.draft.pictures!.assets.literal!.credit, "A &amp; B, Wikimedia Commons (Public domain)");

  ctx.draft.script = timedScript;
  ctx.draft.scenes = { s1: { source: "@0\nimage a asset=bazalgette w=800 h=600\nimage b asset=literal w=800 h=600\n", built: true, looked: true, writes: 1, looks: 1 } };
  const shown = shownAssets(ctx);
  assert.equal(shown[0]!.credit, `Lock & Whitfield / "Adam's" Studio, Wikimedia Commons (Public domain & open)`);
  assert.equal(shown[1]!.credit, "A &amp; B, Wikimedia Commons (Public domain)");

  // Smithsonian and Internet Archive helpers also decode entities at ingestion.
  const si = smithsonianHits({
    response: {
      rows: [{
        title: "Lock &amp; Key &#39;1858&#39;",
        content: {
          descriptiveNonRepeating: {
            data_source: "Arts &amp; Industries",
            record_link: "https://si.edu/1",
            online_media: { media: [{ type: "Images", idsId: "id1", usage: { access: "CC0" } }] },
          },
        },
      }],
    },
  });
  assert.equal(si[0]!.title, "Lock & Key '1858'");
  assert.equal(creditLine(si[0]!.origin), "Arts & Industries, Smithsonian (CC0)");

  const ia = internetArchiveHit(
    { identifier: "item1", title: "Thames &amp; Sewers", licenseurl: "https://creativecommons.org/publicdomain/mark/1.0/", creator: "<i>Lock &amp; Whitfield</i>" },
    { files: [{ format: "JPEG", name: "plate.jpg", size: "500000" }] },
  );
  assert.equal(ia?.title, "Thames & Sewers");
  assert.equal(ia?.origin.author, "Lock & Whitfield");
});

test("already-saved drafts with encoded picture credits display cleanly once, without double-decoding", () => {
  // Simulates a legacy draft.json saved before ingestion decoding (no `plain` flag).
  const legacy: Pictures = {
    next: 2,
    spent: {},
    candidates: {
      c1: {
        id: "c1",
        kind: "found",
        about: "Portrait by Lock &amp; Whitfield",
        origin: { source: "Wikimedia Commons", title: "File:Bazalgette &amp; Co.jpg", author: "<b>Lock &amp; Whitfield</b>", license: "Public domain" },
      },
    },
    assets: {
      bazalgette: {
        name: "bazalgette",
        file: "assets/bazalgette.jpg",
        kind: "found",
        width: 1650,
        height: 2048,
        about: "Photo portrait of Joseph Bazalgette, Lock &amp; Whitfield",
        origin: { source: "Wikimedia Commons", title: "File:Joseph Bazalgette by Lock &amp; Whitfield.jpg", author: "Lock &amp; Whitfield / Adam Cuerden", license: "Public domain" },
        credit: "Lock &amp; Whitfield / Adam Cuerden, Wikimedia Commons (Public domain)",
      },
      literal: {
        name: "literal",
        file: "assets/literal.jpg",
        kind: "found",
        width: 800,
        height: 600,
        about: "Encoded once: A &amp;amp; B",
        origin: { source: "Wikimedia Commons", author: "A &amp;amp; B", license: "CC0" },
        credit: "A &amp;amp; B, Wikimedia Commons (CC0)",
      },
    },
  };

  const ctx: ToolContext = {
    request: { id: "t-legacy", title: "The Great Stink", brief: "brief", assumes: [], frame: { width: 1080, height: 1920 }, targetSeconds: 12, style: "documentary", passages, limits: DEFAULT_LIMITS },
    draft: {
      ...emptyDraft(),
      script: timedScript,
      scenes: { s1: { source: "@0\nimage a asset=bazalgette w=800 h=600\nimage b asset=literal w=800 h=600\n", built: true, looked: true, writes: 1, looks: 1 } },
      pictures: legacy,
    },
    folder,
    styles: listStyles(),
    voice: silentVoice(),
    step: () => undefined,
    save: () => undefined,
  };

  const shown = shownAssets(ctx);
  assert.equal(shown[0]!.origin.author, "Lock & Whitfield / Adam Cuerden");
  assert.equal(shown[0]!.credit, "Lock & Whitfield / Adam Cuerden, Wikimedia Commons (Public domain)");
  assert.equal(shown[1]!.credit, "A &amp; B, Wikimedia Commons (CC0)");
  assert.equal(legacy.candidates.c1!.origin.author, "Lock & Whitfield");
  assert.equal(legacy.plain, true);

  // Calling normalizePictures / shownAssets again must not decode a second time.
  normalizePictures(legacy);
  const shownAgain = shownAssets(ctx);
  assert.equal(shownAgain[1]!.credit, "A &amp; B, Wikimedia Commons (CC0)");

  // End card lays out the decoded credit with no raw entity.
  const lines = cardLines({ title: "The Great Stink", sources: [{ title: "Notes" }], images: [shown[0]!.credit!] });
  const text = lines.map((l) => l.text).join(" ");
  assert.match(text, /Lock & Whitfield/);
  assert.doesNotMatch(text, /&amp;/);
});
