import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkAndDownload, compareVersions, desktopView, findLatest, firstLine, noteLines, pendingUpdate, planStart, releaseFrom, versionLabel } from "../src/update.ts";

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
  const found = await findLatest("o/r", answer(200, { tag_name: "v0.3.0", body: "- New.", tarball_url: "https://example.test/t" }));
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
  assert.deepEqual(desktopView(installed, { state: "idle" }), { kind: "desktop", version: "0.2.0", current: "0.2.0 (abcdef1)", state: "idle", canUpdate: false });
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
    if (String(url).includes("/releases/latest")) return new Response(JSON.stringify(release), { status: 200 });
    return new Response(archive, { status: 200 });
  }) as typeof fetch;
  return { impl, asked };
}

const release = { tag_name: "v0.2.1", body: "Faster videos.", tarball_url: "https://example.test/tarball" };

test("a newer release is downloaded into updates/ and waits there", async () => {
  const updates = join(mkdtempSync(join(tmpdir(), "osb-desktop-")), "updates");
  const { impl, asked } = fakeFetch(release);
  const waiting = await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.0" }, fetchImpl: impl });
  assert.deepEqual(waiting, { version: "0.2.1", notes: "Faster videos." });
  assert.deepEqual(asked, ["https://api.github.com/repos/o/r/releases/latest", "https://example.test/tarball"]);
  const pending = pendingUpdate(updates);
  assert.equal(pending?.version, "0.2.1");
  assert.equal(readFileSync(pending!.archive, "utf8"), "the archive");
  assert.ok(!existsSync(join(updates, "next.tar.gz.part")));
  // Asked again, the same version is not downloaded twice.
  const again = fakeFetch(release);
  assert.equal(await checkAndDownload({ repo: "o/r", updates, installed: { version: "0.2.0" }, fetchImpl: again.impl }), undefined);
  assert.equal(again.asked.length, 1);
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
  const asset = (name: string) => ({ name, browser_download_url: `https://example.test/${name}` });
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
  assert.equal(asked[1], "https://example.test/opensourcebook-app-darwin-arm64.tar.gz");
  assert.equal((waiting as { installer?: { name: string } })?.installer?.name, "Open-Sourcebook-mac-arm64.dmg");
});
