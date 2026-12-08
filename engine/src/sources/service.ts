import { expandSourceFile, emailAttachments, sourceFileFormat, type SourceFile } from "./formats";
import { expandExport, ExportError } from "./formats/registry";
import { contentTypeForName, normalizeUploadContentType } from "../uploads";
/**
 * Adding a source and extracting it: "one source, extracted once, cached by
 * hash" (engine/README.md).
 *
 * A source is one user's item (a row in `sources`, in a project or the
 * Inbox). What it points at is identified by a content hash; the extraction
 * and its chunks hang off that hash in `source_extractions` and are shared
 * by every source with the same content. Adding the same content again is a
 * new item at most, never a second extraction.
 *
 * The hash is namespaced by what was hashed, so pasted text that happens to
 * equal a URL is not mistaken for that URL:
 *   url:<sha256 of the normalized URL>
 *   upload:<sha256 of the uploaded bytes>
 *   text:<sha256 of the trimmed text>
 */
import { normalizeURL } from "../extract/html";
import { inferKind, isTextFile } from "../extract/kinds";
import { addressOf, readerFileKind, readerKind } from "../extract/readers";
import { MAX_SOURCE_CHARS, textEnvelope } from "../extract/context";
import { pageWarningFor, type PageWarning } from "../extract/page-status";
import { isHTTPURL, sha256Hex } from "../net";
import type { StudioRepositories } from "../studio/repositories";
import type { Source, SourceExtraction, SourceOrigin } from "../studio/repositories/sources";
import type { SourceChunk } from "../studio/types";
import type { AssetStore } from "../assets";
import { folderContentType, type StoredUpload, type UploadStore } from "../uploads";
import { splitPath, type LocalFiles } from "../local-files";
import { SOURCE_KINDS, type ExtractionRequest, type SourceEnvelope, type SourceKind } from "../types/source";
import { chunkEnvelope, type Chunker } from "./chunk";
import { NOTHING_READ } from "./failure";

/** Pasted text longer than this is refused: the same bound as any source (engine/docs/long-sources.md). */
export const MAX_SOURCE_TEXT = MAX_SOURCE_CHARS;
/** An extraction stuck in `extracting` this long is presumed abandoned and may be taken over. */
const STALE_EXTRACTION_MS = 10 * 60_000;

export interface AddSourceInput {
  ownerId: string;
  /** Must be a project this owner has; checked by `projectFor`. Absent = Inbox. */
  projectId?: string;
  url?: string;
  text?: string;
  uploadId?: string;
  kind?: SourceKind;
  title?: string;
  origin?: SourceOrigin;
}

/** A request that cannot become a source. `code` is the wire error. */
export class SourceInputError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "SourceInputError";
  }
}

/** Another caller is extracting this content right now. Retrying later reuses its result. */
export class ExtractionBusyError extends Error {
  constructor(readonly contentHash: string) {
    super(`Source ${contentHash} is being extracted by another request; try again shortly.`);
    this.name = "ExtractionBusyError";
  }
}

export interface AddedSource {
  source: Source;
  extraction: SourceExtraction;
  /** True when this owner already had the same content in the same place; nothing new was written. */
  existing: boolean;
}

export interface ExtractedSource {
  source: Source;
  envelope: SourceEnvelope;
  chunks: SourceChunk[];
  /** True when this call ran the extractor; false when it reused a cached result. */
  extracted: boolean;
}

/** What the service needs of `SourceExtractor`. */
export interface Extractor {
  extract(request: ExtractionRequest): Promise<SourceEnvelope>;
  /** The status a link's server answers with; undefined when it could not be asked. Without it, no link is checked. */
  pageStatus?(url: string): Promise<number | undefined>;
}

export interface SourceServiceOptions {
  repos: StudioRepositories;
  extractor: Extractor;
  uploads: UploadStore;
  assets?: AssetStore;
  /** This computer's files, for a source that is a file in a linked folder (#71); absent, such a source is not read again. */
  localFiles?: LocalFiles;
  chunker?: Chunker;
  now?: () => number;
}

