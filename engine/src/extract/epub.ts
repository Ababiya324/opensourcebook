/**
 * EPUB books without copy protection (#64), read with no program and no key: an EPUB is a ZIP archive whose
 * `META-INF/container.xml` names the package file, whose manifest lists the book's files and whose spine gives their
 * reading order. Each chapter's XHTML is read as paragraphs (./markdown), under its title from the book's own table
 * of contents (or its first heading). A book with copy protection (encrypted chapters, or a rights file) is not read,
 * and says so plainly; the font obfuscation some books use is not copy protection.
 */
import { parseHTML } from "linkedom";
import { ReadingGaps } from "./limits";
import { htmlToReadableText } from "./markdown";
import type { ModuleExtraction } from "./module";
import { openZip, readZipText, type ZipReader } from "./zip";

export const EPUB_CONTENT_TYPE = "application/epub+zip";
/** Said for a book with copy protection. */
export const COPY_PROTECTED = "This book is copy-protected, so it can't be read. Only books without copy protection can be added.";
/** Said when the file is not a whole EPUB book. */
export const NOT_A_BOOK = "This file could not be read as an EPUB book. It may be damaged; export it again and add that.";

const MAX_CHAPTERS = 1_000;
/** The algorithms that hide a book's fonts from copying, which leave its text readable. */
const FONT_OBFUSCATION = new Set(["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"]);
const CHAPTER_TYPES = new Set(["application/xhtml+xml", "text/html", "application/x-dtbook+xml"]);

export interface ExtractEpubInput {
  bytes: ArrayBuffer;
  sourceText: string;
  maxTextChars: number;
}

