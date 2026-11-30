/** Papers by DOI, arXiv id, BibTeX file or Zotero item (#94), read from fixtures with no network. */
import { describe, expect, it } from "vitest";
import { createSourceExtractor } from "../src/extract";
import { addressOf, readerKind, linkReader } from "../src/extract/readers";
import { latexToText, parseBibTeX, entryAddress } from "../src/extract/readers/bibtex";
import { doiOf, arxivIdOf } from "../src/extract/readers/paper";
import { zoteroItemOf } from "../src/extract/readers/zotero";
import { chunkEnvelope } from "../src/sources/chunk";
import { createTestEngine } from "./support/engine-harness";
import { textPdf } from "./fixtures/pdf";
import { bytesAnswer, jsonAnswer, routedFetch, textAnswer, toArrayBuffer } from "./fixtures/routes";

const BODY = "Transformers read whole sentences at once and weigh each word against every other word in the sentence. ".repeat(12);
const paperPdf = () => textPdf([`Introduction. ${BODY}`, `Results. ${BODY}`]);

describe("typed paper names", () => {
  it("reads DOIs, arXiv ids and Zotero links as the addresses they are read from", () => {
    expect(addressOf("10.1038/nature12373")).toBe("https://doi.org/10.1038/nature12373");
    expect(addressOf("doi:10.1145/3366423.3380130.")).toBe("https://doi.org/10.1145/3366423.3380130");
    expect(addressOf("arXiv:1706.03762v5")).toBe("https://arxiv.org/abs/1706.03762v5");
    expect(addressOf("2401.12345")).toBe("https://arxiv.org/abs/2401.12345");
    expect(addressOf("arXiv:hep-th/9901001")).toBe("https://arxiv.org/abs/hep-th/9901001");
    expect(addressOf("zotero://select/library/items/ABCD2345")).toBe("http://localhost:23119/api/users/0/items/ABCD2345");
    expect(addressOf("zotero://select/groups/42/items/ABCD2345")).toBe("http://localhost:23119/api/groups/42/items/ABCD2345");
    // A web address stays as it is; plain words are not a name.
    expect(addressOf("https://example.com/paper")).toBeUndefined();
    expect(addressOf("hep-th/9901001")).toBeUndefined();
    expect(addressOf("a few words")).toBeUndefined();
    expect(doiOf("https://doi.org/10.1000/xyz%28abc%29")).toBe("10.1000/xyz(abc)");
    expect(arxivIdOf("1706.03762")).toBe("1706.03762");
    expect(zoteroItemOf("zotero://select/items/1_ABCD2345")).toEqual({ library: "users/0", key: "ABCD2345" });
  });

  it("knows a paper's kind from its address before it is read", () => {
    expect(readerKind("https://doi.org/10.1038/nature12373")).toBe("paper");
    expect(readerKind("https://arxiv.org/abs/1706.03762")).toBe("pdf");
    expect(readerKind("https://example.com/")).toBeUndefined();
  });

  it("adds a typed DOI or arXiv id as a link source of the right kind", async () => {
    const { sources } = createTestEngine().deps;
    const doi = await sources.add({ ownerId: "o", url: "doi:10.1038/nature12373" });
    expect(doi.source.url).toBe("https://doi.org/10.1038/nature12373");
    expect(doi.source.kind).toBe("paper");
    const arxiv = await sources.add({ ownerId: "o", url: "arXiv:1706.03762" });
    expect(arxiv.source.url).toBe("https://arxiv.org/abs/1706.03762");
    expect(arxiv.source.kind).toBe("pdf");
    await expect(sources.add({ ownerId: "o", url: "not a paper" })).rejects.toMatchObject({ code: "invalid_source_url" });
  });
});

