import type { AssetStore } from "../../assets";
import type { AccessLevel, FetchLike, SourceEnvelope, SourceKind, StructuredProvider } from "../../types";
import { boundedFetch, hostname } from "../../net";
import { extractAudioModule } from "../audio";
import { extractImageModule } from "../image";
import { extractOfficeModule } from "../office";
import { extractPlainModule } from "../plain";
import { guardOf } from "../../guard";
import { LITTLE_TEXT, extractWebModule, pointAtKeptPictures, type WebModuleExtraction } from "../web";
import { fileStem, keepSourceFiles, markdownDocument } from "../files";
import { extensionForType } from "../../uploads";
import type { SourceFile } from "../../types";
import { localCaptionsTier } from "../captions";
import { gaps } from "../limits";
import { capForWeb, defaultFetch, mergeModuleResult, sourceReference, type LadderContext } from "../context";
import { fetchHTML } from "../html";
import { isOfficeContentType, isPlainDataContentType, officeSourceKind, webSourceKind } from "../kinds";
import type { ModuleExtraction } from "../module";
import { WALL_TITLE } from "../page-reading";
import { extractPDF } from "./pdf";
import { servedReaders, type ReadInput } from "../readers";

/**
 * Content-type probe for kind routing. HEAD is unreliable in the wild
 * (405s, silent CDNs, blocked HEAD); when it fails or omits the header,
 * fall back to a one-byte GET, which follows redirects and answers with the
 * final content-type.
 */
export async function probeContentType(ctx: LadderContext, sourceURL: string, fetcher: FetchLike): Promise<string> {
  const head = await boundedFetch(sourceURL, fetcher, { method: "HEAD" }, ctx.options.timeoutMs);
  const headType = head?.ok ? head.headers.get("content-type") : undefined;
  if (headType) return headType.toLowerCase();
  const get = await boundedFetch(sourceURL, fetcher, { method: "GET", headers: { range: "bytes=0-0" } }, ctx.options.timeoutMs);
  await get?.body?.cancel().catch(() => undefined);
  return (get?.headers.get("content-type") ?? "").toLowerCase();
}

