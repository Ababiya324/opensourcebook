/**
 * Updates inside the app: which version this copy is, whether a newer one is out, and "Update and restart". Settings ›
 * Updates and the "Update available" button at the top right of every screen ask the launcher through its control
 * server (cli/phone.ts):
 *
 *   GET  /launcher/updates          what this copy is and what the last check found
 *   POST /launcher/updates/check    looks now; the answer says "checking" until it is done
 *   POST /launcher/updates/apply    updates and restarts Open Sourcebook, in a process of its own
 *   POST /launcher/updates/auto/on|off   Check for updates automatically (cli/update-settings.ts)
 *
 * How a copy looks and moves depends on how it was put on this computer:
 *
 *  - A clone (git): a version is the newest commit on the default branch it was cloned from, and moving is
 *    `opensourcebook update`, a fast-forward only that never touches the person's own changes (cli/update.ts). The check
 *    in the background asks the remote for that branch's newest commit only (`git ls-remote`); only when it is new does
 *    it fetch the branch, to read what CHANGES.md says about it and whether this copy could take it as it is.
 *  - The one-line install or `npx`: the files in `app/` come from the archive in its `source.json`. A newer version is
 *    one whose package.json version is higher, or whose CHANGES.md says something this copy's does not; moving is the
 *    install's own `opensourcebook update` (install/package/lib/main.mjs), which changes only the files the last
 *    archive brought.
 *  - The desktop app: it updates the programs itself, and its window asks it, not the launcher (desktop/src/main.ts).
 *  - Anything else (a folder unpacked by hand): it says how to get a copy that can update.
 *
 * Updating stops the running Open Sourcebook, so it runs in a process of its own that outlives this launcher
 * (cli/apply-update.ts): it updates, the update starts Open Sourcebook again, and it opens it in the browser. When it
 * could not, it says why in `update.json` in the state folder, which the next look here shows, and starts Open
 * Sourcebook again as it was when nothing is running.
 *
 * The check in the background runs a minute after the start and then every six hours, says nothing when it cannot
 * reach the internet, and is off with OPENSOURCEBOOK_UPDATE_CHECK=0 or while Check for updates automatically is off in
 * Settings (the button in Settings still looks).
 */
import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { findLauncher } from "./record.ts";
import { writePrivate } from "./secrets.ts";
import { autoCheckOn, setAutoCheck } from "./update-settings.ts";
import { gitIn, locate, lsRemote, newerFrom, parseChanges, Refusal, safeUrl, versionOf, type Change } from "./update.ts";

export type CopyKind = "clone" | "install" | "desktop" | "other";
export type UpdateState = "idle" | "checking" | "current" | "available" | "failed" | "updating";

export interface Latest {
  /** The package.json version of the new one ("0.3.0"). */
  version: string;
  /** How a person reads it: "0.3.0 (ab12cd3 of 2026-12-01)". */
  label: string;
  /** What is new in it, one line each, newest first. */
  notes: string[];
  /** Where all of it can be read. */
  link?: string;
}

/** What Settings and the button are told. The web app's copy of it is `UpdateView` in web/src/api/types.ts. */
export interface UpdateView {
  kind: CopyKind;
  /** This copy's package.json version. */
  version: string;
  /** This copy as a person reads it: "0.2.0 (4c8528d of 2026-11-30)". */
  current: string;
  state: UpdateState;
  /** When the last check finished. */
  checkedAt?: string;
  /** Why the last check could not say, or why this copy cannot look at all. */
  message?: string;
  latest?: Latest;
  /** Whether "Update and restart" can run here; when not, `blocked` says why and what to do. */
  canUpdate: boolean;
  blocked?: string;
  /** The last "Update and restart", when it did not finish. */
  run?: { state: "running" | "failed"; at: string; message?: string };
  /** "Check for updates automatically": whether the look in the background runs (cli/update-settings.ts). */
  auto?: boolean;
}

export const UPDATE_RUN_FILE = "update.json";
/** The desktop app sets this to "desktop": it keeps its programs up to date itself. */
export const UPDATES_ENV = "OPENSOURCEBOOK_UPDATES";
const FIRST_CHECK_MS = 60_000;
const EVERY_MS = 6 * 60 * 60_000;
/** An update said to be running for longer than this was cut off (the computer slept or restarted). */
const RUN_STALE_MS = 30 * 60_000;

