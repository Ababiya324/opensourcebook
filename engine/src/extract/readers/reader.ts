/**
 * A source reader: one way of reading one kind of thing a person adds, such as a paper by its DOI, a GitHub repo, a
 * notebook or a podcast feed. Each reader lives in one file in this folder and is listed once in `index.ts`; the
 * ladders ask the list, never a member by name.
 *
 * A reader says what it takes in up to four ways, all optional:
 *
 *   address  a typed name for a thing (a DOI, an arXiv id, a Zotero item link) as the web address it is read from,
 *            so the source is added as that address
 *   link     a web address it reads itself, before the address is opened
 *   served   a web address it reads by what the address serves (its content type), after a first look at it
 *   file     an uploaded file, or a file in a linked folder, by its type and name
 *
 * and reads it into an envelope, or answers undefined so the usual ladder reads it as before. Every address a
 * reader opens goes through the fetch it is handed, which checks each one (`../../guard.ts`); a reader never opens
 * an address of this computer, apart from one Open Sourcebook names itself (Zotero's own, in `zotero.ts`).
 */
import type { AssetStore } from "../../assets";
import type { ByteDepth, FetchLike, SourceEnvelope, SourceKind, StructuredProvider } from "../../types";
import { mergeModuleResult, type LadderContext } from "../context";
import { decodeEntities } from "../html";
import type { ModuleExtraction } from "../module";

export interface ReadInput {
  ctx: LadderContext;
  /** Text the person added with the source. */
  sourceText: string;
  /** The kind the source was added as. */
  kind: SourceKind;
  /** Opens addresses a source names, each one checked. */
  fetch: FetchLike;
  provider?: StructuredProvider;
  assetStore?: AssetStore;
  now: () => string;
  /**
   * Reads another address the way any link is read (a paper a BibTeX entry or a Zotero item names), through the
   * readers and the ladders. A link read this way reads further links without the readers, so nothing loops.
   */
  readLink(url: string, kind?: SourceKind): Promise<SourceEnvelope>;
  /** Reads an address as a PDF, with no reader in between. */
  readPDF(url: string): Promise<SourceEnvelope>;
}

export interface LinkInput extends ReadInput {
  url: string;
}

export interface FileInput extends ReadInput {
  file: { bytes: ArrayBuffer; contentType: string; filename?: string };
}

export interface Reader {
  id: string;
  /** The kind a source this reader reads is added as, when the address alone says it. */
  kindOf?(url: URL): SourceKind | undefined;
  /** A typed name for a thing, as the web address it is read from; undefined when it is not one this reader takes. */
  address?(raw: string): string | undefined;
  /** True when this reader reads the address itself, before it is opened. */
  link?(url: URL): boolean;
  /** True when this reader reads an address by what it serves. */
  served?(contentType: string, url: URL): boolean;
  /** True when this reader reads a file of this type and name. */
  file?(contentType: string, filename: string | undefined): boolean;
  /** The kind a file this reader reads is added as. */
  fileKind?: SourceKind;
  readLink?(input: LinkInput): Promise<SourceEnvelope | undefined>;
  readFile?(input: FileInput): Promise<SourceEnvelope | undefined>;
}

/** A module result as an envelope, the text added with it first, for a reader that read a link or a file. */
export function readerEnvelope(input: ReadInput & { url?: string }, result: ModuleExtraction, kind: SourceKind): SourceEnvelope {
  const supplied = input.sourceText.length > 0;
  return mergeModuleResult(input.ctx, {
    result,
    kind,
    sourceText: input.sourceText,
    ...(input.url ? { sourceURL: input.url } : {}),
    textIncludesSource: false,
    minAccessLevel: supplied ? "partial" : "none",
    minDepthCap: supplied ? "light" : "saveOnly",
    now: input.now,
  });
}

/** How deep a reading of this much text can go. */
export function depthFor(length: number): ByteDepth {
  if (length >= 30_000) return "veryDeep";
  if (length >= 4_000) return "deep";
  if (length >= 600) return "medium";
  if (length > 0) return "light";
  return "saveOnly";
}

/** A file name's ending, lower case, without its dot. */
export function extensionOf(name: string | undefined): string | undefined {
  const base = name?.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : undefined;
}

/** The last part of an address's path, decoded, or undefined. */
export function fileNameOf(url: URL): string | undefined {
  const last = url.pathname.split("/").filter(Boolean).pop();
  if (!last) return undefined;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** A JSON answer, or undefined for anything that is not one. */
export async function readJSON(response: Response | undefined): Promise<unknown> {
  if (!response?.ok) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/** A response's text, at most `maxBytes` of it, or undefined when it is longer or fails. */
export async function readTextCapped(response: Response | undefined, maxBytes: number): Promise<string | undefined> {
  if (!response?.ok) return undefined;
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return undefined;
  }
  try {
    const text = await response.text();
    return text.length > maxBytes ? undefined : text;
  } catch {
    return undefined;
  }
}

/** HTML (show notes, a note, a post) as plain text that keeps its paragraphs and list items apart. */
export function htmlParagraphs(html: string): string {
  return decodeEntities(
    html
      .replace(/<!\[CDATA\[|\]\]>/g, "")
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<\/(p|div|h[1-6]|blockquote|pre|tr|ul|ol)>|<br\s*\/?>/gi, "\n")
      .replace(/<\/?(b|i|em|strong|a|span|code|u|small|sup|sub|mark|abbr|cite|q)\b[^>]*>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
      .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16))),
  )
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
