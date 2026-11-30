/**
 * Reading tools on this computer, as the launcher runs them for the engine (cli/local-tools.ts): opening a page built
 * by scripts in a browser, reading the text in a picture or a scanned PDF, turning speech into text, and a video
 * site's captions. The local runtime the engine runs in cannot start a program, so the launcher answers on 127.0.0.1
 * with the engine's own files token, beside this computer's files (local-files.ts). Every tool is optional: the
 * launcher says in plain words when one is not on this computer, and the reading that asked goes on without it.
 *
 *   POST /tools/render       { url } -> { html }
 *   POST /tools/ocr          the file's bytes (a picture or a PDF) -> { pages: string[], tool }
 *   POST /tools/transcribe   the file's bytes (sound or video) -> { text, segments: [{ startMs, endMs, text }], language?, tool }
 *   POST /tools/captions     { url } -> { title?, author?, durationSeconds?, description?, segments, automatic?, language?, tool }
 *
 * A tool that is not there answers 501 { error: "no_tool", message }.
 */
import { isLoopback } from "./chat/agent/connector";
import type { FetchLike } from "./types";

/** One stretch of speech with when it is said. */
export interface TimedLine {
  startMs: number;
  endMs: number;
  text: string;
}

export interface ReadPictures {
  /** The text of each page (one entry for a picture), in order. */
  pages: string[];
  /** Which program read it, for the logs. */
  tool: string;
}

export interface Transcript {
  text: string;
  segments: TimedLine[];
  language?: string;
  tool: string;
}

export interface VideoCaptions {
  title?: string;
  author?: string;
  durationSeconds?: number;
  description?: string;
  segments: TimedLine[];
  /** Captions made by the site's own speech recognition, not by a person. */
  automatic?: boolean;
  language?: string;
  tool: string;
}

/** What a tool gave, or why not: `missing` when it is not on this computer, with the launcher's plain words. */
export type ToolAnswer<T> = { ok: true; value: T } | { ok: false; missing: boolean; message: string };

/** What the engine may ask of this computer's reading tools; a fake stands in for it in tests. */
export interface LocalTools {
  /** The page's HTML once its scripts ran, or undefined when no browser could open it. */
  render(url: string): Promise<string | undefined>;
  ocr(bytes: ArrayBuffer, contentType: string): Promise<ToolAnswer<ReadPictures>>;
  transcribe(bytes: ArrayBuffer, contentType: string, filename?: string): Promise<ToolAnswer<Transcript>>;
  captions(url: string): Promise<ToolAnswer<VideoCaptions>>;
}

/**
 * How long each tool may take: a page settles in seconds, speech on a computer's own processor takes minutes. Each
 * stays under the ten minutes after which a reading is taken for abandoned and may be taken over (sources/service.ts).
 */
export const TOOL_TIMEOUT_MS = {
  render: 60_000,
  ocr: 5 * 60_000,
  transcribe: 9 * 60_000,
  captions: 3 * 60_000,
} as const;

export class LocalToolsClient implements LocalTools {
  constructor(
    private readonly config: { url: string; token: string },
    private readonly fetchImpl: FetchLike,
  ) {}

  async render(url: string): Promise<string | undefined> {
    const answer = await this.call<{ html?: unknown }>("/tools/render", jsonBody({ url }), TOOL_TIMEOUT_MS.render);
    return answer.ok && typeof answer.value.html === "string" && answer.value.html.trim() ? answer.value.html : undefined;
  }

  async ocr(bytes: ArrayBuffer, contentType: string): Promise<ToolAnswer<ReadPictures>> {
    const answer = await this.call<{ pages?: unknown; tool?: unknown }>("/tools/ocr", { body: bytes, headers: { "content-type": contentType } }, TOOL_TIMEOUT_MS.ocr);
    if (!answer.ok) return answer;
    const pages = Array.isArray(answer.value.pages) ? answer.value.pages.map((page) => (typeof page === "string" ? page : "")) : [];
    return { ok: true, value: { pages, tool: str(answer.value.tool) ?? "ocr" } };
  }