/** "v0.2.1" or "0.2.1-beta" as [0, 2, 1]; anything that is not a version as undefined. */
export function parseVersion(text: string | undefined): [number, number, number] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec((text ?? "").trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

/** Below zero when a is older than b, zero when the same, above zero when newer. A version that is not one is the oldest. */
export function compareVersions(a: string | undefined, b: string | undefined): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return (x ? 1 : 0) - (y ? 1 : 0);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return 0;
}

/** The one-line install's folder, when this copy is its `app/`: `app.manifest` and the install's own command beside it. */
export function installHomeOf(root: string): string | undefined {
  const home = dirname(root);
  return basename(root) === "app" && existsSync(join(home, "app.manifest")) && existsSync(join(home, "launcher", "bin", "opensourcebook.mjs")) ? home : undefined;
}

export function copyKind(root: string, env: NodeJS.ProcessEnv = process.env): CopyKind {
  if (env[UPDATES_ENV] === "desktop") return "desktop";
  if (existsSync(join(root, ".git"))) return "clone";
  if (installHomeOf(root)) return "install";
  return "other";
}

const readJson = <T>(file: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
};

const readText = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** A copy's package.json version, or "" when it has none. */
export const ownVersion = (root: string) => {
  const version = readJson<{ version?: unknown }>(join(root, "package.json"))?.version;
  return typeof version === "string" ? version : "";
};

