/**
 * Reading tools on this computer, for the engine (engine/src/local-tools.ts says what it asks). The engine runs in the
 * local Workers runtime, which cannot start a program; the launcher answers for it beside this computer's files
 * (local-files.ts), on 127.0.0.1 with the same files token.
 *
 *   POST /tools/render       { url } -> { html }: the page opened in the headless Chrome videos are drawn with
 *   POST /tools/ocr          a picture's or a PDF's bytes -> { pages, tool }: macOS's own text recognition, else Tesseract
 *   POST /tools/transcribe   sound or video bytes -> { text, segments, language?, tool }: whisper.cpp, whisper or
 *                            faster-whisper, with ffmpeg taking the sound out first
 *   POST /tools/captions     { url } -> { title?, author?, durationSeconds?, description?, segments, automatic?, language?, tool }: yt-dlp
 *
 * Each tool is used only when it is on this computer; none is downloaded or installed here. A tool that is not there
 * answers 501 { error: "no_tool", message } with what to install, in plain words, and the engine reads on without it.
 * Every address the browser or yt-dlp is sent was checked by the engine, and is checked here again: a name of this
 * computer, or a host whose addresses are not all public, is never opened, and the browser asks before each request
 * it makes. Files are written only to a folder of their own in the system's temporary folder, removed after each call.
 */
import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { isPublicAddress, parseAddress, readTarget } from "../common/addresses.ts";
import { findChrome } from "./chrome.ts";

/** The most a file sent to a tool may be: the engine's upload cap. */
export const MAX_TOOL_BYTES = 25 * 1024 * 1024;
/** How long speech to text may run: under the engine's own wait for it (engine/src/local-tools.ts, nine minutes). */
const SPEECH_MS = 8 * 60_000;
/** The most pages of a PDF read from their pictures. */
export const MAX_OCR_PAGES = 100;
const MAX_HTML = 4 * 1024 * 1024;

export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a program with its arguments (never through a shell) and gives what it printed; a fake in tests. */
export type Runner = (command: string, args: string[], options: { timeoutMs: number; cwd?: string }) => Promise<Ran>;

export const runProgram: Runner = (command, args, options) =>
  new Promise((done) => {
    let stdout = "";
    let stderr = "";
    let child;
    try {
      child = spawn(command, args, { cwd: options.cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    } catch (error) {
      done({ code: -1, stdout: "", stderr: error instanceof Error ? error.message : String(error) });
      return;
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), options.timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (stdout.length < 64 * 1024 * 1024) stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      if (stderr.length < 256 * 1024) stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      done({ code: -1, stdout, stderr: stderr + error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code, stdout, stderr });
    });
  });

/** A tool the computer does not have, or one that failed, with what the person reads. */
export class ToolError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const missing = (message: string) => new ToolError(501, "no_tool", message);

export interface TimedLine {
  startMs: number;
  endMs: number;
  text: string;
}

export interface LocalToolsOptions {
  /** The repo or app folder: where the headless Chrome for videos is found. */
  root: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  run?: Runner;
  /** Looks a host name up; every address it gives must be public. */
  resolve?: (host: string) => Promise<string[]>;
  /** For subtitles yt-dlp names (fetched here, after the same check). */
  fetch?: typeof fetch;
  /** Where programs are looked for after the PATH (an app opened from the Finder gets a bare PATH); tests give none. */
  usualFolders?: string[];
  /** Opens a page and gives its HTML once its scripts ran; the headless Chrome by default. */
  render?: (url: string) => Promise<string | undefined>;
}

export class LocalReadingTools {
  private readonly env: NodeJS.ProcessEnv;
  private readonly platform: NodeJS.Platform;
  private readonly home: string;
  private readonly run: Runner;
  private readonly resolve: (host: string) => Promise<string[]>;
  private readonly fetchImpl: typeof fetch;
  /** macOS's accurate recognition fails on some systems; once it has, the fast one is used for the rest of the run. */
  private visionLevel: "accurate" | "fast" = "accurate";
  private readonly o: LocalToolsOptions;

