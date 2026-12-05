import { SOURCE_FILE_FORMATS } from "./sources/formats";
import { EXPORT_UPLOAD_TYPES } from "./sources/formats/registry";
import type { R2BucketLike } from "./types";
import { CODE_LANGUAGES } from "./extract/readers/code";

const UPLOAD_KEY_PREFIX = "uploads/";
const DEFAULT_CONTENT_TYPE = "application/octet-stream";
import { MAX_UPLOAD_BYTES as UPLOAD_BYTE_LIMIT } from "./limits";

/** One upload or file read on this computer; sized for native Node, not a Worker body limit. */
export const MAX_UPLOAD_BYTES = UPLOAD_BYTE_LIMIT;
const MAX_UPLOAD_FILENAME = 256;

/**
 * A kind of file Open Sourcebook takes as an upload: its content type (`image/*` for
 * every type under `image/`), the file name endings it comes with, and the
 * plain word for its group, which is how the adder says what it takes
 * (`GET /v1/uploads/types`). This list is the one `POST /v1/uploads`
 * checks, so what is offered and what is taken never differ.
 */
export interface UploadType {
  contentType: string;
  extensions: string[];
  group: string;
  /**
   * False when a file of this kind in a linked folder is not taken as a source (#71): sound and video are long to
   * read, and a finished video is copied into the linked folder itself.
   */
  inFolder?: false;
}

