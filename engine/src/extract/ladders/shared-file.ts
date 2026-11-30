import type { AssetStore } from "../../assets";
import { boundedFetch, hostname } from "../../net";
import type { FetchLike, SourceEnvelope, SourceFile, SourceKind, StructuredProvider } from "../../types";
import { contentTypeForName, MAX_UPLOAD_BYTES, normalizeUploadContentType } from "../../uploads";
import { defaultFetch, sourceReference, type LadderContext } from "../context";
import { keepSourceFiles, markdownDocument, titleOfFileName } from "../files";
import { gaps } from "../limits";
import { extractUpload } from "./upload";

/**
 * A link that shares one file (a Google Drive file or a Docs, Slides or Sheets export, a Dropbox file): downloaded
 * through the same address checks as every link, read by the same code as an uploaded file of its type, and kept
 * as real files beside its reading (#89): the file itself and the text read from it as Markdown. The extractor
 * passes `readFile`, so a file a source reader knows (a notebook, a BibTeX file, a code file) is read by it here too. Open Sourcebook
 * never signs in to the service: a link that is not shared with anyone who has it, or a folder, says in one plain
 * line what to do. Which links are shared files is each service's own small reader (`drive.ts`, `dropbox.ts`,
 * listed in `../shared-links.ts`).
 */

/** Said when the link answers with a sign-in page or a refusal. */
export const NOT_SHARED =
  "This file can't be read because it isn't shared with anyone who has the link. Share it that way, or download it and add the file.";
/** Said for a folder link. */
export const FOLDER_LINK = "A folder link can't be read. Add the files one by one, or download the folder and choose it.";
/** Said when the file is over the upload cap. */
const TOO_BIG = `This file is bigger than ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB, the most Open Sourcebook reads from one file. Split it, or add the part you need.`;
/** Said when the download could not be fetched at all. */
const UNREACHABLE = "The file could not be downloaded from its link. Try again later.";

/** Where a shared link's file is, as its service's reader says. */
export type SharedFileLink =
  | {
      /** The service's name in metadata (`drive`, `dropbox`), never shown to the person. */
      service: string;
      /** What the link shares, in the service's own words (`document`, `sheet`, `file`). */
      kind: string;
      downloadURL: string;
      /** The type the download is, whatever its answer declares (a document's PDF export). */
      contentType?: string;
      /** The file's name when the link says it and the download may not. */
      filename?: string;
    }
  | { service: string; kind: "folder" }
  | { service: string; kind: "unshared" };

