import { describe, expect, it } from "vitest";
import { SourceService } from "../src/sources/service";
import { SourceExtractor } from "../src/extract";
import { readZip, ZIP_LIMITS } from "../src/sources/formats/zip";
import { readEmail, splitMbox } from "../src/sources/formats/email";
import { readLatex } from "../src/sources/formats/latex";
import { readRtf } from "../src/sources/formats/rtf";
import { readSubtitles } from "../src/sources/formats/subtitles";
import { readOpenDocument } from "../src/sources/formats/opendocument";
import { contentTypeForName, folderContentType } from "../src/uploads";
import { createTestEngine } from "./support/engine-harness";
import { buildZip } from "./support/zip-fixture";
const bytes = (value: string) => new TextEncoder().encode(value);
const buffer = (value: Uint8Array): ArrayBuffer => value.slice().buffer as ArrayBuffer;
const zip = async (files: Record<string, string>) => buffer(await buildZip(Object.entries(files).map(([name, data]) => ({ name, data: bytes(data) }))));
const odf = (body: string) => `<office:document-content xmlns:office="urn:o" xmlns:text="urn:t" xmlns:table="urn:tab" xmlns:draw="urn:d"><office:body>${body}</office:body></office:document-content>`;

describe("bounded Zip archives", () => {
  it("reads stored and deflated entries", async () => {
    const data = buffer(await buildZip([{ name: "notes.txt", data: bytes("hello"), deflate: true }, { name: "folder/a.md", data: bytes("# Notes") }]));
    expect((await readZip(data)).map((file) => [file.name, new TextDecoder().decode(file.bytes)])).toEqual([["notes.txt", "hello"], ["folder/a.md", "# Notes"]]);
  });
  it.each(["../bad.txt", "/bad.txt", "C:/bad.txt", "a\\bad.txt", "a/../../bad.txt"])("rejects unsafe path %s", async (name) => {
    await expect(readZip(await zip({ [name]: "bad" }))).rejects.toThrow();
  });
  it("checks count, per-entry and aggregate limits before inflation", async () => {
    const data = await zip({ "one.txt": "12345", "two.txt": "67890" });
    await expect(readZip(data, { ...ZIP_LIMITS, entries: 1 })).rejects.toThrow();
    await expect(readZip(data, { ...ZIP_LIMITS, entryBytes: 4 })).rejects.toThrow();
    // Keep the compressed input below the total cap to exercise declared output sizes.
    const packed = buffer(await buildZip([{ name: "big.txt", data: bytes("x".repeat(10000)), deflate: true }]));
    await expect(readZip(packed, { ...ZIP_LIMITS, totalBytes: 500 })).rejects.toThrow();
  });
  it("rejects forged decompressed lengths and CRC corruption", async () => {
    const packed = await buildZip([{ name: "big.txt", data: bytes("x".repeat(10000)), deflate: true }]);
    const view = new DataView(packed.buffer);
    const central = view.getUint32(packed.length - 22 + 16, true);
    view.setUint32(central + 24, 1, true);
    await expect(readZip(buffer(packed))).rejects.toThrow();
    const corrupt = await buildZip([{ name: "a.txt", data: bytes("ok") }]);
    corrupt[35] ^= 1;
    await expect(readZip(buffer(corrupt))).rejects.toThrow();
  });
  it.each(["", "PK", "not a zip"])("rejects malformed archive %s", async (raw) => { await expect(readZip(buffer(bytes(raw)))).rejects.toThrow(); });
  it("creates separate stored sources and skips unsupported and nested containers", async () => {
    const { deps } = createTestEngine();
    const stored = await deps.uploads.putUpload(await zip({ "a.txt": "alpha", "b.md": "# Beta", "skip.exe": "bad", "nested.zip": "bad" }), "application/zip", "bundle.zip");
    const added = await deps.sources.add({ ownerId: "owner", uploadId: stored!.id });
    expect((await deps.uploads.getUpload(added.source.uploadId!))?.filename).toBe("a.txt");
    const sources = await deps.repos.sources.listInbox("owner");
    expect((await Promise.all(sources.map(async (source) => (await deps.uploads.getUpload(source.uploadId!))?.filename))).sort()).toEqual(["a.txt", "b.md"]);
  });
  it("keeps malformed children failed while reading the remaining sources", async () => {
    const { deps } = createTestEngine();
    const service = new SourceService({ repos: deps.repos, uploads: deps.uploads, extractor: new SourceExtractor() });
    const upload = await deps.uploads.putUpload(await zip({ "broken.rtf": "invalid", "valid.txt": "Readable notes." }), "application/zip", "bundle.zip");
    await service.add({ ownerId: "owner", uploadId: upload!.id });
    const sources = await deps.repos.sources.listInbox("owner");
    const extractions = await Promise.all(sources.map((source) => deps.repos.sources.getExtraction(source.contentHash)));
    expect(extractions.map((item) => item!.status).sort()).toEqual(["failed", "ready"]);
    expect(extractions.find((item) => item!.status === "ready")!.envelope!.text).toBe("Readable notes.");
  });
  it("rejects empty or unsupported bundles without creating sources", async () => {
    const { deps } = createTestEngine();
    const upload = await deps.uploads.putUpload(await zip({ "skip.exe": "not supported" }), "application/zip", "bundle.zip");
    await expect(deps.sources.add({ ownerId: "owner", uploadId: upload!.id })).rejects.toMatchObject({ code: "empty_archive" });
    expect(await deps.repos.sources.listInbox("owner")).toHaveLength(0);
  });

});

