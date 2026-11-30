/**
 * Drives the headless Chrome over its DevTools socket: open a page, wait for it, take a screenshot, print a PDF or read
 * the HTML after its scripts ran. Chrome's one-shot flags (--screenshot, --print-to-pdf, --dump-dom) do not exit on
 * every build (Chrome 157's headless shell on a Mac stays alive after the page is ready and never writes), so nothing
 * here relies on them. Every call has a time limit, and the browser (with its own throwaway profile and a port Chrome
 * picks itself) is always killed when the call ends, so a broken earlier run cannot get in the way of the next.
 *
 * Chrome never reaches the network itself. Every request a page makes (the page, its pictures, scripts, styles,
 * frames, its scripts' own fetches, workers, redirects) is paused through the DevTools protocol, its address checked
 * like any other toolbox address (`checkUrl`), fetched here at the checked address and handed back to Chrome; a
 * request whose address fails, or anything that goes wrong on the way, is refused. Redirects come back to Chrome as
 * they are, so the next hop is paused and checked too. WebSockets do not pass through that pause, so Chrome is
 * started with every host mapped to "not found": it never needs to find one itself, and a socket it might open on
 * its own (a WebSocket from a page or a worker, written with a name or an address, a preconnect) finds no host.
 * Only http and https pages are opened.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkUrl, readLimited, type Web } from "./net.ts";

export interface Look {
  width: number;
  height: number;
  /** Device pixels per page pixel. */
  scale?: number;
}

export interface Limits {
  /** Whole call, in milliseconds. */
  timeout?: number;
  signal?: AbortSignal;
}

/** Time the scripts of a page get after it has loaded, to build what they build. */
const SETTLE_MS = 1_500;
const DEFAULT_TIMEOUT = 45_000;
/** The most one thing on a page may be, a picture or a script. */
const MAX_RESOURCE = 25e6;

/**
 * How Chrome is started, past the usual: every host it would connect to itself is "not found" (IP addresses too:
 * every request is fetched here, so it needs none; this is what stops WebSockets), WebRTC may only go through a
 * proxy, which it has none of, and it makes no requests of its own.
 */
