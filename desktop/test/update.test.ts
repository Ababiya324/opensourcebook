import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { checkAndDownload, compareVersions, counterLatestUrl, desktopView, findLatest, firstLine, forgetFound, noteLines, pendingUpdate, planStart, releaseFrom, versionLabel } from "../src/update.ts";

beforeEach(() => forgetFound());

test("versions compare by number, with or without a v", () => {
  assert.ok(compareVersions("v0.2.1", "0.2.0") > 0);
  assert.ok(compareVersions("0.10.0", "0.9.9") > 0);
  assert.equal(compareVersions("0.2.0", "v0.2.0"), 0);
  assert.ok(compareVersions("nonsense", "0.0.1") < 0);
});

const carried = { version: "0.2.0", commit: "aaa" };

test("the first start puts the carried version in place", () => {
  assert.deepEqual(planStart(undefined, carried, undefined), { kind: "carried", version: carried });
});

test("a newer downloaded version is put in place at the next start", () => {
  const pending = { version: "0.2.1" };
  assert.deepEqual(planStart({ ...carried, source: "carried" }, carried, pending), { kind: "pending", version: pending });
  assert.deepEqual(planStart(undefined, carried, pending), { kind: "pending", version: pending });
});

test("nothing changes when what is in place is the newest", () => {
  assert.deepEqual(planStart({ ...carried, source: "carried" }, carried, undefined), { kind: "keep" });
  assert.deepEqual(planStart({ version: "0.2.1", source: "release" }, carried, undefined), { kind: "keep" });
  assert.deepEqual(planStart({ version: "0.2.1", source: "release" }, carried, { version: "0.2.1" }), { kind: "keep" });
});

test("a newer app brings its own newer version, over an older waiting download", () => {
  const newer = { version: "0.3.0", commit: "bbb" };
  assert.deepEqual(planStart({ version: "0.2.1", source: "release" }, newer, { version: "0.2.2" }), { kind: "carried", version: newer });
});

test("an app built again from newer files replaces the same version it put there, never a downloaded one", () => {
  const rebuilt = { version: "0.2.0", commit: "ccc" };
  assert.equal(planStart({ ...carried, source: "carried" }, rebuilt, undefined).kind, "carried");
  assert.equal(planStart({ version: "0.2.0", commit: "zzz", source: "release" }, rebuilt, undefined).kind, "keep");
});

test("a release is read from GitHub's answer: its own archive first, else its source archive", () => {
  const base = { tag_name: "v0.2.1", body: "## What changed\n\n- **Videos** start faster.", tarball_url: "https://api.github.com/repos/o/r/tarball/v0.2.1" };
  assert.deepEqual(releaseFrom(base), { version: "0.2.1", archive: base.tarball_url, notes: "What changed", details: ["What changed", "Videos start faster."] });
  assert.equal(releaseFrom({ ...base, html_url: "https://github.com/o/r/releases/tag/v0.2.1" })?.link, "https://github.com/o/r/releases/tag/v0.2.1");
  assert.equal(releaseFrom({ ...base, html_url: "javascript:alert(1)" })?.link, undefined);
  const withAsset = { ...base, assets: [{ name: "opensourcebook-app.tar.gz", browser_download_url: "https://github.com/o/r/releases/download/v0.2.1/opensourcebook-app.tar.gz" }] };
  assert.equal(releaseFrom(withAsset)?.archive, withAsset.assets[0]!.browser_download_url);
  assert.equal(releaseFrom({ ...base, draft: true }), undefined);
  assert.equal(releaseFrom({ ...base, tag_name: "latest" }), undefined);
  assert.equal(releaseFrom({ ...base, tarball_url: "http://plain" }), undefined);
});

test("the first line of notes says something, without Markdown", () => {
  assert.equal(firstLine("\n# \n- *Faster* `videos`\n"), "Faster videos");
  assert.equal(firstLine(""), undefined);
});

test("a release's notes become plain lines: headings and items, links as their words, rules dropped, a long one cut", () => {
  assert.deepEqual(noteLines("## 0.3.0\n\n**What it makes**\n\n- **Videos.** Drawn [scene by scene](https://x).\n1. First\n---\n> A quote\n"), ["0.3.0", "What it makes", "Videos. Drawn scene by scene.", "First", "A quote"]);
  assert.deepEqual(noteLines(undefined), []);
  const long = noteLines(Array.from({ length: 50 }, (_, i) => `- line ${i}`).join("\n"), 3);
  assert.deepEqual(long, ["line 0", "line 1", "line 2", "…"]);
});

