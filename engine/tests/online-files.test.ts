/**
 * Online sources become real files (#89): a web page keeps the page as it was served and its article as Markdown,
 * a page built by scripts is opened by this computer's browser when there is one (and says so plainly when there is
 * not), a page behind a paywall says only the free part was read, and a shared Google or Dropbox link keeps the file
 * it downloads with its text as Markdown. All offline: every answer is a fake.
 */
import { describe, expect, it, vi } from "vitest";
import { AssetStore, assetKeyForId } from "../src/assets";
import { createSourceExtractor } from "../src/extract";
import { resolveExtractionOptions } from "../src/extract/context";
import { fileStem, keepSourceFile, markdownDocument } from "../src/extract/files";
import { MAX_UPLOAD_BYTES } from "../src/limits";
import { NEEDS_A_BROWSER } from "../src/extract/ladders/web";
import { dropboxLink } from "../src/extract/ladders/dropbox";
import { FOLDER_LINK, NOT_SHARED } from "../src/extract/ladders/shared-file";
import { htmlToMarkdown, htmlToReadableText } from "../src/extract/markdown";
import { looksScriptBuilt, mainContentHTML, paywallOf } from "../src/extract/page-reading";
import { sharedFileLink } from "../src/extract/shared-links";
import { PAYWALL } from "../src/extract/web";
import { guardedFetch } from "../src/guard";
import { LocalToolsClient, type LocalTools } from "../src/local-tools";
import type { FetchLike, SourceEnvelope } from "../src/types";
import { FakeR2Bucket } from "./support/fake-r2";

const PARAGRAPH = "The heart pumps blood through two loops: the lungs and the rest of the body. ";
const ARTICLE = `<!doctype html><html><head><title>How the heart works</title><meta property="og:title" content="How the heart works"></head>
<body><nav><a href="/">Home</a><a href="/about">About</a></nav>
<article><h1>How the heart works</h1>
<p>${PARAGRAPH.repeat(6)}</p>
<h2>Four chambers</h2>
<p>Two <strong>atria</strong> receive blood and two <em>ventricles</em> push it out. ${PARAGRAPH.repeat(4)}</p>
<ul><li>Right atrium</li><li>Left ventricle</li></ul>
<p>Read <a href="/valves">more about valves</a>.</p>
</article><footer>Copyright</footer></body></html>`;

function site(pages: Record<string, () => Response>) {
  const asked: string[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = String(input);
    asked.push(`${init?.method ?? "GET"} ${url}`);
    const page = pages[url];
    return page ? page() : new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
  };
  return { asked, fetchImpl };
}

const html = (body: string) => () => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });

function storeAndBucket() {
  const bucket = new FakeR2Bucket();
  return { bucket, store: new AssetStore(bucket) };
}

async function fileText(bucket: FakeR2Bucket, url: string): Promise<string> {
  const object = await bucket.get(assetKeyForId(url.split("/").pop()!));
  return new TextDecoder().decode(await object!.arrayBuffer());
}

const readLink = (url: string, fetchImpl: FetchLike, extra: { store?: AssetStore; renderPage?: (url: string) => Promise<string | undefined>; jinaApiKey?: string } = {}): Promise<SourceEnvelope> =>
  createSourceExtractor({ ...(extra.renderPage ? { renderPage: extra.renderPage } : {}), ...(extra.jinaApiKey ? { jinaApiKey: extra.jinaApiKey } : {}) }).extract({
    sourceText: "",
    sourceURL: url,
    sourceKind: "web",
    fetchImpl,
    ...(extra.store ? { assetStore: extra.store } : {}),
  });