export async function extractSharedFile(
  ctx: LadderContext,
  sourceText: string,
  sourceURL: string,
  link: SharedFileLink,
  kind: SourceKind,
  provider: StructuredProvider | undefined,
  fetchImpl: FetchLike | undefined,
  assetStore: AssetStore | undefined,
  now: () => string,
  readFile: (kind: SourceKind, file: { bytes: ArrayBuffer; contentType: string; filename?: string }) => Promise<SourceEnvelope> = (fileKind, file) =>
    extractUpload(ctx, sourceText, fileKind, file, provider, assetStore, now),
): Promise<SourceEnvelope> {
  const said = { [link.service]: link.kind };
  if (link.kind === "folder") return unread(sourceText, sourceURL, kind, now, said, FOLDER_LINK, `A ${link.service} folder link has no single file to download`);
  if (link.kind === "unshared" || !("downloadURL" in link)) return unread(sourceText, sourceURL, kind, now, said, NOT_SHARED, `A ${link.service} link to a person's own files, not a shared link`);
  const response = await boundedFetch(link.downloadURL, fetchImpl ?? defaultFetch, { method: "GET" }, ctx.options.timeoutMs);
  if (!response) return unread(sourceText, sourceURL, kind, now, said, UNREACHABLE, `The ${link.service} download could not be fetched (network, timeout or a refused address)`);
  const declared = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!response.ok || declared.startsWith("text/html")) {
    await response.body?.cancel().catch(() => undefined);
    return unread(sourceText, sourceURL, kind, now, said, NOT_SHARED, `The ${link.service} download answered ${response.status} ${declared || "with no type"}: a sign-in page or a refusal, so the file is not shared with anyone who has the link`);
  }
  const bytes = await readCapped(response, MAX_UPLOAD_BYTES);
  if (bytes === "too big") return unread(sourceText, sourceURL, kind, now, said, TOO_BIG, `The ${link.service} download is over ${MAX_UPLOAD_BYTES} bytes`);
  if (!bytes) return unread(sourceText, sourceURL, kind, now, said, UNREACHABLE, `The ${link.service} download broke off while it was read`);
  const filename = filenameOf(response.headers.get("content-disposition")) ?? link.filename;
  // A declared type Open Sourcebook reads wins; a download's generic one ("application/octet-stream", "application/binary") gives way to the file name's.
  const contentType = link.contentType ?? normalizeUploadContentType(declared) ?? contentTypeForName(filename) ?? declared;
  const read = await readFile(contentType === "application/pdf" ? "pdf" : kind, { bytes, contentType, ...(filename ? { filename } : {}) });
  const files = await keepFiles(assetStore, bytes, contentType, filename, read, sourceURL);
  return {
    ...read,
    originalURL: sourceURL,
    canonicalURL: sourceURL,
    sourceDomain: hostname(sourceURL),
    references: [sourceReference(sourceURL), ...read.references],
    ...(files.length ? { files } : {}),
    metadata: { ...read.metadata, ...said },
  };
}

/** The downloaded file itself, named by its title, and the text read from it as Markdown. */
async function keepFiles(store: AssetStore | undefined, bytes: ArrayBuffer, contentType: string, filename: string | undefined, read: SourceEnvelope, sourceURL: string): Promise<SourceFile[]> {
  if (!store) return [];
  const stem = read.title ?? titleOfFileName(filename) ?? hostname(sourceURL) ?? "file";
  const ending = filename?.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1];
  const text = read.text.trim();
  return keepSourceFiles(store, [
    { content: bytes, file: { stem, contentType, role: "original", ...(ending ? { ending } : {}), sourceURL } },
    ...(text ? [{ content: markdownDocument({ title: read.title ?? stem, url: sourceURL, notes: read.limitations, body: text.replace(/\n\f\n/g, "\n\n") }), file: { stem, contentType: "text/markdown", role: "text" as const, sourceURL } }] : []),
  ]);
}

function unread(sourceText: string, sourceURL: string, kind: SourceKind, now: () => string, said: Record<string, string>, plain: string, note: string): SourceEnvelope {
  const suppliedText = sourceText.length > 0;
  return {
    originalText: sourceText,
    originalURL: sourceURL,
    canonicalURL: sourceURL,
    kind,
    sourceDomain: hostname(sourceURL),
    text: sourceText,
    references: [sourceReference(sourceURL)],
    metadata: { extraction: "shared-link-unread", ...said },
    accessLevel: suppliedText ? "partial" : "none",
    depthCap: suppliedText ? "light" : "saveOnly",
    ...gaps([plain, note]),
    fetchedAt: now(),
  };
}

/** The body, or "too big" past the cap, or undefined when it broke off. */
async function readCapped(response: Response, maxBytes: number): Promise<ArrayBuffer | "too big" | undefined> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return "too big";
  }
  if (!response.body) return undefined;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return "too big";
      }
      chunks.push(value);
    }
  } catch {
    return undefined;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out.buffer;
}

/** The file name a download says it has (`filename*=UTF-8''...` or `filename="..."`). */
export function filenameOf(disposition: string | null): string | undefined {
  if (!disposition) return undefined;
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim()).slice(0, 256);
    } catch {
      // fall through to the plain form
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition)?.[1];
  return plain?.trim().slice(0, 256) || undefined;
}
