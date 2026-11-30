import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LocalFiles } from "../local-files.ts";
import { fromWhisperCpp, LocalReadingTools, parseSubtitles, pickTrack, ToolError, type Ran, type Runner } from "../local-tools.ts";

const TOKEN = "files-token-0123456789";

/** A folder of stand-in programs on the PATH: the tools are found by name, and the runner fakes what they do. */
function computer(programs: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-tools-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  for (const name of programs) {
    writeFileSync(join(bin, name), "#!/bin/sh\nexit 1\n");
    chmodSync(join(bin, name), 0o755);
  }
  return { dir, bin, home: join(dir, "home"), done: () => rmSync(dir, { recursive: true, force: true }) };
}

function tools(c: { bin: string; home: string }, run: Runner, extra: Partial<ConstructorParameters<typeof LocalReadingTools>[0]> = {}) {
  return new LocalReadingTools({ root: c.home, env: { PATH: c.bin }, home: c.home, platform: "linux", usualFolders: [], run, resolve: async () => ["93.184.215.14"], ...extra });
}

const ran = (stdout: string, code = 0): Ran => ({ code, stdout, stderr: "" });
const name = (path: string) => path.split(/[/\\]/).pop()!;

async function rejects(work: Promise<unknown>, status: number, message: RegExp) {
  await assert.rejects(work, (error: unknown) => error instanceof ToolError && error.status === status && message.test(error.message));
}

test("reading tools: a picture's words, with macOS's own recognition, falling back once from accurate to fast", async () => {
  const c = computer(["osascript"]);
  try {
    const levels: string[] = [];
    const t = tools(c, async (command, args) => {
      assert.equal(name(command), "osascript");
      levels.push(args[4]!);
      return args[4] === "accurate" ? ran("", 1) : ran(JSON.stringify(["Photosynthesis turns light into sugar"]));
    }, { platform: "darwin" });
    assert.deepEqual(await t.ocr(Buffer.from("png"), "image/png"), { pages: ["Photosynthesis turns light into sugar"], tool: "macos-vision" });
    assert.deepEqual(await t.ocr(Buffer.from("%PDF-1.4"), "application/pdf"), { pages: ["Photosynthesis turns light into sugar"], tool: "macos-vision" });
    assert.deepEqual(levels, ["accurate", "fast", "fast"]);
  } finally {
    c.done();
  }
});

test("reading tools: a scan's pages with Tesseract, each page from its own picture", async () => {
  const c = computer(["tesseract", "pdftoppm"]);
  try {
    const t = tools(c, async (command, args) => {
      if (name(command) === "pdftoppm") {
        const prefix = args[args.length - 1]!;
        for (const n of [2, 1, 10]) writeFileSync(`${prefix}-${n}.png`, "page");
        return ran("");
      }
      return ran(`words on ${name(args[0]!)}\f`);
    });
    assert.deepEqual(await t.ocr(Buffer.from("%PDF-1.4"), "application/pdf"), { pages: ["words on page-1.png", "words on page-2.png", "words on page-10.png"], tool: "tesseract" });
  } finally {
    c.done();
  }
});

test("reading tools: say what to install when a tool is not on this computer", async () => {
  const c = computer([]);
  try {
    const t = tools(c, async () => ran(""));
    await rejects(t.ocr(Buffer.from("png"), "image/png"), 501, /needs tesseract-ocr on this computer.*apt install tesseract-ocr/);
    await rejects(t.transcribe(Buffer.from("x"), "audio/mpeg", "a.mp3"), 501, /Turning speech into text on this computer needs whisper\.cpp/);
    await rejects(t.captions("https://vimeo.com/1"), 501, /needs yt-dlp/);
    const mac = tools(c, async () => ran(""), { platform: "darwin" });
    await rejects(mac.transcribe(Buffer.from("x"), "audio/mpeg", "a.mp3"), 501, /brew install whisper-cpp/);
    await rejects(t.ocr(Buffer.from("x"), "text/plain"), 415, /picture or a PDF/);
  } finally {
    c.done();
  }
});

