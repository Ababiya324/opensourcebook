/**
 * Source extraction: one SourceExtractor, one ladder per source kind
 * (extract/ladders/*), shared modules per content type (extract/*).
 * Every ladder ends in an honest envelope; nothing throws into the pipeline.
 */
import type { AssetStore } from "../assets";
import type { ExtractionRequest, FetchLike, SourceEnvelope, SourceKind } from "../types";
import {
  capSourceText,
  defaultFetch,
  resolveExtractionOptions,
  textEnvelope,
  type ExtractionOptions,
  type LadderContext,
  type ResolvedExtractionOptions,
} from "./context";
import { arxivPdfURL, inferKind, isYouTubeNonVideoURL } from "./kinds";
import { normalizeURL } from "./html";
import { withAccessExplained } from "./limits";
import { fileReader, linkReader, type ReadInput } from "./readers";
import { extractSharedFile } from "./ladders/shared-file";
import { sharedFileLink } from "./shared-links";
import { extractPDF } from "./ladders/pdf";
import { extractSocial } from "./ladders/social";
import { extractUpload } from "./ladders/upload";
import { extractWeb } from "./ladders/web";
import { extractYouTube, extractYouTubeNonVideo } from "./ladders/youtube";
import { pageStatus } from "./page-status";

export type { ExtractionOptions } from "./context";
export type { ModuleExtraction } from "./module";
export { ReadingGaps } from "./limits";
export { withPlainLimitations } from "./stored-limitations";
export { addressOf, readerKind, READERS } from "./readers";
export { fetchYouTubeOEmbed, type YouTubeOEmbedResponse } from "./ladders/youtube";
export { PAGE_NOT_FOUND, PAGE_SERVER_ERROR, pageWarningFor, type PageWarning } from "./page-status";

export class SourceExtractor {
  private readonly options: ResolvedExtractionOptions;
  private assetStore?: AssetStore;

  constructor(options: ExtractionOptions = {}) {
    this.options = resolveExtractionOptions(options);
  }

  /** Binds the asset store used to persist harvested media; extraction works unchanged without one. */
  withAssetStore(store: AssetStore): this {
    this.assetStore = store;
    return this;
  }

  async extract(request: ExtractionRequest): Promise<SourceEnvelope> {
    const envelope = withAccessExplained(await this.read(request));
    // Pasted text is kept whole, as it always was; what a ladder read is cut here, once, and says so.
    if (!request.uploadBytes && !normalizeURL(request.sourceURL)) return envelope;
    return capSourceText(envelope, this.options.maxTextChars, this.options.readTextChars);
  }

  /** The status a link's server answers with, through the same checked fetch as a reading; undefined when it could not be asked. */
  async pageStatus(url: string, fetchImpl?: FetchLike): Promise<number | undefined> {
    const address = normalizeURL(url);
    return address ? pageStatus(address, fetchImpl ?? defaultFetch, this.options.timeoutMs) : undefined;
  }

  private async read(request: ExtractionRequest): Promise<SourceEnvelope> {
    // Ladders read past the cut, so the cut can tell how long the source is.
    const ctx: LadderContext = { options: { ...this.options, maxTextChars: this.options.readTextChars } };
    const now = request.now ?? (() => new Date().toISOString());
    const sourceURL = normalizeURL(request.sourceURL);
    const kind = inferKind(request.sourceKind, sourceURL);
    const sourceText = request.sourceText.trim();
    // Flows to the extraction modules for media harvesting; a no-op without one.
    const assetStore = request.assetStore ?? this.assetStore;

    if (request.uploadBytes) {
      return this.readFile(ctx, request, sourceText, kind, assetStore, now, 0, request.uploadBytes);
    }

    if (!sourceURL) {
      return textEnvelope(sourceText, kind === "pdf" ? "pdf" : kind, now());
    }
    return this.readLink(ctx, request, sourceText, sourceURL, kind, assetStore, now, 0);
  }