/** The book's chapters as text, or a plain line on why it could not be read. Never throws. */
export async function extractEpubModule(input: ExtractEpubInput): Promise<ModuleExtraction> {
  const gaps = new ReadingGaps();
  const supplied = input.sourceText.trim();
  const unread = (plain: string, note: string): ModuleExtraction => ({
    ...(supplied ? { text: supplied } : {}),
    metadata: { extraction: "epub-unread", contentType: EPUB_CONTENT_TYPE },
    accessLevel: "none",
    depthCap: "saveOnly",
    ...gaps.add(plain, note).fields(),
  });
  try {
    const zip = openZip(new Uint8Array(input.bytes));
    if (!zip) return unread(NOT_A_BOOK, "The file is not a ZIP archive");
    if (await copyProtected(zip)) return unread(COPY_PROTECTED, "The EPUB has encrypted content (META-INF/encryption.xml beyond font obfuscation, or META-INF/rights.xml)");
    const container = await readZipText(zip, "META-INF/container.xml");
    const opfPath = container ? attr(/<rootfile\b[^>]*>/i.exec(container)?.[0] ?? "", "full-path") : undefined;
    const opf = opfPath ? await readZipText(zip, opfPath) : undefined;
    if (!opfPath || !opf) return unread(NOT_A_BOOK, "META-INF/container.xml or the package file it names is missing");
    const base = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";

    const manifest = new Map<string, { href: string; type: string; properties: string }>();
    for (const tag of opf.match(/<(?:\w+:)?item\b[^>]*>/gi) ?? []) {
      const id = attr(tag, "id");
      const href = attr(tag, "href");
      if (id && href) manifest.set(id, { href: resolve(base, href), type: (attr(tag, "media-type") ?? "").toLowerCase(), properties: attr(tag, "properties") ?? "" });
    }
    const spineTag = /<(?:\w+:)?spine\b[^>]*>/i.exec(opf)?.[0] ?? "";
    const spine = (opf.match(/<(?:\w+:)?itemref\b[^>]*>/gi) ?? [])
      .filter((tag) => attr(tag, "linear") !== "no")
      .map((tag) => manifest.get(attr(tag, "idref") ?? ""))
      .filter((item): item is { href: string; type: string; properties: string } => Boolean(item && CHAPTER_TYPES.has(item.type)));
    if (spine.length === 0) return unread(NOT_A_BOOK, "The package file's spine lists no chapters");

    const titles = await tableOfContents(zip, manifest, attr(spineTag, "toc"));
    const title = metaText(opf, "title");
    const author = metaText(opf, "creator");
    const language = metaText(opf, "language");

    const chapters: Array<{ title?: string; text: string }> = [];
    for (const item of spine.slice(0, MAX_CHAPTERS)) {
      const xhtml = await readZipText(zip, item.href);
      if (!xhtml) continue;
      const body = bodyOf(xhtml);
      const text = htmlToReadableText(body);
      if (!text) continue;
      const heading = titles.get(item.href) ?? firstHeading(body);
      chapters.push({ ...(heading ? { title: heading } : {}), text: heading && !text.startsWith(heading) ? `${heading}\n\n${text}` : text });
    }
    if (spine.length > MAX_CHAPTERS) gaps.add(`Only the first ${MAX_CHAPTERS} chapters of this book were read.`, `EPUB spine cut at ${MAX_CHAPTERS} of ${spine.length} items`);
    const bookText = chapters.map((chapter) => chapter.text).join("\n\n");
    if (!bookText) return unread("No text could be read from this book. It may hold only pictures.", "Every spine chapter was empty once read");
    gaps.note(`EPUB read from ${chapters.length} spine chapter(s) in reading order`);
    const text = [supplied, bookText].filter(Boolean).join("\n\n").slice(0, input.maxTextChars);
    const contents = chapters.flatMap((chapter) => (chapter.title ? [chapter.title] : [])).slice(0, 200);
    return {
      text,
      ...(title ? { title } : {}),
      ...(author ? { author } : {}),
      excerpt: bookText.slice(0, 500),
      metadata: {
        extraction: "epub",
        contentType: EPUB_CONTENT_TYPE,
        chapterCount: String(chapters.length),
        ...(contents.length ? { chapters: JSON.stringify(contents) } : {}),
        ...(language ? { language } : {}),
      },
      accessLevel: "full",
      depthCap: bookText.length >= 30_000 ? "veryDeep" : bookText.length >= 4_000 ? "deep" : bookText.length >= 600 ? "medium" : "light",
      ...gaps.fields(),
    };
  } catch (error) {
    return unread(NOT_A_BOOK, `The EPUB could not be parsed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Copy protection: a rights file, or content encrypted with anything but the font obfuscation algorithms. */
async function copyProtected(zip: ZipReader): Promise<boolean> {
  if (zip.entries.some((entry) => entry.name === "META-INF/rights.xml")) return true;
  const encryption = await readZipText(zip, "META-INF/encryption.xml");
  if (!encryption) return false;
  for (const block of encryption.match(/<(?:\w+:)?EncryptedData\b[\s\S]*?<\/(?:\w+:)?EncryptedData>/gi) ?? []) {
    const method = attr(/<(?:\w+:)?EncryptionMethod\b[^>]*>/i.exec(block)?.[0] ?? "", "Algorithm");
    if (!method || !FONT_OBFUSCATION.has(method)) return true;
  }
  return false;
}

/** Each chapter file's title, from the EPUB 3 navigation document or else the EPUB 2 NCX; the first title a file has wins. */
async function tableOfContents(zip: ZipReader, manifest: Map<string, { href: string; type: string; properties: string }>, ncxId: string | undefined): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const add = (from: string, href: string, label: string) => {
    const file = resolve(from, href.split("#")[0]!);
    const words = label.replace(/\s+/g, " ").trim();
    if (file && words && !titles.has(file)) titles.set(file, words);
  };
  const nav = [...manifest.values()].find((item) => item.properties.split(/\s+/).includes("nav"));
  const navXml = nav ? await readZipText(zip, nav.href) : undefined;
  if (nav && navXml) {
    const from = dirOf(nav.href);
    const { document } = parseHTML(navXml);
    const navs = Array.from(document.querySelectorAll("nav"));
    const toc = navs.find((element) => /toc/.test(element.getAttribute("epub:type") ?? element.getAttribute("type") ?? "")) ?? navs[0];
    for (const link of Array.from(toc?.querySelectorAll("a[href]") ?? [])) add(from, link.getAttribute("href") ?? "", link.textContent ?? "");
  }
  const ncx = (ncxId ? manifest.get(ncxId) : undefined) ?? [...manifest.values()].find((item) => item.type === "application/x-dtbncx+xml");
  const ncxXml = ncx ? await readZipText(zip, ncx.href) : undefined;
  if (ncx && ncxXml) {
    const from = dirOf(ncx.href);
    for (const point of ncxXml.match(/<navPoint\b[\s\S]*?<content\b[^>]*>/gi) ?? []) {
      const label = /<text>([\s\S]*?)<\/text>/i.exec(point)?.[1];
      const src = attr(/<content\b[^>]*>/i.exec(point)?.[0] ?? "", "src");
      if (label && src) add(from, src, decodeXml(label));
    }
  }
  return titles;
}

function bodyOf(xhtml: string): string {
  const body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(xhtml)?.[1];
  return body ?? xhtml.replace(/<\?xml[\s\S]*?\?>/, "").replace(/<!DOCTYPE[\s\S]*?>/i, "").replace(/<head\b[\s\S]*?<\/head>/i, "");
}

function firstHeading(body: string): string | undefined {
  const match = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/i.exec(body);
  const words = match ? decodeXml(match[2]!.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : "";
  return words || undefined;
}

/** A Dublin Core field of the package's metadata (`dc:title`, `dc:creator`, `dc:language`), its first value. */
function metaText(opf: string, name: string): string | undefined {
  const match = new RegExp(`<(?:dc:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:dc:)?${name}>`, "i").exec(opf);
  const words = match ? decodeXml(match[1]!.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : "";
  return words || undefined;
}

function attr(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name.replace(/[:]/g, "\\:")}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  const value = match?.[2] ?? match?.[3];
  return value === undefined ? undefined : decodeXml(value);
}

function dirOf(path: string): string {
  return path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
}

/** A path inside the book from the folder of the file that names it, with `..` and `%20` taken care of. */
function resolve(base: string, href: string): string {
  let decoded = href;
  try {
    decoded = decodeURIComponent(href);
  } catch {
    // Kept as written.
  }
  const parts: string[] = [];
  for (const part of (decoded.startsWith("/") ? decoded.slice(1) : base + decoded).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => safeChar(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => safeChar(Number(dec)))
    .replace(/&amp;/g, "&");
}

function safeChar(code: number): string {
  return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
}
