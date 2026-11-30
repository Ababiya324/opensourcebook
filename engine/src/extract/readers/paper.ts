/**
 * Papers by DOI or arXiv id (#94). A DOI is looked up in Unpaywall (an email, no key) for its free copy, with
 * Semantic Scholar as a second try; an arXiv id or link reads arXiv's own PDF, with its title, authors, year and
 * abstract from arXiv's listing. The PDF is read as any PDF is, so its pages, pictures and cites are the PDF
 * reader's. A paper with no free copy says so and keeps its title and abstract.
 */
import type { SourceEnvelope } from "../../types";
import { boundedFetch, hostname } from "../../net";
import { mergeReferences } from "../context";
import { decodeEntities } from "../html";
import { gaps } from "../limits";
import { readJSON, readTextCapped, type ReadInput, type Reader } from "./reader";

/** Sent with Unpaywall lookups when the engine is not set up with a contact email of its own. */
export const DEFAULT_CONTACT_EMAIL = "opensourcebook@users.noreply.github.com";
/** How many free copies of one paper are tried before it is kept as its title and abstract. */
const MAX_COPIES = 3;
const MAX_LISTING_BYTES = 1_000_000;

export interface PaperFacts {
  title?: string;
  authors: string[];
  year?: string;
  abstract?: string;
  venue?: string;
  doi?: string;
  arxivId?: string;
  /** Free copies, best first. */
  pdfURLs: string[];
  /** Which services answered, for the logs. */
  found: string[];
}

// ---------------------------------------------------------------------------
// Names: DOIs and arXiv ids as people write them.
// ---------------------------------------------------------------------------

const DOI_HOSTS = new Set(["doi.org", "dx.doi.org", "www.doi.org"]);
const DOI_PATTERN = /^10\.\d{4,9}\/\S+$/;

/** The DOI a text names (`10.1038/…`, `doi:10.1038/…`, a doi.org link), trailing punctuation dropped. */
export function doiOf(raw: string): string | undefined {
  let value = raw.trim().replace(/^doi:\s*/i, "");
  try {
    const url = new URL(value);
    if (!DOI_HOSTS.has(url.hostname.toLowerCase())) return undefined;
    value = decodeURIComponent(url.pathname.slice(1));
  } catch {
    // Not an address: a bare DOI.
  }
  value = value.replace(/[.,;]+$/, "");
  return DOI_PATTERN.test(value) ? value : undefined;
}

export function doiAddress(doi: string): string {
  return `https://doi.org/${doi.split("/").map(encodeURIComponent).join("/")}`;
}

const ARXIV_NEW = /^(\d{4}\.\d{4,5})(v\d+)?$/;
const ARXIV_OLD = /^([a-z-]+(?:\.[a-z]{2})?\/\d{7})(v\d+)?$/i;
const ARXIV_HOSTS = new Set(["arxiv.org", "www.arxiv.org", "export.arxiv.org"]);

/** An arXiv id typed as `arXiv:2401.12345`, `2401.12345v2` or `arXiv:hep-th/9901001`. */
export function arxivIdOf(raw: string): string | undefined {
  const value = raw.trim();
  const prefixed = /^arxiv:\s*/i.test(value);
  const id = value.replace(/^arxiv:\s*/i, "");
  if (ARXIV_NEW.test(id)) return id;
  if (prefixed && ARXIV_OLD.test(id)) return id;
  return undefined;
}

/** The arXiv id an arxiv.org link names (`/abs/`, `/pdf/`, `/html/`), version kept. */
export function arxivIdOfURL(url: URL): string | undefined {
  if (!ARXIV_HOSTS.has(url.hostname.toLowerCase())) return undefined;
  const match = /^\/(?:abs|pdf|html)\/(.+?)(?:\.pdf)?\/?$/i.exec(url.pathname);
  if (!match) return undefined;
  const id = match[1];
  return ARXIV_NEW.test(id) || ARXIV_OLD.test(id) ? id : undefined;
}

// ---------------------------------------------------------------------------
// The two readers.
// ---------------------------------------------------------------------------

export const doiReader: Reader = {
  id: "doi",
  kindOf: (url) => (DOI_HOSTS.has(url.hostname.toLowerCase()) && doiOf(url.href) ? "paper" : undefined),
  address(raw) {
    if (/^https?:/i.test(raw.trim())) return undefined;
    const doi = doiOf(raw);
    return doi ? doiAddress(doi) : undefined;
  },
  link: (url) => DOI_HOSTS.has(url.hostname.toLowerCase()) && doiOf(url.href) !== undefined,
  async readLink(input) {
    const doi = doiOf(input.url);
    if (!doi) return undefined;
    const facts = await factsForDOI(input, doi);
    // Neither service knows it: the publisher's page is read as any page is.
    if (!facts.title && facts.pdfURLs.length === 0) return undefined;
    return readPaper(input, input.url, facts);
  },
};