test("reading tools: speech to text with whisper.cpp, its sound taken out by ffmpeg first", async () => {
  const c = computer(["whisper-cli", "ffmpeg"]);
  try {
    const calls: string[] = [];
    const run: Runner = async (command, args) => {
      calls.push(name(command));
      if (name(command) === "ffmpeg") {
        assert.ok(args.includes("16000") && args.includes("-vn"));
        writeFileSync(args[args.length - 1]!, "RIFF");
        return ran("");
      }
      const out = args[args.indexOf("-of") + 1]!;
      writeFileSync(`${out}.json`, JSON.stringify({ result: { language: "en" }, transcription: [{ offsets: { from: 0, to: 2500 }, text: " Welcome to the lecture." }, { offsets: { from: 2500, to: 3000 }, text: " [BLANK_AUDIO]" }, { offsets: { from: 3000, to: 6000 }, text: " Today, the heart." }] }));
      return ran("");
    };
    // No model yet: said plainly.
    await rejects(tools(c, run).transcribe(Buffer.from("x"), "video/mp4", "meeting.mp4"), 501, /has no speech model/);
    mkdirSync(join(c.home, ".cache", "whisper.cpp"), { recursive: true });
    writeFileSync(join(c.home, ".cache", "whisper.cpp", "ggml-base.en.bin"), "model");
    const result = await tools(c, run).transcribe(Buffer.from("x"), "video/mp4", "meeting.mp4");
    assert.deepEqual(result, { text: "Welcome to the lecture. Today, the heart.", segments: [{ startMs: 0, endMs: 2500, text: "Welcome to the lecture." }, { startMs: 3000, endMs: 6000, text: "Today, the heart." }], language: "en", tool: "whisper.cpp" });
    assert.deepEqual(calls, ["ffmpeg", "whisper-cli"]);
  } finally {
    c.done();
  }
});

test("reading tools: speech to text with faster-whisper's command when that is what is installed", async () => {
  const c = computer(["whisper-ctranslate2", "ffmpeg"]);
  try {
    const t = tools(c, async (command, args) => {
      if (name(command) === "ffmpeg") {
        writeFileSync(args[args.length - 1]!, "RIFF");
        return ran("");
      }
      assert.equal(args[args.indexOf("--model") + 1], "base");
      writeFileSync(join(args[args.indexOf("--output_dir") + 1]!, "speech.json"), JSON.stringify({ text: " Hello.", language: "de", segments: [{ start: 0.5, end: 1.25, text: " Hello." }] }));
      return ran("");
    });
    assert.deepEqual(await t.transcribe(Buffer.from("x"), "audio/wav", undefined), { text: "Hello.", segments: [{ startMs: 500, endMs: 1250, text: "Hello." }], language: "de", tool: "faster-whisper" });
  } finally {
    c.done();
  }
});

test("reading tools: a video's captions from yt-dlp, a person's own track first, fetched only from a public address", async () => {
  const c = computer(["yt-dlp"]);
  try {
    const fetched: string[] = [];
    const info = {
      title: "Enzymes",
      uploader: "Biology Class",
      duration: 125,
      language: "en",
      subtitles: { en: [{ ext: "vtt", url: "https://subs.example.org/en.vtt" }], live_chat: [{ ext: "json", url: "https://x" }] },
      automatic_captions: { en: [{ ext: "json3", url: "https://subs.example.org/auto.json3" }] },
    };
    const t = tools(c, async (command, args) => {
      assert.equal(args[args.length - 1], "https://vimeo.com/1");
      assert.equal(args[args.length - 2], "--");
      return ran(JSON.stringify(info));
    }, {
      fetch: (async (input: string) => {
        fetched.push(String(input));
        return new Response("WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nEnzymes speed up <c>reactions</c>.\n\n00:01:02.000 --> 00:01:04.000\nThey are proteins.\n");
      }) as typeof fetch,
    });
    assert.deepEqual(await t.captions("https://vimeo.com/1"), {
      title: "Enzymes",
      author: "Biology Class",
      durationSeconds: 125,
      segments: [{ startMs: 1000, endMs: 3500, text: "Enzymes speed up reactions." }, { startMs: 62000, endMs: 64000, text: "They are proteins." }],
      language: "en",
      tool: "yt-dlp",
    });
    assert.deepEqual(fetched, ["https://subs.example.org/en.vtt"]);
  } finally {
    c.done();
  }
});

