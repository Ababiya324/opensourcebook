import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import sharp from "sharp";
import { recordWebsite, takeScreenshot, validateRecording } from "../src/toolbox/headless.ts";
import { checkUrl, type Web } from "../src/toolbox/net.ts";
import { BOX_TOOLS } from "../src/toolbox/tools.ts";

const chrome = process.env.OPENSOURCEBOOK_CHROME;
const folder = mkdtempSync(join(tmpdir(), "opensourcebook-website-test-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const look = { width: 320, height: 240 };
const html = `<!doctype html><style>html{scroll-behavior:auto}body{margin:0}section{height:600px}#top{background:red}#bottom{background:blue}button{width:150px;height:100px}button:hover{background:lime}</style><section id="top"><button onclick="document.querySelector('#bottom').style.background='lime'">Change</button></section><section id="bottom"></section>`;
// Public fixture addresses resolve normally through the production check. Only the connection is mocked;
// Chrome never connects to a local server, and no address policy is overridden.
const connected: string[] = [];
const web: Web = {
  resolve: async (host) => host === "inside.example" ? ["10.0.0.1"] : ["93.184.216.34"],
  connect: async (url, _init, pin) => {
    assert.equal(pin.address, "93.184.216.34");
    connected.push(url.href);
    if (url.pathname === "/redirect") return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/secret" } });
    const extra = url.pathname === "/requests" ? `<img src="http://192.168.1.1/secret"><iframe src="https://inside.example/secret"></iframe><script>fetch('http://127.0.0.1/secret').catch(()=>{});</script>` : "";
    return new Response(html + extra + (url.pathname === "/tall" ? '<div style="height:10000px"></div>' : ""), { headers: { "content-type": "text/html" } });
  },
};
const pngSize = (file: string) => {
  const bytes = readFileSync(file);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};
async function pixel(file: string) {
  const { data } = await sharp(file).extract({ left: 300, top: 200, width: 1, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return [...data];
}
const browser = { skip: !chrome && "set OPENSOURCEBOOK_CHROME" };

test("screenshots capture a full page with height and device pixel bounds", browser, async () => {
  const full = join(folder, "full.png");
  await takeScreenshot(chrome!, "https://fixture.example/", full, look, web, {}, { fullPage: true });
  assert.deepEqual(pngSize(full), [320, 1200]);
  await takeScreenshot(chrome!, "https://fixture.example/", full, look, web, {}, { fullPage: true, maxHeight: 700 });
  assert.deepEqual(pngSize(full), [320, 700]);
  await takeScreenshot(chrome!, "https://fixture.example/tall", full, { width: 1920, height: 240, scale: 2 }, web, {}, { fullPage: true, maxHeight: 16000 });
  const [w, h] = pngSize(full);
  assert.ok(w! * h! <= 8e6);
  assert.ok(h! > 2000);
});

test("a scrolled screenshot reaches an offset or selector", browser, async () => {
  const shot = join(folder, "scrolled.png");
  await takeScreenshot(chrome!, "https://fixture.example/", shot, look, web);
  assert.deepEqual(await pixel(shot), [255, 0, 0]);
  for (const position of [{ scrollY: 600 }, { selector: "#bottom" }]) {
    await takeScreenshot(chrome!, "https://fixture.example/", shot, look, web, {}, position);
    assert.deepEqual(pngSize(shot), [320, 240]);
    assert.deepEqual(await pixel(shot), [0, 0, 255]);
  }
  await assert.rejects(takeScreenshot(chrome!, "https://fixture.example/", shot, look, web, {}, { selector: "#absent" }), /selector/);
});

test("short recordings capture real click, hover, scroll and wait steps with usable timing manifests", browser, async () => {
  const dir = join(folder, "recording");
  const result = await recordWebsite(chrome!, "https://fixture.example/", dir, look, web, { seconds: 2, steps: [
    { at: 0.2, action: "hover", selector: "button" },
    { at: 0.4, action: "click", selector: "button" },
    { at: 0.8, action: "scroll", selector: "#bottom" },
    { at: 1.2, action: "wait" },
  ] });
  assert.ok(result.frames.length >= 4 && result.frames.length <= 10);
  assert.deepEqual(await pixel(join(dir, result.frames[0]!.file)), [255, 0, 0]);
  assert.deepEqual(await pixel(join(dir, result.frames.at(-1)!.file)), [0, 255, 0]);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "recording.json"), "utf8")), result);
  const concat = readFileSync(join(dir, "frames.ffconcat"), "utf8");
  assert.match(concat, /^ffconcat version 1.0/);
  const durations = [...concat.matchAll(/^duration (.*)$/gm)].map((m) => Number(m[1]));
  assert.ok(Math.abs(durations.reduce((a, b) => a + b, 0) - 2) < 0.0001);
  assert.ok(result.frames.every((f, i) => f.at < 2 && (i === 0 || f.at > result.frames[i - 1]!.at)));
  assert.equal(readdirSync(dir).filter((f) => f.endsWith(".png")).length, result.frames.length);
});