const LOCKED = ["--host-resolver-rules=MAP * ~NOTFOUND", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-pings"];
/** Request headers Chrome sends that are about its own connection, not the request. */
const CONNECTION_HEADERS = new Set(["host", "connection", "keep-alive", "accept-encoding", "content-length", "transfer-encoding", "upgrade", "proxy-connection"]);

interface Cdp {
  send(method: string, params?: object): Promise<any>;
  once(method: string, ms: number): Promise<void>;
}

/** Runs `use` on a page opened at `url`; the browser is gone when it returns or fails. */
async function withPage<T>(chrome: string, url: string, look: Look, web: Web, limits: Limits, use: (cdp: Cdp) => Promise<T>): Promise<T> {
  validateLook(look);
  const timeout = Math.min(limits.timeout ?? DEFAULT_TIMEOUT, DEFAULT_TIMEOUT);
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, ...(limits.signal ? [limits.signal] : [])]);
  if (signal.aborted) throw new Error("stopped");
  const started = Date.now();
  if (url !== "about:blank") {
    let cancel: () => void = () => undefined;
    let checkTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        checkUrl(url, web.resolve, web.allows),
        new Promise<never>((_, reject) => {
          cancel = () => reject(new Error("stopped"));
          signal.addEventListener("abort", cancel, { once: true });
          checkTimer = setTimeout(() => reject(new Error("The website address check took too long and was stopped.")), Math.max(1, timeout - (Date.now() - started)));
        }),
      ]);
    } finally {
      clearTimeout(checkTimer);
      signal.removeEventListener("abort", cancel);
    }
  }
  if (signal.aborted) throw new Error("stopped");
  const cleanups: (() => void)[] = [];
  const profile = mkdtempSync(join(tmpdir(), "opensourcebook-chrome-"));
  const args = ["--headless", "--hide-scrollbars", "--mute-audio", "--disable-gpu", "--no-first-run", "--disable-extensions", "--no-default-browser-check", `--user-data-dir=${profile}`, "--remote-debugging-port=0", ...LOCKED, ...(process.platform === "linux" ? ["--no-sandbox"] : []), "about:blank"];
  const child = spawn(chrome, args, { stdio: ["ignore", "ignore", "pipe"], detached: process.platform !== "win32" });
  let ws: WebSocket | undefined;
  let stop: (e: Error) => void = () => undefined;
  const failed = new Promise<never>((_, reject) => (stop = reject));
  void failed.catch(() => undefined);
  const timer = setTimeout(() => stop(new Error(`headless Chrome took more than ${Math.round(timeout / 1000)} seconds on ${url} and was stopped`)), Math.max(1, timeout - (Date.now() - started)));
  const onAbort = () => stop(new Error("stopped"));
  limits.signal?.addEventListener("abort", onAbort, { once: true });
  child.once("error", (e) => stop(new Error(`headless Chrome did not start: ${e.message}`)));
  child.once("exit", (code, sig) => stop(new Error(`headless Chrome closed early (${sig ?? `exit ${code}`})`)));
  const kill = () => {
    try {
      if (!child.pid) return;
      if (process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
      else child.kill("SIGKILL");
    } catch {
      /* already gone */
    }
  };
  try {
    if (limits.signal?.aborted) throw new Error("stopped");
    const endpoint = new Promise<string>((resolve) => {
      let seen = "";
      child.stderr!.on("data", (d: Buffer) => {
        seen += d.toString();
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(seen);
        if (m) resolve(m[1]!);
      });
    });
    const work = (async () => {
      ws = new WebSocket(await endpoint);
      await new Promise<void>((resolve, reject) => {
        ws!.addEventListener("open", () => resolve(), { once: true });
        ws!.addEventListener("error", () => reject(new Error("could not reach headless Chrome")), { once: true });
      });
      let id = 0;
      const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
      signal.addEventListener("abort", () => {
        for (const w of waiting.values()) w.no(new Error("stopped"));
        waiting.clear();
      }, { once: true });
      const listeners: { method: string; fire: () => void }[] = [];
      let session = "";
      const raw = (method: string, params: object = {}, sessionId?: string) =>
        new Promise<any>((ok, no) => {
          if (signal.aborted) return no(new Error("stopped"));
          const n = ++id;
          waiting.set(n, { ok, no });
          ws!.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
        });
      let landed = false;
      const pass = passer(web, signal, raw, () => landed);
      ws.addEventListener("message", (e) => {
        const m = JSON.parse(String(e.data));
        if (m.id !== undefined) {
          const w = waiting.get(m.id);
          waiting.delete(m.id);
          if (m.error) w?.no(new Error(`${m.error.message}`));
          else w?.ok(m.result);
        } else if (m.method === "Fetch.requestPaused") {
          void pass(m.params, m.sessionId);
        } else if (m.method) {
          for (const l of listeners.filter((x) => x.method === m.method)) l.fire();
        }
      });
      const cdp: Cdp = {
        send: (method, params) => raw(method, params, session),
        once: (method, ms) =>
          new Promise<void>((resolve) => {
            const done = () => {
              clearTimeout(eventTimer);
              const i = listeners.indexOf(l);
              if (i >= 0) listeners.splice(i, 1);
              resolve();
            };
            const l = { method, fire: done };
            const eventTimer = setTimeout(done, ms);
            listeners.push(l);
            cleanups.push(done);
          }),
      };
      // Paused for the whole browser, so frames, workers and service workers in other processes are paused too.
      await raw("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
      const { targetId } = await raw("Target.createTarget", { url: "about:blank" });
      session = (await raw("Target.attachToTarget", { targetId, flatten: true })).sessionId;
      await cdp.send("Page.enable");
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: look.width, height: look.height, deviceScaleFactor: look.scale ?? 1, mobile: false });
      const loaded = cdp.once("Page.loadEventFired", Math.max(5_000, timeout - 15_000));
      const nav = await cdp.send("Page.navigate", { url });
      if (nav.errorText) throw new Error(`Chrome could not open ${url}: ${nav.errorText}`);
      landed = true;
      await loaded;
      await new Promise((r) => setTimeout(r, SETTLE_MS));
      if (signal.aborted) throw new Error("stopped");
      return use(cdp);
    })();
    return await Promise.race([work, failed]);
  } finally {
    controller.abort();
    for (const cleanup of cleanups) cleanup();
    clearTimeout(timer);
    limits.signal?.removeEventListener("abort", onAbort);
    try {
      ws?.close();
    } catch {
      /* closed */
    }
    kill();
    rmSync(profile, { recursive: true, force: true });
  }
}

/**
 * Answers each request Chrome pauses: an http(s) address that passes the check is fetched here at the checked address
 * (no redirect followed: Chrome gets the redirect, and the next hop is paused in turn); anything else is refused.
 * Once the page has opened, a refused page load (a script sending the page elsewhere) is answered "no content", so
 * the page stays where it is and can still be read; before that, the opening itself fails.
 */
