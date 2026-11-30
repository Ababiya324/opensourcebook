/**
 * A Zotero item (#94), read from Zotero's own local API on this computer (`http://localhost:23119/api/`), which
 * answers once the person ticks "Allow other applications on this computer to communicate with Zotero" in Zotero's
 * settings (Advanced). A link Zotero copies (`zotero://select/library/items/ABCD2345`) is added as the item's
 * address in that API. The item gives its title, authors, year and abstract, its notes, and its PDF attachment when
 * Zotero hands the file over; without the file, its DOI or link is read as any paper is.
 *
 * This is the one address of this computer a reader opens. Only Zotero's own port is opened, at an address rebuilt
 * here from the item's key (eight letters and digits), never one taken as written: nothing else of this computer can
 * be reached through it.
 */
import type { SourceEnvelope } from "../../types";
import { boundedFetch } from "../../net";
import { guardOf } from "../../guard";
import { extractPdfModule } from "../pdf";
import { ReadingGaps } from "../limits";
import { depthFor, htmlParagraphs, type ReadInput, type LinkInput, type Reader } from "./reader";
import { authorLine, doiAddress, doiOf } from "./paper";

export const ZOTERO_ORIGIN = "http://localhost:23119";
const ZOTERO_HOSTS = new Set(["localhost", "127.0.0.1"]);
const ITEM_KEY = /^[A-Z0-9]{8}$/;
const MAX_NOTES = 20;
const MAX_PDF_BYTES = 50 * 1024 * 1024;
const TURN_ON = "Open Zotero and, in its settings under Advanced, allow other applications on this computer to communicate with Zotero, then read this source again.";

interface ZoteroItem {
  /** `users/0` for the person's own library, `groups/<id>` for a group's. */
  library: string;
  key: string;
}

/** The item a Zotero link names: `zotero://select/library/items/KEY`, `zotero://select/groups/<id>/items/KEY`, `zotero://select/items/1_KEY`. */
export function zoteroItemOf(raw: string): ZoteroItem | undefined {
  const value = raw.trim();
  const own = /^zotero:\/\/select\/(?:library\/)?items\/(?:\d+_)?([A-Z0-9]{8})\/?$/i.exec(value);
  if (own) return { library: "users/0", key: own[1].toUpperCase() };
  const group = /^zotero:\/\/select\/groups\/(\d+)\/items\/([A-Z0-9]{8})\/?$/i.exec(value);
  if (group) return { library: `groups/${group[1]}`, key: group[2].toUpperCase() };
  return undefined;
}

/** The item an address of Zotero's local API names, read part by part; undefined for any other address. */
function apiItemOf(url: URL): ZoteroItem | undefined {
  if (url.protocol !== "http:" || !ZOTERO_HOSTS.has(url.hostname) || url.port !== "23119" || url.search || url.username || url.password) return undefined;
  const match = /^\/api\/(users\/0|groups\/\d{1,12})\/items\/([A-Z0-9]{8})\/?$/.exec(url.pathname);
  return match && ITEM_KEY.test(match[2]) ? { library: match[1], key: match[2] } : undefined;
}

function itemAddress(item: ZoteroItem): string {
  return `${ZOTERO_ORIGIN}/api/${item.library}/items/${item.key}`;
}

export const zoteroReader: Reader = {
  id: "zotero",
  kindOf: (url) => (apiItemOf(url) ? "paper" : undefined),
  address(raw) {
    const item = zoteroItemOf(raw);
    return item ? itemAddress(item) : undefined;
  },
  link: (url) => apiItemOf(url) !== undefined,
  readLink: (input) => readItem(input),
};