  constructor(o: LocalToolsOptions) {
    this.o = o;
    this.env = o.env ?? process.env;
    this.platform = o.platform ?? process.platform;
    this.home = o.home ?? homedir();
    this.run = o.run ?? runProgram;
    this.resolve = o.resolve ?? (async (host) => (await lookup(host, { all: true })).map((a) => a.address));
    this.fetchImpl = o.fetch ?? fetch;
  }

  /** Answers one `/tools/...` request; the caller has checked the host and the token. */
  async answer(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const reply = (status: number, body: unknown) => {
      const text = JSON.stringify(body);
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": Buffer.byteLength(text) });
      res.end(text);
    };
    try {
      if (req.method !== "POST") return reply(405, { error: "method_not_allowed", message: "Send a POST." });
      if (path === "/tools/render" || path === "/tools/captions") {
        const body = JSON.parse((await readBody(req, 16_384)).toString("utf8") || "{}") as { url?: unknown };
        const url = typeof body.url === "string" ? body.url : "";
        if (path === "/tools/render") return reply(200, { html: await this.renderPage(url) });
        return reply(200, await this.captions(url));
      }
      if (path === "/tools/ocr" || path === "/tools/transcribe") {
        const bytes = await readBody(req, MAX_TOOL_BYTES);
        const type = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
        if (path === "/tools/ocr") return reply(200, await this.ocr(bytes, type));
        const name = decodeName(req.headers["x-file-name"]);
        return reply(200, await this.transcribe(bytes, type, name));
      }
      return reply(404, { error: "not_found", message: "No such tool." });
    } catch (error) {
      if (error instanceof ToolError) return reply(error.status, { error: error.code, message: error.message });
      if (error instanceof SyntaxError) return reply(400, { error: "bad_request", message: "Send a JSON object." });
      return reply(500, { error: "tool_failed", message: error instanceof Error ? error.message : String(error) });
    }
  }

  // -------------------------------------------------------------------------
  // Where a program is: the PATH, then the usual folders a package manager puts it in.
  // -------------------------------------------------------------------------

  find(names: string[]): string | undefined {
    const usual = this.o.usualFolders ?? ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", join(this.home, ".local", "bin")];
    const folders = [...(this.env.PATH ?? "").split(delimiter), ...usual].filter(Boolean);
    const endings = this.platform === "win32" ? [".exe", ".cmd", ""] : [""];
    for (const name of names) {
      for (const folder of folders) {
        for (const ending of endings) {
          const path = join(folder, name + ending);
          try {
            if (statSync(path).isFile()) return path;
          } catch {
            // Not here.
          }
        }
      }
    }
    return undefined;
  }

  /** An address that may be opened: http or https, not this computer, every address of its host public. */
  async checkAddress(raw: string): Promise<URL> {
    const target = readTarget(raw);
    if ("refused" in target) throw new ToolError(400, "refused_address", target.refused);
    if (target.literal) return target.url;
    const found = await this.resolve(target.host).catch(() => [] as string[]);
    if (!found.length) throw new ToolError(400, "refused_address", `${target.host} could not be found.`);
    if (!found.every((address) => { const bytes = parseAddress(address); return !!bytes && isPublicAddress(bytes); })) throw new ToolError(400, "refused_address", `${target.host} is on this computer or a private network, which is never opened.`);
    return target.url;
  }

  // -------------------------------------------------------------------------
  // Text in pictures and scans.
  // -------------------------------------------------------------------------