/** "owner/name" of a GitHub address, as git or the install names it; undefined for anything else. */
export function githubRepo(address: string): string | undefined {
  const m = /^(?:https:\/\/(?:[^@/]*@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/|$)/.exec(address.trim());
  return m ? `${m[1]}/${m[2]}` : undefined;
}

/** Where the whole of CHANGES.md can be read for a GitHub repository and branch. */
export const changesLink = (repo: string, branch: string) => `https://github.com/${repo}/blob/${branch}/CHANGES.md`;

/** The archive the one-line install downloads from: OPENSOURCEBOOK_ARCHIVE, else its `source.json`. */
export function installArchive(home: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const set = (env.OPENSOURCEBOOK_ARCHIVE ?? "").trim();
  if (set) return set;
  const archive = readJson<{ archive?: unknown }>(join(home, "launcher", "source.json"))?.archive;
  return typeof archive === "string" ? archive : undefined;
}

/** A GitHub branch archive ("https://github.com/o/r/archive/refs/heads/main.tar.gz") as its repository and branch. */
export function archiveSource(archive: string): { repo: string; branch: string } | undefined {
  const m = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/archive\/refs\/heads\/([\w./-]+?)\.tar\.gz$/.exec(archive.trim());
  return m ? { repo: `${m[1]}/${m[2]}`, branch: m[3]! } : undefined;
}

/** What a check found. */
export type Found = { state: "current" } | { state: "available"; latest: Latest; blocked?: string } | { state: "failed"; message: string };

const key = (c: Change) => `${c.date}\n${c.text}`;

/**
 * A one-line install's copy against the newest files on its branch: newer when the package.json version is higher or
 * CHANGES.md has lines this copy's does not, and those lines are what is new.
 */
export function compareInstall(local: { version: string; changes: string }, remote: { version: string; changes: string }, link?: string): Found {
  const had = new Set(parseChanges(local.changes).map(key));
  const theirs = parseChanges(remote.changes);
  const notes = theirs.filter((c) => !had.has(key(c))).map((c) => c.text);
  if (compareVersions(remote.version, local.version) <= 0 && !notes.length) return { state: "current" };
  const date = theirs[0]?.date;
  const version = remote.version || local.version;
  return { state: "available", latest: { version, label: date ? `${version} of ${date}` : version, notes, ...(link ? { link } : {}) } };
}

/** Asks GitHub for the newest package.json and CHANGES.md of the branch a one-line install comes from. */
export async function checkInstall(o: { root: string; home: string; env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; timeoutMs?: number }): Promise<Found> {
  const archive = installArchive(o.home, o.env);
  const source = archive ? archiveSource(archive) : undefined;
  if (!source) return { state: "failed", message: `This copy comes from ${archive ?? "an address it does not say"}, which says no version, so Open Sourcebook cannot look for a newer one here. "opensourcebook update" in a terminal gets the newest.` };
  const raw = `https://raw.githubusercontent.com/${source.repo}/${source.branch}/`;
  const fetchImpl = o.fetchImpl ?? fetch;
  const get = async (file: string) => {
    const answer = await fetchImpl(raw + file, { headers: { "user-agent": "opensourcebook", "cache-control": "no-cache" }, signal: AbortSignal.timeout(o.timeoutMs ?? 15_000) });
    if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
    return answer.text();
  };
  let pkg: string;
  let changes: string;
  try {
    [pkg, changes] = await Promise.all([get("package.json"), get("CHANGES.md")]);
  } catch {
    return { state: "failed", message: "Could not reach GitHub to look for a newer version. Check the internet connection and try again." };
  }
  let version = "";
  try {
    const v = (JSON.parse(pkg) as { version?: unknown }).version;
    version = typeof v === "string" ? v : "";
  } catch {
    return { state: "failed", message: "GitHub's answer about the newest version could not be read. Try again later." };
  }
  return compareInstall({ version: ownVersion(o.root), changes: readText(join(o.root, "CHANGES.md")) }, { version, changes }, changesLink(source.repo, source.branch));
}

/** What `opensourcebook update --check --json` answered. */
interface CheckAnswer {
  ok?: boolean;
  available?: boolean;
  to?: string;
  toVersion?: string;
  blocked?: string;
  changes?: Change[];
  error?: { code?: string; message?: string };
}

/** A clone's check, read from what `opensourcebook update --check --json` answered. */
export function cloneFound(answer: CheckAnswer | undefined, ownVersionNow: string, link?: string): Found {
  if (!answer) return { state: "failed", message: "The check gave no answer. Try again, or run \"opensourcebook update --check\" in a terminal to see why." };
  if (answer.ok === false) return { state: "failed", message: answer.error?.message ?? "The check did not finish." };
  if (!answer.available) return { state: "current" };
  const version = answer.toVersion || ownVersionNow;
  const label = answer.to ? (version ? `${version} (${answer.to})` : answer.to) : version;
  const latest: Latest = { version, label, notes: (answer.changes ?? []).map((c) => c.text), ...(link ? { link } : {}) };
  return { state: "available", latest, ...(answer.blocked ? { blocked: answer.blocked } : {}) };
}

/** The last line of a command's output that is JSON, or undefined. */
export function lastJson<T>(out: string): T | undefined {
  for (const line of out.trim().split("\n").reverse()) {
    try {
      return JSON.parse(line) as T;
    } catch {
      // An earlier line, or none.
    }
  }
  return undefined;
}

/** Runs a program to its end, with its output. */
export type Step = (command: string, args: string[], env: NodeJS.ProcessEnv) => Promise<{ code: number; out: string; err: string }>;

export const stepIn =
  (cwd: string): Step =>
  (command, args, env) =>
    new Promise((resolve) => {
      let out = "";
      let err = "";
      const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      child.stdout.on("data", (d: Buffer) => (out += d.toString()));
      child.stderr.on("data", (d: Buffer) => (err += d.toString()));
      child.once("error", (error) => resolve({ code: 1, out, err: err || error.message }));
      child.once("close", (code) => resolve({ code: code ?? 1, out, err }));
    });

export interface UpdatesOptions {
  /** This copy's folder. */
  root: string;
  /** The state folder (state.ts), where `update.json` and the logs go. */
  home: string;
  env?: NodeJS.ProcessEnv;
  kind?: CopyKind;
  fetchImpl?: typeof fetch;
  /** Runs `opensourcebook update --check --json` in this copy (a test stands in for it). */
  step?: Step;
  /** Asks the remote whether its branch has a commit this copy lacks: true, false, or undefined when it cannot tell. */
  remoteHasNewer?: () => Promise<boolean | undefined>;
  /** Starts the process that updates and restarts (cli/apply-update.ts). */
  launch?: (job: UpdateJob) => void;
  now?: () => number;
}

/** What the process that updates is handed: everything it needs, as one JSON argument. */
export interface UpdateJob {
  kind: "clone" | "install";
  root: string;
  home: string;
  install?: string;
}

/** The launcher's side of updates: one per running launcher. */
export class Updates {
  readonly kind: CopyKind;
  private readonly o: UpdatesOptions;
  private readonly env: NodeJS.ProcessEnv;
  private readonly install: string | undefined;
  private state: UpdateState = "idle";
  private found: Found | undefined;
  private checkedAt: string | undefined;
  private checking: Promise<UpdateView> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private label: string | undefined;

  constructor(options: UpdatesOptions) {
    this.o = options;
    this.env = options.env ?? process.env;
    this.kind = options.kind ?? copyKind(options.root, this.env);
    this.install = this.kind === "install" ? installHomeOf(options.root) : undefined;
  }

  private now = () => (this.o.now ?? Date.now)();

  /** This copy as a person reads it, worked out once. */
  private current(): string {
    if (this.label !== undefined) return this.label;
    const version = ownVersion(this.o.root);
    let label = version;
    if (this.kind === "clone") {
      const git = gitIn(this.o.root, 5_000);
      const head = git(["rev-parse", "HEAD"]);
      if (head.ok) label = version ? `${version} (${versionOf(git, head.out)})` : versionOf(git, head.out);
    } else if (this.kind === "install") {
      const date = parseChanges(readText(join(this.o.root, "CHANGES.md")))[0]?.date;
      if (date && version) label = `${version} of ${date}`;
    }
    this.label = label || "unknown";
    return this.label;
  }

  /** The last "Update and restart" when it did not finish, from `update.json`. */
  private lastRun(): UpdateView["run"] {
    const run = readJson<{ state?: unknown; at?: unknown; message?: unknown }>(join(this.o.home, UPDATE_RUN_FILE));
    if (!run || typeof run.at !== "string" || (run.state !== "running" && run.state !== "failed")) return undefined;
    if (run.state === "running" && this.now() - Date.parse(run.at) > RUN_STALE_MS) return undefined;
    return { state: run.state, at: run.at, ...(typeof run.message === "string" ? { message: run.message } : {}) };
  }

  view(): UpdateView {
    const version = ownVersion(this.o.root);
    const base = { kind: this.kind, version, current: this.current(), auto: autoCheckOn(this.o.home) };
    if (this.kind === "desktop") return { ...base, state: "idle", canUpdate: false, message: "The desktop app keeps Open Sourcebook up to date: it looks for a new version by itself and says so at the top right of its window." };
    if (this.kind === "other") return { ...base, state: "idle", canUpdate: false, message: "This copy of Open Sourcebook is not a git clone and not the one-line install, so it cannot update itself. Install it with the one-line install or the desktop app (your projects stay where they are), and that copy keeps itself up to date." };
    const run = this.lastRun();
    let state = this.state;
    // An update that stopped short leaves this launcher running: the newer version is still out.
    if (state === "updating" && run?.state === "failed") state = this.found?.state === "available" ? "available" : "idle";
    else if (state !== "updating" && state !== "checking" && run?.state === "running") state = "updating";
    const found = this.found;
    const available = found?.state === "available" ? found : undefined;
    return {
      ...base,
      state,
      ...(this.checkedAt ? { checkedAt: this.checkedAt } : {}),
      ...(found?.state === "failed" ? { message: found.message } : {}),
      ...(available ? { latest: available.latest } : {}),
      canUpdate: Boolean(available && !available.blocked) && state !== "updating",
      ...(available?.blocked ? { blocked: available.blocked } : {}),
      ...(run ? { run } : {}),
    };
  }

  /** Looks for a newer version. `quiet`: the look in the background, which asks the remote only when it must. */
  check(options: { quiet?: boolean } = {}): Promise<UpdateView> {
    if (this.kind === "desktop" || this.kind === "other") return Promise.resolve(this.view());
    if (this.checking) return this.checking;
    if (this.state !== "updating") this.state = "checking";
    this.checking = this.look(options.quiet === true)
      .then((found) => {
        // A quiet look that could not reach anything keeps what an earlier one found.
        if (!(options.quiet && found.state === "failed" && this.found)) this.found = found;
        this.checkedAt = new Date(this.now()).toISOString();
      })
      .catch((error: unknown) => {
        this.found = { state: "failed", message: `The check did not finish (${error instanceof Error ? error.message : String(error)}).` };
      })
      .then(() => {
        if (this.state === "checking") this.state = this.found?.state === "failed" ? "failed" : (this.found?.state ?? "idle");
        this.checking = undefined;
        return this.view();
      });
    return this.checking;
  }

  /** Starts a check and answers at once (the page asks again until it is done). */
  startCheck(): UpdateView {
    void this.check();
    return this.view();
  }

  private async look(quiet: boolean): Promise<Found> {
    if (this.kind === "install") return checkInstall({ root: this.o.root, home: this.install!, env: this.env, ...(this.o.fetchImpl ? { fetchImpl: this.o.fetchImpl } : {}) });
    let link: string | undefined;
    try {
      const c = locate(this.o.root, gitIn(this.o.root, 5_000));
      const repo = githubRepo(c.url);
      if (repo) link = changesLink(repo, c.branch);
      if (quiet) {
        const newer = await (this.o.remoteHasNewer ?? (() => remoteHasNewer(this.o.root)))();
        if (newer === undefined) return { state: "failed", message: `Could not reach ${safeUrl(c.url)} to look for a newer version.` };
        if (!newer) return { state: "current" };
      }
    } catch (error) {
      if (error instanceof Refusal) return { state: "failed", message: error.message };
      throw error;
    }
    const step = this.o.step ?? stepIn(this.o.root);
    const r = await step(process.execPath, [join(this.o.root, "cli", "opensourcebook.mjs"), "update", "--check", "--json"], this.env);
    return cloneFound(lastJson<CheckAnswer>(r.out), ownVersion(this.o.root), link);
  }

  /** "Update and restart": hands the work to a process of its own, which stops this launcher. */
  apply(): UpdateView {
    const view = this.view();
    if (view.state === "updating") return view;
    if (!view.canUpdate || (this.kind !== "clone" && this.kind !== "install")) throw new CannotUpdate(view.blocked ?? view.message ?? "There is no newer version to update to. Check for updates first.");
    const job: UpdateJob = { kind: this.kind, root: this.o.root, home: this.o.home, ...(this.install ? { install: this.install } : {}) };
    writeRun(this.o.home, { state: "running", at: new Date(this.now()).toISOString() });
    try {
      (this.o.launch ?? launchUpdate)(job);
    } catch (error) {
      const message = `The update could not start (${error instanceof Error ? error.message : String(error)}).`;
      writeRun(this.o.home, { state: "failed", at: new Date(this.now()).toISOString(), message });
      throw new CannotUpdate(message);
    }
    this.state = "updating";
    return this.view();
  }

  /** Check for updates automatically, on or off; it holds from the next turn of the look in the background. */
  setAuto(on: boolean): UpdateView {
    setAutoCheck(this.o.home, on);
    return this.view();
  }

  /**
   * The look in the background: a minute after the start, then every six hours; off with OPENSOURCEBOOK_UPDATE_CHECK=0,
   * and skipped while Check for updates automatically is off (read at each turn, so the switch needs no restart).
   */
  watch(): void {
    if (this.kind === "desktop" || this.kind === "other" || this.env.OPENSOURCEBOOK_UPDATE_CHECK === "0") return;
    const next = (ms: number) => {
      this.timer = setTimeout(() => {
        if (!autoCheckOn(this.o.home)) return next(EVERY_MS);
        void this.check({ quiet: true }).finally(() => next(EVERY_MS));
      }, ms);
      this.timer.unref();
    };
    next(FIRST_CHECK_MS);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}

export class CannotUpdate extends Error {}

export function writeRun(home: string, run: { state: "running" | "failed"; at: string; message?: string }): void {
  mkdirSync(home, { recursive: true });
  writePrivate(join(home, UPDATE_RUN_FILE), `${JSON.stringify(run, null, 2)}\n`);
}

export const clearRun = (home: string) => rmSync(join(home, UPDATE_RUN_FILE), { force: true });

/** Whether the remote this clone follows has a commit on its branch that this copy lacks; undefined when it cannot tell. */
async function remoteHasNewer(root: string): Promise<boolean | undefined> {
  const git = gitIn(root, 5_000);
  const c = locate(root, git);
  const listed = await lsRemote(root, c.remote, c.branch, 10_000);
  if (listed === undefined) return undefined;
  return newerFrom(listed, c.branch, (commit) => git(["cat-file", "-e", `${commit}^{commit}`]).ok && git(["merge-base", "--is-ancestor", commit, c.head]).ok) !== undefined;
}

/** Starts cli/apply-update.ts on its own, in its own process group, writing to logs/update.log in the state folder. */
export function launchUpdate(job: UpdateJob): void {
  mkdirSync(join(job.home, "logs"), { recursive: true });
  const log = openSync(join(job.home, "logs", "update.log"), "a");
  try {
    const child = spawn(process.execPath, [join(job.root, "cli", "apply-update.ts"), JSON.stringify(job)], { cwd: job.root, env: process.env, stdio: ["ignore", log, log], detached: true, windowsHide: true });
    child.unref();
  } finally {
    closeSync(log);
  }
}

/** The environment for opening the browser: a launcher started in the background says not to, and this is the person's own ask. */
const opening = (env: NodeJS.ProcessEnv) => {
  const { OPENSOURCEBOOK_NO_OPEN: _no, OPENSOURCEBOOK_BACKGROUND: _bg, ...rest } = env;
  return rest;
};

const lastLine = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .pop();

/**
 * What the process that updates does, in order: the update for this kind of copy (which stops Open Sourcebook and
 * starts it again), then Open Sourcebook opened in the browser. When the update did not finish, `update.json` says why,
 * and Open Sourcebook is started again as it was if nothing runs. Resolves with what happened, for the log.
 */
export async function runJob(job: UpdateJob, deps: { step?: Step; env?: NodeJS.ProcessEnv; running?: () => boolean; now?: () => number } = {}): Promise<{ ok: boolean; message: string }> {
  const env = deps.env ?? process.env;
  const step = deps.step ?? stepIn(job.root);
  const now = () => new Date((deps.now ?? Date.now)()).toISOString();
  const command = join(job.root, "cli", "opensourcebook.mjs");
  const running = deps.running ?? (() => findLauncher(job.home) !== undefined);
  const open = async () => (await step(process.execPath, [command, "open", "--json"], opening(env))).code === 0;
  const failed = async (message: string, options: { restart?: boolean } = {}) => {
    writeRun(job.home, { state: "failed", at: now(), message });
    if (options.restart !== false && !running()) {
      const back = await step(process.execPath, [command, "start", "--background", "--json"], env);
      if (back.code === 0) await open();
    }
    return { ok: false, message };
  };

  if (job.kind === "clone") {
    const r = await step(process.execPath, [command, "update", "--json"], env);
    const answer = lastJson<{ ok?: boolean; updated?: boolean; restarted?: boolean; to?: string; message?: string; failed?: string[]; error?: { message?: string } }>(r.out);
    if (!answer || answer.ok !== true) return failed(answer?.error?.message ?? lastLine(r.err) ?? "The update gave no reason.");
    if (r.code !== 0) {
      const reason =
        answer.message ??
        answer.error?.message ??
        (answer.failed?.length ? `Updated to ${answer.to ?? "the new version"}, but could not finish installing ${answer.failed.join(", ")}.` : undefined) ??
        (answer.restarted === false ? `Updated to ${answer.to ?? "the new version"}, but Open Sourcebook did not start again. Start it with "opensourcebook start".` : undefined) ??
        lastLine(r.err) ??
        "The update did not finish.";
      if (answer.restarted === true) {
        const done = await failed(reason, { restart: false });
        await open();
        return done;
      }
      return failed(reason, { restart: answer.restarted !== false });
    }
    clearRun(job.home);
    if (answer.updated !== true) return { ok: true, message: "Already up to date." };
    if (!answer.restarted) {
      const back = await step(process.execPath, [command, "start", "--background", "--json"], env);
      if (back.code !== 0) return failed(`Updated to ${answer.to ?? "the new version"}, but Open Sourcebook did not start again. Start it with "opensourcebook start".`, { restart: false });
    }
    await open();
    return { ok: true, message: `Updated to ${answer.to ?? "the new version"}.` };
  }

  const install = job.install;
  const own = install ? join(install, "launcher", "bin", "opensourcebook.mjs") : "";
  if (!install || !existsSync(own)) return failed('The install\'s own "opensourcebook" command is missing, so this copy cannot update itself. Run the one-line install again (your projects stay as they are).');
  const r = await step(process.execPath, [own, "update"], { ...env, OPENSOURCEBOOK_HOME: install });
  if (r.code !== 0) return failed(lastLine(r.err) ?? lastLine(r.out) ?? "The update did not finish.");
  clearRun(job.home);
  if (!running()) {
    const back = await step(process.execPath, [command, "start", "--background", "--json"], env);
    if (back.code !== 0) return failed('Updated, but Open Sourcebook did not start again. Start it with "opensourcebook".', { restart: false });
  }
  await open();
  return { ok: true, message: "Updated." };
}
