/**
 * The source readers (`reader.ts`), in the order they are asked: the first that takes a thing reads it. A new
 * reader is one file in this folder and one line here; the ladders and the source service read this list.
 */
import type { SourceKind } from "../../types";
import { bibtexReader } from "./bibtex";
import { codeReader } from "./code";
import { feedReader } from "./feed";
import type { Reader } from "./reader";
import { githubReader } from "./github";
import { notebookReader } from "./notebook";
import { arxivReader, doiReader } from "./paper";
import { podcastReader } from "./podcast";
import { zoteroReader } from "./zotero";

export type { FileInput, ReadInput, LinkInput, Reader } from "./reader";

export const READERS: readonly Reader[] = [
  zoteroReader,
  doiReader,
  arxivReader,
  githubReader,
  podcastReader,
  bibtexReader,
  notebookReader,
  codeReader,
  feedReader,
];

function parsed(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

/** A typed name for a thing (a DOI, an arXiv id, a Zotero item link) as the address it is read from. */
export function addressOf(raw: string): string | undefined {
  for (const reader of READERS) {
    const address = reader.address?.(raw);
    if (address) return address;
  }
  return undefined;
}

/** The reader that reads this address itself, before it is opened. */
export function linkReader(url: string): Reader | undefined {
  const at = parsed(url);
  return at ? READERS.find((reader) => reader.readLink && reader.link?.(at)) : undefined;
}

/** The readers that read an address by what it serves, in order. */
export function servedReaders(contentType: string, url: string): Reader[] {
  const at = parsed(url);
  return at ? READERS.filter((reader) => reader.readLink && reader.served?.(contentType, at)) : [];
}

/** The reader that reads a file of this type and name. */
export function fileReader(contentType: string, filename: string | undefined): Reader | undefined {
  return READERS.find((reader) => reader.readFile && reader.file?.(contentType, filename));
}

/** The kind a file a reader reads is added as. */
export function readerFileKind(contentType: string, filename: string | undefined): SourceKind | undefined {
  return fileReader(contentType, filename)?.fileKind;
}

/** The kind a source at this address is, when a reader can tell from the address alone. */
export function readerKind(url: string | undefined): SourceKind | undefined {
  const at = url ? parsed(url) : undefined;
  if (!at) return undefined;
  for (const reader of READERS) {
    const kind = reader.kindOf?.(at);
    if (kind) return kind;
  }
  return undefined;
}