  async transcribe(bytes: ArrayBuffer, contentType: string, filename?: string): Promise<ToolAnswer<Transcript>> {
    const headers: Record<string, string> = { "content-type": contentType };
    if (filename) headers["x-file-name"] = encodeURIComponent(filename);
    const answer = await this.call<{ text?: unknown; segments?: unknown; language?: unknown; tool?: unknown }>("/tools/transcribe", { body: bytes, headers }, TOOL_TIMEOUT_MS.transcribe);
    if (!answer.ok) return answer;
    const segments = timedLines(answer.value.segments);
    const text = str(answer.value.text) ?? segments.map((line) => line.text).join(" ");
    const language = str(answer.value.language);
    return { ok: true, value: { text, segments, ...(language ? { language } : {}), tool: str(answer.value.tool) ?? "speech" } };
  }

  async captions(url: string): Promise<ToolAnswer<VideoCaptions>> {
    const answer = await this.call<Record<string, unknown>>("/tools/captions", jsonBody({ url }), TOOL_TIMEOUT_MS.captions);
    if (!answer.ok) return answer;
    const v = answer.value;
    const duration = typeof v.durationSeconds === "number" && Number.isFinite(v.durationSeconds) ? v.durationSeconds : undefined;
    return {
      ok: true,
      value: {
        ...(str(v.title) ? { title: str(v.title)! } : {}),
        ...(str(v.author) ? { author: str(v.author)! } : {}),
        ...(duration !== undefined ? { durationSeconds: duration } : {}),
        ...(str(v.description) ? { description: str(v.description)! } : {}),
        segments: timedLines(v.segments),
        ...(v.automatic === true ? { automatic: true } : {}),
        ...(str(v.language) ? { language: str(v.language)! } : {}),
        tool: str(v.tool) ?? "captions",
      },
    };
  }

  private async call<T>(path: string, init: { body: BodyInit; headers: Record<string, string> }, timeoutMs: number): Promise<ToolAnswer<T>> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.url.replace(/\/$/, "")}${path}`, {
        method: "POST",
        headers: { "x-files-token": this.config.token, ...init.headers },
        body: init.body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { ok: false, missing: false, message: "Open Sourcebook's launcher on this computer did not answer in time." };
    }
    let said: Record<string, unknown> = {};
    try {
      said = (await response.json()) as Record<string, unknown>;
    } catch {
      // Said below in general words.
    }
    if (response.ok) return { ok: true, value: said as T };
    // An older launcher has no tools at all: the same as a tool that is not there.
    const missing = response.status === 501 || response.status === 404 || said.error === "no_tool";
    return { ok: false, missing, message: str(said.message) ?? `The tool on this computer answered ${response.status}.` };
  }
}

/** The launcher's reading tools, when the engine runs on this computer with it (the same address and token as its files). */
export function localToolsFromEnv(env: { LOCAL_FILES_URL?: string; LOCAL_FILES_TOKEN?: string }, fetchImpl: FetchLike): LocalTools | undefined {
  const url = env.LOCAL_FILES_URL?.trim();
  const token = env.LOCAL_FILES_TOKEN?.trim();
  if (!url || !token || !isLoopback(url)) return undefined;
  return new LocalToolsClient({ url, token }, fetchImpl);
}

/** Lines of speech in order, each with text and sane times; anything else is dropped. */
export function timedLines(value: unknown): TimedLine[] {
  if (!Array.isArray(value)) return [];
  const out: TimedLine[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const { startMs, endMs, text } = item as Record<string, unknown>;
    if (typeof text !== "string" || !text.trim()) continue;
    const start = typeof startMs === "number" && Number.isFinite(startMs) && startMs >= 0 ? Math.round(startMs) : undefined;
    if (start === undefined) continue;
    const end = typeof endMs === "number" && Number.isFinite(endMs) && endMs >= start ? Math.round(endMs) : start;
    out.push({ startMs: start, endMs: end, text: text.replace(/\s+/g, " ").trim() });
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

function jsonBody(value: unknown): { body: string; headers: Record<string, string> } {
  return { body: JSON.stringify(value), headers: { "content-type": "application/json" } };
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