export const arxivReader: Reader = {
  id: "arxiv",
  kindOf: (url) => (arxivIdOfURL(url) ? "pdf" : undefined),
  address(raw) {
    const id = arxivIdOf(raw);
    return id ? `https://arxiv.org/abs/${id}` : undefined;
  },
  link: (url) => arxivIdOfURL(url) !== undefined,
  async readLink(input) {
    const id = arxivIdOfURL(new URL(input.url));
    if (!id) return undefined;
    const facts = await factsForArxiv(input, id);
    return readPaper(input, input.url, facts);
  },
};

// ---------------------------------------------------------------------------
// What the services say about a paper.
// ---------------------------------------------------------------------------

export async function factsForDOI(input: ReadInput, doi: string): Promise<PaperFacts> {
  const facts: PaperFacts = { authors: [], doi, pdfURLs: [], found: [] };
  const email = input.ctx.options.contactEmail ?? DEFAULT_CONTACT_EMAIL;
  const unpaywall = await readJSON(
    await boundedFetch(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`, input.fetch, { headers: { accept: "application/json" } }, input.ctx.options.timeoutMs),
  );
  if (isObject(unpaywall)) {
    facts.found.push("unpaywall");
    facts.title = text(unpaywall.title);
    facts.year = unpaywall.year !== undefined && unpaywall.year !== null ? String(unpaywall.year) : undefined;
    facts.venue = text(unpaywall.journal_name);
    facts.authors = list(unpaywall.z_authors)
      .map((author) => (isObject(author) ? text(author.raw_author_name) ?? [text(author.given), text(author.family)].filter(Boolean).join(" ") : ""))
      .filter(Boolean);
    const best = isObject(unpaywall.best_oa_location) ? [unpaywall.best_oa_location] : [];
    for (const location of [...best, ...list(unpaywall.oa_locations)]) {
      if (isObject(location)) addPDF(facts, text(location.url_for_pdf));
    }
  }
  if (facts.pdfURLs.length === 0 || !facts.abstract) {
    const scholar = await readJSON(
      await boundedFetch(
        `https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=title,year,authors,abstract,venue,openAccessPdf,externalIds`,
        input.fetch,
        { headers: { accept: "application/json" } },
        input.ctx.options.timeoutMs,
      ),
    );
    if (isObject(scholar)) {
      facts.found.push("semantic-scholar");
      facts.title ??= text(scholar.title);
      facts.year ??= scholar.year !== undefined && scholar.year !== null ? String(scholar.year) : undefined;
      facts.venue ??= text(scholar.venue);
      facts.abstract ??= text(scholar.abstract);
      if (facts.authors.length === 0) facts.authors = list(scholar.authors).map((author) => (isObject(author) ? text(author.name) ?? "" : "")).filter(Boolean);
      if (isObject(scholar.openAccessPdf)) addPDF(facts, text(scholar.openAccessPdf.url));
      const arxiv = isObject(scholar.externalIds) ? text(scholar.externalIds.ArXiv) : undefined;
      if (arxiv && (ARXIV_NEW.test(arxiv) || ARXIV_OLD.test(arxiv))) {
        facts.arxivId = arxiv;
        addPDF(facts, `https://arxiv.org/pdf/${arxiv}`);
      }
    }
  }
  return facts;
}