test("the newest release: found, none yet, or why GitHub could not be asked", async () => {
  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  const found = await findLatest("o/r", answer(200, { tag_name: "v0.3.0", body: "- New.", tarball_url: "https://api.github.com/repos/o/r/tarball/v0.3.0" }));
  assert.equal(found.release?.version, "0.3.0");
  assert.deepEqual(found.release?.details, ["New."]);
  assert.deepEqual(await findLatest("o/r", answer(404, {})), {});
  assert.match((await findLatest("o/r", answer(403, {}))).failed ?? "", /said 403/);
  const offline = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  assert.match((await findLatest("o/r", offline)).failed ?? "", /Could not reach GitHub/);
});

test("what the window is told: the version in place, a newer release with its notes, and only then Update and restart", () => {
  const installed = { version: "0.2.0", commit: "abcdef1234" };
  assert.equal(versionLabel(installed), "0.2.0 (abcdef1)");
  assert.equal(versionLabel(undefined), "unknown");
  assert.deepEqual(desktopView(installed, { state: "idle" }), { kind: "desktop", version: "0.2.0", current: "0.2.0 (abcdef1)", state: "idle", canUpdate: false, auto: true });
  const release = { version: "0.3.0", archive: "https://x", notes: "New.", details: ["New.", "Faster."], link: "https://github.com/o/r/releases/tag/v0.3.0" };
  const available = desktopView(installed, { state: "available", release, checkedAt: "2026-12-01T00:00:00.000Z" });
  assert.equal(available.state, "available");
  assert.equal(available.canUpdate, true);
  assert.deepEqual(available.latest, { version: "0.3.0", label: "0.3.0", notes: ["New.", "Faster."], link: "https://github.com/o/r/releases/tag/v0.3.0" });
  // Once the new version is in place, the same release is no longer newer.
  const after = desktopView({ version: "0.3.0" }, { state: "available", release });
  assert.equal(after.state, "current");
  assert.equal(after.latest, undefined);
  assert.equal(after.canUpdate, false);
  const offline = desktopView(installed, { state: "failed", message: "Could not reach GitHub." });
  assert.equal(offline.message, "Could not reach GitHub.");
  assert.equal(offline.canUpdate, false);
  const updating = desktopView(installed, { state: "updating", release });
  assert.equal(updating.canUpdate, false);
  const stopped = desktopView(installed, { state: "available", release, run: { state: "failed", at: "2026-12-01T00:00:00.000Z", message: "The new version could not be downloaded." } });
  assert.equal(stopped.run?.message, "The new version could not be downloaded.");
});

function fakeFetch(release: unknown, archive = "the archive") {
  const asked: string[] = [];
  const impl = (async (url: string | URL) => {
    asked.push(String(url));
    if (/\/releases\/(latest|tags\/)|\/v1\/latest/.test(String(url))) return new Response(JSON.stringify(release), { status: 200 });
    return new Response(archive, { status: 200 });
  }) as typeof fetch;
  return { impl, asked };
}

const TARBALL = "https://api.github.com/repos/o/r/tarball/v0.2.1";
const release = { tag_name: "v0.2.1", body: "Faster videos.", tarball_url: TARBALL };