describe("a web article", () => {
  it("is read as paragraphs and kept as the page and its Markdown", async () => {
    const url = "https://example.org/heart";
    const { bucket, store } = storeAndBucket();
    const envelope = await readLink(url, site({ [url]: html(ARTICLE) }).fetchImpl, { store });
    expect(envelope.accessLevel).toBe("full");
    // Paragraphs stay apart, and the words carry no Markdown marks.
    expect(envelope.text).toContain("Four chambers\n\n");
    expect(envelope.text).toContain("Two atria receive blood");
    expect(envelope.text).not.toContain("**");
    expect(envelope.files?.map((file) => [file.name, file.role, file.contentType])).toEqual([
      ["How the heart works.html", "page", "text/html; charset=utf-8"],
      ["How the heart works.md", "text", "text/markdown; charset=utf-8"],
    ]);
    const page = await fileText(bucket, envelope.files![0]!.url);
    expect(page).toBe(ARTICLE);
    const markdown = await fileText(bucket, envelope.files![1]!.url);
    expect(markdown).toMatch(/^# How the heart works\n\nFrom <https:\/\/example\.org\/heart>\n/);
    expect(markdown).toContain("## Four chambers");
    expect(markdown).toContain("Two **atria** receive blood and two _ventricles_");
    expect(markdown).toContain("- Right atrium\n- Left ventricle");
    expect(markdown).toContain("[more about valves](https://example.org/valves)");
    expect(markdown).not.toContain("Copyright");
  });

  it("keeps the article's pictures beside the page, and the page and its Markdown point to them by name", async () => {
    const url = "https://example.org/heart";
    const article = ARTICLE.replace(
      "<h2>Four chambers</h2>",
      `<figure><a href="/wiki/File:Diagram.png"><img src="/img/diagram-small.png" srcset="/img/diagram-small.png 1x, /img/diagram-big.png 2x" alt="The four chambers"></a><figcaption>The four chambers</figcaption></figure><h2>Four chambers</h2><p><img data-src="https://cdn.example.org/valve.jpg" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="A valve"></p>`,
    );
    const picture = (type: string) => () => new Response(`bytes of ${type}`, { headers: { "content-type": type } });
    const { bucket, store } = storeAndBucket();
    const envelope = await readLink(url, site({ [url]: html(article), "https://example.org/img/diagram-big.png": picture("image/png"), "https://cdn.example.org/valve.jpg": picture("image/jpeg") }).fetchImpl, { store });
    expect(envelope.files?.map((file) => [file.name, file.role])).toEqual([
      ["How the heart works.html", "page"],
      ["How the heart works.md", "text"],
      ["How the heart works picture 1.png", "picture"],
      ["How the heart works picture 2.jpg", "picture"],
    ]);
    // The pictures are the source's own, for videos and guides, with their captions.
    expect(envelope.assets?.filter((asset) => asset.kind === "image").map((asset) => [asset.url, asset.caption])).toEqual([
      [envelope.files![2]!.url, "The four chambers"],
      [envelope.files![3]!.url, "A valve"],
    ]);
    expect(await fileText(bucket, envelope.files![2]!.url)).toBe("bytes of image/png");
    const markdown = await fileText(bucket, envelope.files![1]!.url);
    expect(markdown).toContain("![The four chambers](How%20the%20heart%20works%20picture%201.png)");
    expect(markdown).toContain("![A valve](How%20the%20heart%20works%20picture%202.jpg)");
    const page = await fileText(bucket, envelope.files![0]!.url);
    expect(page).toContain('src="How%20the%20heart%20works%20picture%201.png"');
    expect(page).toContain('src="How%20the%20heart%20works%20picture%202.jpg"');
    expect(page).not.toContain("diagram-small.png");
  });

  it("keeps a linked picture as the picture in Markdown", async () => {
    const markdown = htmlToMarkdown(`<p><a href="/full.png"><img src="/thumb.png" alt="Thumb"></a></p>`, "https://example.org/");
    expect(markdown).toBe("![Thumb](https://example.org/thumb.png)");
  });

  it("keeps no files without a store, and reads the same", async () => {
    const url = "https://example.org/heart";
    const envelope = await readLink(url, site({ [url]: html(ARTICLE) }).fetchImpl);
    expect(envelope.files).toBeUndefined();
    expect(envelope.text).toContain("Two atria receive blood");
  });

  it("behind a paywall says only the free part was read, and is never sent to a reader service", async () => {
    const url = "https://news.example.org/story";
    const locked = ARTICLE.replace("</head>", `<script type="application/ld+json">{"@context":"https://schema.org","@type":"NewsArticle","isAccessibleForFree":"False"}</script></head>`);
    const { asked, fetchImpl } = site({ [url]: html(locked) });
    const envelope = await readLink(url, fetchImpl, { jinaApiKey: "key" });
    expect(envelope.limitations).toContain(PAYWALL);
    expect(envelope.accessLevel).toBe("partial");
    expect(envelope.metadata.paywall).toBe("true");
    expect(asked.some((line) => line.includes("r.jina.ai"))).toBe(false);
  });
});

describe("a page built by scripts", () => {
  const url = "https://app.example.org/page";
  const shell = `<!doctype html><html><head><title>Notes</title></head><body><noscript>You need to enable JavaScript to run this app.</noscript><div id="root"></div><script src="/a.js"></script></body></html>`;
  const rendered = `<!doctype html><html><head><title>Cell notes</title></head><body><article><h1>Cell notes</h1><p>${"Mitochondria make most of the cell's energy as ATP. ".repeat(20)}</p></article></body></html>`;

  it("is opened in this computer's browser when there is one, and kept as the opened page", async () => {
    const renderPage = vi.fn(async () => rendered);
    const { bucket, store } = storeAndBucket();
    const envelope = await readLink(url, site({ [url]: html(shell) }).fetchImpl, { store, renderPage });
    expect(renderPage).toHaveBeenCalledWith(url);
    expect(envelope.accessLevel).toBe("full");
    expect(envelope.text).toContain("Mitochondria make most");
    expect(envelope.metadata.extraction).toContain("+render");
    expect(await fileText(bucket, envelope.files![0]!.url)).toBe(rendered);
    expect(envelope.limitations).not.toContain(NEEDS_A_BROWSER);
  });

  it("says plainly that it could not be opened when there is no browser", async () => {
    const envelope = await readLink(url, site({ [url]: html(shell) }).fetchImpl);
    expect(envelope.limitations).toContain(NEEDS_A_BROWSER);
    expect(envelope.accessLevel).not.toBe("full");
  });

  it("is never opened when its address is refused", async () => {
    const renderPage = vi.fn(async () => rendered);
    const fetchImpl = guardedFetch(site({}).fetchImpl, { resolve: async () => ["10.0.0.7"] });
    await readLink("https://intranet.example.org/app", fetchImpl, { renderPage });
    expect(renderPage).not.toHaveBeenCalled();
  });

  it("asks the launcher's browser when the engine runs with it", async () => {
    const calls: Array<{ url: string; token: string | null; body: string }> = [];
    const client = new LocalToolsClient({ url: "http://127.0.0.1:5182", token: "files-token" }, async (input, init) => {
      calls.push({ url: String(input), token: new Headers(init?.headers).get("x-files-token"), body: String(init?.body) });
      return Response.json({ html: rendered });
    });
    const options = resolveExtractionOptions({ local: client });
    expect(await options.renderPage!(url)).toBe(rendered);
    expect(calls).toEqual([{ url: "http://127.0.0.1:5182/tools/render", token: "files-token", body: JSON.stringify({ url }) }]);
  });

  it("reads as it is served when the launcher has no browser", async () => {
    const client = new LocalToolsClient({ url: "http://127.0.0.1:5182", token: "t" }, async () => Response.json({ error: "no_tool", message: "No browser." }, { status: 501 }));
    expect(await client.render(url)).toBeUndefined();
    const local: LocalTools = client;
    const envelope = await createSourceExtractor({ local }).extract({ sourceText: "", sourceURL: url, sourceKind: "web", fetchImpl: site({ [url]: html(shell) }).fetchImpl });
    expect(envelope.limitations).toContain(NEEDS_A_BROWSER);
  });
});

describe("the page readers", () => {
  it("find a page's main block when reader mode finds no article", () => {
    const page = `<html><body><nav>${"Menu item. ".repeat(40)}</nav><main><h2>Glossary</h2><dl><dt>Atrium</dt><dd>${"An upper chamber of the heart. ".repeat(10)}</dd></dl></main><footer>${"Legal words. ".repeat(40)}</footer></body></html>`;
    const main = mainContentHTML(page)!;
    expect(main).toContain("Glossary");
    expect(main).not.toContain("Menu item");
    expect(main).not.toContain("Legal words");
    expect(mainContentHTML("<html><body><p>Too short.</p></body></html>")).toBeUndefined();
  });

  it("know a paywall by the site's own words, and nothing else", () => {
    expect(paywallOf(`<script type="application/ld+json">{"@graph":[{"@type":"Article","isAccessibleForFree":false}]}</script>`)).toBe(true);
    expect(paywallOf(`<meta property="article:content_tier" content="locked">`)).toBe(true);
    expect(paywallOf(`<div class="article paywall-box">Subscribe</div>`)).toBe(true);
    expect(paywallOf(`<div class="wallpaper paywalls-explained">Why sites charge</div>`)).toBe(false);
    expect(paywallOf(`<div class="c-paywall">Subscribe</div>`)).toBe(true);
    expect(paywallOf(ARTICLE)).toBe(false);
    expect(paywallOf(`<script type="application/ld+json">{"isAccessibleForFree":true}</script>`)).toBe(false);
  });

  it("know a page built by scripts", () => {
    expect(looksScriptBuilt(`<div id="__next"></div>`, 10)).toBe(true);
    expect(looksScriptBuilt(`<noscript>Please enable JavaScript</noscript>`, 10)).toBe(true);
    expect(looksScriptBuilt(ARTICLE, 2_000)).toBe(false);
  });

  it("turn an article into Markdown and into plain paragraphs", () => {
    const article = `<h2>Steps</h2><ol><li>Fill</li><li>Pump</li></ol><blockquote><p>Quoted line</p></blockquote><pre>let x = 1;\nx++;</pre><table><tr><th>Part</th><th>Job</th></tr><tr><td>Valve</td><td>Stops backflow</td></tr></table><p>A <code>term</code> and <img src="/f.png" alt="Figure 1"></p>`;
    const markdown = htmlToMarkdown(article, "https://example.org/a/");
    expect(markdown).toContain("## Steps\n\n1. Fill\n2. Pump");
    expect(markdown).toContain("> Quoted line");
    expect(markdown).toContain("```\nlet x = 1;\nx++;\n```");
    expect(markdown).toContain("| Part | Job |\n| --- | --- |\n| Valve | Stops backflow |");
    expect(markdown).toContain("A `term` and ![Figure 1](https://example.org/f.png)");
    const text = htmlToReadableText(article);
    expect(text).toContain("Steps\n\nFill\nPump");
    expect(text).toContain("Part | Job\nValve | Stops backflow");
    expect(text).not.toMatch(/[#`*]|\]\(/);
  });
});

describe("the files kept", () => {
  it("are named from the title, safely", () => {
    expect(fileStem("A/B: notes?")).toBe("A B notes");
    expect(fileStem("  ...hidden")).toBe("hidden");
    expect(fileStem("")).toBe("source");
    expect(fileStem("x".repeat(200)).length).toBeLessThanOrEqual(80);
    expect(markdownDocument({ title: "T", url: "https://e.org", notes: ["Part only."], body: "Body" })).toBe("# T\n\nFrom <https://e.org>\n\n> Part only.\n\nBody\n");
  });

  it("are kept once, by content, and not at all without a store or when empty", async () => {
    const { bucket, store } = storeAndBucket();
    const one = await keepSourceFile(store, "same", { stem: "a", contentType: "text/markdown", role: "text" });
    const two = await keepSourceFile(store, "same", { stem: "b", contentType: "text/markdown", role: "text" });
    expect(one?.url).toBe(two?.url);
    expect(bucket.objects.size).toBe(1);
    expect(await keepSourceFile(undefined, "x", { stem: "a", contentType: "text/plain", role: "text" })).toBeUndefined();
    expect(await keepSourceFile(store, "", { stem: "a", contentType: "text/plain", role: "text" })).toBeUndefined();
  });

  it("keeps a file larger than the old twenty-five megabyte cap when under the upload bound", async () => {
    const { store } = storeAndBucket();
    const bytes = new Uint8Array(26 * 1024 * 1024);
    bytes[0] = 120;
    const kept = await keepSourceFile(store, bytes, { stem: "big", contentType: "application/octet-stream", role: "original" });
    expect(kept?.byteLength).toBe(bytes.byteLength);
    expect(MAX_UPLOAD_BYTES).toBeGreaterThan(25 * 1024 * 1024);
  });
});

const DOC_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";

describe("a shared Google link", () => {
  it("keeps the file it downloads and its text as Markdown", async () => {
    const link = `https://docs.google.com/spreadsheets/d/${DOC_ID}/edit`;
    const csv = "Organ,Chambers\nHeart,4\n";
    const { bucket, store } = storeAndBucket();
    const { fetchImpl } = site({
      [`https://docs.google.com/spreadsheets/d/${DOC_ID}/export?format=xlsx`]: () => new Response(csv, { headers: { "content-type": "text/csv", "content-disposition": `attachment; filename="Organs.csv"` } }),
    });
    const envelope = await readLink(link, fetchImpl, { store });
    expect(envelope.text).toContain("Heart");
    expect(envelope.files?.map((file) => [file.name, file.role])).toEqual([["Organs.csv", "original"], ["Organs.md", "text"]]);
    expect(await fileText(bucket, envelope.files![0]!.url)).toBe(csv);
    expect(await fileText(bucket, envelope.files![1]!.url)).toContain(`From <${link}>`);
  });
});

describe("a Dropbox link", () => {
  it.each([
    ["https://www.dropbox.com/scl/fi/abc123xyz/notes.md?rlkey=KEY123&st=ST9&dl=0", "https://www.dropbox.com/scl/fi/abc123xyz/notes.md?rlkey=KEY123&st=ST9&dl=1", "notes.md"],
    ["https://dropbox.com/s/abc123xyz/Lecture%201.pdf?dl=0", "https://www.dropbox.com/s/abc123xyz/Lecture%201.pdf?dl=1", "Lecture 1.pdf"],
    ["https://www.dropbox.com/scl/fi/abc123xyz/deck.pptx?rlkey=K&raw=1", "https://www.dropbox.com/scl/fi/abc123xyz/deck.pptx?rlkey=K&dl=1", "deck.pptx"],
  ])("%s downloads from its own link with dl=1, keeping rlkey", (url, downloadURL, filename) => {
    expect(dropboxLink(url)).toEqual({ service: "dropbox", kind: "file", downloadURL, filename });
    expect(sharedFileLink(url)).toEqual(dropboxLink(url));
  });

  it("knows folders and links that are not shared, and leaves other hosts alone", () => {
    expect(dropboxLink("https://www.dropbox.com/scl/fo/abc/def?rlkey=K&dl=0")).toEqual({ service: "dropbox", kind: "folder" });
    expect(dropboxLink("https://www.dropbox.com/sh/abc/def?dl=0")).toEqual({ service: "dropbox", kind: "folder" });
    expect(dropboxLink("https://www.dropbox.com/home/Notes")).toEqual({ service: "dropbox", kind: "unshared" });
    expect(dropboxLink("https://www.dropbox.com/pricing")).toBeUndefined();
    expect(dropboxLink("https://example.com/s/abc/notes.md")).toBeUndefined();
  });

  it("is read as the file it shares and kept as that file", async () => {
    const url = "https://www.dropbox.com/scl/fi/abc123xyz/heart%20notes.md?rlkey=KEY123&dl=0";
    const notes = "# Heart notes\n\nThe heart beats about seventy times a minute.";
    const { bucket, store } = storeAndBucket();
    const { asked, fetchImpl } = site({
      "https://www.dropbox.com/scl/fi/abc123xyz/heart%20notes.md?rlkey=KEY123&dl=1": () => new Response(notes, { headers: { "content-type": "application/binary" } }),
    });
    const envelope = await readLink(url, fetchImpl, { store });
    expect(asked).toEqual(["GET https://www.dropbox.com/scl/fi/abc123xyz/heart%20notes.md?rlkey=KEY123&dl=1"]);
    expect(envelope.text).toContain("seventy times a minute");
    expect(envelope.metadata.dropbox).toBe("file");
    expect(envelope).toMatchObject({ originalURL: url, sourceDomain: "www.dropbox.com" });
    expect(envelope.files?.[0]).toMatchObject({ name: "Heart notes.md", role: "original" });
    expect(await fileText(bucket, envelope.files![0]!.url)).toBe(notes);
  });

  it("reads a shared file a source reader knows by that reader, as an uploaded one is", async () => {
    const url = "https://www.dropbox.com/scl/fi/abc123xyz/fit.py?rlkey=K&dl=0";
    const { fetchImpl } = site({
      "https://www.dropbox.com/scl/fi/abc123xyz/fit.py?rlkey=K&dl=1": () => new Response("a, b = 2, 1\nprint(a * 3 + b)\n", { headers: { "content-type": "application/binary" } }),
    });
    const envelope = await readLink(url, fetchImpl);
    expect(envelope.text).toContain("```python\na, b = 2, 1");
    expect(envelope.metadata.dropbox).toBe("file");
  });

  it("says plainly when the link is not shared, or is a folder", async () => {
    const url = "https://www.dropbox.com/scl/fi/abc123xyz/private.pdf?rlkey=K&dl=0";
    const signIn = site({ "https://www.dropbox.com/scl/fi/abc123xyz/private.pdf?rlkey=K&dl=1": html("<html>Sign in to Dropbox</html>") });
    const envelope = await readLink(url, signIn.fetchImpl);
    expect(envelope.limitations).toEqual([NOT_SHARED]);
    expect(envelope.accessLevel).toBe("none");
    const folder = site({});
    expect((await readLink("https://www.dropbox.com/scl/fo/abc/def?rlkey=K", folder.fetchImpl)).limitations).toEqual([FOLDER_LINK]);
    expect(folder.asked).toEqual([]);
  });

  it("goes through the same address checks as every link", async () => {
    const inner: FetchLike = async () => new Response(null, { status: 302, headers: { location: "http://192.168.1.1/admin" } });
    const envelope = await readLink("https://www.dropbox.com/s/abc123xyz/a.pdf?dl=0", guardedFetch(inner, { resolve: async () => ["162.125.1.1"] }));
    expect(envelope.accessLevel).toBe("none");
    expect(envelope.limitations[0]).toMatch(/could not be downloaded/);
  });
});
