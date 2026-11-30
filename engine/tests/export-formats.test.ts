import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { expandExport } from "../src/sources/formats/registry";
import { readExportZip, EXPORT_ZIP_LIMITS as ZIP_LIMITS } from "../src/sources/formats/zip";
import { cleanNoteMarkdown } from "../src/sources/formats/markdown";
import { SourceService } from "../src/sources/service";
import { SourceExtractor } from "../src/extract";
import { handleRequest } from "../src/index";
import { authed, bodyOf, createTestEngine } from "./support/engine-harness";

const enc = (s: string) => new TextEncoder().encode(s);
const text = (files: ReturnType<typeof expandExport>, index = 0) => new TextDecoder().decode(files![index].bytes);
const json = (value: unknown, name = "conversations.json") => expandExport(name, enc(JSON.stringify(value)));
function crc32(bytes: Uint8Array) { let c = 0xffffffff; for (const b of bytes) { c ^= b; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return (c ^ 0xffffffff) >>> 0; }
function zip(entries: Record<string, string>, method = 8): Uint8Array {
  const local: Buffer[] = [], central: Buffer[] = []; let offset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const n = Buffer.from(name), raw = Buffer.from(value), data = method === 8 ? deflateRawSync(raw) : raw;
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50); l.writeUInt16LE(method, 8); l.writeUInt32LE(crc32(raw), 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(raw.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(method, 10); c.writeUInt32LE(crc32(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    local.push(l, n, data); central.push(c, n); offset += l.length + n.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
const fixtures: Array<[string, string, unknown, string]> = [
  ["chatgpt", "conversations.json", [{ title: "Trees", current_node: "b", mapping: { a: { parent: null, children: ["b", "c"], message: { author: { role: "user" }, create_time: 1, content: { parts: ["Question"] } } }, b: { parent: "a", children: [], message: { author: { role: "assistant" }, create_time: 2, content: { parts: ["Chosen answer"] } } }, c: { parent: "a", children: [], message: { content: { parts: ["Discarded answer"] } } } } }], "Chosen answer"],
  ["claude", "conversations.json", [{ name: "Talk", chat_messages: [{ sender: "human", created_at: "2026-01-01", text: "Hello" }, { sender: "assistant", created_at: "2026-01-02", content: [{ type: "text", text: "Structured answer" }] }] }], "Structured answer"],
  ["telegram", "result.json", { name: "Friends", type: "personal_chat", messages: [{ id: 1, from: "A", date: "2026-01-01", text: ["Hi ", { type: "bold", text: "there" }] }, { id: 2, from: "B", date: "2026-01-02", reply_to_message_id: 1, text: "Reply" }] }, "Hi there"],
  ["keep", "note.json", { title: "Shopping", textContent: "Remember", listContent: [{ text: "Milk", isChecked: true }], labels: [{ name: "Home" }], annotations: [{ title: "Link", url: "https://example.com" }], createdTimestampUsec: 1000000 }, "- [x] Milk"],
];

describe("note and chat export formats", () => {
  it.each(fixtures)("reads %s JSON and zipped JSON without a provider", (_, name, value, expected) => {
    expect(text(json(value, name))).toContain(expected);
    expect(text(expandExport("export.zip", zip({ [name]: JSON.stringify(value) })))).toContain(expected);
  });
  it("selects the active chat branch and sorts its turns", () => {
    const result = text(json(fixtures[0][2]));
    expect(result).not.toContain("Discarded"); expect(result.indexOf("Question")).toBeLessThan(result.indexOf("Chosen")); expect(result).toContain("1970-01-01T00:00:01.000Z");
  });
  it("walks leaves once and terminates cyclic mappings", () => {
    const mapping = {
      a: { parent: "b", message: { content: { parts: ["one"] } } },
      b: { parent: "a", message: { content: { parts: ["two"] } } },
    };
    expect(text(json([{ mapping }])).split("one")).toHaveLength(2);
  });
  it("keeps reply context and structured text", () => {
    expect(text(json(fixtures[2][2], "result.json"))).toContain("Reply to message 1");
    expect(text(json(fixtures[3][2], "note.json"))).toContain("Labels: Home");
    expect(text(json(fixtures[3][2], "note.json"))).toContain("1970-01-01T00:00:01.000Z");
  });
  it("imports all chats from a full Telegram export", () => {
    expect(json({ chats: { list: [fixtures[2][2], fixtures[2][2]] } }, "result.json")).toHaveLength(2);
  });
  it.each([
    "[11/30/26, 10:12:00 AM] Ana: Hello\ncontinued\n[11/30/26, 10:13:00 AM] Bob joined",
    "30/11/2026, 10:12 - Ana: Hello\ncontinued\n30/11/2026, 10:13 - Bob joined",
  ])("reads WhatsApp dates, multiline turns and system messages", input => {
    const result = text(expandExport("Friends.txt", enc(input)));
    expect(result).toContain("## Ana"); expect(result).toContain("Hello\ncontinued"); expect(result).toContain("## System"); expect(result).toContain("Bob joined");
  });
  it("retains bundled chat media bytes", () => {
    const files = expandExport("chat.zip", zip({ "chat.txt": "30/11/2026, 10:12 - Ana: photo.jpg (file attached)", "photo.jpg": "image bytes" }));
    expect(files?.find(f => f.name === "photo.jpg")).toMatchObject({ source: false, bytes: enc("image bytes") });
  });
  it("groups Kindle and separator-based Readwise highlights per book", () => {
    const result = expandExport("My Clippings.txt", enc("Book (Author)\n- Your Highlight on Location 5 | Added yesterday\n\nFirst quote\n==========\nOther (Writer)\n- Note on page 2\n\nA note\n==========\nBook (Author)\n- Highlight on page 7\n\nSecond quote\n=========="));
    expect(result).toHaveLength(2); expect(text(result)).toContain("First quote"); expect(text(result)).toContain("Second quote"); expect(text(result)).toContain("Location 5");
  });
  it("cleans nested Notion paths and encoded links, preserves CSV", () => {
    const id = "a".repeat(32);
    const result = expandExport("notes.zip", zip({ [`Folder ${id}/One ${id}.md`]: `# One\n\n[Two](Two%20${id}.md#heading)\n[External](https://example.com/${id})`, [`Folder ${id}/Two ${id}.md`]: "# Two", [`Database ${id}.csv`]: "Name,Count\nA,1" }));
    expect(result!.map(f => f.name)).toEqual(["Folder/One.md", "Folder/Two.md", "Database.csv"]);
    expect(text(result)).toContain("[Two](Two.md#heading)"); expect(text(result)).toContain(`https://example.com/${id}`); expect(text(result, 2)).toContain("A,1");
  });
  it("preserves YAML including arrays and nested values, without interpreting YAML tags", () => {
    const yaml = "---\ntitle: Notes\ntags:\n  - one\nnested:\n  value: !!str kept\n---\n";
    expect(cleanNoteMarkdown(yaml + "[[Page]] [[Page|Alias]] [[Page#Heading]]")).toBe(yaml + "[Page](Page.md) [Alias](Page.md) [Page › Heading](Page.md#heading)");
  });
  it("cleans Bear nested tags and Logseq properties, preserving bullets and code", () => {
    expect(cleanNoteMarkdown("#parent/child#\n- block\n  property:: value\n  - [[Page]]\n```\n[[literal]]\n```\n`[[inline]]`"))
      .toBe("#parent/child\n- block\n  property: value\n  - [Page](Page.md)\n```\n[[literal]]\n```\n`[[inline]]`");
  });
  it("disambiguates duplicate conversation titles", () => {
    const item = (fixtures[1][2] as unknown[])[0];
    expect(json([item, item])?.map(f => f.name)).toEqual(["Talk.md", "Talk (2).md"]);
  });
  it("groups Readwise quoted CSV highlights by book without losing newlines", () => {
    const result = expandExport("Readwise.csv", enc('Highlight,Book Title,Book Author,Note\n"First, quote\nnext line",Book,Author,Remember\nSecond,Book,Author,\nOther,Another,Writer,'));
    expect(result).toHaveLength(2); expect(text(result)).toContain("First, quote\nnext line"); expect(text(result)).toContain("Second"); expect(text(result)).toContain("note: Remember");
  });
  it("leaves ordinary text and unrelated valid JSON to ordinary extraction", () => {
    expect(expandExport("note.txt", enc("plain text"))).toBeUndefined(); expect(json({ hello: "world" })).toBeUndefined();
  });
});

describe("archive safety", () => {
  it.each(["../escape.md", "/absolute.md", "C:/escape.md", "a/../../escape.md", "a\\escape.md", "a/./file.md"])("rejects unsafe path %s", name => {
    expect(() => readExportZip(zip({ [name]: "x" }))).toThrow();
  });
  it.each([0, 8])("reads stored and deflated archives (%s)", method => {
    expect(readExportZip(zip({ "a.md": "faithful words" }, method))[0].bytes).toEqual(enc("faithful words"));
  });
  it("rejects truncated, damaged and random bytes", () => {
    const good = zip({ "a.md": "words" });
    expect(() => readExportZip(good.slice(0, -1))).toThrow(); expect(() => readExportZip(enc("not zip"))).toThrow();
    good[35] ^= 1; expect(() => readExportZip(good)).toThrow();
  });
  it("checks declared entry and aggregate bounds before inflation", () => {
    const good = Buffer.from(zip({ "a.md": "x" })); const central = good.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    good.writeUInt32LE(ZIP_LIMITS.entryBytes + 1, central + 24); expect(() => readExportZip(good)).toThrow();
    const many = Buffer.from(zip({ "a.md": "x" })); many.writeUInt16LE(ZIP_LIMITS.entries + 1, many.length - 12); expect(() => readExportZip(many)).toThrow();
  });
  it("rejects encrypted archives and unsupported methods", () => {
    for (const [offset, value] of [[8, 1], [10, 99]]) {
      const good = Buffer.from(zip({ "a.md": "x" })); const c = good.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); good.writeUInt16LE(value, c + offset); expect(() => readExportZip(good)).toThrow();
    }
  });
  it("rejects invalid JSON and cleaned path collisions, and leaves a ZIP with no notes or chats to the archive reader", () => {
    expect(() => expandExport("conversations.json", enc("{"))).toThrow();
    expect(expandExport("a.zip", zip({ "file.bin": "x" }))).toBeUndefined();
    expect(() => expandExport("a.zip", zip({ [`a ${"a".repeat(32)}.md`]: "one", [`a ${"b".repeat(32)}.md`]: "two" }))).toThrow();
  });
});

describe("source import integration", () => {
  it.each(fixtures)("creates an extracted %s file and exact citation chunks through the upload route", async (_, name, value, expected) => {
    const engine = createTestEngine();
    engine.deps.sources = new SourceService({ repos: engine.deps.repos, uploads: engine.deps.uploads, extractor: new SourceExtractor() });
    const upload = await engine.deps.uploads.putUpload(enc(JSON.stringify(value)), "application/json", name);
    const response = await handleRequest(authed("/v1/sources", { method: "POST", body: { uploadId: upload!.id } }), engine.deps);
    expect(response.status).toBe(201);
    const body = await bodyOf(response); expect(body.importedSources).toHaveLength(1); expect(body.extraction.text).toContain(expected);
    const stored = await engine.deps.uploads.getUpload(body.source.uploadId); expect(stored?.filename).toMatch(/\.md$/); expect(new TextDecoder().decode(stored!.bytes)).toContain(expected);
    const chunks = await engine.deps.repos.sources.listChunks(body.source.contentHash);
    for (const c of chunks) expect(body.extraction.text.slice(c.locator!.charStart, c.locator!.charEnd)).toBe(c.text);
    const again = await handleRequest(authed("/v1/sources", { method: "POST", body: { uploadId: upload!.id } }), engine.deps); expect(again.status).toBe(200);
  });
  it.each([
    ["notes.zip", zip({ "One.md": "# One\n\n[[Two]]", "Two.md": "# Two", "Table.csv": "Name,Value\nA,1" }), "text/markdown", "[Two](Two.md)"],
    ["vault.md", enc("---\ntitle: Vault\n---\n# Vault\n\n[[Page|Alias]]"), "text/markdown", "[Alias](Page.md)"],
    ["Bear.md", enc("# Bear\n\n#parent/child#"), "text/markdown", "#parent/child"],
    ["Logseq.md", enc("- Block\n  property:: value\n  - [[Page]]"), "text/markdown", "property: value"],
    ["My Clippings.txt", enc("Book (Author)\n- Highlight on page 1\n\nExact highlight\n=========="), "text/plain", "Exact highlight"],
    ["chat.txt", enc("30/11/2026, 10:12 - Ana: A faithful message"), "text/plain", "A faithful message"],
    ["Readwise.csv", enc("Highlight,Book Title,Book Author\nA highlight,Book,Author"), "text/csv", "A highlight"],
  ] as const)("imports %s through ordinary source creation", async (name, bytes, contentType, expected) => {
    const engine = createTestEngine();
    engine.deps.sources = new SourceService({ repos: engine.deps.repos, uploads: engine.deps.uploads, extractor: new SourceExtractor() });
    const upload = await engine.deps.uploads.putUpload(bytes, contentType, name);
    const response = await handleRequest(authed("/v1/sources", { method: "POST", body: { uploadId: upload!.id } }), engine.deps);
    expect(response.status).toBe(201); const body = await bodyOf(response);
    expect(body.extraction.text).toContain(expected);
    for (const item of body.importedSources) {
      const chunks = await engine.deps.repos.sources.listChunks(item.source.contentHash);
      for (const c of chunks) expect(item.extraction.text.slice(c.locator!.charStart, c.locator!.charEnd)).toBe(c.text);
    }
  });
  it("hands notes and bundled media to the local file writer before adding sources", async () => {
    const engine = createTestEngine();
    const saved: Array<{ name: string; bytes: Uint8Array }> = [];
    const localFiles = { saveImport: async (projectId: string, hash: string, files: typeof saved) => {
      expect(projectId).toBe("inbox"); expect(hash).toMatch(/^[a-f0-9]{64}$/); saved.push(...files);
    } } as unknown as import("../src/local-files").LocalFiles;
    engine.deps.sources = new SourceService({ repos: engine.deps.repos, uploads: engine.deps.uploads, extractor: new SourceExtractor(), localFiles });
    const upload = await engine.deps.uploads.putUpload(zip({ "chat.txt": "30/11/2026, 10:12 - Ana: photo.jpg (file attached)", "photo.jpg": "real bytes" }), "application/zip", "chat.zip");
    const response = await handleRequest(authed("/v1/sources", { method: "POST", body: { uploadId: upload!.id } }), engine.deps);
    expect(response.status).toBe(201); expect(saved.map(f => f.name)).toEqual(["chat.md", "photo.jpg"]);
  });
  it("rejects a malformed import before creating a source", async () => {
    const engine = createTestEngine();
    engine.deps.sources = new SourceService({ repos: engine.deps.repos, uploads: engine.deps.uploads, extractor: new SourceExtractor() }); const upload = await engine.deps.uploads.putUpload(enc("{"), "application/json", "note.json");
    const response = await handleRequest(authed("/v1/sources", { method: "POST", body: { uploadId: upload!.id } }), engine.deps);
    expect(response.status).toBe(400); expect(await bodyOf(response)).toMatchObject({ error: "invalid_export" });
  });
});

describe("ZIP dispatch: an export, or an ordinary archive", () => {
  const upload = async (bytes: Uint8Array, name: string) => {
    const engine = createTestEngine();
    engine.deps.sources = new SourceService({ repos: engine.deps.repos, uploads: engine.deps.uploads, extractor: new SourceExtractor() });
    const stored = await engine.deps.uploads.putUpload(bytes, "application/zip", name);
    const response = await handleRequest(authed("/v1/sources", { method: "POST", body: { uploadId: stored!.id } }), engine.deps);
    const body = await bodyOf(response);
    const names = async () => (await Promise.all((await engine.deps.repos.sources.listInbox(body.source.ownerId)).map(async (s) => (await engine.deps.uploads.getUpload(s.uploadId!))?.filename))).sort();
    return { response, body, names };
  };
  const chat = fixtures[0][2], claudeChat = fixtures[1][2], telegramChat = fixtures[2][2], keepNote = fixtures[3][2];
  it.each([
    ["ChatGPT", { "conversations.json": JSON.stringify(chat), "user.json": "{\"id\":\"u\"}", "chat.html": "<html></html>" }, "Chosen answer"],
    ["Claude", { "conversations.json": JSON.stringify(claudeChat), "users.json": "[]" }, "Structured answer"],
    ["Telegram", { "result.json": JSON.stringify(telegramChat), "photos/a.jpg": "image" }, "Hi there"],
    ["WhatsApp", { "_chat.txt": "30/11/2026, 10:12 - Ana: A faithful message", "IMG-1.jpg": "image" }, "A faithful message"],
    ["Keep", { "Takeout/Keep/note.json": JSON.stringify(keepNote), "Takeout/Keep/note.html": "<p></p>" }, "- [x] Milk"],
    ["Notion", { [`Notes ${"c".repeat(32)}/Page ${"d".repeat(32)}.md`]: "# Page\n\nWords", [`Notes ${"c".repeat(32)}/diagram.png`]: "image" }, "Words"],
  ] as const)("reads a %s ZIP as its export", async (_, entries, expected) => {
    const { response, body } = await upload(zip(entries as Record<string, string>), "export.zip");
    expect(response.status).toBe(201);
    expect(body.importedSources).toHaveLength(1);
    expect(body.extraction.text).toContain(expected);
  });
  it("expands a ZIP of ordinary files into one source each, a Markdown file among them", async () => {
    const { response, body, names } = await upload(zip({ "a.txt": "alpha words", "b.md": "# Beta", "skip.exe": "bad" }), "bundle.zip");
    expect(response.status).toBe(201);
    expect(body.importedSources).toBeUndefined();
    expect(await names()).toEqual(["a.txt", "b.md"]);
  });
  it("expands a ZIP of notes beside a document as an ordinary archive, so the document is read too", async () => {
    const { body, names } = await upload(zip({ "One.md": "# One", "report.rtf": "{\\rtf1 Report words.}" }), "mixed.zip");
    expect(body.importedSources).toBeUndefined();
    expect(await names()).toEqual(["One.md", "report.rtf"]);
  });
  it("refuses a ZIP with nothing to read", async () => {
    const { response, body } = await upload(zip({ "file.bin": "x" }), "empty.zip");
    expect(response.status).toBe(400);
    expect(body).toMatchObject({ error: "empty_archive" });
  });
});