interface Resolved {
  contentHash: string;
  kind: SourceKind;
  url?: string;
  uploadId?: string;
  /** The name the uploaded file came with. */
  fileName?: string;
  text?: string;
  origin: SourceOrigin;
}

export class SourceService {
  private readonly repos: StudioRepositories;
  private readonly chunker: Chunker;
  private readonly now: () => number;

  constructor(private readonly options: SourceServiceOptions) {
    this.repos = options.repos;
    this.chunker = options.chunker ?? chunkEnvelope;
    this.now = options.now ?? Date.now;
  }

  /** The project, when it exists and belongs to the owner. */
  async projectFor(ownerId: string, projectId: string): Promise<string | undefined> {
    const project = await this.repos.projects.get(projectId);
    return project && project.ownerId === ownerId ? project.id : undefined;
  }

  /**
   * Whether a link is worth asking about before it is added: its server answered not found (404, 410) or with a
   * server error (5xx). Only that status decides; a working page, or one that could not be asked, gives none.
   */
  async pageWarning(input: AddSourceInput): Promise<PageWarning | undefined> {
    if (!input.url?.trim() || input.uploadId?.trim() || !this.options.extractor.pageStatus) return undefined;
    const { url } = await this.resolve(input);
    return url ? pageWarningFor(await this.options.extractor.pageStatus(url)) : undefined;
  }

  /** Expand a supported export into ordinary uploaded sources, each with its own file and exact reading. */
  async importUpload(input: AddSourceInput): Promise<AddedSource[] | undefined> {
    if (!input.uploadId) return undefined;
    const upload = await this.options.uploads.getUpload(input.uploadId);
    if (!upload) return undefined;
    let files;
    try { files = expandExport(upload.filename ?? "", new Uint8Array(upload.bytes)); }
    catch (error) { if (error instanceof ExportError) throw new SourceInputError("invalid_export", error.message); throw error; }
    if (!files) return undefined;
    // A ZIP that holds a document a note or chat format does not read is an ordinary archive: each file its own source.
    if (/\.zip$/i.test(upload.filename ?? "") && files.some((file) => !file.source && readOnItsOwn(file.name))) return undefined;
    const importId = await sha256Hex(upload.bytes);
    if (this.options.localFiles?.saveImport) await this.options.localFiles.saveImport(input.projectId ?? "inbox", importId, files);
    const result: AddedSource[] = [];
    for (const file of files) {
      // Media is retained beside the notes; it is not presented as a source that has been read.
      const stored = await this.options.uploads.putUpload(file.bytes, file.contentType, file.name);
      if (!stored) throw new SourceInputError("uploads_disabled", "Files cannot be stored right now.", 503);
      if (!file.source) continue;
      const added = await this.add({ ownerId: input.ownerId, projectId: input.projectId, uploadId: stored.id });
      if (added.existing) await this.options.uploads.deleteUpload(stored.id);
      else await this.ensureExtracted(added.source);
      result.push({ ...added, source: (await this.repos.sources.get(added.source.id))!, extraction: (await this.repos.sources.getExtraction(added.source.contentHash))! });
    }
    return result;
  }

  /**
   * Records a source without extracting it (text is extracted on the spot;
   * it needs no network). A repeat of the same content in the same place
   * returns the existing item.
   */
  async add(input: AddSourceInput): Promise<AddedSource> {
    if (input.kind !== undefined && !isSourceKind(input.kind)) {
      throw new SourceInputError("invalid_source_kind", `sourceKind must be one of ${SOURCE_KINDS.join(", ")}`);
    }
    return this.addFileSource({ ...input, uploadId: input.uploadId?.trim() }, { remaining: 512, bytes: 64 * 1024 * 1024 }, 0);
  }

