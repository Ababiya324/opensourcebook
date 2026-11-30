/**
 * A video's words from its captions, with nothing to set up (#64). YouTube publishes each video's caption tracks in
 * its watch page's player data; when the web player's tracks are held back, the same player data is asked for as
 * YouTube's own Android app asks for it, whose tracks open as they are. A track is read as JSON, or as the timed text
 * XML older tracks are. A person's own captions win over automatic ones. What is read here is what anyone watching
 * the video can read: nothing signs in and nothing is downloaded but the captions.
 *
 * The same timed lines come from this computer's yt-dlp through the launcher for any other video site (and for
 * YouTube when it holds its captions back), and both are turned into a source here: the transcript as paragraphs,
 * and a Markdown file with the time of each line kept beside it.
 */
import { boundedFetch, hostname } from "../net";
import type { FetchLike, SourceFile } from "../types";
import type { AssetStore } from "../assets";
import { timedLines, type LocalTools, type TimedLine, type VideoCaptions } from "../local-tools";
import { keepSourceFiles, markdownDocument } from "./files";
import { ReadingGaps } from "./limits";
import type { ModuleExtraction } from "./module";

/** Said when a video's words come from captions the site made itself. */
export const AUTOMATIC_CAPTIONS = "This video's words come from automatic captions and may have mistakes.";

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
/** YouTube's Android app, as its player data is asked for; its caption tracks open without the web player's checks. */
const ANDROID_CLIENT = { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, hl: "en" };
const ANDROID_USER_AGENT = "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip";
/** A paragraph of a transcript closes at a sentence end after this long, or at any pause this long. */
const PARAGRAPH_MS = 45_000;
const PAUSE_MS = 4_000;
/** Without sentence ends (automatic captions) a paragraph closes after this long whatever it holds. */
const LONGEST_PARAGRAPH_MS = 75_000;