export async function extractWeb(
  ctx: LadderContext,
  sourceText: string,
  sourceURL: string,
  kind: SourceKind,
  provider: StructuredProvider | undefined,
  fetchImpl: FetchLike | undefined,
  assetStore: AssetStore | undefined,
  now: () => string,
  /** When given, a reader that reads what this address serves (a feed, a notebook, a code file) reads it first. */
  readers?: ReadInput,
): Promise<SourceEnvelope> {
  const fetcher = fetchImpl ?? defaultFetch;
  const suppliedText = sourceText.length > 0;
  // Some hosts serve PDFs from extension-less URLs (e.g. arxiv.org/pdf/<id>);
  // sniff the content type and hand off to the PDF ladder when it is one.
  // The same probe routes direct image/audio/office links to their modules.
  // HEAD is unreliable in the wild (405s, silent CDNs), so it GET-falls back.
  const probedType = await probeContentType(ctx, sourceURL, fetcher);
  if (readers) {
    for (const reader of servedReaders(probedType, sourceURL)) {
      const read = await reader.readLink?.({ ...readers, url: sourceURL }).catch(() => undefined);
      if (read) return read;
    }
  }
  if (probedType.includes("application/pdf")) {
    return extractPDF(ctx, sourceText, sourceURL, fetcher, assetStore, now);
  }
  // Binary media get the larger document cap, like PDFs — pages get maxBytes.
  if (probedType.startsWith("image/")) {
    const image = await extractImageModule({
      url: sourceURL,
      sourceText,
      provider,
      fetchImpl: fetcher,
      ...(assetStore ? { assetStore } : {}),
      timeoutMs: ctx.options.timeoutMs,
      maxBytes: ctx.options.pdfMaxBytes,
      maxTextChars: ctx.options.maxTextChars,
      ...(ctx.options.local ? { local: ctx.options.local } : {}),
    });
    if (image) {
      return mergeModuleResult(ctx, {
        result: image,
        kind,
        sourceText,
        sourceURL,
        textIncludesSource: false,
        minAccessLevel: suppliedText ? "partial" : "none",
        minDepthCap: suppliedText ? "light" : "saveOnly",
        now,
      });
    }
  }
  if (probedType.startsWith("audio/")) {
    const audio = await extractAudioModule({
      url: sourceURL,
      sourceText,
      provider,
      fetchImpl: fetcher,
      ...(assetStore ? { assetStore } : {}),
      ...(ctx.options.sidecarURL ? { sidecarURL: ctx.options.sidecarURL } : {}),
      ...(ctx.options.sidecarToken ? { sidecarToken: ctx.options.sidecarToken } : {}),
      timeoutMs: ctx.options.timeoutMs,
      maxBytes: ctx.options.pdfMaxBytes,
      maxTextChars: ctx.options.maxTextChars,
    });
    if (audio) {
      return mergeModuleResult(ctx, {
        result: audio,
        kind,
        sourceText,
        sourceURL,
        textIncludesSource: false,
        minAccessLevel: suppliedText ? "partial" : "none",
        minDepthCap: suppliedText ? "light" : "saveOnly",
        now,
      });
    }
  }
  if (isOfficeContentType(probedType)) {
    const office = await extractOfficeModule({
      url: sourceURL,
      sourceText,
      contentType: probedType,
      fetchImpl: fetcher,
      ...(assetStore ? { assetStore } : {}),
      timeoutMs: ctx.options.timeoutMs,
      maxBytes: ctx.options.pdfMaxBytes,
      maxTextChars: ctx.options.maxTextChars,
    });
    if (office) {
      return mergeModuleResult(ctx, {
        result: office,
        kind: officeSourceKind(kind, office),
        sourceText,
        sourceURL,
        textIncludesSource: true,
        minAccessLevel: suppliedText ? "partial" : "none",
        minDepthCap: suppliedText ? "light" : "saveOnly",
        now,
      });
    }
  }
  // Raw data files (text/markdown/JSON/XML/RSS/CSV/robots/sitemap) — the web
  // tier only accepts HTML, so these get their own reader.
  if (isPlainDataContentType(probedType)) {
    const plain = await extractPlainModule({
      url: sourceURL,
      contentType: probedType,
      sourceText,
      fetchImpl: fetcher,
      timeoutMs: ctx.options.timeoutMs,
      maxBytes: ctx.options.maxBytes,
      maxTextChars: ctx.options.maxTextChars,
    });
    if (plain) {
      return mergeModuleResult(ctx, {
        result: plain,
        kind,
        sourceText,
        sourceURL,
        textIncludesSource: true,
        minAccessLevel: suppliedText ? "partial" : "none",
        minDepthCap: suppliedText ? "light" : "saveOnly",
        now,
      });
    }
  }
  const web = await extractWebModule({
    url: sourceURL,
    sourceText,
    fetchImpl: fetcher,
    ...(assetStore ? { assetStore } : {}),
    timeoutMs: ctx.options.timeoutMs,
    maxBytes: ctx.options.maxBytes,
    maxTextChars: ctx.options.maxTextChars,
  });
  // Browser-render tier: plain fetches from Workers get bot-blocked or
  // return thin shells on JS-heavy pages, so when a browser binding is
  // configured and reader mode came back empty or thin (reader text under
  // the 600-char full-access bar), render the page in headless Chromium and
  // re-run the same web module on the rendered DOM. A failed render keeps
  // the original result, so the legacy fallbacks below are untouched.
  let renderedWeb: WebModuleExtraction | undefined;
  const renderPage = ctx.options.renderPage;
  if (renderPage && (!web || web.accessLevel !== "full")) {
    // The browser opens only an address the engine's own check lets through; the launcher checks every request again.
    const allowed = await guardOf(fetcher).check(sourceURL).then(() => true, () => false);
    const renderedHTML = allowed ? await renderPage(sourceURL) : undefined;
    if (renderedHTML) {
      renderedWeb = await extractWebModule({
        url: sourceURL,
        sourceText,
        fetchImpl: fetcher,
        ...(assetStore ? { assetStore } : {}),
        timeoutMs: ctx.options.timeoutMs,
        maxBytes: ctx.options.maxBytes,
        maxTextChars: ctx.options.maxTextChars,
        renderedHTML,
      });
    }
  }
  // A page that is a video (on any site this computer's yt-dlp knows) is read for what is said in it.
  if ((renderedWeb ?? web)?.metadata?.pageType === "video") {
    const known = renderedWeb ?? web;
    const local = await localCaptionsTier(ctx.options.local, sourceURL, guardOf(fetcher).check, assetStore, ctx.options.maxTextChars, {
      ...(known?.title ? { title: known.title } : {}),
      ...(known?.author ? { author: known.author } : {}),
      ...(known?.excerpt ? { description: known.excerpt } : {}),
    });
    if (local.reading) {
      return mergeModuleResult(ctx, { result: local.reading, kind, sourceText, sourceURL, textIncludesSource: false, minAccessLevel: suppliedText ? "partial" : "none", minDepthCap: suppliedText ? "light" : "saveOnly", now });
    }
  }
  const read = renderedWeb ?? web;
  const webResult = read ? await withPageFiles(read, sourceURL, assetStore, Boolean(renderPage)) : undefined;
  if (webResult && webResult.accessLevel === "full") {
    return mergeModuleResult(ctx, {
      result: webResult,
      kind: webSourceKind(kind, webResult),
      sourceText,
      sourceURL,
      textIncludesSource: true,
      minAccessLevel: suppliedText ? "partial" : "none",
      minDepthCap: suppliedText ? "light" : "saveOnly",
      now,
    });
  }
  // Reader-service tier (r.jina.ai): the last escalation for bot-walled or
  // JS-app pages that beat plain fetches AND the render tier. Requires an API
  // key — the anonymous tier bot-blocks Workers IPs ("security verification").
  // CAPTCHA-grade sites still lose — that's the honest wall.
  // A page behind a paywall is read as it is served to everyone, never through a service that might get around it.
  if (ctx.options.jinaApiKey && !read?.page?.paywall) {
    const readerService = await fetchReaderService(sourceURL, fetcher, ctx.options.timeoutMs, ctx.options.maxTextChars, ctx.options.jinaApiKey);
    if (readerService && (readerService.text?.length ?? 0) >= (webResult?.text?.length ?? 0)) {
      return mergeModuleResult(ctx, {
        result: readerService,
        kind,
        sourceText,
        sourceURL,
        textIncludesSource: true,
        minAccessLevel: suppliedText ? "partial" : "none",
        minDepthCap: suppliedText ? "light" : "saveOnly",
        now,
      });
    }
  }
  if (webResult) {
    return mergeModuleResult(ctx, {
      result: webResult,
      kind: webSourceKind(kind, webResult),
      sourceText,
      sourceURL,
      textIncludesSource: true,
      minAccessLevel: suppliedText ? "partial" : "none",
      minDepthCap: suppliedText ? "light" : "saveOnly",
      now,
    });
  }
  const page = await fetchHTML(sourceURL, fetcher, ctx.options);
  if (!page) {
    return {
      originalText: sourceText,
      originalURL: sourceURL,
      canonicalURL: sourceURL,
      kind,
      sourceDomain: hostname(sourceURL),
      text: sourceText,
      references: [sourceReference(sourceURL)],
      metadata: { extraction: "url-only" },
      accessLevel: suppliedText ? "partial" : "none",
      depthCap: suppliedText ? "light" : "saveOnly",
      ...gaps([
        suppliedText ? "This page could not be opened, so only the text added with it was read." : "This page could not be opened.",
        "Web page could not be fetched; only caller-supplied text is available",
      ]),
      fetchedAt: now(),
    };
  }
  const text = [sourceText, page.text].filter(Boolean).join("\n\n").slice(0, ctx.options.maxTextChars).trim();
  const accessLevel: AccessLevel = page.text.length >= 600 ? "full" : suppliedText || page.title || page.description ? "partial" : "metadata";
  const depthCap = capForWeb(accessLevel, page.text.length);
  return {
    originalText: sourceText,
    originalURL: sourceURL,
    canonicalURL: page.canonicalURL ?? sourceURL,
    kind,
    title: page.title,
    author: page.author,
    sourceDomain: hostname(sourceURL),
    excerpt: page.description ?? page.text.slice(0, 500),
    text,
    references: [sourceReference(sourceURL)],
    metadata: {
      extraction: "lightweight-html",
      ...(page.imageURL ? { imageURL: page.imageURL } : {}),
    },
    accessLevel,
    depthCap,
    ...gaps(
      [undefined, "HTML extraction is lightweight and excludes scripts, styles, and authenticated content"],
      page.text.length < 600 && [LITTLE_TEXT, "The page exposed limited readable text"],
    ),
    fetchedAt: now(),
  };
}



