/**
 * A BibTeX file (#94), uploaded or linked: every entry is read as the paper it names, by its DOI, its arXiv id or
 * its link, through the paper readers; an entry with none of those is kept as what the file says of it. One source
 * holds them all, a section per paper.
 */
import type { AssetRef, SourceEnvelope, SourceReference } from "../../types";
import { hostname } from "../../net";
import { mergeReferences } from "../context";
import { ReadingGaps } from "../limits";
import { depthFor, extensionOf, fileNameOf, readTextCapped, type ReadInput, type Reader } from "./reader";
import { arxivIdOf, authorLine, doiAddress, doiOf } from "./paper";
import { boundedFetch } from "../../net";

/** How many entries are read as whole papers; the rest are kept as their titles and abstracts. */
const MAX_PAPERS_READ = 8;
const MAX_ENTRIES = 500;
const MAX_ASSETS = 40;
const MAX_BIB_BYTES = 2_000_000;

export interface BibEntry {
  type: string;
  key: string;
  fields: Record<string, string>;
}

export const bibtexReader: Reader = {
  id: "bibtex",
  kindOf: (url) => (extensionOf(url.pathname) === "bib" ? "paper" : undefined),
  served: (contentType, url) => contentType.includes("bibtex") || (extensionOf(url.pathname) === "bib" && !contentType.startsWith("text/html")),
  fileKind: "paper",
  file: (contentType, filename) => contentType.includes("bibtex") || extensionOf(filename) === "bib",
  async readFile(input) {
    const raw = new TextDecoder("utf-8").decode(input.file.bytes);
    return readBib(input, raw, input.file.filename);
  },
  async readLink(input) {
    const raw = await readTextCapped(await boundedFetch(input.url, input.fetch, {}, input.ctx.options.timeoutMs), MAX_BIB_BYTES);
    if (!raw) return undefined;
    return readBib(input, raw, fileNameOf(new URL(input.url)), input.url);
  },
};

async function readBib(input: ReadInput, raw: string, name: string | undefined, sourceURL?: string): Promise<SourceEnvelope | undefined> {
  const entries = parseBibTeX(raw).slice(0, MAX_ENTRIES);
  if (entries.length === 0) return undefined;
  const found = new ReadingGaps();
  const sections: string[] = [];
  const references: SourceReference[] = [];
  const assets: AssetRef[] = [];
  let readWhole = 0;
  let notFree = 0;
  for (const [index, entry] of entries.entries()) {
    const facts = entryFacts(entry);
    const address = index < MAX_PAPERS_READ ? entryAddress(entry) : undefined;
    const paper = address ? await input.readLink(address).catch(() => undefined) : undefined;
    const whole = paper && paper.kind === "pdf" && paper.accessLevel !== "metadata" && paper.accessLevel !== "none";
    if (whole) readWhole += 1;
    else if (address) notFree += 1;
    for (const reference of paper?.references ?? []) references.push({ ...reference, label: "supplemental" });
    for (const asset of paper?.assets ?? []) if (assets.length < MAX_ASSETS) assets.push(asset);
    const title = facts.title ?? paper?.title ?? entry.key;
    const byline = [facts.authors.length ? authorLine(facts.authors) : paper?.author, facts.year, facts.venue].filter(Boolean).join(" · ");
    // A paper read whole is its own words; otherwise what the file says of it.
    const body = whole
      ? paper.text.replace(/\f/g, "").trim()
      : [facts.abstract ?? (paper?.kind === "paper" ? paper.excerpt : undefined), facts.url && !address ? `Link: ${facts.url}` : undefined].filter(Boolean).join("\n\n");
    sections.push([`# ${title}`, byline, body].filter(Boolean).join("\n\n"));
  }
  if (entries.length > MAX_PAPERS_READ) {
    found.add(
      `Only the first ${MAX_PAPERS_READ} of the ${entries.length} papers in this file were looked for; the rest are kept as the file describes them.`,
      `BibTeX: ${entries.length} entries, ${MAX_PAPERS_READ} looked up`,
    );
  }
  if (notFree > 0) {
    found.add(
      `${notFree === 1 ? "One paper" : `${notFree} papers`} in this file had no free copy that could be read, so only ${notFree === 1 ? "its" : "their"} title and abstract were kept.`,
      `BibTeX: ${notFree} entries had no readable open-access PDF`,
    );
  }
  const text = [input.sourceText, sections.join("\n\n")].filter(Boolean).join("\n\n");
  const single = entries.length === 1 ? entryFacts(entries[0]).title : undefined;
  const title = single ?? (name ? name.replace(/\.bib$/i, "") : undefined) ?? `${entries.length} papers`;
  const accessLevel = readWhole === entries.length ? "full" : readWhole > 0 || input.sourceText ? "partial" : "metadata";
  return {
    originalText: input.sourceText,
    ...(sourceURL ? { originalURL: sourceURL, canonicalURL: sourceURL, sourceDomain: hostname(sourceURL) } : {}),
    kind: "paper",
    title,
    excerpt: entries.slice(0, 5).map((entry) => entryFacts(entry).title ?? entry.key).join(" • "),
    text,
    references: sourceURL ? mergeReferences(sourceURL, references) : dedupe(references),
    ...(assets.length ? { assets } : {}),
    metadata: { extraction: "bibtex", entries: String(entries.length), papersRead: String(readWhole) },
    accessLevel,
    depthCap: accessLevel === "metadata" ? (text.length >= 600 ? "light" : "tiny") : depthFor(text.length),
    ...found.fields(),
    fetchedAt: input.now(),
  };
}