function passer(web: Web, signal: AbortSignal | undefined, send: (method: string, params: object, sessionId?: string) => Promise<any>, landed: () => boolean) {
  return async (p: { requestId: string; resourceType?: string; request: { url: string; method: string; headers?: Record<string, string>; postData?: string; hasPostData?: boolean } }, sessionId?: string) => {
    try {
      const { request } = p;
      if (request.hasPostData && request.postData === undefined) throw new Error("a request body Chrome did not hand over");
      const at = await checkUrl(request.url, web.resolve, web.allows);
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(request.headers ?? {})) if (!CONNECTION_HEADERS.has(k.toLowerCase())) headers[k] = v;
      const res = await web.connect(at.url, { method: request.method, headers, redirect: "manual", signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]), ...(request.postData !== undefined ? { body: request.postData } : {}) }, at);
      const body = await readLimited(res, MAX_RESOURCE, at.url.hostname);
      const responseHeaders: { name: string; value: string }[] = [];
      res.headers.forEach((value, name) => {
        if (name !== "content-length" && name !== "content-encoding" && name !== "transfer-encoding") responseHeaders.push({ name, value });
      });
      await send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: res.status, responseHeaders, body: body.toString("base64") }, sessionId);
    } catch {
      const stay = p.resourceType === "Document" && landed();
      await send(stay ? "Fetch.fulfillRequest" : "Fetch.failRequest", stay ? { requestId: p.requestId, responseCode: 204, responseHeaders: [] } : { requestId: p.requestId, errorReason: "BlockedByClient" }, sessionId).catch(() => undefined);
    }
  };
}

/** Capture bounds are CSS pixels; output is also limited to 8 million device pixels. */
export interface ScreenshotOptions {
  fullPage?: boolean;
  /** Maximum full-page height, default 8000, at most 16000 CSS pixels. */
  maxHeight?: number;
  scrollY?: number;
  selector?: string;
}

function numberIn(value: unknown, min: number, max: number, name: string): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error(`${name} must be between ${min} and ${max}.`);
}

function validateLook(look: Look) {
  numberIn(look.width, 1, 1920, "width");
  numberIn(look.height, 1, 1920, "height");
  numberIn(look.scale ?? 1, 1, 2, "scale");
  if (look.width * look.height * (look.scale ?? 1) ** 2 > 8e6) throw new Error("The viewport exceeds 8 million pixels.");
  if (!Number.isInteger(look.width) || !Number.isInteger(look.height)) throw new Error("Viewport dimensions must be integers.");
}

function validatePosition(o: ScreenshotOptions) {
  if (o.fullPage !== undefined && typeof o.fullPage !== "boolean") throw new Error("fullPage must be a boolean.");
  if (o.maxHeight !== undefined) numberIn(o.maxHeight, 1, 16000, "maxHeight");
  if (o.scrollY !== undefined) numberIn(o.scrollY, 0, 100000, "scrollY");
  if (o.selector !== undefined && (typeof o.selector !== "string" || !o.selector.trim() || o.selector.length > 500)) throw new Error("selector must contain 1–500 characters.");
  if (o.selector !== undefined && o.scrollY !== undefined) throw new Error("Choose selector or scrollY.");
  if (o.fullPage && (o.selector !== undefined || o.scrollY !== undefined)) throw new Error("Choose fullPage or a scroll position.");
}

async function evaluate(c: Cdp, expression: string) {
  const r = await c.send("Runtime.evaluate", { expression, returnByValue: true });
  if (r.exceptionDetails) throw new Error("The page action failed: check that the selector is valid and present.");
  return r.result?.value;
}

async function position(c: Cdp, o: ScreenshotOptions) {
  if (o.selector !== undefined) await evaluate(c, `(() => { const e = document.querySelector(${JSON.stringify(o.selector)}); if (!e) throw Error('No matching element'); e.scrollIntoView({block:'start',behavior:'instant'}); })()`);
  else if (o.scrollY !== undefined) await evaluate(c, `window.scrollTo({top:${o.scrollY},behavior:'instant'})`);
}

/** A viewport, scrolled viewport, or bounded full-page PNG written to `out`. */
export async function takeScreenshot(chrome: string, url: string, out: string, look: Look, web: Web, limits: Limits = {}, options: ScreenshotOptions = {}): Promise<void> {
  validatePosition(options);
  await withPage(chrome, url, look, web, limits, async (c) => {
    await position(c, options);
    const height = options.fullPage ? Math.max(1, Math.min(await evaluate(c, "Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0)"), options.maxHeight ?? 8000, Math.floor(8e6 / (look.width * (look.scale ?? 1) ** 2)))) : look.height;
    const { data } = await c.send("Page.captureScreenshot", { format: "png", ...(options.fullPage ? { captureBeyondViewport: true, clip: { x: 0, y: 0, width: look.width, height, scale: 1 } } : {}) });
    writeFileSync(out, Buffer.from(data, "base64"));
  });
}