/**
 * Reader-service escalation (r.jina.ai, no key on the free tier): fetches a
 * reader-rendered markdown view of a page. Used only after the web module and
 * the render tier both come back thin. Returns undefined on walls ("Just a
 * moment", CAPTCHA warnings, upstream 4xx warnings) so the honest fallback
 * ladder keeps its behavior.
 */
async function fetchReaderService(
  sourceURL: string,
  fetcher: FetchLike,
  timeoutMs: number,
  maxTextChars: number,
  apiKey: string,
): Promise<ModuleExtraction | undefined> {
  const response = await boundedFetch(
    `https://r.jina.ai/${sourceURL}`,
    fetcher,
    { headers: { accept: "text/plain", authorization: `Bearer ${apiKey}` } },
    Math.max(timeoutMs * 2, 60_000), // reader services re-render upstream and legitimately take 30–60s on hard pages
  );
  if (!response?.ok) return undefined;
  let raw: string;
  try {
    raw = await response.text();
  } catch {
    return undefined;
  }
  const title = raw.match(/^Title:\s*(.+)$/m)?.[1]?.trim();
  if (!title || WALL_TITLE.test(title)) return undefined;
  if (/Warning:.*(error 4\d\d|requiring CAPTCHA|blocked by network security)/i.test(raw)) return undefined;
  const body = raw
    .replace(/^Title:.*$/m, "")
    .replace(/^URL Source:.*$/m, "")
    .replace(/^Published Time:.*$/m, "")
    .replace(/^Warning:.*$/m, "")
    .replace(/^Markdown Content:\s*/m, "")
    .trim();
  if (body.length < 200) return undefined;
  const text = body.slice(0, maxTextChars);
  return {
    text,
    title,
    canonicalURL: sourceURL,
    excerpt: text.slice(0, 500),
    references: [{ url: sourceURL, domain: hostname(sourceURL), label: "source" }],
    metadata: { extraction: "reader-service" },
    accessLevel: text.length >= 600 ? "full" : "partial",
    depthCap: text.length >= 4_000 ? "deep" : text.length >= 600 ? "medium" : "light",
    ...gaps([undefined, "Extracted via a reader service; interactive content (comments, embeds) may be flattened"]),
  };
}