  private async addFileSource(input: AddSourceInput, budget: { remaining: number; bytes: number }, depth: number): Promise<AddedSource> {
    if (depth > 8) throw new SourceInputError("archive_limit", "This source has too many nested attachments.");
    if (input.uploadId) {
      const upload = await this.options.uploads.getUpload(input.uploadId);
      if (upload) {
        let expanded;
        try { expanded = await expandSourceFile(upload); }
        catch (error) { throw new SourceInputError("invalid_archive", error instanceof Error ? error.message : "This archive could not be read."); }
        if (expanded) {
          const files = expanded.flatMap((file) => {
            const contentType = contentTypeForName(file.name);
            if (!contentType || !normalizeUploadContentType(contentType)) return [];
            const candidate = { bytes: file.bytes, contentType, filename: file.name };
            // Nested containers are left alone; this keeps every expansion bounded.
            return sourceFileFormat(candidate)?.expand ? [] : [candidate];
          });
          if (!files.length) throw new SourceInputError("empty_archive", "This archive has no supported source files.");
          let first: AddedSource | undefined;
          for (const file of files) {
            const added = await this.addExpandedFile(input, file, budget, depth + 1);
            first ??= added;
          }
          return first!;
        }
      }
    }
    const resolved = await this.resolve(input);
    const { extraction, created } = await this.repos.sources.ensureExtraction(resolved.contentHash, resolved.kind);

    const same = (await this.repos.sources.findByHash(input.ownerId, resolved.contentHash)).find(
      (source) => (source.projectId ?? null) === (input.projectId ?? null),
    );
    // A source removed from this place comes back, with the cites that still point at it.
    if (same) return { source: same.removedAt ? ((await this.repos.sources.restore(same.id)) ?? same) : same, extraction, existing: true };

    const source = await this.repos.sources.create({
      ownerId: input.ownerId,
      ...(input.projectId ? { projectId: input.projectId } : {}),
      contentHash: resolved.contentHash,
      kind: resolved.kind,
      ...(input.title?.trim() ? { title: input.title.trim() } : {}),
      ...(resolved.url ? { url: resolved.url } : {}),
      ...(resolved.uploadId ? { uploadId: resolved.uploadId } : {}),
      ...(resolved.fileName ? { fileName: resolved.fileName } : {}),
      origin: input.origin ?? resolved.origin,
    });
    if (resolved.text !== undefined && (created || extraction.status !== "ready")) {
      const envelope = textEnvelope(resolved.text, resolved.kind, new Date(this.now()).toISOString());
      await this.store(resolved.contentHash, envelope);
      // Text pasted without a title is named by its read title: its own first line or sentence.
      return {
        source: (await this.repos.sources.get(source.id)) ?? source,
        extraction: (await this.repos.sources.getExtraction(resolved.contentHash))!,
        existing: false,
      };
    }
    if (input.uploadId) {
      const upload = await this.options.uploads.getUpload(input.uploadId);
      if (upload) {
        let attachments: ReturnType<typeof emailAttachments> = [];
        try { attachments = emailAttachments(upload); } catch { /* The reader reports malformed email at extraction. */ }
        for (const attachment of attachments) {
          const contentType = contentTypeForName(attachment.name);
          if (contentType && normalizeUploadContentType(contentType) && !sourceFileFormat({ contentType, filename: attachment.name })?.expand) {
            await this.addExpandedFile(input, { bytes: attachment.bytes, contentType, filename: attachment.name }, budget, depth + 1);
          }
        }
      }
    }
    return { source, extraction, existing: false };
  }

  private async addExpandedFile(input: AddSourceInput, file: SourceFile, budget: { remaining: number; bytes: number }, depth: number): Promise<AddedSource> {
    if (--budget.remaining < 0 || (budget.bytes -= file.bytes.byteLength) < 0) {
      throw new SourceInputError("archive_limit", "This source contains too many files or too much unpacked content.");
    }
    const stored = await this.options.uploads.putUpload(file.bytes, file.contentType, file.filename);
    if (!stored) throw new SourceInputError("uploads_disabled", "File storage is unavailable.", 503);
    const added = await this.addFileSource({ ownerId: input.ownerId, projectId: input.projectId, uploadId: stored.id, origin: input.origin }, budget, depth);
    if (added.source.uploadId !== stored.id) await this.options.uploads.deleteUpload(stored.id);
    // One unreadable member must not prevent the remaining files from being added.
    try { await this.ensureExtracted(added.source); } catch (error) {
      if (error instanceof SourceInputError) throw error;
    }
    return added;
  }