test("a newer release is downloaded into updates/ and waits there", async () => {
  const updates = join(mkdtempSync(join(tmpdir(), "osb-desktop-")), "updates");
  const { impl, asked } = fakeFetch(release);
  const waiting = await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.0" }, fetchImpl: impl });
  assert.deepEqual(waiting, { version: "0.2.1", notes: "Faster videos." });
  assert.deepEqual(asked, [counterLatestUrl("0.2.0"), "https://api.github.com/repos/o/r/releases/tags/v0.2.1", TARBALL]);
  const pending = pendingUpdate(updates);
  assert.equal(pending?.version, "0.2.1");
  assert.equal(readFileSync(pending!.archive, "utf8"), "the archive");
  assert.ok(!existsSync(join(updates, "next.tar.gz.part")));
  // Asked again, the same version is not downloaded twice.
  forgetFound();
  const again = fakeFetch(release);
  assert.equal(await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.0" }, fetchImpl: again.impl }), undefined);
  assert.equal(again.asked.length, 2);
});

test("nothing is downloaded when the release is not newer, or the answer is not there", async () => {
  const updates = join(mkdtempSync(join(tmpdir(), "osb-desktop-")), "updates");
  const same = fakeFetch(release);
  assert.equal(await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.1" }, fetchImpl: same.impl }), undefined);
  assert.equal(same.asked.length, 1);
  const offline = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  assert.equal(await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.0" }, fetchImpl: offline }), undefined);
  assert.equal(pendingUpdate(updates), undefined);
});

test("a waiting note without its archive is no update", () => {
  const updates = mkdtempSync(join(tmpdir(), "osb-desktop-"));
  writeFileSync(join(updates, "next.json"), JSON.stringify({ version: "0.2.1" }));
  assert.equal(pendingUpdate(updates), undefined);
});

test("each system selects its own installer and most specific archive", async () => {
  const { archiveAssetFor, installerAssetFor } = await import("../src/update.ts");
  const asset = (name: string) => ({ name, browser_download_url: `https://github.com/o/r/releases/download/v0.2.1/${name}` });
  const assets = [
    asset("Open-Sourcebook-mac-x64.dmg"), asset("Open-Sourcebook-mac-arm64.dmg"),
    asset("Open-Sourcebook-win-x64.exe"), asset("Open-Sourcebook-linux-x64.AppImage"),
    asset("opensourcebook-app.tar.gz"), asset("opensourcebook-app-darwin.tar.gz"),
    asset("opensourcebook-app-darwin-arm64.tar.gz"),
  ];
  for (const [platform, arch, name] of [
    ["darwin", "arm64", "Open-Sourcebook-mac-arm64.dmg"], ["darwin", "x64", "Open-Sourcebook-mac-x64.dmg"],
    ["win32", "x64", "Open-Sourcebook-win-x64.exe"], ["linux", "x64", "Open-Sourcebook-linux-x64.AppImage"],
  ] as const) {
    assert.equal(installerAssetFor(assets, platform, arch)?.name, name);
    assert.equal(releaseFrom({ ...release, assets }, platform, arch)?.installer?.name, name);
  }
  assert.equal(archiveAssetFor(assets, "darwin", "arm64")?.name, "opensourcebook-app-darwin-arm64.tar.gz");
  assert.equal(archiveAssetFor(assets, "darwin", "x64")?.name, "opensourcebook-app-darwin.tar.gz");
  assert.equal(archiveAssetFor(assets, "linux", "x64")?.name, "opensourcebook-app.tar.gz");
  assert.equal(installerAssetFor(assets, "win32", "arm64"), undefined);
  assert.equal(installerAssetFor(assets, "linux", "arm64"), undefined);
  const unsafe = [{ name: "opensourcebook-app.tar.gz", browser_download_url: "http://unsafe" }, { name: "bad.exe", browser_download_url: "http://unsafe" }];
  assert.equal(archiveAssetFor(unsafe), undefined);
  assert.equal(installerAssetFor(unsafe, "win32"), undefined);
  assert.equal(releaseFrom({ ...release, assets: unsafe }, "win32")?.archive, release.tarball_url);
  assert.equal(releaseFrom({ ...release, assets: [] }, "linux")?.archive, release.tarball_url);
  const updates = mkdtempSync(join(tmpdir(), "osb-assets-"));
  const { impl, asked } = fakeFetch({ ...release, assets });
  const waiting = await checkAndDownload({ repo: "o/r", updates, installed: carried, fetchImpl: impl, platform: "darwin", arch: "arm64" });
  assert.equal(asked[2], "https://github.com/o/r/releases/download/v0.2.1/opensourcebook-app-darwin-arm64.tar.gz");
  assert.equal((waiting as { installer?: { name: string } })?.installer?.name, "Open-Sourcebook-mac-arm64.dmg");
});

test("the update check asks the counter first, with only the version and the system", async () => {
  const asked: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = (async (url: string | URL, init?: RequestInit) => {
    asked.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    return new Response(JSON.stringify(release), { status: 200 });
  }) as typeof fetch;
  const found = await findLatest("o/r", impl, 1000, "darwin", "arm64", "0.2.0");
  assert.equal(found.release?.version, "0.2.1");
  assert.equal(asked[0]!.url, "https://api.opensourcebook.app/v1/latest?v=0.2.0&os=mac");
  // No id, no cookie, nothing but what the address says.
  assert.deepEqual(Object.keys(asked[0]!.headers).sort(), ["accept", "user-agent"]);
  assert.equal(counterLatestUrl("0.3.1", "win32"), "https://api.opensourcebook.app/v1/latest?v=0.3.1&os=windows");
  assert.equal(counterLatestUrl("0.3.1", "linux"), "https://api.opensourcebook.app/v1/latest?v=0.3.1&os=linux");
});

test("a version from the counter that is not newer than the one in place is ignored, and nothing more is asked", async () => {
  for (const [tag, installed] of [["v0.3.1", "0.3.1"], ["v0.3.0", "0.3.1"], ["0.2.9", "0.3.1"], ["v0.3.1", "0.3.10"]] as const) {
    const asked: string[] = [];
    const impl = (async (url: string | URL) => {
      asked.push(String(url));
      return new Response(JSON.stringify({ ...release, tag_name: tag }), { status: 200 });
    }) as typeof fetch;
    assert.deepEqual(await findLatest("o/r", impl, 1000, "darwin", "arm64", installed), {});
    const updates = join(mkdtempSync(join(tmpdir(), "osb-older-")), "updates");
    assert.equal(await checkAndDownload({ repo: "o/r", updates, installed: { version: installed }, fetchImpl: impl, platform: "darwin" }), undefined);
    assert.deepEqual(asked, [counterLatestUrl(installed, "darwin"), counterLatestUrl(installed, "darwin")]);
    assert.equal(pendingUpdate(updates), undefined);
  }
});

test("versions compare as semantic versions: a pre-release comes before its release", () => {
  assert.ok(compareVersions("0.3.1-beta.2", "0.3.1") < 0);
  assert.ok(compareVersions("0.3.1", "0.3.1-beta.2") > 0);
  assert.ok(compareVersions("0.3.1-beta.2", "0.3.1-beta.10") < 0);
  assert.ok(compareVersions("0.3.1-alpha", "0.3.1-beta") < 0);
  assert.ok(compareVersions("0.3.1-beta", "0.3.1-beta.1") < 0);
  assert.equal(compareVersions("v0.3.1", "0.3.1"), 0);
  assert.ok(compareVersions("0.3.10", "0.3.9") > 0);
});

test("when the counter fails, the update check asks GitHub as before", async () => {
  const counterAnswers: Array<() => Response> = [
    () => {
      throw new Error("offline");
    },
    () => new Response("down", { status: 502 }),
    () => new Response(JSON.stringify({ error: "no_release" }), { status: 404 }),
    () => new Response("not json", { status: 200 }),
    () => new Response(JSON.stringify({ hello: "world" }), { status: 200 }),
  ];
  for (const counter of counterAnswers) {
    const asked: string[] = [];
    const impl = (async (url: string | URL) => {
      asked.push(String(url));
      if (String(url).startsWith("https://api.opensourcebook.app/")) return counter();
      return new Response(JSON.stringify(release), { status: 200 });
    }) as typeof fetch;
    const found = await findLatest("o/r", impl, 1000, "linux", "x64", "0.3.1");
    assert.equal(found.release?.version, "0.2.1");
    assert.equal(asked.length, 2);
    assert.equal(asked[1], "https://api.github.com/repos/o/r/releases/latest");
  }
});

test("the counter's answer is only a version: a foreign address in it is never downloaded, only the app's own release", async () => {
  const foreign = {
    tag_name: "v0.2.1",
    body: "Faster.",
    tarball_url: "https://evil.example/tarball",
    html_url: "https://evil.example/page",
    assets: [
      { name: "opensourcebook-app.tar.gz", browser_download_url: "https://evil.example/opensourcebook-app.tar.gz" },
      { name: "opensourcebook-app-darwin.tar.gz", browser_download_url: "https://github.com/someone-else/r/releases/download/v0.2.1/opensourcebook-app-darwin.tar.gz" },
      { name: "Open-Sourcebook-mac-arm64.dmg", browser_download_url: "https://evil.example/Open-Sourcebook-mac-arm64.dmg" },
    ],
  };
  for (const github of ["answers", "down"] as const) {
    const updates = join(mkdtempSync(join(tmpdir(), "osb-desktop-")), "updates");
    const asked: string[] = [];
    const impl = (async (url: string | URL) => {
      const at = String(url);
      asked.push(at);
      if (at.includes("/v1/latest")) return new Response(JSON.stringify(foreign), { status: 200 });
      // GitHub's own answer for the tag: also only the app's own addresses are taken from it.
      if (at.includes("/releases/tags/")) return github === "answers" ? new Response(JSON.stringify({ ...foreign, tarball_url: TARBALL }), { status: 200 }) : new Response("down", { status: 503 });
      return new Response("the archive", { status: 200 });
    }) as typeof fetch;
    const found = await findLatest("o/r", impl, 1000, "darwin", "arm64", "0.2.0");
    assert.equal(found.release?.installer, undefined);
    assert.ok(!found.release?.link || found.release.link.startsWith("https://github.com/o/r/releases/tag/"));
    const waiting = await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.0" }, fetchImpl: impl, platform: "darwin", arch: "arm64" });
    assert.equal(waiting?.version, "0.2.1");
    const download = asked.at(-1)!;
    assert.equal(download, github === "answers" ? TARBALL : "https://github.com/o/r/releases/download/v0.2.1/opensourcebook-app.tar.gz");
    assert.ok(!asked.some((u) => u.includes("evil.example") || u.includes("someone-else")));
  }
});

test("one check asks the counter once, the download included", async () => {
  const updates = join(mkdtempSync(join(tmpdir(), "osb-desktop-")), "updates");
  const { impl, asked } = fakeFetch(release);
  const found = await findLatest("o/r", impl, 1000, "darwin", "arm64", "0.2.0");
  assert.equal(found.release?.version, "0.2.1");
  const waiting = await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.0" }, fetchImpl: impl, platform: "darwin", arch: "arm64" });
  assert.equal(waiting?.version, "0.2.1");
  assert.equal(asked.filter((u) => u.startsWith("https://api.opensourcebook.app/")).length, 1);
  assert.deepEqual(asked, [counterLatestUrl("0.2.0", "darwin"), "https://api.github.com/repos/o/r/releases/tags/v0.2.1", TARBALL]);
});

test("a release whose attached archive is missing falls back to the tag's source archive, both on the app's own releases", async () => {
  const updates = join(mkdtempSync(join(tmpdir(), "osb-desktop-")), "updates");
  const asked: string[] = [];
  const impl = (async (url: string | URL) => {
    const at = String(url);
    asked.push(at);
    if (at.includes("/v1/latest")) return new Response(JSON.stringify({ tag_name: "v0.2.1" }), { status: 200 });
    if (at.includes("/releases/tags/")) throw new Error("offline");
    if (at.endsWith("/opensourcebook-app.tar.gz")) return new Response("missing", { status: 404 });
    return new Response("the archive", { status: 200 });
  }) as typeof fetch;
  const waiting = await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.0" }, fetchImpl: impl, platform: "linux" });
  assert.equal(waiting?.version, "0.2.1");
  assert.deepEqual(asked.slice(2), ["https://github.com/o/r/releases/download/v0.2.1/opensourcebook-app.tar.gz", "https://github.com/o/r/archive/refs/tags/v0.2.1.tar.gz"]);
  assert.equal(readFileSync(pendingUpdate(updates)!.archive, "utf8"), "the archive");
});

test("a release given to the download is refused when its archive is not on the app's own releases", async () => {
  const updates = join(mkdtempSync(join(tmpdir(), "osb-desktop-")), "updates");
  const { impl, asked } = fakeFetch(release);
  const given = { version: "0.2.1", archive: "https://evil.example/a.tar.gz" };
  assert.equal(await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.0" }, release: given, fetchImpl: impl }), undefined);
  assert.deepEqual(asked, []);
});

test("Check for updates automatically is on until it is turned off, and the view says which", async () => {
  const { autoCheckOn, setAutoCheck } = await import("../../cli/update-settings.ts");
  const state = mkdtempSync(join(tmpdir(), "osb-desktop-state-"));
  assert.equal(autoCheckOn(state), true);
  setAutoCheck(state, false);
  assert.equal(autoCheckOn(state), false);
  assert.equal(desktopView({ version: "0.2.0" }, { state: "idle" }, autoCheckOn(state)).auto, false);
  setAutoCheck(state, true);
  assert.equal(autoCheckOn(state), true);
  writeFileSync(join(state, "update-settings.json"), "not json");
  assert.equal(autoCheckOn(state), true);
});