/** The 11-character id of a YouTube video link, or undefined. */
export function youTubeVideoId(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  let id: string | undefined;
  if (host === "youtu.be") id = url.pathname.split("/")[1];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = url.searchParams.get("v") ?? undefined;
    const path = /^\/(shorts|embed|live|v)\/([^/?#]+)/.exec(url.pathname);
    if (!id && path) id = path[2];
  }
  return id && VIDEO_ID.test(id) ? id : undefined;
}

export interface PublicVideo {
  videoId: string;
  title?: string;
  author?: string;
  durationSeconds?: number;
  description?: string;
  /** Why it can't be watched, in YouTube's words (private, removed, age-restricted), when it can't. */
  unplayable?: string;
  captions?: VideoCaptions;
}

interface CaptionTrack {
  baseUrl: string;
  languageCode?: string;
  kind?: string;
}

/**
 * The video's public details and, when it has any that open, its captions. Undefined when the watch page itself
 * could not be fetched. Never throws.
 */
export async function fetchYouTubeCaptions(videoId: string, fetchImpl: FetchLike, timeoutMs: number): Promise<PublicVideo | undefined> {
  const watch = await boundedFetch(`https://www.youtube.com/watch?v=${videoId}&hl=en&bpctr=9999999999&has_verified=1`, fetchImpl, { method: "GET", headers: { "accept-language": "en-US,en;q=0.9", cookie: "CONSENT=YES+1; SOCS=CAI" } }, timeoutMs);
  if (!watch?.ok) {
    await watch?.body?.cancel().catch(() => undefined);
    return undefined;
  }
  let html: string;
  try {
    html = await watch.text();
  } catch {
    return undefined;
  }
  const player = jsonAfter(html, /ytInitialPlayerResponse\s*=\s*/);
  const video = details(videoId, player);
  const apiKey = /"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/.exec(html)?.[1];
  // The web player's own tracks first; when they need the web player's checks (or there are none), the app's.
  let segments: { lines: TimedLine[]; track: CaptionTrack } | undefined;
  const webTracks = tracksOf(player);
  if (webTracks.length && !webTracks.every(heldBack)) segments = await readBestTrack(webTracks, fetchImpl, timeoutMs);
  if (!segments && apiKey) {
    const app = await askPlayer(videoId, apiKey, fetchImpl, timeoutMs);
    const appVideo = details(videoId, app);
    for (const key of ["title", "author", "durationSeconds", "description"] as const) if (video[key] === undefined && appVideo[key] !== undefined) (video as unknown as Record<string, unknown>)[key] = appVideo[key];
    const appTracks = tracksOf(app);
    if (appTracks.length) segments = await readBestTrack(appTracks, fetchImpl, timeoutMs);
  }
  if (segments?.lines.length) {
    video.captions = {
      ...(video.title ? { title: video.title } : {}),
      ...(video.author ? { author: video.author } : {}),
      ...(video.durationSeconds !== undefined ? { durationSeconds: video.durationSeconds } : {}),
      ...(video.description ? { description: video.description } : {}),
      segments: segments.lines,
      ...(segments.track.kind === "asr" ? { automatic: true } : {}),
      ...(segments.track.languageCode ? { language: segments.track.languageCode } : {}),
      tool: "youtube-captions",
    };
  }
  return video;
}

/** A web player track that opens only with the web player's own checks (`exp` names `xpe`): it answers empty here. */
function heldBack(track: CaptionTrack): boolean {
  try {
    return (new URL(track.baseUrl, "https://www.youtube.com").searchParams.get("exp") ?? "").split(",").includes("xpe");
  } catch {
    return false;
  }
}

async function askPlayer(videoId: string, apiKey: string, fetchImpl: FetchLike, timeoutMs: number): Promise<unknown> {
  const response = await boundedFetch(
    `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
    fetchImpl,
    { method: "POST", headers: { "content-type": "application/json", "user-agent": ANDROID_USER_AGENT }, body: JSON.stringify({ context: { client: ANDROID_CLIENT }, videoId, contentCheckOk: true, racyCheckOk: true }) },
    timeoutMs,
  );
  if (!response?.ok) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function details(videoId: string, player: unknown): PublicVideo {
  const p = (player ?? {}) as { videoDetails?: Record<string, unknown>; playabilityStatus?: { status?: unknown; reason?: unknown } };
  const d = p.videoDetails ?? {};
  const seconds = Number(d.lengthSeconds);
  const status = typeof p.playabilityStatus?.status === "string" ? p.playabilityStatus.status : undefined;
  const reason = typeof p.playabilityStatus?.reason === "string" ? p.playabilityStatus.reason : undefined;
  return {
    videoId,
    ...(typeof d.title === "string" && d.title.trim() ? { title: d.title.trim() } : {}),
    ...(typeof d.author === "string" && d.author.trim() ? { author: d.author.trim() } : {}),
    ...(Number.isFinite(seconds) && seconds > 0 ? { durationSeconds: seconds } : {}),
    ...(typeof d.shortDescription === "string" && d.shortDescription.trim() ? { description: d.shortDescription.trim().slice(0, 4_000) } : {}),
    ...(status && status !== "OK" ? { unplayable: reason ?? status } : {}),
  };
}

function tracksOf(player: unknown): CaptionTrack[] {
  const tracks = (player as { captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: unknown } } } | undefined)?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!Array.isArray(tracks)) return [];
  return tracks
    .filter((t): t is { baseUrl: string; languageCode?: unknown; kind?: unknown } => !!t && typeof (t as { baseUrl?: unknown }).baseUrl === "string")
    .map((t) => ({ baseUrl: t.baseUrl, ...(typeof t.languageCode === "string" ? { languageCode: t.languageCode } : {}), ...(typeof t.kind === "string" ? { kind: t.kind } : {}) }));
}

/** A person's own track in the language the video is spoken in, else any of theirs, else the automatic one. */
function rank(tracks: CaptionTrack[]): CaptionTrack[] {
  const spoken = tracks.find((track) => track.kind === "asr")?.languageCode;
  const score = (track: CaptionTrack) => (track.kind === "asr" ? 2 : spoken && track.languageCode !== spoken ? 1 : 0);
  return [...tracks].sort((a, b) => score(a) - score(b));
}

async function readBestTrack(tracks: CaptionTrack[], fetchImpl: FetchLike, timeoutMs: number): Promise<{ lines: TimedLine[]; track: CaptionTrack } | undefined> {
  for (const track of rank(tracks).slice(0, 3)) {
    let url: URL;
    try {
      url = new URL(track.baseUrl, "https://www.youtube.com");
    } catch {
      continue;
    }
    if (url.protocol !== "https:" || !/(^|\.)youtube\.com$/i.test(url.hostname)) continue;
    url.searchParams.set("fmt", "json3");
    const response = await boundedFetch(url.href, fetchImpl, { method: "GET" }, timeoutMs);
    if (!response?.ok) continue;
    let body: string;
    try {
      body = await response.text();
    } catch {
      continue;
    }
    const lines = parseCaptionTrack(body);
    if (lines.length) return { lines, track };
  }
  return undefined;
}

/** A caption track's timed lines, from YouTube's JSON or either of its timed text XML forms. */
export function parseCaptionTrack(body: string): TimedLine[] {
  const trimmed = body.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("{")) {
    try {
      const events = (JSON.parse(trimmed) as { events?: Array<{ tStartMs?: number; dDurationMs?: number; segs?: Array<{ utf8?: string }> }> }).events ?? [];
      return timedLines(
        events
          .filter((event) => event.segs?.length)
          .map((event) => ({ startMs: event.tStartMs ?? 0, endMs: (event.tStartMs ?? 0) + (event.dDurationMs ?? 0), text: (event.segs ?? []).map((seg) => seg.utf8 ?? "").join("") })),
      );
    } catch {
      return [];
    }
  }
  const lines: Array<{ startMs: number; endMs: number; text: string }> = [];
  // srv1: <text start="1.2" dur="3.4">words</text>
  for (const match of trimmed.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const start = Number(/start="([\d.]+)"/.exec(match[1]!)?.[1]);
    const dur = Number(/dur="([\d.]+)"/.exec(match[1]!)?.[1] ?? 0);
    if (Number.isFinite(start)) lines.push({ startMs: start * 1000, endMs: (start + (Number.isFinite(dur) ? dur : 0)) * 1000, text: entities(match[2]!) });
  }
  // srv3: <p t="1200" d="3400">words, or <s>words</s></p>
  for (const match of trimmed.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const start = Number(/\bt="(\d+)"/.exec(match[1]!)?.[1]);
    const dur = Number(/\bd="(\d+)"/.exec(match[1]!)?.[1] ?? 0);
    if (Number.isFinite(start)) lines.push({ startMs: start, endMs: start + (Number.isFinite(dur) ? dur : 0), text: entities(match[2]!.replace(/<[^>]+>/g, "")) });
  }
  return timedLines(lines);
}

/**
 * A video's captions as a source: its transcript in paragraphs (no times in the text, so a cite quotes the words),
 * a Markdown file with each line's time beside it, and what the site says about the video.
 */
export async function captionsReading(captions: VideoCaptions, sourceURL: string, extraction: string, assetStore: AssetStore | undefined, maxTextChars: number): Promise<ModuleExtraction> {
  const lines = dedupeRolling(captions.segments);
  const transcript = paragraphs(lines).slice(0, maxTextChars);
  const gaps = new ReadingGaps();
  if (captions.automatic) gaps.add(AUTOMATIC_CAPTIONS, `Captions are automatic (${captions.tool})`);
  gaps.note(`Transcript read from ${lines.length} caption line(s) by ${captions.tool}`);
  const durationText = runningTime(captions.durationSeconds ?? (lines.length ? lines[lines.length - 1]!.endMs / 1000 : undefined));
  const stem = captions.title ?? hostname(sourceURL) ?? "video";
  const files: SourceFile[] = await keepSourceFiles(assetStore, [
    {
      content: markdownDocument({
        title: captions.title ?? stem,
        url: sourceURL,
        notes: [...(captions.author ? [`By ${captions.author}`] : []), ...(durationText ? [`Length ${durationText}`] : []), ...gaps.limitations],
        body: [captions.description ? `## About this video\n\n${captions.description}\n\n## Transcript` : "## Transcript", "", ...lines.map((line) => `[${clock(line.startMs)}] ${line.text}`)].join("\n"),
      }),
      file: { stem, contentType: "text/markdown", role: "text", sourceURL },
    },
  ]);
  return {
    text: transcript,
    ...(captions.title ? { title: captions.title } : {}),
    ...(captions.author ? { author: captions.author } : {}),
    canonicalURL: sourceURL,
    excerpt: captions.description?.slice(0, 500) ?? transcript.slice(0, 500),
    metadata: {
      extraction,
      transcriptSource: captions.automatic ? "automatic" : "manual",
      captionLines: String(lines.length),
      ...(captions.language ? { language: captions.language } : {}),
      ...(durationText ? { durationText } : {}),
    },
    ...(files.length ? { files } : {}),
    references: [{ url: sourceURL, domain: hostname(sourceURL), label: "source" }],
    accessLevel: "full",
    depthCap: transcript.length >= 30_000 ? "veryDeep" : transcript.length >= 4_000 ? "deep" : transcript.length >= 600 ? "medium" : "light",
    ...gaps.fields(),
  };
}