export async function factsForArxiv(input: ReadInput, id: string): Promise<PaperFacts> {
  const facts: PaperFacts = { authors: [], arxivId: id, pdfURLs: [`https://arxiv.org/pdf/${id}`], found: [] };
  const listing = await readTextCapped(
    await boundedFetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`, input.fetch, { headers: { accept: "application/atom+xml" } }, input.ctx.options.timeoutMs),
    MAX_LISTING_BYTES,
  );
  const entry = listing ? /<entry[\s>]([\s\S]*?)<\/entry>/i.exec(listing)?.[1] : undefined;
  // arXiv answers an unknown id with an entry titled "Error".
  const title = entry ? xmlText(entry, "title") : undefined;
  if (entry && title && !/\/api\/errors/i.test(entry)) {
    facts.found.push("arxiv");
    facts.title = title;
    facts.abstract = xmlText(entry, "summary");
    facts.year = xmlText(entry, "published")?.slice(0, 4);
    facts.authors = [...entry.matchAll(/<author[\s>][\s\S]*?<name>([\s\S]*?)<\/name>/gi)].map((match) => clean(match[1])).filter(Boolean);
    const doi = xmlText(entry, "arxiv:doi");
    if (doi && DOI_PATTERN.test(doi)) facts.doi = doi;
    facts.venue = xmlText(entry, "arxiv:journal_ref");
  }
  return facts;
}

function addPDF(facts: PaperFacts, url: string | undefined): void {
  if (url && /^https?:\/\//i.test(url) && !facts.pdfURLs.includes(url)) facts.pdfURLs.push(url);
}

// ---------------------------------------------------------------------------
// The paper read: its free copy, else its title and abstract.
// ---------------------------------------------------------------------------

/** A PDF reading that holds the paper's words, not only its title. */
function readWell(envelope: SourceEnvelope): boolean {
  return envelope.kind === "pdf" && (envelope.accessLevel === "full" || (envelope.accessLevel === "partial" && envelope.text.length >= 600));
}

export async function readPaper(input: ReadInput, sourceURL: string, facts: PaperFacts): Promise<SourceEnvelope> {
  let tried = 0;
  let last: SourceEnvelope | undefined;
  for (const pdfURL of facts.pdfURLs.slice(0, MAX_COPIES)) {
    tried += 1;
    const pdf = await input.readPDF(pdfURL);
    last = pdf;
    if (readWell(pdf)) return withFacts(input, sourceURL, facts, pdf, pdfURL);
  }
  // Nothing the services know, and an arXiv PDF that could not be read: the PDF reader's own answer stands.
  if (!facts.title && last) return { ...last, originalText: input.sourceText, originalURL: sourceURL };
  return aboutOnly(input, sourceURL, facts, tried);
}

function factsMetadata(facts: PaperFacts): Record<string, string> {
  return {
    ...(facts.doi ? { doi: facts.doi } : {}),
    ...(facts.arxivId ? { arxivId: facts.arxivId } : {}),
    ...(facts.year ? { year: facts.year } : {}),
    ...(facts.authors.length ? { authors: facts.authors.join("; ") } : {}),
    ...(facts.venue ? { venue: facts.venue } : {}),
  };
}

function withFacts(input: ReadInput, sourceURL: string, facts: PaperFacts, pdf: SourceEnvelope, pdfURL: string): SourceEnvelope {
  const text = [input.sourceText, pdf.text].filter(Boolean).join("\n\n");
  return {
    ...pdf,
    originalText: input.sourceText,
    originalURL: sourceURL,
    canonicalURL: facts.doi ? doiAddress(facts.doi) : sourceURL,
    kind: "pdf",
    ...(facts.title ? { title: facts.title } : {}),
    ...(facts.authors.length ? { author: authorLine(facts.authors) } : {}),
    sourceDomain: hostname(sourceURL),
    ...(facts.abstract ? { excerpt: facts.abstract.slice(0, 500) } : {}),
    text,
    references: mergeReferences(sourceURL, [{ url: pdfURL, domain: hostname(pdfURL), label: "source", relation: "pdf" }, ...pdf.references]),
    metadata: { ...pdf.metadata, ...factsMetadata(facts), paperPDF: pdfURL },
    extractionNotes: [...(pdf.extractionNotes ?? []), `Paper found by ${facts.found.join(", ") || "its link"}; free copy at ${pdfURL}`],
    fetchedAt: input.now(),
  };
}

function aboutOnly(input: ReadInput, sourceURL: string, facts: PaperFacts, tried: number): SourceEnvelope {
  const lines = [
    facts.title ? `# ${facts.title}` : undefined,
    [facts.authors.length ? authorLine(facts.authors) : undefined, facts.year, facts.venue].filter(Boolean).join(" · ") || undefined,
    facts.abstract ? `## Abstract\n\n${facts.abstract}` : undefined,
  ].filter((line): line is string => Boolean(line));
  const about = lines.join("\n\n");
  const text = [input.sourceText, about].filter(Boolean).join("\n\n");
  const supplied = input.sourceText.length > 0;
  return {
    originalText: input.sourceText,
    originalURL: sourceURL,
    canonicalURL: facts.doi ? doiAddress(facts.doi) : sourceURL,
    kind: "paper",
    ...(facts.title ? { title: facts.title } : {}),
    ...(facts.authors.length ? { author: authorLine(facts.authors) } : {}),
    sourceDomain: hostname(sourceURL),
    ...(facts.abstract ? { excerpt: facts.abstract.slice(0, 500) } : {}),
    text,
    references: mergeReferences(sourceURL, []),
    metadata: { ...factsMetadata(facts), extraction: "paper-about-only" },
    accessLevel: supplied ? "partial" : "metadata",
    depthCap: supplied || (facts.abstract?.length ?? 0) >= 400 ? "light" : "tiny",
    ...gaps(
      tried > 0
        ? ["This paper's free copy could not be read, so only its title and abstract were kept.", `None of the ${tried} free cop${tried === 1 ? "y" : "ies"} read as a PDF`]
        : ["This paper has no free copy to read, so only its title and abstract were kept.", `No open-access PDF found (${facts.found.join(", ") || "no service answered"})`],
      !facts.abstract && [undefined, "No abstract was found for this paper"],
    ),
    fetchedAt: input.now(),
  };
}

/** "A. Author", "A. Author and B. Author", "A. Author et al." for more than three. */
export function authorLine(authors: string[]): string {
  if (authors.length <= 2) return authors.join(" and ");
  if (authors.length === 3) return `${authors[0]}, ${authors[1]} and ${authors[2]}`;
  return `${authors[0]} et al.`;
}

// ---------------------------------------------------------------------------
// Small readers of what the services send.
// ---------------------------------------------------------------------------

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? clean(value) : undefined;
}

function clean(value: string): string {
  return decodeEntities(value.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function xmlText(xml: string, tag: string): string | undefined {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i").exec(xml);
  const value = match?.[1] ? clean(match[1]) : "";
  return value || undefined;
}
