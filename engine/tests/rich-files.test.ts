/**
 * Rich files on a normal install with no key and nothing extra to start (#64): Word, PowerPoint, Excel and CSV, the
 * older .doc, .ppt and .xls, and EPUB books without copy protection. Real files made by macOS's own converter where
 * one can be made here, and byte-accurate built ones otherwise.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSourceExtractor } from "../src/extract";
import { COPY_PROTECTED, NOT_A_BOOK } from "../src/extract/epub";
import { PASSWORD_PROTECTED, hasCompoundMagic, readLegacyOffice, saveAsNewer } from "../src/extract/legacy-office";
import { contentTypeForName, folderContentType, normalizeUploadContentType } from "../src/uploads";
import type { SourceEnvelope } from "../src/types";
import { buildCompound, buildPptDocument, buildXlsWorkbook, buildZip, toArrayBuffer } from "./support/build-files";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/files/${name}`, import.meta.url)));
const text = (value: string) => new TextEncoder().encode(value);

function upload(bytes: Uint8Array, contentType: string, filename: string): Promise<SourceEnvelope> {
  return createSourceExtractor().extract({ sourceText: "", sourceKind: "text", uploadBytes: { bytes: toArrayBuffer(bytes), contentType, filename } });
}

describe("Word, PowerPoint, Excel and CSV", () => {
  it("reads a real .docx", async () => {
    const envelope = await upload(fixture("cells.docx"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "cells.docx");
    expect(envelope.accessLevel).toBe("full");
    expect(envelope.text).toContain("The mitochondrion makes ATP. Café – “quoted” words.");
    expect(envelope.metadata.extraction).toBe("office-docx");
  });

  it("reads a CSV, also when a browser on Windows sends it as an Excel file", async () => {
    const csv = text("Organ,Chambers\nHeart,4\nLung,0\n");
    for (const type of ["text/csv", "application/vnd.ms-excel", "application/octet-stream"]) {
      const envelope = await upload(csv, type, "organs.csv");
      expect(envelope.text, type).toContain("Heart");
      expect(envelope.accessLevel, type).not.toBe("none");
    }
  });
});

describe("the older .doc, .ppt and .xls", () => {
  it("reads a real .doc's text, in its own characters", async () => {
    const doc = fixture("cells.doc");
    expect(hasCompoundMagic(doc)).toBe(true);
    const envelope = await upload(doc, "application/msword", "cells.doc");
    expect(envelope.accessLevel).toBe("full");
    expect(envelope.text).toBe("Cell biology notes\n\nThe mitochondrion makes ATP. Café – “quoted” words.\n\nRibosomes build proteins from amino acids.");
    expect(envelope.metadata).toMatchObject({ extraction: "office-doc", contentType: "application/msword", paragraphCount: "3" });
    expect(envelope.limitations).toEqual([]);
  });

  it("reads a .ppt slide by slide, leaving the master's placeholder text out", async () => {
    const ppt = buildCompound([{ name: "PowerPoint Document", data: buildPptDocument([["Cell division", "Mitosis makes two cells", "Meiosis makes four"], ["Summary", "DNA is copied first"]]) }, { name: "Current User", data: new Uint8Array(20) }]);
    const envelope = await upload(ppt, "application/vnd.ms-powerpoint", "cells.ppt");
    expect(envelope.text).toBe("Cell division\nMitosis makes two cells\nMeiosis makes four\n\nSummary\nDNA is copied first");
    expect(envelope.text).not.toContain("Master title");
    expect(envelope.metadata).toMatchObject({ extraction: "office-ppt", slideCount: "2" });
  });

  it("reads an .xls sheet by sheet, strings, whole and decimal numbers, across a continued string table", async () => {
    const xls = buildCompound([{ name: "Workbook", data: buildXlsWorkbook([
      { name: "Organs", rows: [["Organ", "Chambers", "Weight (g)"], ["Heart", 4, 310.5], ["Lung", 0, 1300]] },
      { name: "Notes", rows: [["The heart sits a little left of centre"]] },
    ], { splitStrings: true }) }]);
    const envelope = await upload(xls, "application/vnd.ms-excel", "organs.xls");
    expect(envelope.text).toBe("Sheet: Organs\nOrgan\tChambers\tWeight (g)\nHeart\t4\t310.5\nLung\t0\t1300\n\nSheet: Notes\nThe heart sits a little left of centre");
    expect(envelope.kind).toBe("spreadsheet");
    expect(envelope.metadata).toMatchObject({ extraction: "office-xls", sheetCount: "2" });
  });

  it("says plainly what to do when an older file's text can't be read", async () => {
    const empty = buildCompound([{ name: "WordDocument", data: new Uint8Array(600) }]);
    const envelope = await upload(empty, "application/msword", "old.doc");
    expect(envelope.accessLevel).toBe("none");
    expect(envelope.limitations).toEqual([saveAsNewer("doc")]);
    expect(saveAsNewer("doc")).toMatch(/save it as \.docx/);
    expect(saveAsNewer("ppt")).toMatch(/save it as \.pptx/);
    expect(saveAsNewer("xls")).toMatch(/save it as \.xlsx/);
    const broken = new Uint8Array(1024);
    broken.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect((await upload(broken, "application/vnd.ms-excel", "old.xls")).limitations).toEqual([saveAsNewer("xls")]);
  });

  it("says a file protected with a password is, of any kind", async () => {
    const lockedDocx = buildCompound([{ name: "EncryptionInfo", data: new Uint8Array(10) }, { name: "EncryptedPackage", data: new Uint8Array(10) }]);
    expect((await upload(lockedDocx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "secret.docx")).limitations).toEqual([PASSWORD_PROTECTED]);
    const lockedXls = buildCompound([{ name: "Workbook", data: buildXlsWorkbook([{ name: "A", rows: [["x"]] }], { password: true }) }]);
    expect(readLegacyOffice(lockedXls)).toMatchObject({ ok: false, plain: PASSWORD_PROTECTED });
    // A Word file's own "encrypted" flag, in its file information block at the start of its WordDocument stream.
    const doc = fixture("cells.doc").slice();
    let fib = -1;
    for (let at = 512; at < doc.length; at += 512) if (doc[at] === 0xec && doc[at + 1] === 0xa5) fib = at;
    expect(fib).toBeGreaterThan(0);
    doc[fib + 0x0b] = doc[fib + 0x0b]! | 0x01;
    expect(readLegacyOffice(doc)).toMatchObject({ ok: false, format: "doc", plain: PASSWORD_PROTECTED });
  });

  it("never hangs or throws on a damaged chain", () => {
    const ppt = buildCompound([{ name: "PowerPoint Document", data: buildPptDocument([["A"]]) }]);
    // Point the directory's first sector at itself in the allocation table: a chain that never ends.
    const view = new DataView(ppt.buffer);
    const firstDir = view.getUint32(0x30, true);
    view.setUint32(512 + firstDir * 4, firstDir, true);
    expect(readLegacyOffice(ppt).ok).toBe(false);
  });
});

/** An EPUB book: container, package with its manifest and spine, navigation, and chapters. */
async function epub(options: { encryption?: string; rights?: boolean; ncx?: boolean } = {}): Promise<Uint8Array> {
  const chapter = (title: string, body: string) => text(`<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><section><h1>${title}</h1>${body}</section></body></html>`);
  return buildZip([
    { name: "mimetype", data: text("application/epub+zip") },
    { name: "META-INF/container.xml", data: text(`<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`) },
    ...(options.encryption ? [{ name: "META-INF/encryption.xml", data: text(options.encryption) }] : []),
    ...(options.rights ? [{ name: "META-INF/rights.xml", data: text("<rights/>") }] : []),
    { name: "OEBPS/content.opf", data: text(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Cell &amp; Its Parts</dc:title><dc:creator>A. Writer</dc:creator><dc:language>en</dc:language></metadata>
      <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="c2" href="Text/chapter%202.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="Text/one.xhtml" media-type="application/xhtml+xml"/><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/></manifest>
      <spine toc="ncx"><itemref idref="cover" linear="no"/><itemref idref="c1"/><itemref idref="c2"/></spine></package>`) },
    { name: "OEBPS/nav.xhtml", data: text(options.ncx ? "<html><body></body></html>" : `<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="Text/one.xhtml">1. The membrane</a></li><li><a href="Text/chapter%202.xhtml#start">2. The nucleus</a></li></ol></nav></body></html>`) },
    { name: "OEBPS/toc.ncx", data: text(`<ncx><navMap><navPoint id="a"><navLabel><text>Membrane (from NCX)</text></navLabel><content src="Text/one.xhtml"/></navPoint></navMap></ncx>`) },
    { name: "OEBPS/cover.xhtml", data: chapter("Cover", "<p>Cover page words</p>") },
    { name: "OEBPS/Text/one.xhtml", data: chapter("Membrane", "<p>The membrane keeps the cell's inside apart from its outside.</p><ul><li>Lipids</li><li>Proteins</li></ul>") },
    { name: "OEBPS/Text/chapter 2.xhtml", data: chapter("Nucleus", `<p id="start">The nucleus holds the cell's DNA.</p><p>It has a double membrane.</p>`), deflate: true },
  ]);
}

describe("EPUB books", () => {
  it("are taken as uploads and from linked folders", () => {
    expect(normalizeUploadContentType("application/epub+zip")).toBe("application/epub+zip");
    expect(contentTypeForName("Biology.epub")).toBe("application/epub+zip");
    expect(folderContentType("Books/Biology.epub")).toBe("application/epub+zip");
  });

  it("are read chapter by chapter in reading order, under the book's own chapter titles", async () => {
    const envelope = await upload(await epub(), "application/epub+zip", "cell.epub");
    expect(envelope.accessLevel).toBe("full");
    expect(envelope.title).toBe("The Cell & Its Parts");
    expect(envelope.author).toBe("A. Writer");
    expect(envelope.text).toBe("1. The membrane\n\nMembrane\n\nThe membrane keeps the cell's inside apart from its outside.\n\nLipids\nProteins\n\n2. The nucleus\n\nNucleus\n\nThe nucleus holds the cell's DNA.\n\nIt has a double membrane.");
    expect(envelope.text).not.toContain("Cover page");
    expect(envelope.metadata).toMatchObject({ extraction: "epub", chapterCount: "2", language: "en", chapters: JSON.stringify(["1. The membrane", "2. The nucleus"]) });
  });

  it("take the chapter titles from an older book's NCX", async () => {
    const envelope = await upload(await epub({ ncx: true }), "application/epub+zip", "cell.epub");
    expect(envelope.text.startsWith("Membrane (from NCX)\n\nMembrane\n\n")).toBe(true);
  });

  it("with copy protection are not read, and say so", async () => {
    const drm = `<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><CipherData><CipherReference URI="OEBPS/Text/one.xhtml"/></CipherData></EncryptedData></encryption>`;
    for (const book of [await epub({ encryption: drm }), await epub({ rights: true })]) {
      const envelope = await upload(book, "application/epub+zip", "locked.epub");
      expect(envelope.accessLevel).toBe("none");
      expect(envelope.limitations).toEqual([COPY_PROTECTED]);
    }
  });

  it("whose only encryption hides their fonts are read", async () => {
    const fonts = `<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/><CipherData><CipherReference URI="OEBPS/font.otf"/></CipherData></EncryptedData></encryption>`;
    expect((await upload(await epub({ encryption: fonts }), "application/epub+zip", "fonts.epub")).accessLevel).toBe("full");
  });

  it("that are not whole books say so", async () => {
    expect((await upload(text("not a zip"), "application/epub+zip", "broken.epub")).limitations).toEqual([NOT_A_BOOK]);
    const noPackage = await buildZip([{ name: "mimetype", data: text("application/epub+zip") }]);
    expect((await upload(noPackage, "application/epub+zip", "empty.epub")).limitations).toEqual([NOT_A_BOOK]);
  });
});
