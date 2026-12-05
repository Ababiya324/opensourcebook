import { boundedFetch, hostname } from "../net";
import type { AssetStore } from "../assets";
import type { AccessLevel, AssetRef, ByteDepth, FetchLike, SourceReference } from "../types";

export type { ModuleExtraction } from "./module";
import { ReadingGaps } from "./limits";
import type { ModuleExtraction } from "./module";
import type { LocalTools } from "../local-tools";

export interface ExtractImageInput {
  /** Raw image bytes when the caller already has them; wins over `url`. */
  bytes?: ArrayBuffer;
  url?: string;
  /** Declared content type for `bytes`; the URL path uses the response header instead. */
  contentType?: string;
  sourceText: string;
  fetchImpl: FetchLike;
  assetStore?: AssetStore;
  timeoutMs: number;
  maxBytes: number;
  maxTextChars: number;
  /** This computer's text reading (../local-tools.ts), for the words in a picture. */
  local?: Pick<LocalTools, "ocr">;
}

/** Said when only the words in a picture were read, by this computer, and not what else it shows. */
export const WORDS_ONLY = "Only the words in this picture were read, not what else it shows.";

/**
 * Image tier: resolves raw bytes (supplied or bounded GET), persists them as
 * an image asset when a store is bound, and reads the words in it on this
 * computer when it can. The stored asset is the payload; the caller-supplied
 * text stays with the ladder, so `text` here is only the words read. Resolves undefined when no usable image bytes exist,
 * so the extraction ladder keeps its existing fallback. Never throws.
 */
export async function extractImageModule(input: ExtractImageInput): Promise<ModuleExtraction | undefined> {
  const sourceURL = input.url ? normalizeURL(input.url) : undefined;
  const resolved = await resolveImageBytes(input, sourceURL);
  if (!resolved) return undefined;
  const { bytes, contentType } = resolved;

  const gaps = new ReadingGaps();

  // This computer reads the words in it (a photo of notes, a slide, a page).
  let words: string | undefined;
  let wordsSaid = false;
  if (input.local) {
    const read = await input.local.ocr(bytes, contentType).catch(() => undefined);
    const found = read?.ok ? read.value.pages.join("\n\n").replace(/[ \t]+\n/g, "\n").trim() : "";
    if (read?.ok && found) {
      words = found.slice(0, input.maxTextChars);
      gaps.add(WORDS_ONLY, `The picture's words were read on this computer by ${read.value.tool}`);
    } else if (read?.ok) {
      gaps.note(`No words were found in the picture by ${read.value.tool}`);
    } else if (read) {
      gaps.note(`The picture's words could not be read on this computer: ${read.message}`);
      if (read.missing) {
        wordsSaid = true;
        gaps.add(`What this picture shows was not read. ${read.message}`, "No local text reading");
      }
    }
  }

  const asset = await persistImage(input, bytes, contentType, sourceURL, gaps);
  // Nothing kept and nothing read gives the ladder's own fallback, unless what this computer lacks was said.
  if (!asset && !words && !wordsSaid) return undefined;
  // Only a picture that cannot be shown at all (not kept, no link to it) matters to the person.
  if (!asset) gaps.add("The picture itself could not be kept, only what it shows.", "No asset reference: the image was neither persisted nor linkable");

  // Its words are what was read, or what this computer lacks was said above with what to do.
  if (!words && !wordsSaid) gaps.add("No words were read from this picture, so what it shows was not read.", "The image was stored; no words were found in it on this computer");

  return {
    ...(words ? { text: words } : {}),
    ...(sourceURL ? { canonicalURL: sourceURL } : {}),
    ...(words ? { excerpt: words.slice(0, 500) } : {}),
    metadata: {
      extraction: words ? "image-local-ocr" : "image-bytes",
      contentType,
      byteLength: String(bytes.byteLength),
    },
    ...(asset ? { assets: [asset] } : {}),
    ...(sourceURL ? { references: [{ url: sourceURL, domain: hostname(sourceURL), label: "source" as const }] } : {}),
    accessLevel: words ? "partial" : "metadata",
    depthCap: words ? depthCapForWords(words.length) : asset ? "tiny" : "light",
    ...gaps.fields(),
  };
}