  async ocr(bytes: Buffer, contentType: string): Promise<{ pages: string[]; tool: string }> {
    const pdf = contentType === "application/pdf" || bytes.subarray(0, 5).toString("latin1") === "%PDF-";
    if (!pdf && !contentType.startsWith("image/")) throw new ToolError(415, "unsupported", "Only a picture or a PDF can be read for its text.");
    if (this.platform === "darwin" && this.find(["osascript"])) {
      return this.withFolder(async (dir) => {
        const file = join(dir, pdf ? "scan.pdf" : `picture.${imageEnding(contentType)}`);
        writeFileSync(file, bytes);
        const script = join(dir, "read.js");
        writeFileSync(script, VISION_SCRIPT);
        for (const level of this.visionLevel === "accurate" ? (["accurate", "fast"] as const) : (["fast"] as const)) {
          const ran = await this.run(this.find(["osascript"])!, ["-l", "JavaScript", script, file, level, String(MAX_OCR_PAGES)], { timeoutMs: 180_000 });
          const pages = parsePages(ran.stdout);
          if (ran.code === 0 && pages) return { pages, tool: "macos-vision" };
          if (level === "accurate") this.visionLevel = "fast";
        }
        return this.tesseract(dir, file, pdf);
      });
    }
    return this.withFolder(async (dir) => {
      const file = join(dir, pdf ? "scan.pdf" : `picture.${imageEnding(contentType)}`);
      writeFileSync(file, bytes);
      return this.tesseract(dir, file, pdf);
    });
  }

  private async tesseract(dir: string, file: string, pdf: boolean): Promise<{ pages: string[]; tool: string }> {
    const tesseract = this.find(["tesseract"]);
    if (!tesseract) throw missing(this.install("Reading the words in a scan or a picture", "tesseract", "tesseract-ocr"));
    let pictures = [file];
    if (pdf) {
      const pdftoppm = this.find(["pdftoppm"]);
      if (!pdftoppm) throw missing(this.install("Reading the words in a scanned PDF", "poppler", "poppler-utils"));
      const ran = await this.run(pdftoppm, ["-r", "200", "-l", String(MAX_OCR_PAGES), "-png", file, join(dir, "page")], { timeoutMs: 300_000 });
      if (ran.code !== 0) throw new ToolError(502, "tool_failed", "The scan's pages could not be turned into pictures to read.");
      pictures = readdirSync(dir).filter((name) => /^page-\d+\.png$/.test(name)).sort((a, b) => pageNumber(a) - pageNumber(b)).map((name) => join(dir, name));
    }
    const pages: string[] = [];
    for (const picture of pictures) {
      const ran = await this.run(tesseract, [picture, "stdout"], { timeoutMs: 120_000 });
      if (ran.code !== 0) throw new ToolError(502, "tool_failed", "The words in the picture could not be read.");
      pages.push(ran.stdout.replace(/\f/g, "").trim());
    }
    return { pages, tool: "tesseract" };
  }

  // -------------------------------------------------------------------------
  // Speech to text.
  // -------------------------------------------------------------------------