test("reading tools: never open this computer or its network, by name, by address or after a lookup", async () => {
  const c = computer(["yt-dlp"]);
  try {
    const opened: string[] = [];
    const t = tools(c, async () => ran("{}"), { resolve: async (host) => (host === "intranet.example.org" ? ["10.0.0.7"] : ["93.184.215.14"]), render: async (url) => (opened.push(url), "<html></html>") });
    await rejects(t.renderPage("http://127.0.0.1:8787/"), 400, /on this computer or a private network/);
    await rejects(t.renderPage("http://localhost/"), 400, /on this computer/);
    await rejects(t.renderPage("https://intranet.example.org/"), 400, /private network/);
    await rejects(t.captions("file:///etc/passwd"), 400, /Only http and https/);
    assert.equal(await t.renderPage("https://example.org/app"), "<html></html>");
    assert.deepEqual(opened, ["https://example.org/app"]);
  } finally {
    c.done();
  }
});

test("reading tools: subtitles in every form yt-dlp gives, and the track picked", () => {
  assert.deepEqual(parseSubtitles(JSON.stringify({ events: [{ tStartMs: 10, dDurationMs: 5, segs: [{ utf8: "a " }, { utf8: "b" }] }, { tStartMs: 20 }] }), "json3"), [{ startMs: 10, endMs: 15, text: "a b" }]);
  assert.deepEqual(parseSubtitles(`<transcript><text start="1.5" dur="2">it&#39;s</text></transcript>`, "srv1"), [{ startMs: 1500, endMs: 3500, text: "it's" }]);
  assert.deepEqual(parseSubtitles("WEBVTT\n\n00:01.000 --> 00:02.000\nsame\n\n00:02.000 --> 00:03.000\nsame\n", "vtt"), [{ startMs: 1000, endMs: 2000, text: "same" }]);
  assert.deepEqual(pickTrack({ language: "fr", automatic_captions: { "fr-orig": [{ ext: "vtt", url: "u1" }], en: [{ ext: "json3", url: "u2" }] } }), { url: "u1", ext: "vtt", language: "fr", automatic: true });
  assert.equal(pickTrack({}), undefined);
  assert.deepEqual(fromWhisperCpp({ transcription: [] }, "whisper.cpp"), { text: "", segments: [], tool: "whisper.cpp" });
});

test("reading tools: answered beside this computer's files, behind the same token, with plain errors", async () => {
  const c = computer(["yt-dlp"]);
  const state = join(c.dir, "state");
  mkdirSync(state);
  const t = tools(c, async () => ran("not json"));
  const files = new LocalFiles({ state, port: 0, token: TOKEN, home: c.home, tools: t });
  await files.start();
  const without = new LocalFiles({ state, port: 0, token: TOKEN, home: c.home });
  await without.start();
  try {
    const post = (port: number, path: string, body: BodyInit, headers: Record<string, string> = {}) => fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "x-files-token": TOKEN, ...headers }, body });
    assert.equal((await fetch(`http://127.0.0.1:${files.port}/tools/ocr`, { method: "POST", body: "x" })).status, 401);
    const refused = await post(files.port, "/tools/render", JSON.stringify({ url: "http://192.168.1.1/" }), { "content-type": "application/json" });
    assert.equal(refused.status, 400);
    assert.match(((await refused.json()) as { message: string }).message, /private network/);
    const broken = await post(files.port, "/tools/captions", JSON.stringify({ url: "https://example.org/v" }), { "content-type": "application/json" });
    assert.equal(broken.status, 502);
    const missing = await post(files.port, "/tools/ocr", "png", { "content-type": "image/png" });
    assert.equal(missing.status, 501);
    assert.equal(((await missing.json()) as { error: string }).error, "no_tool");
    const none = await post(without.port, "/tools/ocr", "png", { "content-type": "image/png" });
    assert.equal(none.status, 501);
    assert.equal((await post(files.port, "/tools/nothing", "{}")).status, 404);
  } finally {
    await files.stop();
    await without.stop();
    c.done();
  }
});