describe("email and subtitles", () => {
  it("creates and extracts mailbox messages and attachments, retaining original bytes on repeat imports", async () => {
    const { deps } = createTestEngine();
    const service = new SourceService({ repos: deps.repos, uploads: deps.uploads, extractor: new SourceExtractor() });
    const mail = 'From: sender@example.org\nTo: reader@example.org\nSubject: Lecture\nContent-Type: multipart/mixed; boundary="part"\n\n--part\nContent-Type: text/plain\n\nLecture body\n--part\nContent-Type: text/plain\nContent-Disposition: attachment; filename="notes.txt"\nContent-Transfer-Encoding: base64\n\nbm90ZXM=\n--part--';
    const mailbox = `From sender Mon Jan 1\n${mail}\nFrom other Tue Jan 2\nFrom: other@example.org\n\nSecond message`;
    const upload = await deps.uploads.putUpload(buffer(bytes(mailbox)), "application/mbox", "archive.mbox");
    await service.add({ ownerId: "owner", uploadId: upload!.id });
    await service.add({ ownerId: "owner", uploadId: upload!.id });
    const sources = await deps.repos.sources.listInbox("owner");
    expect(sources).toHaveLength(3);
    const texts: string[] = [];
    for (const source of sources) {
      const extracted = await service.ensureExtracted(source);
      expect(extracted.extracted).toBe(false);
      expect(extracted.chunks.length).toBeGreaterThan(0);
      expect(await deps.uploads.getUpload(source.uploadId!)).toBeTruthy();
      texts.push(extracted.envelope.text);
    }
    expect(texts.join("\n")).toContain("Subject: Lecture");
    expect(texts).toContain("notes");
    expect(texts.join("\n")).toContain("Second message");
  });
  it("reads folded encoded headers, quoted printable text and an attachment", () => {
    const mail = readEmail('From: sender@example.org\nTo: reader@example.org\nSubject: =?UTF-8?B?SGVsbG8=?=\n folded\nContent-Type: multipart/mixed; boundary="part"\n\n--part\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: quoted-printable\n\ncaf=C3=A9\n--part\nContent-Type: text/plain\nContent-Disposition: attachment; filename="notes.txt"\nContent-Transfer-Encoding: base64\n\nbm90ZXM=\n--part--');
    expect(mail.text).toContain("Subject: Hello folded");
    expect(mail.text).toContain("café");
    expect(new TextDecoder().decode(mail.attachments[0].bytes)).toBe("notes");
  });
  it("strips HTML markup and scripts", () => {
    const mail = readEmail("From: a@b\nContent-Type: text/html\n\n<p>Hello &amp; goodbye</p><script>secret()</script><p>Next</p>");
    expect(mail.text).toContain("Hello & goodbye");
    expect(mail.text).not.toContain("secret");
    expect(mail.text).toContain("\nNext");
  });
  it("splits mailbox messages and unescapes From lines", () => {
    const messages = splitMbox("From a Mon Jan 1\nFrom: a\n\nFirst\n>From body\nFrom b Tue Jan 2\nFrom: b\n\nSecond");
    expect(messages).toHaveLength(2);
    expect(readEmail(messages[0]).text).toContain("From body");
  });
  it("rejects malformed email", () => {
    expect(() => readEmail("nonsense")).toThrow();
    expect(() => readEmail('From: a\nContent-Type: multipart/mixed; boundary="a"\n\n--a\nContent-Type: text/plain\n\nbody')).toThrow();
  });
  it.each(["1\n00:00:01,200 --> 00:00:03,000\n<b>Hello</b>", "WEBVTT\n\nNOTE hidden\nignore\n\ncue\n00:01.200 --> 00:03.000 align:start\nHello"])("keeps cue time anchors", (raw) => {
    const text = readSubtitles(raw);
    expect(text).toContain("Hello");
    expect(text).not.toContain("-->");
    expect(text).toMatch(/\[.*01\.200\]/);
  });
  it("rejects subtitles without cues", () => { expect(() => readSubtitles("WEBVTT\n\nnot a cue")).toThrow(); });
});

