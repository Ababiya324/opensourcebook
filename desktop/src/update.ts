/**
 * Keeping the programs up to date without updating the app itself (which a system lets happen only for a signed app).
 *
 * The programs are files in the app data's `app/` folder. The app carries one version of them (its payload), put in
 * place on the first start. In the background, once the window shows Open Sourcebook, the newest release is asked for;
 * when it is newer than what is in place it is downloaded into `updates/` and put in place on the next start, before
 * the programs start. Putting files in place is the installer's own code (install/package/lib/archive.mjs): it changes
 * only the files the last version brought, so a person's projects and settings are never touched.
 *
 * A version is the root package.json's version (`0.2.0`), with the commit it was made from when known.
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export interface Version {
  version: string;
  commit?: string;
  /** One line on what changed, from the release. */
  notes?: string;
}

export interface Installed extends Version {
  /** Where the files in `app/` came from: the app's own payload, or a release downloaded later. */
  source: "carried" | "release";
}

/** "v0.2.1" or "0.2.1-beta" as [0, 2, 1]; anything that is not a version as undefined. */
export function parseVersion(text: string | undefined): [number, number, number] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec((text ?? "").trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

/** The pre-release part of a version ("beta.2" in "0.3.1-beta.2"), or undefined for a release. */
function preRelease(text: string | undefined): string[] | undefined {
  const match = /^v?\d+\.\d+\.\d+-([0-9A-Za-z.-]+)/.exec((text ?? "").trim());
  return match ? match[1]!.split(".") : undefined;
}

/**
 * Below zero when a is older than b, zero when the same, above zero when newer, as semantic versions order them: by
 * number, then a pre-release ("0.3.1-beta.2") before its release ("0.3.1"). A version that is not one is the oldest.
 */
export function compareVersions(a: string | undefined, b: string | undefined): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return (x ? 1 : 0) - (y ? 1 : 0);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  const p = preRelease(a);
  const q = preRelease(b);
  if (!p || !q) return (p ? 0 : 1) - (q ? 0 : 1);
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined || q[i] === undefined) return p[i] === undefined ? -1 : 1;
    const m = /^\d+$/.test(p[i]!);
    const n = /^\d+$/.test(q[i]!);
    if (m && n && Number(p[i]) !== Number(q[i])) return Number(p[i]) - Number(q[i]);
    if (m !== n) return m ? -1 : 1;
    if (!m && p[i] !== q[i]) return p[i]! < q[i]! ? -1 : 1;
  }
  return 0;
}

export type Plan = { kind: "keep" } | { kind: "carried"; version: Version } | { kind: "pending"; version: Version };

/**
 * What goes in `app/` at this start: the downloaded version when one waits and is newer than what is there, else the
 * carried one when nothing is there yet or it is newer (the app itself was replaced by a newer download). The same
 * version made from another commit replaces one that also came from the app (an app built again from newer files).
 */
export function planStart(installed: Installed | undefined, carried: Version, pending: Version | undefined): Plan {
  const pendingWins = pending && compareVersions(pending.version, carried.version) >= 0;
  if (!installed) return pendingWins ? { kind: "pending", version: pending! } : { kind: "carried", version: carried };
  if (pending && compareVersions(pending.version, installed.version) > 0 && pendingWins) return { kind: "pending", version: pending };
  const byCarried = compareVersions(carried.version, installed.version);
  if (byCarried > 0) return { kind: "carried", version: carried };
  if (byCarried === 0 && installed.source === "carried" && carried.commit && installed.commit !== carried.commit) return { kind: "carried", version: carried };
  return { kind: "keep" };
}

export function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

export const writeJson = (file: string, value: unknown) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

/** The downloaded version waiting in `updates/`, when its archive is whole. */
export function pendingUpdate(updates: string): (Version & { archive: string }) | undefined {
  const info = readJson<Version>(join(updates, "next.json"));
  const archive = join(updates, "next.tar.gz");
  return info && parseVersion(info.version) && existsSync(archive) ? { ...info, archive } : undefined;
}

export function dropPending(updates: string): void {
  rmSync(join(updates, "next.json"), { force: true });
  rmSync(join(updates, "next.tar.gz"), { force: true });
}