async function readItem(input: LinkInput): Promise<SourceEnvelope | undefined> {
  const item = apiItemOf(new URL(input.url));
  if (!item) return undefined;
  // Zotero's own program on this computer, at the address rebuilt above: the plain fetch, never the guarded one.
  const local = guardOf(input.fetch).unguarded;
  const base = itemAddress(item);
  const timeoutMs = input.ctx.options.timeoutMs;
  const answer = await boundedFetch(base, local, { headers: { accept: "application/json", "zotero-api-version": "3" } }, timeoutMs);
  if (!answer) return unreachable(input, `Zotero did not answer on this computer. ${TURN_ON}`, "Zotero local API did not answer");
  if (answer.status === 403) return unreachable(input, `Zotero is not letting other programs read it yet. ${TURN_ON}`, "Zotero local API answered 403");
  if (answer.status === 404) return unreachable(input, "This item is not in Zotero any more.", "Zotero local API answered 404 for the item");
  const data = dataOf(await answer.json().catch(() => undefined));
  if (!data) return unreachable(input, "Zotero did not say what this item is.", `Zotero local API answered ${answer.status} without an item`);

  const found = new ReadingGaps();
  const title = str(data.title);
  const authors = (Array.isArray(data.creators) ? data.creators : [])
    .map((creator) => (isObject(creator) ? str(creator.name) ?? [str(creator.firstName), str(creator.lastName)].filter(Boolean).join(" ") : ""))
    .filter(Boolean);
  const year = /\b(\d{4})\b/.exec(str(data.date) ?? "")?.[1];
  const abstract = str(data.abstractNote);
  const doi = str(data.DOI) ? doiOf(str(data.DOI)!) : undefined;
  const link = str(data.url);

  const children = await readChildren(local, base, timeoutMs);
  const notes = children
    .filter((child) => child.itemType === "note" && typeof child.note === "string")
    .slice(0, MAX_NOTES)
    .map((child) => htmlParagraphs(String(child.note)))
    .filter(Boolean);

  // The item's own PDF first, then the paper its DOI or link names.
  let paper: SourceEnvelope | undefined;
  let paperText: string | undefined;
  let assets = [] as NonNullable<SourceEnvelope["assets"]>;
  let pdfMetadata: Record<string, string> = {};
  for (const attachment of children.filter((child) => child.itemType === "attachment" && child.contentType === "application/pdf")) {
    const key = typeof attachment.key === "string" && ITEM_KEY.test(attachment.key) ? attachment.key : undefined;
    if (!key) continue;
    const bytes = await readAttachment(local, `${ZOTERO_ORIGIN}/api/${item.library}/items/${key}/file`, timeoutMs);
    if (!bytes) continue;
    const pdf = await extractPdfModule({
      sourceText: "",
      pdfBytes: bytes,
      fetchImpl: input.fetch,
      ...(input.assetStore ? { assetStore: input.assetStore } : {}),
      timeoutMs,
      maxBytes: MAX_PDF_BYTES,
      maxTextChars: input.ctx.options.maxTextChars,
    });
    if (pdf?.text && (pdf.accessLevel === "full" || pdf.accessLevel === "partial")) {
      paperText = pdf.text;
      assets = pdf.assets ?? [];
      pdfMetadata = pdf.metadata ?? {};
      found.merge(pdf);
      break;
    }
  }
  if (!paperText && (doi || link)) {
    paper = await input.readLink(doi ? doiAddress(doi) : link!).catch(() => undefined);
    if (paper && paper.kind === "pdf" && paper.accessLevel !== "metadata" && paper.accessLevel !== "none") {
      paperText = paper.text;
      assets = paper.assets ?? [];
    }
  }
  if (!paperText) {
    found.add(
      children.some((child) => child.itemType === "attachment")
        ? "Zotero did not hand over this item's file, and no free copy could be read, so its details, abstract and notes were kept."
        : "This item has no PDF in Zotero and no free copy could be read, so its details, abstract and notes were kept.",
      "Zotero item: no readable PDF attachment or open-access copy",
    );
  }

  const byline = [authors.length ? authorLine(authors) : undefined, year, str(data.publicationTitle)].filter(Boolean).join(" · ");
  const parts = paperText
    ? [paperText, notes.length ? `## Notes in Zotero\n\n${notes.join("\n\n")}` : undefined]
    : [title ? `# ${title}` : undefined, byline || undefined, abstract ? `## Abstract\n\n${abstract}` : undefined, notes.length ? `## Notes in Zotero\n\n${notes.join("\n\n")}` : undefined];
  const text = [input.sourceText, ...parts].filter(Boolean).join("\n\n");
  const accessLevel = paperText ? "full" : input.sourceText || notes.length || abstract ? "partial" : "metadata";
  return {
    originalText: input.sourceText,
    originalURL: input.url,
    canonicalURL: doi ? doiAddress(doi) : link && /^https?:\/\//i.test(link) ? link : input.url,
    kind: paperText ? "pdf" : "paper",
    ...(title ? { title } : {}),
    ...(authors.length ? { author: authorLine(authors) } : {}),
    ...(abstract ? { excerpt: abstract.slice(0, 500) } : {}),
    text,
    references: paper?.references ?? (link && /^https?:\/\//i.test(link) ? [{ url: link, label: "source" }] : []),
    ...(assets.length ? { assets } : {}),
    metadata: {
      ...pdfMetadata,
      extraction: "zotero",
      zoteroKey: item.key,
      ...(doi ? { doi } : {}),
      ...(year ? { year } : {}),
      ...(authors.length ? { authors: authors.join("; ") } : {}),
      ...(notes.length ? { notes: String(notes.length) } : {}),
    },
    accessLevel,
    depthCap: paperText ? depthFor(text.length) : depthFor(Math.min(text.length, 3_999)),
    ...found.fields(),
    fetchedAt: input.now(),
  };
}

interface ZoteroChild {
  key?: unknown;
  itemType?: unknown;
  note?: unknown;
  contentType?: unknown;
}

async function readChildren(local: ReadInput["fetch"], base: string, timeoutMs: number): Promise<ZoteroChild[]> {
  const response = await boundedFetch(`${base}/children`, local, { headers: { accept: "application/json", "zotero-api-version": "3" } }, timeoutMs);
  if (!response?.ok) return [];
  const body = await response.json().catch(() => undefined);
  return Array.isArray(body) ? body.map(dataOf).filter((child): child is Record<string, unknown> => child !== undefined) : [];
}

/** An attachment's bytes when Zotero hands them over itself; a redirect to a file on disk is not followed. */
async function readAttachment(local: ReadInput["fetch"], address: string, timeoutMs: number): Promise<ArrayBuffer | undefined> {
  const response = await boundedFetch(address, local, { redirect: "manual" }, timeoutMs * 4);
  if (!response?.ok) {
    await response?.body?.cancel().catch(() => undefined);
    return undefined;
  }
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_PDF_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    return undefined;
  }
  const bytes = await response.arrayBuffer().catch(() => undefined);
  return bytes && bytes.byteLength > 0 && bytes.byteLength <= MAX_PDF_BYTES ? bytes : undefined;
}

function unreachable(input: LinkInput, plain: string, note: string): SourceEnvelope {
  const supplied = input.sourceText.length > 0;
  return {
    originalText: input.sourceText,
    originalURL: input.url,
    canonicalURL: input.url,
    kind: "paper",
    text: input.sourceText,
    references: [],
    metadata: { extraction: "zotero-unreachable" },
    accessLevel: supplied ? "partial" : "none",
    depthCap: supplied ? "light" : "saveOnly",
    limitations: [plain],
    extractionNotes: [note],
    fetchedAt: input.now(),
  };
}

function dataOf(value: unknown): Record<string, unknown> | undefined {
  if (!isObject(value)) return undefined;
  return isObject(value.data) ? { ...value.data, key: value.data.key ?? value.key } : undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim() : undefined;
}