  async transcribe(bytes: Buffer, contentType: string, name: string | undefined): Promise<{ text: string; segments: TimedLine[]; language?: string; tool: string }> {
    if (!contentType.startsWith("audio/") && !contentType.startsWith("video/")) throw new ToolError(415, "unsupported", "Only sound or video can be turned into text.");
    const cpp = this.find(["whisper-cli", "whisper-cpp"]);
    const python = this.find(["whisper-ctranslate2", "whisper"]);
    const ffmpeg = this.find(["ffmpeg"]);
    const model = cpp ? this.whisperModel() : undefined;
    if (!(cpp && model) && !python) {
      if (cpp) throw missing("whisper.cpp is installed but has no speech model. Download one (ggml-base.bin is a good start) and set OPENSOURCEBOOK_WHISPER_MODEL to its path, or put it in ~/.cache/whisper.cpp, then add the file again.");
      throw missing(this.install("Turning speech into text on this computer", "whisper-cpp", "whisper.cpp", " and a speech model"));
    }
    if (!ffmpeg) throw missing(this.install("Taking the sound out of a recording", "ffmpeg", "ffmpeg"));
    return this.withFolder(async (dir) => {
      const input = join(dir, `recording.${mediaEnding(contentType, name)}`);
      writeFileSync(input, bytes);
      // 16 kHz mono sound, what every speech model here reads; a video's picture is left out.
      const wav = join(dir, "speech.wav");
      const converted = await this.run(ffmpeg, ["-nostdin", "-hide_banner", "-loglevel", "error", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav], { timeoutMs: 3 * 60_000 });
      if (converted.code !== 0 || !existsSync(wav)) throw new ToolError(422, "no_sound", "No sound could be taken out of this file.");
      if (cpp && model) {
        const ran = await this.run(cpp, ["-m", model, "-f", wav, "-l", "auto", "-oj", "-of", join(dir, "speech"), "-np"], { timeoutMs: SPEECH_MS });
        const json = readJsonFile(join(dir, "speech.json"));
        if (ran.code !== 0 || !json) throw new ToolError(502, "tool_failed", "The speech could not be turned into text.");
        return fromWhisperCpp(json, "whisper.cpp");
      }
      const tool = python!.endsWith("whisper-ctranslate2") ? "faster-whisper" : "whisper";
      const ran = await this.run(python!, [wav, "--model", this.env.OPENSOURCEBOOK_WHISPER_SIZE?.trim() || "base", "--output_format", "json", "--output_dir", dir, ...(tool === "whisper" ? ["--fp16", "False"] : [])], { timeoutMs: SPEECH_MS, cwd: dir });
      const json = readJsonFile(join(dir, "speech.json"));
      if (ran.code !== 0 || !json) throw new ToolError(502, "tool_failed", "The speech could not be turned into text.");
      return fromWhisperPython(json, tool);
    });
  }

  /** whisper.cpp's model: the one named, else the first one in the usual folders, smallest names first. */
  whisperModel(): string | undefined {
    const named = this.env.OPENSOURCEBOOK_WHISPER_MODEL?.trim();
    if (named) return existsSync(named) ? named : undefined;
    for (const folder of [join(this.home, ".cache", "whisper.cpp"), join(this.home, ".cache", "whisper"), "/opt/homebrew/share/whisper-cpp", "/usr/local/share/whisper-cpp", "/usr/share/whisper.cpp/models"]) {
      try {
        const models = readdirSync(folder).filter((file) => /^ggml-.*\.bin$/.test(file)).sort();
        if (models.length) return join(folder, models[0]!);
      } catch {
        // Not here.
      }
    }
    return undefined;
  }

  // -------------------------------------------------------------------------
  // A video site's captions, through yt-dlp.
  // -------------------------------------------------------------------------

  async captions(raw: string): Promise<Record<string, unknown>> {
    const url = await this.checkAddress(raw);
    const ytdlp = this.find(["yt-dlp"]);
    if (!ytdlp) throw missing(this.install("Reading a video's captions from sites other than YouTube", "yt-dlp", "yt-dlp"));
    const ran = await this.run(ytdlp, ["-J", "--no-playlist", "--skip-download", "--no-warnings", "--", url.href], { timeoutMs: 120_000 });
    let info: Record<string, unknown>;
    try {
      info = JSON.parse(ran.stdout) as Record<string, unknown>;
    } catch {
      throw new ToolError(502, "tool_failed", ran.stderr.includes("Unsupported URL") ? "This page has no video that can be read." : "The video's details could not be read.");
    }
    const track = pickTrack(info);
    let segments: TimedLine[] = [];
    if (track) {
      await this.checkAddress(track.url);
      const response = await this.fetchImpl(track.url, { signal: AbortSignal.timeout(60_000), redirect: "error" }).catch(() => undefined);
      if (response?.ok) segments = parseSubtitles(await response.text(), track.ext);
    }
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    const duration = typeof info.duration === "number" && Number.isFinite(info.duration) ? info.duration : undefined;
    return {
      ...(str(info.title) ? { title: str(info.title) } : {}),
      ...(str(info.uploader) ?? str(info.channel) ? { author: str(info.uploader) ?? str(info.channel) } : {}),
      ...(duration !== undefined ? { durationSeconds: duration } : {}),
      ...(str(info.description) ? { description: str(info.description)!.slice(0, 4_000) } : {}),
      segments,
      ...(track?.automatic ? { automatic: true } : {}),
      ...(track?.language ? { language: track.language } : {}),
      tool: "yt-dlp",
    };
  }