describe("a DOI", () => {
  const doiURL = "https://doi.org/10.1234/study.5";

  it("reads the free copy Unpaywall finds, with its title, authors and year, and cites by page", async () => {
    const fetchImpl = routedFetch({
      "https://api.unpaywall.org/v2/10.1234%2Fstudy.5*": jsonAnswer({
        title: "A Study of Attention",
        year: 2021,
        journal_name: "Journal of Things",
        z_authors: [{ given: "Ada", family: "Lovelace" }, { given: "Alan", family: "Turing" }],
        best_oa_location: { url_for_pdf: "https://papers.example.org/study.pdf" },
      }),
      "https://papers.example.org/study.pdf": bytesAnswer(paperPdf(), "application/pdf"),
    });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: doiURL, sourceKind: "paper", fetchImpl });
    expect(source.kind).toBe("pdf");
    expect(source.title).toBe("A Study of Attention");
    expect(source.author).toBe("Ada Lovelace and Alan Turing");
    expect(source.accessLevel).toBe("full");
    expect(source.metadata).toMatchObject({ doi: "10.1234/study.5", year: "2021", venue: "Journal of Things", paperPDF: "https://papers.example.org/study.pdf" });
    expect(source.text).toContain("weigh each word against every other word");
    expect(source.references[0].url).toBe(doiURL);
    // The email Unpaywall asks for is a generic one, never the person's.
    expect(fetchImpl.asked.find((url) => url.includes("unpaywall"))).toContain("email=opensourcebook%40users.noreply.github.com");
    // Its passages keep their pages, so a cite opens the right one.
    const chunks = chunkEnvelope(source);
    expect(chunks.some((chunk) => chunk.locator?.page === 2)).toBe(true);
  });

  it("keeps the title and abstract, and says so, when there is no free copy", async () => {
    const fetchImpl = routedFetch({
      "https://api.unpaywall.org/v2/*": jsonAnswer({ title: "A Closed Paper", year: 2019, z_authors: [{ raw_author_name: "Grace Hopper" }], best_oa_location: null, oa_locations: [] }),
      "https://api.semanticscholar.org/graph/v1/paper/DOI:*": jsonAnswer({ title: "A Closed Paper", abstract: "We show that closed papers still have abstracts worth reading.", openAccessPdf: null, externalIds: {} }),
    });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: doiURL, sourceKind: "paper", fetchImpl });
    expect(source.kind).toBe("paper");
    expect(source.title).toBe("A Closed Paper");
    expect(source.accessLevel).toBe("metadata");
    expect(source.text).toContain("closed papers still have abstracts");
    expect(source.limitations).toEqual(["This paper has no free copy to read, so only its title and abstract were kept."]);
  });

  it("tries Semantic Scholar's copy, then arXiv's, when Unpaywall knows none", async () => {
    const fetchImpl = routedFetch({
      "https://api.unpaywall.org/v2/*": new Response("nope", { status: 404 }),
      "https://api.semanticscholar.org/graph/v1/paper/DOI:*": jsonAnswer({ title: "Preprinted", year: 2020, authors: [{ name: "Emmy Noether" }], openAccessPdf: { url: "https://broken.example.org/x.pdf" }, externalIds: { ArXiv: "2001.00001" } }),
      "https://broken.example.org/x.pdf": textAnswer("<html>sign in</html>", "text/html"),
      "https://arxiv.org/pdf/2001.00001": bytesAnswer(paperPdf(), "application/pdf"),
    });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: doiURL, sourceKind: "paper", fetchImpl });
    expect(source.kind).toBe("pdf");
    expect(source.title).toBe("Preprinted");
    expect(source.metadata.paperPDF).toBe("https://arxiv.org/pdf/2001.00001");
  });

  it("is read as a page when no service knows it", async () => {
    const fetchImpl = routedFetch({});
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: doiURL, sourceKind: "paper", fetchImpl });
    expect(source.metadata.extraction).not.toBe("paper-about-only");
  });
});

describe("an arXiv link", () => {
  it("reads arXiv's PDF with the title, authors, year and abstract arXiv lists", async () => {
    const listing = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2101.00001v1</id><published>2021-01-01T00:00:00Z</published><title>Attention,
      Again</title><summary>We look at attention once more.</summary><author><name>Ada Lovelace</name></author><author><name>Alan Turing</name></author><author><name>Grace Hopper</name></author><author><name>Emmy Noether</name></author></entry></feed>`;
    const fetchImpl = routedFetch({
      "https://export.arxiv.org/api/query?id_list=2101.00001": textAnswer(listing, "application/atom+xml"),
      "https://arxiv.org/pdf/2101.00001": bytesAnswer(paperPdf(), "application/pdf"),
    });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: "https://arxiv.org/abs/2101.00001", sourceKind: "pdf", fetchImpl });
    expect(source.kind).toBe("pdf");
    expect(source.title).toBe("Attention, Again");
    expect(source.author).toBe("Ada Lovelace et al.");
    expect(source.metadata).toMatchObject({ arxivId: "2101.00001", year: "2021", authors: "Ada Lovelace; Alan Turing; Grace Hopper; Emmy Noether" });
    expect(source.excerpt).toBe("We look at attention once more.");
  });

  it("keeps the title and abstract when the PDF cannot be read", async () => {
    const listing = `<feed><entry><published>2021-01-01T00:00:00Z</published><title>Only Abstract</title><summary>The abstract alone.</summary><author><name>A. Person</name></author></entry></feed>`;
    const fetchImpl = routedFetch({ "https://export.arxiv.org/api/query*": textAnswer(listing, "application/atom+xml") });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: "https://arxiv.org/abs/2101.00002", sourceKind: "pdf", fetchImpl });
    expect(source.kind).toBe("paper");
    expect(source.text).toContain("The abstract alone.");
    expect(source.limitations[0]).toMatch(/free copy could not be read/);
  });
});

describe("a BibTeX file", () => {
  const bib = String.raw`
@string{nat = "Nature"}
@comment{ignored entry}
@article{lovelace2021,
  title = {A {S}tudy of Attention},
  author = {Lovelace, Ada and Turing, Alan},
  year = 2021,
  journal = nat,
  doi = {10.1234/study.5},
}
@inproceedings{noether1918,
  title = "Invariante Variationsprobleme in G{\"o}ttingen",
  author = {Emmy Noether},
  year = {1918},
  abstract = {Symmetries give conservation laws.},
}
@misc{vaswani,
  title = {Attention Is All You Need},
  eprint = {1706.03762},
  archivePrefix = {arXiv},
}`;

  it("parses entries, macros, quotes, braces and accents", () => {
    const entries = parseBibTeX(bib);
    expect(entries.map((entry) => entry.key)).toEqual(["lovelace2021", "noether1918", "vaswani"]);
    expect(entries[0].fields).toMatchObject({ title: "A Study of Attention", journal: "Nature", year: "2021", doi: "10.1234/study.5" });
    expect(entries[1].fields.title).toBe("Invariante Variationsprobleme in Göttingen");
    expect(entryAddress(entries[0])).toBe("https://doi.org/10.1234/study.5");
    expect(entryAddress(entries[1])).toBeUndefined();
    expect(entryAddress(entries[2])).toBe("https://arxiv.org/abs/1706.03762");
    expect(latexToText(String.raw`Erd\H{o}s--R\'enyi \& \ss{}ome`)).toBe("Erdős–Rényi & ßome");
  });

  it("reads each entry's paper by its DOI or arXiv id, and keeps the rest as the file describes them", async () => {
    const fetchImpl = routedFetch({
      "https://api.unpaywall.org/v2/*": jsonAnswer({ title: "A Study of Attention", best_oa_location: { url_for_pdf: "https://papers.example.org/study.pdf" } }),
      "https://papers.example.org/study.pdf": bytesAnswer(paperPdf(), "application/pdf"),
      "https://export.arxiv.org/api/query*": new Response("down", { status: 503 }),
    });
    const source = await createSourceExtractor().extract({
      sourceText: "",
      sourceKind: "paper",
      uploadBytes: { bytes: toArrayBuffer(new TextEncoder().encode(bib)), contentType: "application/x-bibtex", filename: "reading-list.bib" },
      fetchImpl,
    });
    expect(source.kind).toBe("paper");
    expect(source.title).toBe("reading-list");
    expect(source.metadata).toMatchObject({ extraction: "bibtex", entries: "3", papersRead: "1" });
    expect(source.text).toContain("# A Study of Attention");
    expect(source.text).toContain("weigh each word against every other word");
    expect(source.text).toContain("Symmetries give conservation laws.");
    expect(source.text).toContain("# Attention Is All You Need");
    expect(source.accessLevel).toBe("partial");
    expect(source.limitations.join(" ")).toMatch(/One paper in this file had no free copy/);
    // The pages of one paper do not become pages of the file.
    expect(source.text).not.toContain("\f");
  });
});