describe("LaTeX, RTF and OpenDocument", () => {
  it("keeps headings, nested text, math, environments and escaped percent", () => {
    const result = readLatex(String.raw`\documentclass{article}\title{Study}\begin{document}\section{First}Body \textbf{bold \emph{nested}}. 50\% % comment
\begin{itemize}\item One\item Two\end{itemize} $x_{i} = \frac{a}{b}$
\begin{equation}E=mc^2\end{equation}\end{document}`);
    expect(result.text).toContain("# First");
    expect(result.text).toContain("bold nested");
    expect(result.text).toContain("50%");
    expect(result.text).toContain(String.raw`$x_{i} = \frac{a}{b}$`);
    expect(result.text).toContain(String.raw`\begin{equation}E=mc^2\end{equation}`);
    expect(result.text).not.toContain("comment");
  });
  it("reports unavailable includes without accessing the filesystem", () => {
    expect(readLatex(String.raw`Body\input{../private}`).limitations).toHaveLength(1);
    expect(() => readLatex(" ")).toThrow();
  });
  it("reads RTF groups, Unicode fallback, escapes and paragraphs", () => {
    expect(readRtf(String.raw`{\rtf1\ansi{\fonttbl{\f0 Arial;}}Hello {\b bold}\par caf\'e9 \uc1\u945? \{yes\} {\*\unknown hidden}}`)).toBe("Hello bold\ncafé α {yes}");
  });
  it.each(["text", "{\\rtf1 unclosed", "{\\rtf1\\bin99 x}"])("rejects malformed RTF %s", (raw) => { expect(() => readRtf(raw)).toThrow(); });
  it("reads ODT headings and paragraphs", async () => {
    expect(await readOpenDocument(await zip({ "content.xml": odf('<text:h>Title</text:h><text:p>Hello<text:s text:c="2"/>world &amp; all</text:p>') }), "odt")).toBe("# Title\n\nHello  world & all");
  });
  it("keeps ODP slides as separate pages", async () => {
    expect(await readOpenDocument(await zip({ "content.xml": odf('<draw:page><text:p>One</text:p></draw:page><draw:page><text:p>Two</text:p></draw:page>') }), "odp")).toContain("One\n\f\nSlide 2\nTwo");
  });
  it("reads ODS sheet names, repeated cells and numeric values", async () => {
    const body = '<table:table table:name="Results"><table:table-row><table:table-cell><text:p>Name</text:p></table:table-cell><table:table-cell office:value="42" table:number-columns-repeated="2"/></table:table-row></table:table>';
    expect(await readOpenDocument(await zip({ "content.xml": odf(body) }), "ods")).toBe("Sheet: Results\nName\t42\t42");
  });
  it("rejects missing content, entity declarations and huge repeat counts", async () => {
    await expect(readOpenDocument(await zip({ "empty.xml": "" }), "odt")).rejects.toThrow();
    await expect(readOpenDocument(await zip({ "content.xml": '<!DOCTYPE x>'+odf('<text:p>Hi</text:p>') }), "odt")).rejects.toThrow();
    await expect(readOpenDocument(await zip({ "content.xml": odf('<table:table><table:table-row table:number-rows-repeated="99999999"/></table:table>') }), "ods")).rejects.toThrow();
  });
  it.each(["eml", "mbox", "srt", "vtt", "tex", "rtf", "odt", "odp", "ods", "zip"])("registers %s for uploads and folders", (extension) => {
    expect(contentTypeForName(`file.${extension}`)).toBeTruthy();
    expect(folderContentType(`file.${extension}`)).toBe(["zip", "mbox"].includes(extension) ? undefined : contentTypeForName(`file.${extension}`));
  });
  it.each([
    ["notes.tex", String.raw`\section{Study}The energy is $E=mc^2$.`],
    ["notes.rtf", String.raw`{\rtf1 Readable document.}`],
    ["notes.srt", "1\n00:00:01,000 --> 00:00:02,000\nReadable caption."],
    ["notes.vtt", "WEBVTT\n\n00:01.000 --> 00:02.000\nReadable caption."],
  ])("creates citeable text from %s without a provider", async (filename, raw) => {
    const { deps } = createTestEngine();
    const service = new SourceService({ repos: deps.repos, uploads: deps.uploads, extractor: new SourceExtractor() });
    const upload = await deps.uploads.putUpload(buffer(bytes(raw)), contentTypeForName(filename)!, filename);
    const added = await service.add({ ownerId: "owner", uploadId: upload!.id });
    const result = await service.ensureExtracted(added.source);
    expect(result.envelope.accessLevel).toBe("full");
    expect(result.chunks.length).toBeGreaterThan(0);
    expect(result.envelope.text).not.toBe("");
    expect(new TextDecoder().decode((await deps.uploads.getUpload(upload!.id))!.bytes)).toBe(raw);
  });
  it("routes by extension before generic text and returns honest failures", async () => {
    const extractor = new SourceExtractor();
    const envelope = await extractor.extract({ sourceText: "", sourceKind: "text", uploadBytes: { bytes: buffer(bytes("not subtitles")), contentType: "text/plain", filename: "broken.srt" } });
    expect(envelope.accessLevel).toBe("none");
    expect(envelope.text).toBe("");
    expect(envelope.limitations.length).toBeGreaterThan(0);
  });
});