test("recording bounds reject bad durations, steps, selectors and order before starting a browser", async () => {
  for (const seconds of [0, 1, 9, Infinity, NaN, "2"]) {
    await assert.rejects(recordWebsite("unused", "https://fixture.example/", join(folder, "invalid"), look, web, { seconds: seconds as number }), /seconds/);
  }
  for (const steps of [Array.from({ length: 17 }, () => ({ action: "wait", at: 0 })), [{ action: "type", at: 0 }], [{ action: "wait", at: 2 }], [{ action: "wait", at: 1 }, { action: "wait", at: 0 }], [{ action: "click", at: 0 }], [{ action: "hover", at: 0, selector: "" }], [{ action: "scroll", at: 0, scrollY: -1 }], [{ action: "scroll", at: 0 }], [null]]) {
    assert.throws(() => validateRecording({ seconds: 2, steps: steps as never }));
  }
  validateRecording({ seconds: 8, steps: Array.from({ length: 16 }, (_, i) => ({ at: i * 0.4, action: "wait" })) });
  for (const o of [{ maxHeight: 16001 }, { scrollY: Infinity }, { fullPage: true, scrollY: 1 }, { selector: "x", scrollY: 1 }, { fullPage: "yes" }]) {
    await assert.rejects(takeScreenshot("unused", "https://fixture.example/", "unused", look, web, {}, o as never));
  }
  await assert.rejects(takeScreenshot("unused", "https://fixture.example/", "unused", { width: 5000, height: 240 }, web), /width/);
  await assert.rejects(takeScreenshot("unused", "https://fixture.example/", "unused", { width: 1920, height: 1920, scale: 2 }, web), /million pixels/);
  assert.equal(existsSync(join(folder, "invalid")), false);
});

test("localhost and private networks are refused for both capture paths", async () => {
  for (const url of ["http://localhost/", "http://127.0.0.1/", "http://[::1]/", "http://192.168.1.1/", "https://inside.example/", "file:///etc/hosts"]) {
    await assert.rejects(checkUrl(url, web.resolve));
    await assert.rejects(takeScreenshot("unused", url, "unused", look, web));
    await assert.rejects(recordWebsite("unused", url, join(folder, "refused"), look, web, { seconds: 2 }));
  }
});

test("redirects, subresources and frames cannot connect to private networks", browser, async () => {
  connected.length = 0;
  await takeScreenshot(chrome!, "https://fixture.example/requests", join(folder, "requests.png"), look, web);
  await recordWebsite(chrome!, "https://fixture.example/requests", join(folder, "requests-recording"), look, web, { seconds: 2 });
  await takeScreenshot(chrome!, "https://fixture.example/redirect", join(folder, "redirect.png"), look, web).catch(() => undefined);
  assert.ok(connected.includes("https://fixture.example/requests"));
  assert.ok(connected.includes("https://fixture.example/redirect"));
  assert.ok(connected.every((u) => new URL(u).hostname === "fixture.example"), connected.join("\n"));
});