  // -------------------------------------------------------------------------
  // A page built by scripts, opened in a browser.
  // -------------------------------------------------------------------------

  async renderPage(raw: string): Promise<string> {
    const url = await this.checkAddress(raw);
    if (this.o.render) {
      const html = await this.o.render(url.href);
      if (!html) throw new ToolError(502, "tool_failed", "The page could not be opened in the browser.");
      return html;
    }
    const chrome = findChrome(this.o.root, this.env, this.platform, this.home);
    if (!chrome) throw missing("Opening pages built by scripts needs the browser videos are drawn with. Start Open Sourcebook once with the video maker set up (it downloads it), then add the link again.");
    return this.withFolder((dir) => renderWithChrome(chrome, url.href, dir, (address) => this.checkAddress(address).then(() => true, () => false)));
  }

  // -------------------------------------------------------------------------

  /** What to install for a tool, in plain words for this computer's system. */
  private install(what: string, brew: string, other: string, extra = ""): string {
    if (this.platform === "darwin") return `${what} needs ${other}${extra} on this computer. Install it (brew install ${brew}), then add the file again.`;
    if (this.platform === "win32") return `${what} needs ${other}${extra} on this computer. Install it, then add the file again.`;
    return `${what} needs ${other}${extra} on this computer. Install it with your system's package manager (for example apt install ${other}), then add the file again.`;
  }