  /**
   * One address, through the readers and then the ladders. `depth` counts links read for another source (a paper a
   * BibTeX file names); past the first, the readers are not asked again, so nothing reads in a circle.
   */
  private async readLink(
    ctx: LadderContext,
    request: ExtractionRequest,
    sourceText: string,
    sourceURL: string,
    kind: SourceKind,
    assetStore: AssetStore | undefined,
    now: () => string,
    depth: number,
  ): Promise<SourceEnvelope> {
    const readers = depth < MAX_READER_DEPTH ? this.readInput(ctx, request, sourceText, kind, assetStore, now, depth) : undefined;
    const reader = readers ? linkReader(sourceURL) : undefined;
    if (readers && reader?.readLink) {
      const read = await reader.readLink({ ...readers, url: sourceURL }).catch(() => undefined);
      if (read) return read;
    }

    // arXiv abstract pages carry an abstract, but the paper itself is one hop
    // away — follow /abs/<id> and /html/<id> straight to the PDF ladder.
    const pdfRewrite = arxivPdfURL(sourceURL);
    if (pdfRewrite) {
      return extractPDF(ctx, sourceText, pdfRewrite, request.fetchImpl, assetStore, now);
    }

    // A link that shares one file (Drive, Docs, Slides, Sheets, Dropbox) is read as that file, never as its viewer page.
    const shared = sharedFileLink(sourceURL);
    if (shared) {
      return extractSharedFile(ctx, sourceText, sourceURL, shared, kind, request.fetchImpl, assetStore, now, (fileKind, file) =>
        this.readFile(ctx, request, sourceText, fileKind, assetStore, now, depth, file),
      );
    }

    if (kind === "youtube") {
      // Channels/handles/playlists are not videos: answer honestly from public
      // metadata instead of burning the video tiers' long budgets on them.
      if (isYouTubeNonVideoURL(sourceURL)) {
        return extractYouTubeNonVideo(ctx, sourceText, sourceURL, request.fetchImpl, now);
      }
      return extractYouTube(ctx, sourceText, sourceURL, request.fetchImpl, assetStore, now);
    }
    if (kind === "social") {
      return extractSocial(ctx, sourceText, sourceURL, request.fetchImpl, assetStore, now);
    }
    if (kind === "pdf") {
      return extractPDF(ctx, sourceText, sourceURL, request.fetchImpl, assetStore, now);
    }
    return extractWeb(ctx, sourceText, sourceURL, kind, request.fetchImpl, assetStore, now, readers);
  }

  /** A file, uploaded or downloaded from a shared link: a reader that knows it (a notebook, a code file, a BibTeX file) reads it; anything else is read by its type. */
  private async readFile(
    ctx: LadderContext,
    request: ExtractionRequest,
    sourceText: string,
    kind: SourceKind,
    assetStore: AssetStore | undefined,
    now: () => string,
    depth: number,
    file: { bytes: ArrayBuffer; contentType: string; filename?: string },
  ): Promise<SourceEnvelope> {
    const reader = fileReader(file.contentType.split(";")[0].trim().toLowerCase(), file.filename);
    if (reader?.readFile) {
      const read = await reader.readFile({ ...this.readInput(ctx, request, sourceText, kind, assetStore, now, depth), file }).catch(() => undefined);
      if (read) return read;
    }
    return extractUpload(ctx, sourceText, kind, file, assetStore, now);
  }

  /** What a reader is handed: the request's own fetch (every address checked), and the way to read further links. */
  private readInput(
    ctx: LadderContext,
    request: ExtractionRequest,
    sourceText: string,
    kind: SourceKind,
    assetStore: AssetStore | undefined,
    now: () => string,
    depth: number,
  ): ReadInput {
    const fetcher = request.fetchImpl ?? defaultFetch;
    return {
      ctx,
      sourceText,
      kind,
      fetch: fetcher,
      ...(assetStore ? { assetStore } : {}),
      now,
      readLink: (url, asKind) => {
        const next = normalizeURL(url);
        if (!next) return Promise.reject(new Error(`Not a web address: ${url}`));
        return this.readLink(ctx, request, "", next, inferKind(asKind ?? "web", next), assetStore, now, depth + 1);
      },
      readPDF: (url) => extractPDF(ctx, "", url, fetcher, assetStore, now),
    };
  }
}

/** Readers are asked for a source and for the links it names, not for links those name in turn. */
const MAX_READER_DEPTH = 2;

export function createSourceExtractor(options: ExtractionOptions = {}): SourceExtractor {
  return new SourceExtractor(options);
}

export async function extractSource(request: ExtractionRequest, options: ExtractionOptions = {}): Promise<SourceEnvelope> {
  return new SourceExtractor(options).extract(request);
}