test("failed actions, deadlines and aborts clean up incomplete recordings", browser, async () => {
  const bad = join(folder, "bad-action");
  await assert.rejects(recordWebsite(chrome!, "https://fixture.example/", bad, look, web, { seconds: 2, steps: [{ at: 0, action: "click", selector: "#absent" }] }), /selector/);
  assert.equal(existsSync(bad), false);
  const timed = join(folder, "deadline");
  await assert.rejects(recordWebsite(chrome!, "https://fixture.example/", timed, look, web, { seconds: 8 }, { timeout: 2500 }), /stopped/);
  assert.equal(existsSync(timed), false);
  await assert.rejects(recordWebsite(chrome!, "https://fixture.example/", join(folder, "aborted"), look, web, { seconds: 2 }, { signal: AbortSignal.abort() }), /stopped/);
});

test("the recording tool is offered only with a browser and describes its frame output", () => {
  const tool = BOX_TOOLS.find((t) => t.name === "record_website")!;
  assert.ok(tool);
  assert.equal(tool.available({ web, fetch, env: {} }), false);
  assert.equal(tool.available({ web, fetch, env: {}, chrome: "installed" }), true);
  assert.match(tool.description, /PNG frames/);
  const schema = BOX_TOOLS.find((t) => t.name === "open_page")!.inputSchema;
  for (const key of ["fullPage", "maxHeight", "selector", "scrollY"]) assert.ok(JSON.stringify(schema).includes(`"${key}"`));
});

test("page and recording tools expose captures as credited candidates and keep manifests in work", browser, async () => {
  const { callTool } = await import("../src/tools.ts");
  const { openedDraft } = await import("./fixtures/opened.ts");
  const { silentVoice } = await import("../src/voice.ts");
  const { DEFAULT_LIMITS } = await import("../src/script.ts");
  const ctx: import("../src/tools.ts").ToolContext = {
    folder, draft: openedDraft(), styles: [], voice: silentVoice(),
    request: { id: "website", title: "Website", brief: "Explain the page", assumes: [], frame: { width: 1080, height: 1920 }, targetSeconds: 12, style: "whiteboard", passages: [], limits: DEFAULT_LIMITS },
    step: () => undefined, save: () => undefined,
    toolbox: { web, fetch, chrome, env: {} },
  };
  for (const options of [{ fullPage: true, maxHeight: 700 }, { scrollY: 600 }, { selector: "#bottom" }]) {
    const result = await callTool("open_page", { url: "https://fixture.example/", screenshot: "desktop", ...options }, ctx);
    assert.equal(result.isError, undefined, result.text);
    assert.equal(result.images?.length, 1);
    assert.match(result.text, /Screenshot: c\d+/);
  }
  const result = await callTool("record_website", { url: "https://fixture.example/", seconds: 2, steps: [{ at: 0.5, action: "scroll", scrollY: 600 }] }, ctx);
  assert.equal(result.isError, undefined, result.text);
  assert.match(result.text, /frames.ffconcat/);
  assert.equal(result.images?.length, 3);
  const candidates = Object.values(ctx.draft.pictures!.candidates);
  assert.ok(candidates.some((c) => c.kind === "frame" && c.file?.startsWith("work/") && c.origin.page === "https://fixture.example/"));
  const before = readdirSync(join(folder, "work"));
  const refused = await callTool("record_website", { url: "http://localhost/", seconds: 2 }, ctx);
  assert.equal(refused.isError, true);
  assert.deepEqual(readdirSync(join(folder, "work")), before);
});

test("address lookup and a missing browser fail within the call deadline", async () => {
  const slow = { ...web, resolve: async () => new Promise<string[]>(() => undefined) };
  const started = Date.now();
  await assert.rejects(takeScreenshot("unused", "https://fixture.example/", "unused", look, slow, { timeout: 50 }), /stopped/);
  assert.ok(Date.now() - started < 2000);
  await assert.rejects(takeScreenshot(join(folder, "missing-browser"), "https://fixture.example/", "unused", look, web, { timeout: 1000 }), /did not start/);
});