  /**
   * The source's extraction and chunks, extracting first if no one has yet.
   * Throws `ExtractionBusyError` while another caller holds the extraction.
   * `contextText` is a caption shared with a link; it reaches the extractor
   * only on the first extraction of that content.
   */
  async ensureExtracted(source: Source, options: ExtractOptions = {}): Promise<ExtractedSource> {
    const cached = await this.repos.sources.getExtraction(source.contentHash);
    if (cached?.status === "ready" && cached.envelope) {
      return { source, envelope: cached.envelope, chunks: await this.repos.sources.listChunks(source.contentHash), extracted: false };
    }
    const staleBefore = new Date(this.now() - STALE_EXTRACTION_MS).toISOString();
    const claimed = await this.repos.sources.claimExtraction(source.contentHash, staleBefore);
    if (!claimed) {
      const again = await this.repos.sources.getExtraction(source.contentHash);
      if (again?.status === "ready" && again.envelope) {
        return { source, envelope: again.envelope, chunks: await this.repos.sources.listChunks(source.contentHash), extracted: false };
      }
      throw new ExtractionBusyError(source.contentHash);
    }

    try {
      const envelope = await this.extract(source, options);
      if (envelope.accessLevel === "none" && !envelope.text.trim()) {
        // Nothing was read (the page could not be fetched, the file held no
        // text): a source with nothing in it is a failed one, not a ready one.
        throw new Error(nothingReadMessage(envelope));
      }
      const chunks = await this.store(source.contentHash, envelope);
      // The read title names the source from here on, for everyone who added this content (sources/title.ts).
      return { source: (await this.repos.sources.get(source.id)) ?? source, envelope, chunks, extracted: true };
    } catch (error) {
      await this.repos.sources.updateExtraction(source.contentHash, {
        status: "failed",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  private async extract(source: Source, options: ExtractOptions): Promise<SourceEnvelope> {
    const kind = isSourceKind(source.kind) ? source.kind : "unknown";
    const sourceText = options.contextText?.trim() ?? "";
    const common = {
      sourceText,
      sourceKind: kind,
      ...(this.options.assets ? { assetStore: this.options.assets } : {}),
      now: () => new Date(this.now()).toISOString(),
    };
    if (options.file) return this.options.extractor.extract({ ...common, uploadBytes: options.file });
    if (source.filePath && !source.uploadId) {
      // A file in a linked folder is read where it is, never copied into the store.
      if (!this.options.localFiles) throw new SourceInputError("files_unavailable", "This source is a file on the computer Open Sourcebook runs on, and can be read again only there.", 409);
      const { folder, name } = splitPath(source.filePath);
      const bytes = await this.options.localFiles.read(folder, name);
      return this.options.extractor.extract({ ...common, uploadBytes: { bytes, contentType: fileContentType(name), filename: name } });
    }
    if (source.uploadId) {
      const upload = await this.options.uploads.getUpload(source.uploadId);
      if (!upload) throw new SourceInputError("upload_not_found", `Upload ${source.uploadId} does not exist.`, 404);
      return this.options.extractor.extract({ ...common, uploadBytes: upload });
    }
    if (source.url) return this.options.extractor.extract({ ...common, sourceURL: source.url });
    throw new SourceInputError("source_unextractable", `Source ${source.id} has neither a URL nor an upload to extract.`);
  }

  private async store(contentHash: string, envelope: SourceEnvelope): Promise<SourceChunk[]> {
    const chunks = await this.repos.sources.replaceChunks(contentHash, this.chunker(envelope));
    await this.repos.sources.updateExtraction(contentHash, {
      status: "ready",
      accessLevel: envelope.accessLevel,
      envelope,
      errorMessage: null,
    });
    return chunks;
  }

  /** Picks what is hashed: an upload, else a URL, else pasted text (August's precedence). */
  private async resolve(input: AddSourceInput): Promise<Resolved> {
    if (input.kind !== undefined && !isSourceKind(input.kind)) {
      throw new SourceInputError("invalid_source_kind", `sourceKind must be one of ${SOURCE_KINDS.join(", ")}`);
    }
    const uploadId = input.uploadId?.trim();
    if (uploadId) {
      const upload = await this.options.uploads.getUpload(uploadId);
      if (!upload) throw new SourceInputError("upload_not_found", `Upload ${uploadId} does not exist.`, 404);
      const kind = fileKind(upload.contentType, upload.filename, input.kind);
      return {
        contentHash: `upload:${await sha256Hex(upload.bytes)}`,
        kind,
        uploadId,
        ...(upload.filename ? { fileName: upload.filename } : {}),
        origin: "upload",
      };
    }

    const rawURL = input.url?.trim();
    if (rawURL) {
      // A DOI, an arXiv id or a Zotero item link is added as the address it is read from.
      const address = addressOf(rawURL) ?? rawURL;
      const url = isHTTPURL(address) ? normalizeURL(address) : undefined;
      if (!url) throw new SourceInputError("invalid_source_url", "url must be an absolute HTTP(S) URL, a DOI, an arXiv id or a Zotero item link");
      return { contentHash: `url:${await sha256Hex(url)}`, kind: inferKind(input.kind ?? readerKind(url) ?? "web", url), url, origin: "link" };
    }

    const text = input.text?.trim();
    if (text) {
      if (text.length > MAX_SOURCE_TEXT) {
        throw new SourceInputError("source_too_large", `text must be at most ${MAX_SOURCE_TEXT} characters`);
      }
      return { contentHash: `text:${await sha256Hex(text)}`, kind: input.kind ?? "text", text, origin: "paste" };
    }
    throw new SourceInputError("source_required", "A url, text or uploadId is required");
  }
}

/** How a source is read and named. `file`: the bytes already in hand (a check of a linked folder just read them). */
export interface ExtractOptions {
  contextText?: string;
  file?: StoredUpload;
}

/**
 * Whether the archive reader would add a file in a ZIP as a source of its own: a document, not a picture, a sound, a
 * video, a JSON file or another archive, which an export keeps beside its notes.
 */
function readOnItsOwn(filename: string): boolean {
  const contentType = contentTypeForName(filename);
  if (!contentType || contentType === "application/json" || /^(image|audio|video)\//.test(contentType)) return false;
  return !sourceFileFormat({ contentType, filename })?.expand;
}

/** The kind of source a file is, from its type and name, unless one was asked for. */
export function fileKind(contentType: string, filename: string | undefined, asked?: SourceKind): SourceKind {
  if (contentType === "application/pdf") return "pdf";
  if (asked) return asked;
  const format = sourceFileFormat({ contentType, filename });
  return readerFileKind(contentType, filename) ?? (format?.read || isTextFile(contentType, filename) ? "text" : "unknown");
}

/** The type a linked folder's file is read as, by its name (the same list uploads are checked against). */
function fileContentType(name: string): string {
  return folderContentType(name) ?? "application/octet-stream";
}

function isSourceKind(value: unknown): value is SourceKind {
  return typeof value === "string" && (SOURCE_KINDS as readonly string[]).includes(value);
}

/** Why nothing was read, in plain words, from the extraction's own first limitation. */
function nothingReadMessage(envelope: SourceEnvelope): string {
  const why = envelope.limitations.find((line) => line.trim())?.replace(/;.*$/, "").trim();
  return why ? `${NOTHING_READ} ${why}.`.replace(/\.\.$/, ".") : NOTHING_READ;
}