/** Said when a page is built by scripts and nothing on this computer could open it in a browser. */
export const NEEDS_A_BROWSER = "This page is built by scripts in the browser, and it could not be opened that way here, so little of it was read.";

/**
 * The page's own files beside its reading (#89): the page as it was served (or opened in a browser) and its article
 * as Markdown, with where it came from and what could not be read, and the page's kept pictures beside them, which
 * both point to by name. And, for a page built by scripts that no browser
 * opened, a plain line saying so.
 */
async function withPageFiles(result: WebModuleExtraction, sourceURL: string, assetStore: AssetStore | undefined, couldRender: boolean): Promise<ModuleExtraction> {
  const { page, ...reading } = result;
  if (!page) return reading;
  const limitations = [...(reading.limitations ?? [])];
  const extractionNotes = [...(reading.extractionNotes ?? [])];
  if (page.scriptBuilt && reading.accessLevel !== "full" && !limitations.includes(NEEDS_A_BROWSER)) {
    limitations.push(NEEDS_A_BROWSER);
    extractionNotes.push(couldRender ? "The page looks built by scripts and the browser render gave no more text" : "The page looks built by scripts and no browser renderer is available");
  }
  const stem = reading.title ?? hostname(sourceURL) ?? "page";
  // The page's pictures are already kept; each becomes a file beside the page, which the page and its Markdown point to.
  const pictures: SourceFile[] = page.pictures.map((picture, i) => {
    const type = (picture.asset.contentType ?? "image/png").split(";")[0]!.trim().toLowerCase();
    return { name: `${fileStem(stem)} picture ${i + 1}.${extensionForType(type) ?? "png"}`, url: picture.asset.url, contentType: type, byteLength: picture.byteLength, role: "picture" };
  });
  const pointed = pointAtKeptPictures(page.html, page.markdown, sourceURL, new Map(page.pictures.map((picture, i) => [picture.from, pictures[i]!.name])));
  const files = await keepSourceFiles(assetStore, [
    { content: pointed.html, file: { stem, contentType: "text/html", role: "page", sourceURL } },
    ...(pointed.markdown.trim()
      ? [{ content: markdownDocument({ title: reading.title, url: sourceURL, notes: limitations, body: pointed.markdown }), file: { stem, contentType: "text/markdown", role: "text" as const, sourceURL } }]
      : []),
  ]);
  if (files.length) files.push(...pictures);
  return { ...reading, limitations, extractionNotes, ...(files.length ? { files } : {}) };
}