interface ResolvedImage {
  bytes: ArrayBuffer;
  contentType: string;
}

/** Supplied bytes win; otherwise a bounded GET. Non-image or oversize bodies are rejected, not sliced. */
async function resolveImageBytes(input: ExtractImageInput, sourceURL: string | undefined): Promise<ResolvedImage | undefined> {
  if (input.bytes) {
    if (input.bytes.byteLength === 0 || input.bytes.byteLength > input.maxBytes) return undefined;
    const contentType = resolveContentType(input.contentType, input.bytes);
    return contentType ? { bytes: input.bytes, contentType } : undefined;
  }
  if (!sourceURL) return undefined;
  const response = await boundedFetch(sourceURL, input.fetchImpl, { method: "GET", headers: { accept: "image/*" } }, input.timeoutMs);
  if (!response?.ok) return undefined;
  const declaredType = response.headers.get("content-type") ?? undefined;
  if (declaredType && !isImageContentType(declaredType)) return undefined;
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > input.maxBytes) return undefined;
  try {
    const bytes = await readBodyWithCap(response, input.maxBytes);
    if (!bytes) return undefined;
    const contentType = resolveContentType(declaredType, bytes);
    return contentType ? { bytes, contentType } : undefined;
  } catch {
    return undefined;
  }
}

/** The declared type wins when present; without one, common image magics are sniffed. */
function resolveContentType(declared: string | undefined, bytes: ArrayBuffer): string | undefined {
  if (declared) return isImageContentType(declared) ? declared.split(";")[0].trim().toLowerCase() : undefined;
  return sniffImageContentType(new Uint8Array(bytes));
}

function isImageContentType(value: string): boolean {
  return value.trim().toLowerCase().startsWith("image/");
}

function sniffImageContentType(data: Uint8Array): string | undefined {
  if (data.length >= 4 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return "image/png";
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 6 && String.fromCharCode(...data.subarray(0, 4)) === "GIF8") return "image/gif";
  if (data.length >= 12 && String.fromCharCode(...data.subarray(0, 4)) === "RIFF" && String.fromCharCode(...data.subarray(8, 12)) === "WEBP") return "image/webp";
  return undefined;
}

/** A truncated image cannot be rendered or described, so oversize bodies are rejected, not sliced. */
async function readBodyWithCap(response: Response, maxBytes: number): Promise<ArrayBuffer | undefined> {
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    return buffer.byteLength > 0 && buffer.byteLength <= maxBytes ? buffer : undefined;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  if (total === 0) return undefined;
  const data = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data.buffer;
}

/**
 * Persists the image as an asset. Without a store the bytes ride along as a
 * remote reference when a source URL exists, and the gap is said out loud.
 */
async function persistImage(
  input: ExtractImageInput,
  bytes: ArrayBuffer,
  contentType: string,
  sourceURL: string | undefined,
  gaps: ReadingGaps,
): Promise<AssetRef | undefined> {
  if (input.assetStore) {
    try {
      const ref = await input.assetStore.putAsset(bytes, {
        kind: "image",
        ...(sourceURL ? { sourceURL } : {}),
        contentType,
      });
      if (ref) return ref;
    } catch {
      // Falls through to the remote reference / limitation below.
    }
    gaps.note("The image could not be persisted to the asset store");
  } else {
    gaps.note("The image was not persisted because no asset store is configured");
  }
  if (!sourceURL) return undefined;
  try {
    return { id: await remoteAssetID(sourceURL), kind: "image", url: sourceURL, sourceURL, contentType };
  } catch {
    return undefined;
  }
}

/** Remote-only images get a stable content-style id derived from the URL. */
async function remoteAssetID(url: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A photo of a page of notes holds as much as a page: its depth follows how many words were read from it. */
function depthCapForWords(length: number): ByteDepth {
  if (length >= 4_000) return "deep";
  if (length >= 600) return "medium";
  return "light";
}

function normalizeURL(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