  private async withFolder<T>(work: (dir: string) => Promise<T>): Promise<T> {
    const dir = mkdtempSync(join(tmpdir(), "opensourcebook-reading-"));
    try {
      return await work(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

// ---------------------------------------------------------------------------
// macOS's own text recognition (Vision), with PDFKit for a scan's pages, run by the system's JavaScript.
// ---------------------------------------------------------------------------

export const VISION_SCRIPT = `ObjC.import('Foundation');
ObjC.import('Vision');
ObjC.import('PDFKit');
ObjC.import('AppKit');
function linesOf(handler, level) {
  const request = $.VNRecognizeTextRequest.alloc.init;
  request.recognitionLevel = level === 'fast' ? 1 : 0;
  request.usesLanguageCorrection = true;
  if (!handler.performRequestsError($.NSArray.arrayWithObject(request), Ref())) throw new Error('recognition failed');
  const out = [];
  const results = request.results;
  for (let i = 0; i < results.count; i++) {
    const top = results.objectAtIndex(i).topCandidates(1);
    if (top.count > 0) out.push(top.objectAtIndex(0).string.js);
  }
  return out.join('\\n');
}
function run(argv) {
  const path = argv[0], level = argv[1], most = Number(argv[2]);
  const url = $.NSURL.fileURLWithPath(path);
  if (path.endsWith('.pdf')) {
    const doc = $.PDFDocument.alloc.initWithURL(url);
    if (!doc) throw new Error('not a PDF');
    const pages = [];
    for (let i = 0; i < Math.min(doc.pageCount, most); i++) {
      const page = doc.pageAtIndex(i);
      const box = page.boundsForBox(1);
      const picture = page.thumbnailOfSizeForBox($.NSMakeSize(box.size.width * 2, box.size.height * 2), 1);
      pages.push(linesOf($.VNImageRequestHandler.alloc.initWithDataOptions(picture.TIFFRepresentation, $.NSDictionary.dictionary), level));
    }
    return JSON.stringify(pages);
  }
  return JSON.stringify([linesOf($.VNImageRequestHandler.alloc.initWithURLOptions(url, $.NSDictionary.dictionary), level)]);
}
`;

function parsePages(stdout: string): string[] | undefined {
  try {
    const pages = JSON.parse(stdout.trim()) as unknown;
    return Array.isArray(pages) && pages.every((page) => typeof page === "string") ? (pages as string[]) : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// What the speech tools write.
// ---------------------------------------------------------------------------

export function fromWhisperCpp(json: Record<string, unknown>, tool: string): { text: string; segments: TimedLine[]; language?: string; tool: string } {
  const lines = Array.isArray(json.transcription) ? (json.transcription as Array<{ offsets?: { from?: number; to?: number }; text?: string }>) : [];
  const segments = lines
    .map((line) => ({ startMs: Number(line.offsets?.from ?? 0), endMs: Number(line.offsets?.to ?? line.offsets?.from ?? 0), text: String(line.text ?? "").trim() }))
    .filter((line) => line.text && !/^\[.*\]$/.test(line.text));
  const language = (json.result as { language?: unknown } | undefined)?.language;
  return { text: segments.map((s) => s.text).join(" "), segments, ...(typeof language === "string" ? { language } : {}), tool };
}

export function fromWhisperPython(json: Record<string, unknown>, tool: string): { text: string; segments: TimedLine[]; language?: string; tool: string } {
  const lines = Array.isArray(json.segments) ? (json.segments as Array<{ start?: number; end?: number; text?: string }>) : [];
  const segments = lines.map((line) => ({ startMs: Math.round(Number(line.start ?? 0) * 1000), endMs: Math.round(Number(line.end ?? line.start ?? 0) * 1000), text: String(line.text ?? "").trim() })).filter((line) => line.text);
  return { text: typeof json.text === "string" ? json.text.trim() : segments.map((s) => s.text).join(" "), segments, ...(typeof json.language === "string" ? { language: json.language } : {}), tool };
}

// ---------------------------------------------------------------------------
// yt-dlp's subtitle tracks: a person's own in the video's language first, then the site's automatic ones.
// ---------------------------------------------------------------------------

interface Track {
  url: string;
  ext: string;
  language: string;
  automatic: boolean;
}

export function pickTrack(info: Record<string, unknown>): Track | undefined {
  const spoken = typeof info.language === "string" ? info.language : undefined;
  const pick = (map: unknown, automatic: boolean): Track | undefined => {
    if (!map || typeof map !== "object") return undefined;
    const languages = Object.keys(map as object).filter((lang) => lang !== "live_chat");
    const order = [...(spoken ? [spoken, `${spoken}-orig`] : []), ...languages.filter((lang) => /-orig$/.test(lang)), "en", "en-US", "en-GB", ...languages];
    for (const lang of order) {
      const formats = (map as Record<string, unknown>)[lang];
      if (!Array.isArray(formats)) continue;
      for (const ext of ["json3", "vtt", "srv1", "srv3", "ttml"]) {
        const found = (formats as Array<{ ext?: unknown; url?: unknown }>).find((format) => format.ext === ext && typeof format.url === "string");
        if (found) return { url: found.url as string, ext, language: lang.replace(/-orig$/, ""), automatic };
      }
    }
    return undefined;
  };
  return pick(info.subtitles, false) ?? pick(info.automatic_captions, true);
}

/** Subtitles in YouTube's JSON, WebVTT, or timed text XML, as timed lines. */
export function parseSubtitles(body: string, ext: string): TimedLine[] {
  const out: TimedLine[] = [];
  if (ext === "json3") {
    try {
      for (const event of (JSON.parse(body) as { events?: Array<{ tStartMs?: number; dDurationMs?: number; segs?: Array<{ utf8?: string }> }> }).events ?? []) {
        const text = (event.segs ?? []).map((seg) => seg.utf8 ?? "").join("").replace(/\s+/g, " ").trim();
        if (text) out.push({ startMs: event.tStartMs ?? 0, endMs: (event.tStartMs ?? 0) + (event.dDurationMs ?? 0), text });
      }
    } catch {
      return [];
    }
    return out;
  }
  if (ext === "vtt") {
    const time = (t: string) => {
      const parts = t.trim().split(":").map(Number);
      return Math.round(parts.reduce((total, part) => total * 60 + part, 0) * 1000);
    };
    for (const block of body.replace(/\r/g, "").split(/\n\n+/)) {
      const lines = block.split("\n");
      const at = lines.findIndex((line) => line.includes("-->"));
      if (at < 0) continue;
      const [start, end] = lines[at]!.split("-->").map((part) => part.trim().split(/\s+/)[0]!);
      const text = lines.slice(at + 1).join(" ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
      if (text && start && end) out.push({ startMs: time(start), endMs: time(end), text });
    }
    // Automatic captions roll: a cue repeats the one before it and adds a few words.
    return out.filter((line, i) => i === 0 || line.text !== out[i - 1]!.text);
  }
  for (const match of body.matchAll(/<(?:text|p)\b([^>]*)>([\s\S]*?)<\/(?:text|p)>/g)) {
    const attrs = match[1]!;
    const seconds = /start="([\d.]+)"/.exec(attrs)?.[1];
    const ms = /\bt="(\d+)"/.exec(attrs)?.[1];
    const startMs = seconds ? Number(seconds) * 1000 : Number(ms ?? NaN);
    const durMs = /dur="([\d.]+)"/.exec(attrs)?.[1] ? Number(/dur="([\d.]+)"/.exec(attrs)![1]) * 1000 : Number(/\bd="(\d+)"/.exec(attrs)?.[1] ?? 0);
    const text = match[2]!.replace(/<[^>]+>/g, "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    if (text && Number.isFinite(startMs)) out.push({ startMs, endMs: startMs + durMs, text });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The headless Chrome, driven over its DevTools connection: every request it makes is checked first.
// ---------------------------------------------------------------------------

const RENDER_TIMEOUT_MS = 30_000;
const SETTLE_MS = 1_500;

export async function renderWithChrome(chrome: string, url: string, profile: string, allowed: (address: string) => Promise<boolean>): Promise<string> {
  const child = spawn(chrome, ["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--mute-audio", "--hide-scrollbars", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--window-size=1366,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  const stop = () => {
    try {
      child.kill("SIGKILL");
    } catch {
      // Gone already.
    }
  };
  const deadline = setTimeout(stop, RENDER_TIMEOUT_MS + 10_000);
  try {
    const endpoint = await new Promise<string>((done, fail) => {
      let said = "";
      const timer = setTimeout(() => fail(new ToolError(502, "tool_failed", "The browser did not start.")), 15_000);
      child.stderr!.setEncoding("utf8").on("data", (chunk: string) => {
        said += chunk;
        const found = /DevTools listening on (ws:\/\/\S+)/.exec(said);
        if (found) {
          clearTimeout(timer);
          done(found[1]!);
        }
      });
      child.on("error", (error) => {
        clearTimeout(timer);
        fail(new ToolError(502, "tool_failed", `The browser could not start (${error.message}).`));
      });
      child.on("exit", () => {
        clearTimeout(timer);
        fail(new ToolError(502, "tool_failed", "The browser stopped before it opened the page."));
      });
    });
    const devtools = await DevTools.open(endpoint);
    try {
      const { targetId } = (await devtools.call("Target.createTarget", { url: "about:blank" })) as { targetId: string };
      const { sessionId } = (await devtools.call("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
      // Every request the page makes waits here until its address is checked: nothing on this computer or its network is opened.
      devtools.on("Fetch.requestPaused", (params, session) => {
        const { requestId, request } = params as { requestId: string; request: { url: string } };
        const ok = /^(data|blob):/.test(request.url) ? Promise.resolve(true) : allowed(request.url);
        void ok.then((yes) => devtools.call(yes ? "Fetch.continueRequest" : "Fetch.failRequest", yes ? { requestId } : { requestId, errorReason: "AccessDenied" }, session).catch(() => undefined));
      });
      await devtools.call("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, sessionId);
      await devtools.call("Page.enable", {}, sessionId);
      const loaded = devtools.once("Page.loadEventFired", RENDER_TIMEOUT_MS);
      const navigation = (await devtools.call("Page.navigate", { url }, sessionId)) as { errorText?: string };
      if (navigation.errorText) throw new ToolError(502, "tool_failed", "The page could not be opened in the browser.");
      await loaded.catch(() => undefined); // A page that never finishes loading is read as far as it got.
      await new Promise((done) => setTimeout(done, SETTLE_MS));
      const result = (await devtools.call("Runtime.evaluate", { expression: "document.documentElement ? document.documentElement.outerHTML : ''", returnByValue: true }, sessionId)) as { result?: { value?: unknown } };
      const html = typeof result.result?.value === "string" ? result.result.value : "";
      if (!html.trim()) throw new ToolError(502, "tool_failed", "The page was empty in the browser.");
      return html.slice(0, MAX_HTML);
    } finally {
      devtools.close();
    }
  } finally {
    clearTimeout(deadline);
    stop();
  }
}

/** A DevTools connection: calls with answers, and events by name. */
class DevTools {
  private next = 0;
  private readonly waiting = new Map<number, { done: (value: unknown) => void; fail: (error: Error) => void }>();
  private readonly handlers = new Map<string, Array<(params: unknown, sessionId?: string) => void>>();

  private readonly socket: WebSocket;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      let message: { id?: number; result?: unknown; error?: { message?: string }; method?: string; params?: unknown; sessionId?: string };
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message.id !== undefined) {
        const waiter = this.waiting.get(message.id);
        this.waiting.delete(message.id);
        if (message.error) waiter?.fail(new Error(message.error.message ?? "DevTools error"));
        else waiter?.done(message.result);
      } else if (message.method) {
        for (const handler of this.handlers.get(message.method) ?? []) handler(message.params, message.sessionId);
      }
    });
  }

  static open(endpoint: string): Promise<DevTools> {
    return new Promise((done, fail) => {
      const socket = new WebSocket(endpoint);
      socket.addEventListener("open", () => done(new DevTools(socket)));
      socket.addEventListener("error", () => fail(new ToolError(502, "tool_failed", "The browser could not be reached.")));
    });
  }

  call(method: string, params: Record<string, unknown>, sessionId?: string): Promise<unknown> {
    const id = ++this.next;
    return new Promise((done, fail) => {
      this.waiting.set(id, { done, fail });
      this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  on(method: string, handler: (params: unknown, sessionId?: string) => void): void {
    this.handlers.set(method, [...(this.handlers.get(method) ?? []), handler]);
  }

  once(method: string, timeoutMs: number): Promise<unknown> {
    return new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error("timed out")), timeoutMs);
      this.on(method, (params) => {
        clearTimeout(timer);
        done(params);
      });
    });
  }

  close(): void {
    try {
      this.socket.close();
    } catch {
      // Closed already.
    }
  }
}

// ---------------------------------------------------------------------------

async function readBody(req: IncomingMessage, most: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const part = chunk as Buffer;
    total += part.length;
    if (total > most) throw new ToolError(413, "too_large", `The file is larger than ${Math.round(most / 1024 / 1024)} MB.`);
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

function decodeName(header: string | string[] | undefined): string | undefined {
  if (typeof header !== "string" || !header) return undefined;
  try {
    return decodeURIComponent(header).slice(0, 256);
  } catch {
    return undefined;
  }
}

function readJsonFile(path: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

const IMAGE_ENDINGS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "image/tiff": "tiff", "image/bmp": "bmp" };
function imageEnding(type: string): string {
  return IMAGE_ENDINGS[type] ?? "png";
}

function mediaEnding(type: string, name: string | undefined): string {
  const fromName = name?.toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1];
  if (fromName) return fromName;
  return type.split("/")[1]?.replace(/^x-/, "").replace("mpeg", "mp3").replace("quicktime", "mov") ?? "bin";
}

function pageNumber(name: string): number {
  return Number(/-(\d+)\.png$/.exec(name)?.[1] ?? 0);
}
