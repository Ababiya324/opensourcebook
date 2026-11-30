/**
 * A source read from a link keeps real files, not only its text (#89): the page as it was served and the text read
 * from it as Markdown, or the document a shared link downloads with the text read from it. They are kept in the asset
 * store (content-addressed, so the same file is kept once) and listed on the reading as `files`; a video's job
 * folder puts them in its `sources/` folder, and the sources panel can show and link them. Nothing is kept without a
 * store, and a file that cannot be kept is only a note: the reading never depends on it.
 */
import type { AssetStore } from "../assets";
import type { SourceFile, SourceFileRole } from "../types";
import { extensionForType } from "../uploads";

/** The most a kept page or text file may be; the page itself is already bounded by the fetch. */
const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** How long a file name made from a title may be, before its ending. */
const MAX_NAME = 80;

export interface KeepFile {
  /** The file's name without its ending, usually the source's title (`fileStem`). */
  stem: string;
  contentType: string;
  role: SourceFileRole;
  /** The ending, when the content type alone does not say it. */
  ending?: string;
  sourceURL?: string;
}

/** Keeps one file of a source; undefined without a store, when it is empty or too big, or when keeping it failed. */
export async function keepSourceFile(store: AssetStore | undefined, content: ArrayBuffer | Uint8Array | string, file: KeepFile): Promise<SourceFile | undefined> {
  if (!store) return undefined;
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content instanceof Uint8Array ? content : new Uint8Array(content);
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) return undefined;
  const type = file.contentType.split(";")[0]!.trim().toLowerCase() || "application/octet-stream";
  const textual = type.startsWith("text/") || type === "application/xhtml+xml";
  const contentType = textual ? `${type}; charset=utf-8` : type;
  const ending = file.ending ?? extensionForType(type) ?? "bin";
  const name = `${fileStem(file.stem)}.${ending}`;
  try {
    const ref = await store.putAsset(bytes, { kind: "file", caption: name, contentType, ...(file.sourceURL ? { sourceURL: file.sourceURL } : {}) });
    if (!ref) return undefined;
    return { name, url: ref.url, contentType, byteLength: bytes.byteLength, role: file.role };
  } catch {
    return undefined;
  }
}

/** Keeps several files, in order, leaving out any that could not be kept. */
export async function keepSourceFiles(store: AssetStore | undefined, files: Array<{ content: ArrayBuffer | Uint8Array | string; file: KeepFile }>): Promise<SourceFile[]> {
  const kept: SourceFile[] = [];
  for (const { content, file } of files) {
    const one = await keepSourceFile(store, content, file);
    if (one && !kept.some((k) => k.name === one.name)) kept.push(one);
  }
  return kept;
}

/**
 * A file name from a title: the characters no system takes in a name turned into spaces, no dot first, at most
 * 80 characters, cut at a word; "source" when nothing is left.
 */
export function fileStem(title: string | undefined): string {
  let plain = (title ?? "")
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|#%{}^~[\]`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
  if (plain.length > MAX_NAME) plain = plain.slice(0, MAX_NAME).replace(/\s+\S*$/, "") || plain.slice(0, MAX_NAME);
  plain = plain.replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[. ]+$/, "").trim();
  return plain || "source";
}

/** A file's title without its ending, for naming what is kept from it. */
export function titleOfFileName(filename: string | undefined): string | undefined {
  const plain = filename?.replace(/\.[A-Za-z0-9]{1,5}$/, "").trim();
  return plain || undefined;
}

/**
 * The Markdown file kept beside a source's own file: its title, where it came from, what could not be read (a
 * paywall, a part left out), then the text read from it.
 */
export function markdownDocument(parts: { title?: string; url?: string; notes?: string[]; body: string }): string {
  const lines: string[] = [];
  if (parts.title) lines.push(`# ${parts.title.replace(/\s+/g, " ").trim()}`, "");
  if (parts.url) lines.push(`From <${parts.url}>`, "");
  for (const note of parts.notes ?? []) lines.push(`> ${note}`, "");
  lines.push(parts.body.trim(), "");
  return lines.join("\n");
}