export interface Release extends Version {
  /** The archive of the programs: the release's own `opensourcebook-app.tar.gz`, else the source archive of its tag. */
  archive: string;
  /** Tried when `archive` is not there: the source archive of the same tag. Both on the app's own GitHub releases. */
  fallback?: string;
  installer?: { name: string; url: string };
  /** What the release's notes say, one line each, without Markdown's marks. */
  details?: string[];
  /** The release's own page. */
  link?: string;
}

/** The first line of a release's notes that says something, without Markdown's marks. */
export function firstLine(body: string | undefined): string | undefined {
  for (const raw of (body ?? "").split("\n")) {
    const line = raw.replace(/^[#>*\-\s]+/, "").replace(/[*_`]/g, "").trim();
    if (line) return line.length > 200 ? `${line.slice(0, 197)}...` : line;
  }
  return undefined;
}

/** A release's notes as lines a person reads: headings and items, without Markdown's marks, at most `limit` of them. */
export function noteLines(body: string | undefined, limit = 40): string[] {
  const out: string[] = [];
  for (const raw of (body ?? "").split("\n")) {
    const line = raw
      .replace(/^\s*(?:#+|>|[-*+]|\d+\.)\s+/, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`]/g, "")
      .trim();
    if (!line || /^[-=*_]{3,}$/.test(line)) continue;
    if (out.length === limit) {
      out.push("…");
      break;
    }
    out.push(line);
  }
  return out;
}

export const ASSET_NAME = "opensourcebook-app.tar.gz";

/**
 * The app's own addresses on GitHub, for its repository ("owner/name", built into the app). An address anything else
 * gave (the counter, or a release's answer) is used only when it is one of these.
 */
export function ownAddresses(repo: string) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return undefined;
  return {
    /** Files attached to a release: `<downloads><tag>/<name>`. */
    downloads: `https://github.com/${repo}/releases/download/`,
    /** A release's page: `<pages><tag>`. */
    pages: `https://github.com/${repo}/releases/tag/`,
    /** The source archive of a tag, as GitHub's API names it. */
    tarballs: `https://api.github.com/repos/${repo}/tarball/`,
    /** The source archive of a tag, as GitHub's site names it: `<sources><tag>.tar.gz`. */
    sources: `https://github.com/${repo}/archive/refs/tags/`,
  };
}

/** Whether an address is a file of the app's own GitHub releases (an attached file or a tag's source archive). */
export function isOwnDownload(url: string | undefined, repo: string): boolean {
  const own = ownAddresses(repo);
  if (!own || typeof url !== "string" || /[\s\\]|\.\.|[?#@]/.test(url)) return false;
  return [own.downloads, own.tarballs, own.sources].some((prefix) => url.startsWith(prefix) && url.length > prefix.length);
}

type Asset = { name?: unknown; browser_download_url?: unknown };
function validAssets(assets: Asset[] | undefined, repo?: string): Array<{ name: string; url: string }> {
  return (assets ?? []).flatMap((a) =>
    typeof a?.name === "string" && typeof a.browser_download_url === "string" && /^https:\/\//.test(a.browser_download_url) && (!repo || isOwnDownload(a.browser_download_url, repo))
      ? [{ name: a.name, url: a.browser_download_url }]
      : [],
  );
}

export function archiveAssetFor(assets: Asset[] | undefined, platform = process.platform, arch: string = process.arch, repo?: string): { name: string; url: string } | undefined {
  const valid = validAssets(assets, repo);
  for (const name of [`opensourcebook-app-${platform}-${arch}.tar.gz`, `opensourcebook-app-${platform}.tar.gz`, ASSET_NAME]) {
    const asset = valid.find((a) => a.name === name);
    if (asset) return asset;
  }
  return undefined;
}

export function installerAssetFor(assets: Asset[] | undefined, platform = process.platform, arch: string = process.arch, repo?: string): { name: string; url: string } | undefined {
  const extension = platform === "darwin" ? ".dmg" : platform === "win32" ? ".exe" : platform === "linux" ? ".AppImage" : undefined;
  if (!extension) return undefined;
  const matches = validAssets(assets, repo).filter((a) => a.name.toLowerCase().endsWith(extension.toLowerCase()));
  return matches.find((a) => a.name.split(/[-_.]/).includes(arch));
}

/**
 * A release from GitHub's answer for one release, or undefined when it is not a usable one. With `repo`, only
 * addresses on that repository's own GitHub releases are taken: an archive, installer or page anywhere else is not.
 */
export function releaseFrom(answer: unknown, platform = process.platform, arch: string = process.arch, repo?: string): Release | undefined {
  if (!answer || typeof answer !== "object") return undefined;
  const a = answer as { tag_name?: unknown; body?: unknown; tarball_url?: unknown; html_url?: unknown; draft?: unknown; prerelease?: unknown; assets?: Array<{ name?: unknown; browser_download_url?: unknown }> };
  if (a.draft || a.prerelease || typeof a.tag_name !== "string" || !parseVersion(a.tag_name)) return undefined;
  const tarball = typeof a.tarball_url === "string" && (!repo || isOwnDownload(a.tarball_url, repo)) ? a.tarball_url : undefined;
  const archive = archiveAssetFor(a.assets, platform, arch, repo)?.url ?? tarball;
  const installer = installerAssetFor(a.assets, platform, arch, repo);
  if (typeof archive !== "string" || !/^https:\/\//.test(archive)) return undefined;
  const body = typeof a.body === "string" ? a.body : undefined;
  const notes = firstLine(body);
  const details = noteLines(body);
  const pages = repo ? ownAddresses(repo)?.pages : undefined;
  const link = typeof a.html_url === "string" && /^https:\/\//.test(a.html_url) && (!repo || (pages && a.html_url.startsWith(pages))) ? a.html_url : undefined;
  return { version: a.tag_name.replace(/^v/, ""), archive, ...(installer ? { installer } : {}), ...(notes ? { notes } : {}), ...(details.length ? { details } : {}), ...(link ? { link } : {}) };
}

/**
 * A release made from a tag alone, every address built here from the repository: the programs archive attached to
 * the release, else the tag's source archive, and the release's page. No notes and no installer: those come only from
 * GitHub's own answer.
 */
export function releaseOfTag(repo: string, tag: string): Release | undefined {
  const own = ownAddresses(repo);
  if (!own || !RELEASE_TAG.test(tag)) return undefined;
  return { version: tag.replace(/^v/, ""), archive: `${own.downloads}${tag}/${ASSET_NAME}`, fallback: `${own.sources}${tag}.tar.gz`, link: `${own.pages}${tag}` };
}

/** A release's tag as the counter may name it: a plain version, "v0.3.1" or "0.3.1", nothing else. */
const RELEASE_TAG = /^v?\d{1,4}\.\d{1,4}\.\d{1,4}$/;

type Fetch = typeof fetch;

/** The counter (install/counter): answers the update check with the newest release. Only its version is used. */
export const COUNTER = "https://api.opensourcebook.app";

/** The system as the counter names it. */
export function osName(platform: NodeJS.Platform | string = process.platform): "mac" | "windows" | "linux" | "other" {
  return platform === "darwin" ? "mac" : platform === "win32" ? "windows" : platform === "linux" ? "linux" : "other";
}

/** The counter's address for one check: only the version in place and the system, nothing else. */
export function counterLatestUrl(version: string, platform: NodeJS.Platform | string = process.platform, base = COUNTER): string {
  return `${base}/v1/latest?v=${encodeURIComponent(version)}&os=${osName(platform)}`;
}

/**
 * The newest release's tag as the counter says it ("v0.3.2"), or undefined when it could not say (not reachable,
 * not 200, an answer without a plain version), so the caller asks GitHub as before. Nothing else in the answer is read:
 * the counter never decides what is downloaded.
 */
async function tagFromCounter(version: string, fetchImpl: Fetch, timeoutMs: number, platform: NodeJS.Platform): Promise<string | undefined> {
  try {
    const answer = await fetchImpl(counterLatestUrl(version, platform), {
      headers: { accept: "application/json", "user-agent": "opensourcebook-desktop" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (answer.status !== 200) return undefined;
    const body = (await answer.json()) as { tag_name?: unknown } | null;
    const tag = body && typeof body === "object" ? body.tag_name : undefined;
    return typeof tag === "string" && RELEASE_TAG.test(tag) ? tag : undefined;
  } catch {
    return undefined;
  }
}

/** The release of one tag from GitHub itself, its addresses on the app's own releases only; else the one built from the tag. */
async function releaseForTag(repo: string, tag: string, fetchImpl: Fetch, timeoutMs: number, platform: NodeJS.Platform, arch: string): Promise<Release | undefined> {
  try {
    const answer = await fetchImpl(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "opensourcebook-desktop" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (answer.ok) {
      const release = releaseFrom(await answer.json(), platform, arch, repo);
      if (release && compareVersions(release.version, tag) === 0) return release;
    }
  } catch {
    // GitHub could not be asked: the release built from the tag still downloads from the app's own releases.
  }
  return releaseOfTag(repo, tag);
}

/** What the last look found, so the download right after it does not ask again (one request to the counter per check). */
let lastFound: { repo: string; at: number; release: Release } | undefined;
const FOUND_FOR_MS = 10 * 60_000;

/** Forgets what the last look found (tests). */
export function forgetFound(): void {
  lastFound = undefined;
}

/**
 * The newest release: its version asked of the counter first (with only `version` and the system), else of GitHub's
 * repository ("owner/name") directly, as before. A version from the counter that is not newer than `version` is no
 * release; a newer one is read from GitHub's own answer for that tag, or built from the tag, so every address is on
 * the app's own releases. Answers the release, nothing when there is none newer (or none this app can use), or why
 * GitHub could not be asked (offline, slow, refused). Without a version the counter is not asked.
 */
export async function findLatest(repo: string, fetchImpl: Fetch = fetch, timeoutMs = 15_000, platform = process.platform, arch: string = process.arch, version?: string): Promise<{ release?: Release; failed?: string }> {
  if (!ownAddresses(repo)) return { failed: "This app does not say where its new versions come from, so it cannot look for one." };
  const found = await askLatest(repo, fetchImpl, timeoutMs, platform, arch, version);
  if (found.release) lastFound = { repo, at: Date.now(), release: found.release };
  return found;
}

async function askLatest(repo: string, fetchImpl: Fetch, timeoutMs: number, platform: NodeJS.Platform, arch: string, version?: string): Promise<{ release?: Release; failed?: string }> {
  if (version) {
    const tag = await tagFromCounter(version, fetchImpl, timeoutMs, platform);
    if (tag) {
      if (compareVersions(tag, version) <= 0) return {};
      const release = await releaseForTag(repo, tag, fetchImpl, timeoutMs, platform, arch);
      return release ? { release } : {};
    }
  }
  let answer: Response;
  try {
    answer = await fetchImpl(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "opensourcebook-desktop" },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { failed: "Could not reach GitHub to look for a newer version. Check the internet connection and try again." };
  }
  if (answer.status === 404) return {};
  if (!answer.ok) return { failed: `GitHub did not answer about the newest version (it said ${answer.status}). Try again later.` };
  try {
    const release = releaseFrom(await answer.json(), platform, arch, repo);
    return release ? { release } : {};
  } catch {
    return { failed: "GitHub's answer about the newest version could not be read. Try again later." };
  }
}

/** The newest release (its version from the counter first, then GitHub), or undefined when offline, slow or there is none. */
export async function latestRelease(repo: string, fetchImpl: Fetch = fetch, timeoutMs = 15_000, platform = process.platform, arch: string = process.arch, version?: string): Promise<Release | undefined> {
  return (await findLatest(repo, fetchImpl, timeoutMs, platform, arch, version)).release;
}

/**
 * Downloads the newest release into `updates/` when it is newer than both what is in place and what already waits.
 * The release is the one given, else the one the look just found (so a check asks the counter once), else asked for
 * now. Only an archive on the app's own GitHub releases is downloaded. Resolves with the version now waiting, or
 * undefined when there is nothing new.
 */
export async function checkAndDownload(options: { repo: string; updates: string; installed: Version | undefined; release?: Release; fetchImpl?: Fetch; platform?: NodeJS.Platform; arch?: string }): Promise<Version | undefined> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const recent = lastFound && lastFound.repo === options.repo && Date.now() - lastFound.at < FOUND_FOR_MS ? lastFound.release : undefined;
  const release = options.release ?? recent ?? (await latestRelease(options.repo, fetchImpl, 15_000, options.platform, options.arch, options.installed?.version));
  if (!release) return undefined;
  if (options.installed && compareVersions(release.version, options.installed.version) <= 0) return undefined;
  const waiting = pendingUpdate(options.updates);
  if (waiting && compareVersions(release.version, waiting.version) <= 0) return undefined;
  const sources = [release.archive, release.fallback].filter((url): url is string => isOwnDownload(url, options.repo));
  if (!sources.length) return undefined;
  mkdirSync(options.updates, { recursive: true });
  const part = join(options.updates, "next.tar.gz.part");
  try {
    let answer: Response | undefined;
    for (const url of sources) {
      answer = await fetchImpl(url, { redirect: "follow", headers: { "user-agent": "opensourcebook-desktop" } });
      if (answer.ok && answer.body) break;
    }
    if (!answer?.ok || !answer.body) return undefined;
    await pipeline(Readable.fromWeb(answer.body as import("node:stream/web").ReadableStream), createWriteStream(part));
    // The archive is whole before the note that it waits is written: a cut-off download is never put in place.
    dropPending(options.updates);
    renameSync(part, join(options.updates, "next.tar.gz"));
    // What waits is the version and its one line; the whole notes and the release's page are for the window only.
    const { archive: _archive, fallback: _fallback, details: _details, link: _link, ...version } = release;
    writeJson(join(options.updates, "next.json"), version);
    return version;
  } catch {
    rmSync(part, { force: true });
    return undefined;
  }
}

/** Where a look for a newer version stands. The same words as the launcher's (cli/updates.ts). */
export type UpdateState = "idle" | "checking" | "current" | "available" | "failed" | "updating";

/** A newer version, as Settings and the dialog show it. */
export interface Latest {
  version: string;
  label: string;
  notes: string[];
  link?: string;
}

/**
 * What the window's Settings and its Update available button are told: the same shape the launcher gives a copy in a
 * browser (`UpdateView` in cli/updates.ts), so the web app reads one thing. Kept here so the app's build carries no
 * launcher code.
 */
export interface UpdateView {
  kind: "desktop";
  version: string;
  current: string;
  state: UpdateState;
  checkedAt?: string;
  message?: string;
  latest?: Latest;
  canUpdate: boolean;
  blocked?: string;
  run?: { state: "running" | "failed"; at: string; message?: string };
  /** "Check for updates automatically": whether the look in the background runs (cli/update-settings.ts). */
  auto?: boolean;
}

/** What the desktop app's look for a newer version found, kept in the app between looks. */
export interface Look {
  state: UpdateState;
  checkedAt?: string;
  /** Why the last look could not say. */
  message?: string;
  /** The newer release, once one was found. */
  release?: Release;
  /** The last "Update and restart", when it did not finish. */
  run?: { state: "failed"; at: string; message: string };
}

/** "0.2.0 (ab12cd3)": a version as a person reads it, with the commit it was made from when known. */
export const versionLabel = (v: Version | undefined) => (v ? (v.commit ? `${v.version} (${v.commit.slice(0, 7)})` : v.version) : "unknown");

/** A newer release, as Settings and the dialog show it. */
export function latestOf(release: Release): Latest {
  return { version: release.version, label: release.version, notes: release.details ?? (release.notes ? [release.notes] : []), ...(release.link ? { link: release.link } : {}) };
}

/** This app's view of updates, from what is in place and what the last look found. */
export function desktopView(installed: Version | undefined, look: Look, auto = true): UpdateView {
  const latest = look.release && compareVersions(look.release.version, installed?.version) > 0 ? latestOf(look.release) : undefined;
  const state = look.state === "available" && !latest ? "current" : look.state;
  return {
    kind: "desktop",
    version: installed?.version ?? "",
    current: versionLabel(installed),
    state,
    ...(look.checkedAt ? { checkedAt: look.checkedAt } : {}),
    ...(look.message && state === "failed" ? { message: look.message } : {}),
    ...(latest ? { latest } : {}),
    canUpdate: Boolean(latest) && state === "available",
    ...(look.run ? { run: look.run } : {}),
    auto,
  };
}