/** Automatic captions repeat the line before as they roll; each line keeps only what it adds. */
function dedupeRolling(lines: TimedLine[]): TimedLine[] {
  const out: TimedLine[] = [];
  for (const line of lines) {
    const before = out[out.length - 1];
    if (before && line.text === before.text) {
      before.endMs = Math.max(before.endMs, line.endMs);
      continue;
    }
    if (before && line.text.startsWith(before.text + " ")) {
      out.push({ ...line, text: line.text.slice(before.text.length + 1) });
      continue;
    }
    out.push({ ...line });
  }
  return out.filter((line) => line.text);
}

/** The lines as prose: a paragraph closes at a pause, or at a sentence end once it is long, or when very long. */
export function paragraphs(lines: TimedLine[]): string {
  const out: string[] = [];
  let open: string[] = [];
  let openedAt = 0;
  let lastEnd = 0;
  for (const line of lines) {
    const text = line.text.replace(/^\[[^\]]*\]$|^\([^)]*\)$/, "").trim();
    if (!text) continue;
    if (open.length && (line.startMs - lastEnd >= PAUSE_MS || line.startMs - openedAt >= LONGEST_PARAGRAPH_MS || (line.startMs - openedAt >= PARAGRAPH_MS && /[.!?]["')\]]?$/.test(open[open.length - 1]!)))) {
      out.push(open.join(" "));
      open = [];
    }
    if (!open.length) openedAt = line.startMs;
    open.push(text);
    lastEnd = line.endMs;
  }
  if (open.length) out.push(open.join(" "));
  return out.join("\n\n").replace(/[ \t]+/g, " ").trim();
}

/** A time in a recording as `m:ss`, or `h:mm:ss` past an hour. */
export function clock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** A running time as `m:ss` or `h:mm:ss`, as a source list shows it (../sources/detail.ts). */
function runningTime(seconds: number | undefined): string | undefined {
  return seconds && seconds > 0 ? clock(seconds * 1000) : undefined;
}

/** The JSON object that follows a marker in a page's script, read to its matching brace. */
function jsonAfter(html: string, marker: RegExp): unknown {
  const found = marker.exec(html);
  if (!found) return undefined;
  const start = found.index + found[0].length;
  if (html[start] !== "{") return undefined;
  let depth = 0;
  let inString = false;
  for (let i = start; i < html.length && i < start + 3_000_000; i++) {
    const ch = html[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function entities(value: string): string {
  return value
    .replace(/&amp;#39;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A video page's captions from this computer's yt-dlp, through the launcher (any site it knows): the address checked
 * first, a reading made of what it found, or undefined (with a note why) so the ladder goes on.
 */
export async function localCaptionsTier(
  local: Pick<LocalTools, "captions"> | undefined,
  sourceURL: string,
  check: (raw: string) => Promise<URL>,
  assetStore: AssetStore | undefined,
  maxTextChars: number,
  known: Partial<Pick<VideoCaptions, "title" | "author" | "durationSeconds" | "description">> = {},
): Promise<{ reading?: ModuleExtraction; note?: string }> {
  if (!local) return {};
  if (!(await check(sourceURL).then(() => true, () => false))) return { note: "The video's address was refused, so it was not sent to yt-dlp" };
  const answer = await local.captions(sourceURL).catch(() => undefined);
  if (answer?.ok && answer.value.segments.length) return { reading: await captionsReading({ ...known, ...answer.value }, sourceURL, "local-captions", assetStore, maxTextChars) };
  return { note: answer?.ok ? "yt-dlp on this computer found no captions" : `Captions from this computer's yt-dlp: ${answer?.message ?? "no answer"}` };
}