describe("a Zotero item", () => {
  const item = "http://localhost:23119/api/users/0/items/ABCD2345";

  it("reads the item's PDF, details and notes from Zotero on this computer", async () => {
    const fetchImpl = routedFetch({
      [item]: jsonAnswer({ key: "ABCD2345", data: { key: "ABCD2345", itemType: "journalArticle", title: "Notes on Attention", creators: [{ firstName: "Ada", lastName: "Lovelace" }], date: "2020-03-01", abstractNote: "An abstract." } }),
      [`${item}/children`]: jsonAnswer([
        { key: "NOTE0001", data: { key: "NOTE0001", itemType: "note", note: "<p>My own note about <b>attention</b>.</p>" } },
        { key: "FILE0001", data: { key: "FILE0001", itemType: "attachment", contentType: "application/pdf", linkMode: "imported_file" } },
      ]),
      "http://localhost:23119/api/users/0/items/FILE0001/file": bytesAnswer(paperPdf(), "application/pdf"),
    });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: item, sourceKind: "paper", fetchImpl });
    expect(source.kind).toBe("pdf");
    expect(source.title).toBe("Notes on Attention");
    expect(source.author).toBe("Ada Lovelace");
    expect(source.text).toContain("weigh each word against every other word");
    expect(source.text).toContain("My own note about attention.");
    expect(source.metadata).toMatchObject({ extraction: "zotero", zoteroKey: "ABCD2345", year: "2020", notes: "1" });
    expect(source.accessLevel).toBe("full");
  });

  it("says how to let Zotero answer when it does not", async () => {
    const fetchImpl = routedFetch({ [item]: new Response("Forbidden", { status: 403 }) });
    const source = await createSourceExtractor().extract({ sourceText: "", sourceURL: item, sourceKind: "paper", fetchImpl });
    expect(source.accessLevel).toBe("none");
    expect(source.limitations[0]).toMatch(/allow other applications on this computer to communicate with Zotero/);
  });

  it("opens only Zotero's own item addresses on this computer", () => {
    expect(linkReader(item)?.id).toBe("zotero");
    for (const other of [
      "http://localhost:23119/connector/ping",
      "http://localhost:23119/api/users/0/items/ABCD2345/file",
      "http://localhost:23119/api/users/1/items/ABCD2345",
      "http://localhost:8080/api/users/0/items/ABCD2345",
      "http://127.0.0.2:23119/api/users/0/items/ABCD2345",
      "http://localhost:23119/api/users/0/items/ABCD2345?redirect=http://10.0.0.1/",
      "https://localhost:23119/api/users/0/items/ABCD2345",
    ]) {
      expect(linkReader(other)?.id).not.toBe("zotero");
    }
  });
});