export type WebsiteStep = { at: number } & (
  | { action: "wait" }
  | { action: "scroll"; scrollY?: number; selector?: string }
  | { action: "click" | "hover"; selector: string }
);
export interface RecordingOptions {
  /** Seconds of real page use, from 2 to 8. */
  seconds: number;
  steps?: WebsiteStep[];
}

export function validateRecording(o: RecordingOptions): void {
  numberIn(o.seconds, 2, 8, "seconds");
  if (o.steps !== undefined && !Array.isArray(o.steps)) throw new Error("steps must be an array.");
  if ((o.steps?.length ?? 0) > 16) throw new Error("At most 16 steps can be recorded.");
  let previous = 0;
  for (const step of o.steps ?? []) {
    if (!step || typeof step !== "object") throw new Error("Each step must be an object.");
    numberIn(step.at, previous, o.seconds - 0.2, "step.at");
    previous = step.at;
    if (!["wait", "scroll", "click", "hover"].includes(step.action)) throw new Error("Use wait, scroll, click or hover.");
    if (step.action === "scroll") {
      validatePosition(step);
      if (step.scrollY === undefined && step.selector === undefined) throw new Error("A scroll needs scrollY or selector.");
    }
    if (step.action === "click" || step.action === "hover") {
      validatePosition({ selector: step.selector });
      if (step.selector === undefined) throw new Error("An action needs a selector.");
    }
  }
}

/** A real-time PNG sequence with actual frame times and an ffmpeg concat manifest; no audio is recorded. */
export async function recordWebsite(chrome: string, url: string, outDir: string, look: Look, web: Web, options: RecordingOptions, limits: Limits = {}) {
  validateRecording(options);
  const frames: { file: string; at: number }[] = [];
  let created = false;
  try {
    await withPage(chrome, url, look, web, limits, async (c) => {
      mkdirSync(outDir, { recursive: false });
      created = true;
      const start = performance.now();
      let next = 0;
      for (let i = 0; i < Math.ceil(options.seconds * 5); i++) {
        const delay = start + i * 200 - performance.now();
        if (delay > 0) await new Promise((r) => setTimeout(r, delay));
        if (performance.now() - start >= options.seconds * 1000) break;
        while (next < (options.steps?.length ?? 0) && options.steps![next]!.at <= (performance.now() - start) / 1000) {
          const step = options.steps![next++]!;
          if (step.action === "scroll") await position(c, step);
          if (step.action === "click" || step.action === "hover") {
            const point = await evaluate(c, `(() => { const e = document.querySelector(${JSON.stringify(step.selector)}); if (!e) throw Error('No matching element'); e.scrollIntoView({block:'center',behavior:'instant'}); const r = e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
            await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
            if (step.action === "click") {
              await c.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
              await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
            }
          }
        }
        const at = (performance.now() - start) / 1000;
        if (at >= options.seconds) break;
        const { data } = await c.send("Page.captureScreenshot", { format: "png" });
        const file = `frame-${String(frames.length).padStart(3, "0")}.png`;
        writeFileSync(join(outDir, file), Buffer.from(data, "base64"));
        frames.push({ file, at });
      }
    });
    if (!frames.length) throw new Error("No website frames were captured.");
    const recording = { url, seconds: options.seconds, width: look.width * (look.scale ?? 1), height: look.height * (look.scale ?? 1), frames };
    writeFileSync(join(outDir, "recording.json"), JSON.stringify(recording, null, 2));
    const concat = frames.flatMap((frame, i) => [`file '${frame.file}'`, `duration ${((frames[i + 1]?.at ?? options.seconds) - frame.at + (i === 0 ? frame.at : 0)).toFixed(6)}`]);
    writeFileSync(join(outDir, "frames.ffconcat"), ["ffconcat version 1.0", ...concat, `file '${frames.at(-1)!.file}'`, ""].join("\n"));
    return recording;
  } catch (e) {
    // Only remove a directory this call created.
    if (created) rmSync(outDir, { recursive: true, force: true });
    throw e;
  }
}

/** The page printed as a PDF, written to `out`. */
export async function printPdf(chrome: string, url: string, out: string, web: Web, limits: Limits = {}): Promise<void> {
  const { data } = await withPage(chrome, url, { width: 1024, height: 768 }, web, limits, (c) => c.send("Page.printToPDF", { printBackground: true, displayHeaderFooter: false }));
  writeFileSync(out, Buffer.from(data, "base64"));
}

/** The page's HTML after its scripts ran. */
export async function pageHtml(chrome: string, url: string, look: Look, web: Web, limits: Limits = {}): Promise<string> {
  const r = await withPage(chrome, url, look, web, limits, (c) => c.send("Runtime.evaluate", { expression: "document.documentElement.outerHTML", returnByValue: true }));
  return String(r.result?.value ?? "");
}