function dedupe(references: SourceReference[]): SourceReference[] {
  const seen = new Set<string>();
  return references.filter((reference) => !seen.has(reference.url) && seen.add(reference.url));
}

/** Where an entry's paper is read from: its DOI, its arXiv id, or its own link. */
export function entryAddress(entry: BibEntry): string | undefined {
  const fields = entry.fields;
  const doi = fields.doi ? doiOf(fields.doi) : undefined;
  if (doi) return doiAddress(doi);
  const archive = (fields.archiveprefix ?? fields.eprinttype ?? "").toLowerCase();
  const eprint = fields.eprint ?? fields.arxivid ?? fields.arxiv;
  if (eprint) {
    const id = arxivIdOf(archive === "arxiv" || fields.arxivid || fields.arxiv ? `arXiv:${eprint.replace(/^arxiv:\s*/i, "")}` : eprint);
    if (id) return `https://arxiv.org/abs/${id}`;
  }
  const url = fields.url?.trim();
  if (url && /^https?:\/\/\S+$/i.test(url)) {
    const doiInURL = doiOf(url);
    return doiInURL ? doiAddress(doiInURL) : url;
  }
  return undefined;
}

function entryFacts(entry: BibEntry): { title?: string; authors: string[]; year?: string; venue?: string; abstract?: string; url?: string } {
  const fields = entry.fields;
  const authors = (fields.author ?? fields.editor ?? "")
    .split(/\s+and\s+/i)
    .map((name) => name.trim())
    .filter((name) => name && name.toLowerCase() !== "others")
    .map((name) => (name.includes(",") ? `${name.split(",").slice(1).join(",").trim()} ${name.split(",")[0].trim()}`.trim() : name));
  return {
    ...(fields.title ? { title: fields.title } : {}),
    authors,
    ...(fields.year ? { year: fields.year } : fields.date ? { year: fields.date.slice(0, 4) } : {}),
    ...(fields.journal || fields.booktitle ? { venue: fields.journal ?? fields.booktitle } : {}),
    ...(fields.abstract ? { abstract: fields.abstract } : {}),
    ...(fields.url ? { url: fields.url } : {}),
  };
}

// ---------------------------------------------------------------------------
// The parser: entries, fields, @string macros, braces and quotes, LaTeX accents.
// ---------------------------------------------------------------------------

const MONTHS: Record<string, string> = { jan: "January", feb: "February", mar: "March", apr: "April", may: "May", jun: "June", jul: "July", aug: "August", sep: "September", oct: "October", nov: "November", dec: "December" };