export const UPLOAD_TYPES: readonly UploadType[] = [
  ...SOURCE_FILE_FORMATS.map(({ contentType, extensions, group, inFolder }) => ({ contentType, extensions, group, ...(inFolder === false ? { inFolder } : {}) })),
  ...EXPORT_UPLOAD_TYPES,
  { contentType: "application/pdf", extensions: ["pdf"], group: "PDF" },
  { contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", extensions: ["pptx"], group: "slides" },
  { contentType: "application/vnd.ms-powerpoint", extensions: ["ppt"], group: "slides" },
  { contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", extensions: ["docx"], group: "docs" },
  { contentType: "application/msword", extensions: ["doc"], group: "docs" },
  { contentType: "text/*", extensions: ["txt", "md", "markdown", "csv", "tsv"], group: "docs" },
  { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extensions: ["xlsx"], group: "spreadsheets" },
  { contentType: "application/vnd.ms-excel", extensions: ["xls"], group: "spreadsheets" },
  { contentType: "application/epub+zip", extensions: ["epub"], group: "books" },
  { contentType: "application/x-bibtex", extensions: ["bib"], group: "papers" },
  { contentType: "application/x-ipynb+json", extensions: ["ipynb"], group: "code" },
  // A folder of code would be hundreds of sources, so code files are added one by one, not from a linked folder.
  { contentType: "text/*", extensions: Object.keys(CODE_LANGUAGES), group: "code", inFolder: false },
  { contentType: "image/*", extensions: ["png", "jpg", "jpeg", "gif", "webp", "heic", "heif"], group: "images" },
  { contentType: "audio/*", extensions: ["mp3", "m4a", "wav", "aac", "ogg", "flac"], group: "audio", inFolder: false },
  { contentType: "video/*", extensions: ["mp4", "mov", "m4v", "webm"], group: "video", inFolder: false },
];

/** Whether a content type (no parameters, lower case) is one of the list's. */
function listed(value: string): boolean {
  return UPLOAD_TYPES.some((type) => (type.contentType.endsWith("/*") ? value.startsWith(type.contentType.slice(0, -1)) && value.length > type.contentType.length - 1 : value === type.contentType));
}

/**
 * The content type a file name's ending says, when a browser or a server
 * sends none or only `application/octet-stream`: the one listed type with
 * that ending, or undefined. A wildcard type gives no exact one.
 */
export function contentTypeForName(filename: string | undefined): string | undefined {
  const ending = filename?.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (!ending) return undefined;
  const type = UPLOAD_TYPES.find((entry) => entry.extensions.includes(ending));
  if (!type) return undefined;
  if (!type.contentType.endsWith("/*")) return type.contentType;
  return NAMED_TYPES[ending];
}

/** The file name endings a linked folder's files are taken by: the list's, without the kinds marked `inFolder: false`. */
export function folderExtensions(): string[] {
  return UPLOAD_TYPES.filter((type) => type.inFolder !== false).flatMap((type) => type.extensions);
}

/**
 * The content type a file in a linked folder is read as, by its name's ending, when it is a kind taken from a folder;
 * undefined for any other file, which a check of the folder leaves alone.
 */
export function folderContentType(filename: string): string | undefined {
  const ending = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const type = ending ? UPLOAD_TYPES.find((entry) => entry.extensions.includes(ending)) : undefined;
  if (!type || type.inFolder === false) return undefined;
  return contentTypeForName(filename) ?? (type.contentType.endsWith("/*") ? undefined : type.contentType);
}

/**
 * The file name ending a content type is kept with: the list's own ending for it, else one of the few kinds a source
 * read from a link keeps beside it (a page, its Markdown, a subtitle file). Undefined for any other type.
 */
export function extensionForType(contentType: string): string | undefined {
  const type = contentType.split(";")[0]!.trim().toLowerCase();
  const listedType = UPLOAD_TYPES.find((entry) => entry.contentType === type);
  if (listedType) return listedType.extensions[0];
  return Object.entries(NAMED_TYPES).find(([, named]) => named === type)?.[0] ?? KEPT_TYPES[type];
}

/** Kinds of file a source read from a link keeps that are not themselves taken as uploads. */
const KEPT_TYPES: Record<string, string> = {
  "text/html": "html",
  "application/xhtml+xml": "xhtml",
  "text/vtt": "vtt",
  "application/json": "json",
};

/**
 * Exact types for the endings listed under a wildcard type. Code files are text, whatever their language; they come
 * last, so the ending `extensionForType` finds for plain text is `txt`.
 */
const NAMED_TYPES: Record<string, string> = {
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  aac: "audio/aac",
  ogg: "audio/ogg",
  flac: "audio/flac",
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  webm: "video/webm",
  ...Object.fromEntries(Object.keys(CODE_LANGUAGES).map((ending) => [ending, "text/plain"])),
};

export interface UploadRecord {
  id: string;
  contentType: string;
  filename?: string;
  byteLength: number;
  uploadedAt: string;
}

export interface StoredUpload {
  bytes: ArrayBuffer;
  contentType: string;
  filename?: string;
}

/**
 * Client-uploaded file store backed by the assets R2 bucket, keyed under
 * the uploads/ prefix so it never collides with content-addressed asset keys.
 * Unlike assets, upload ids are random (crypto.randomUUID) — uploading the
 * same file twice stores two copies. With no bucket bound every call resolves
 * undefined so the route can answer 503 uploads_disabled.
 */
export class UploadStore {
  constructor(private readonly bucket?: R2BucketLike) {}

  async putUpload(
    bytes: ArrayBuffer | ArrayBufferView,
    contentType: string,
    filename?: string,
  ): Promise<UploadRecord | undefined> {
    if (!this.bucket) return undefined;
    const buffer = toArrayBuffer(bytes);
    const id = crypto.randomUUID();
    const customMetadata: Record<string, string> = { byteLength: String(buffer.byteLength) };
    if (filename) customMetadata.filename = filename;
    await this.bucket.put(uploadKeyForId(id), buffer, {
      httpMetadata: { contentType },
      customMetadata,
    });
    return {
      id,
      contentType,
      ...(filename ? { filename } : {}),
      byteLength: buffer.byteLength,
      uploadedAt: new Date().toISOString(),
    };
  }

  /** Deletes an uploaded file; false when there is no bucket or it cannot delete. */
  async deleteUpload(id: string): Promise<boolean> {
    if (!this.bucket?.delete) return false;
    await this.bucket.delete(uploadKeyForId(id));
    return true;
  }

  async getUpload(id: string): Promise<StoredUpload | undefined> {
    if (!this.bucket) return undefined;
    const object = await this.bucket.get(uploadKeyForId(id));
    if (!object) return undefined;
    const filename = object.customMetadata?.filename;
    return {
      bytes: await object.arrayBuffer(),
      contentType: object.httpMetadata?.contentType ?? DEFAULT_CONTENT_TYPE,
      ...(filename ? { filename } : {}),
    };
  }
}

export function uploadKeyForId(id: string): string {
  return `${UPLOAD_KEY_PREFIX}${id}`;
}

/**
 * Normalizes a content-type header (drops parameters, lowercases) and returns
 * it only when it matches the upload allow-list; otherwise undefined.
 */
export function normalizeUploadContentType(header: string | null | undefined): string | undefined {
  const value = header?.split(";")[0]?.trim().toLowerCase();
  if (!value) return undefined;
  return listed(value) ? value : undefined;
}

/** Trims an x-upload-filename header into a safe metadata string, or undefined when absent/empty. */
export function sanitizeUploadFilename(header: string | null | undefined): string | undefined {
  const value = header?.replace(/[\r\n]+/g, " ").trim().slice(0, MAX_UPLOAD_FILENAME);
  return value ? value : undefined;
}

function toArrayBuffer(bytes: ArrayBuffer | ArrayBufferView): ArrayBuffer {
  if (bytes instanceof ArrayBuffer) return bytes;
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