export function parseBibTeX(raw: string): BibEntry[] {
  const entries: BibEntry[] = [];
  const macros: Record<string, string> = { ...MONTHS };
  let at = 0;
  while (at < raw.length) {
    const start = raw.indexOf("@", at);
    if (start < 0) break;
    const typeMatch = /^@\s*([A-Za-z]+)\s*([{(])/.exec(raw.slice(start, start + 64));
    if (!typeMatch) {
      at = start + 1;
      continue;
    }
    const type = typeMatch[1].toLowerCase();
    const open = typeMatch[2];
    const close = open === "{" ? "}" : ")";
    const bodyStart = start + typeMatch[0].length;
    const end = matching(raw, bodyStart - 1, open, close);
    if (end < 0) break;
    const body = raw.slice(bodyStart, end);
    at = end + 1;
    if (type === "comment" || type === "preamble") continue;
    if (type === "string") {
      const parsed = readFields(body, macros);
      Object.assign(macros, Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, value])));
      continue;
    }
    const comma = body.indexOf(",");
    const key = (comma < 0 ? body : body.slice(0, comma)).trim();
    const fields = comma < 0 ? {} : readFields(body.slice(comma + 1), macros);
    entries.push({ type, key, fields: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, latexToText(value)])) });
  }
  return entries;
}

/** The index of the bracket closing the one at `from`, braces nested; -1 when it never closes. */
function matching(raw: string, from: number, open: string, close: string): number {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < raw.length; i++) {
    const char = raw[i];
    if (char === "\\") {
      i += 1;
      continue;
    }
    if (open === "(" && char === '"' && depth >= 1) quoted = !quoted;
    if (quoted) continue;
    if (char === "{" || char === open) depth += 1;
    else if (char === "}" || char === close) {
      depth -= 1;
      if (depth === 0) return char === close ? i : -1;
    }
  }
  return -1;
}

function readFields(body: string, macros: Record<string, string>): Record<string, string> {
  const fields: Record<string, string> = {};
  let at = 0;
  while (at < body.length) {
    const nameMatch = /^[\s,]*([A-Za-z][\w:.+-]*)\s*=\s*/.exec(body.slice(at));
    if (!nameMatch) break;
    at += nameMatch[0].length;
    const parts: string[] = [];
    for (;;) {
      while (/\s/.test(body[at] ?? "")) at += 1;
      const char = body[at];
      if (char === "{") {
        const end = matching(body, at, "{", "}");
        if (end < 0) return fields;
        parts.push(body.slice(at + 1, end));
        at = end + 1;
      } else if (char === '"') {
        let end = at + 1;
        let depth = 0;
        while (end < body.length && !(body[end] === '"' && depth === 0)) {
          if (body[end] === "{") depth += 1;
          else if (body[end] === "}") depth -= 1;
          else if (body[end] === "\\") end += 1;
          end += 1;
        }
        parts.push(body.slice(at + 1, end));
        at = end + 1;
      } else {
        const word = /^[^\s,#}]+/.exec(body.slice(at))?.[0] ?? "";
        if (!word) break;
        parts.push(/^\d+$/.test(word) ? word : macros[word.toLowerCase()] ?? word);
        at += word.length;
      }
      while (/\s/.test(body[at] ?? "")) at += 1;
      if (body[at] === "#") {
        at += 1;
        continue;
      }
      break;
    }
    fields[nameMatch[1].toLowerCase()] = parts.join("");
  }
  return fields;
}

const ACCENTS: Record<string, string> = { "`": "̀", "'": "́", "^": "̂", '"': "̈", "~": "̃", "=": "̄", ".": "̇", u: "̆", v: "̌", H: "̋", c: "̧", k: "̨", r: "̊" };
const LETTERS: Record<string, string> = { ss: "ß", o: "ø", O: "Ø", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", l: "ł", L: "Ł", i: "ı", j: "ȷ" };

/** LaTeX as plain text: accents as letters, commands' braces dropped, dashes and ties as text. */
export function latexToText(value: string): string {
  return value
    .replace(/\\([`'^"~=.uvHckr])\s*\{?\\?([A-Za-z])\}?/g, (_, accent: string, letter: string) => `${letter}${ACCENTS[accent] ?? ""}`)
    .replace(/\\(ss|ae|AE|oe|OE|aa|AA|o|O|l|L|i|j)(?![A-Za-z])\s?/g, (_, name: string) => LETTERS[name] ?? name)
    .replace(/\\([&%$#_{}])/g, "$1")
    .replace(/\\[A-Za-z]+\*?\s*/g, "")
    .replace(/[{}]/g, "")
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/(?<!\\)~/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFC");
}
