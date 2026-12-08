/**
 * Updates inside the app (cli/updates.ts): versions, which kind of copy this is, the look for a newer one on a clone
 * and on the one-line install, "Update and restart" and the process that does it, and the launcher's routes for them.
 * Never the real remote or GitHub: git repositories built here and a fetch that answers from a table.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { Phone } from "../phone.ts";
import {
  CannotUpdate,
  UPDATE_RUN_FILE,
  Updates,
  archiveSource,
  checkInstall,
  cloneFound,
  compareInstall,
  compareVersions,
  copyKind,
  githubRepo,
  installHomeOf,
  lastJson,
  runJob,
  type Step,
  type UpdateJob,
} from "../updates.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-updates-")));
after(() => rmSync(base, { recursive: true, force: true }));

const emptyConfig = join(base, "gitconfig");
writeFileSync(emptyConfig, "");
const gitEnv = { GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid" };
Object.assign(process.env, gitEnv);

function git(dir: string, ...args: string[]): string {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

function write(dir: string, file: string, text: string): void {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}

let n = 0;
const folder = (name: string) => {
  const dir = join(base, `${name}-${++n}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};

const CHANGES = "# What is new in Open Sourcebook\n\n## 2026-11-30\n\n- Home has one New project button.\n";

/** A clone of a bare remote, as a person has it: version 0.2.0. */
function clone(): { seed: string; copy: string; home: string } {
  const dir = folder("clone");
  const seed = join(dir, "seed");
  mkdirSync(seed);
  git(seed, "init", "-q", "-b", "main");
  write(seed, "package.json", '{"name":"opensourcebook-app","version":"0.2.0"}\n');
  write(seed, "CHANGES.md", CHANGES);
  git(seed, "add", ".");
  git(seed, "commit", "-q", "-m", "first");
  const remote = join(dir, "remote.git");
  git(dir, "clone", "-q", "--bare", seed, remote);
  git(seed, "remote", "add", "origin", remote);
  git(seed, "fetch", "-q", "origin");
  const copy = join(dir, "copy");
  git(dir, "clone", "-q", remote, copy);
  return { seed, copy, home: join(dir, "state") };
}

/** A one-line install's folder: app/ with its files, app.manifest and the install's own command beside it. */
function installed(version = "0.2.0", changes = CHANGES, archive = "https://github.com/someone/opensourcebook/archive/refs/heads/main.tar.gz"): { home: string; app: string; state: string } {
  const home = folder("install");
  const app = join(home, "app");
  write(app, "package.json", JSON.stringify({ name: "opensourcebook-app", version }));
  write(app, "CHANGES.md", changes);
  write(home, "app.manifest", "package.json\nCHANGES.md\n");
  write(home, "launcher/bin/opensourcebook.mjs", "// the install's command\n");
  write(home, "launcher/source.json", JSON.stringify({ archive }));
  return { home, app, state: join(home, "state") };
}

/** A fetch that answers GitHub's raw files from a table, or fails like a computer with no network. */
function github(files: Record<string, string> | "offline"): typeof fetch & { asked: string[] } {
  const asked: string[] = [];
  const f = (async (url: string | URL) => {
    asked.push(String(url));
    if (files === "offline") throw new TypeError("fetch failed");
    const name = String(url).split("/").pop()!;
    return name in files ? new Response(files[name]) : new Response("Not found", { status: 404 });
  }) as typeof fetch & { asked: string[] };
  f.asked = asked;
  return f;
}

test("versions compare by their numbers, and anything that is not one is the oldest", () => {
  assert.ok(compareVersions("0.3.0", "0.2.9") > 0);
  assert.ok(compareVersions("v0.2.10", "0.2.9") > 0);
  assert.equal(compareVersions("0.2.0", "v0.2.0"), 0);
  assert.ok(compareVersions("0.2.0", "1.0.0") < 0);
  assert.ok(compareVersions("not one", "0.0.1") < 0);
  assert.equal(compareVersions(undefined, ""), 0);
});

test("the kind of copy: the desktop app says so, a clone has git, the one-line install has its folder around it, anything else is other", () => {
  const { copy } = clone();
  const { app } = installed();
  const plain = folder("plain");
  assert.equal(copyKind(copy, {}), "clone");
  assert.equal(copyKind(app, {}), "install");
  assert.equal(installHomeOf(app), dirname(app));
  assert.equal(copyKind(plain, {}), "other");
  assert.equal(installHomeOf(plain), undefined);
  assert.equal(copyKind(copy, { OPENSOURCEBOOK_UPDATES: "desktop" }), "desktop");
});

test("addresses: a GitHub remote or branch archive gives its repository; anything else gives none", () => {
  assert.equal(githubRepo("https://github.com/someone/opensourcebook.git"), "someone/opensourcebook");
  assert.equal(githubRepo("https://token@github.com/someone/opensourcebook"), "someone/opensourcebook");
  assert.equal(githubRepo("git@github.com:someone/opensourcebook.git"), "someone/opensourcebook");
  assert.equal(githubRepo("/tmp/remote.git"), undefined);
  assert.deepEqual(archiveSource("https://github.com/someone/opensourcebook/archive/refs/heads/main.tar.gz"), { repo: "someone/opensourcebook", branch: "main" });
  assert.equal(archiveSource("/tmp/app.tar.gz"), undefined);
});

test("the one-line install: newer when the version is higher or CHANGES.md says something new, and those lines are what is new", () => {
  const newer = CHANGES.replace("## 2026-11-30", "## 2026-12-02\n\n- Settings shows the version you have.\n\n## 2026-11-30");
  assert.deepEqual(compareInstall({ version: "0.2.0", changes: CHANGES }, { version: "0.2.0", changes: CHANGES }), { state: "current" });
  assert.deepEqual(compareInstall({ version: "0.2.0", changes: CHANGES }, { version: "0.2.0", changes: newer }, "https://x/CHANGES.md"), {
    state: "available",
    latest: { version: "0.2.0", label: "0.2.0 of 2026-12-02", notes: ["Settings shows the version you have."], link: "https://x/CHANGES.md" },
  });
  const higher = compareInstall({ version: "0.2.0", changes: CHANGES }, { version: "0.3.0", changes: CHANGES });
  assert.equal(higher.state, "available");
  assert.equal(higher.state === "available" && higher.latest.version, "0.3.0");
});

test("the one-line install asks GitHub for its branch's newest files, and says plainly when it is offline or not from GitHub", async () => {
  const { home, app } = installed();
  const newer = CHANGES.replace("## 2026-11-30", "## 2026-12-02\n\n- Update and restart.\n\n## 2026-11-30");
  const f = github({ "package.json": '{"version":"0.3.0"}', "CHANGES.md": newer });
  const found = await checkInstall({ root: app, home, env: {}, fetchImpl: f });
  assert.equal(found.state, "available");
  assert.deepEqual(found.state === "available" && found.latest, { version: "0.3.0", label: "0.3.0 of 2026-12-02", notes: ["Update and restart."], link: "https://github.com/someone/opensourcebook/blob/main/CHANGES.md" });
  assert.deepEqual(f.asked.sort(), ["https://raw.githubusercontent.com/someone/opensourcebook/main/CHANGES.md", "https://raw.githubusercontent.com/someone/opensourcebook/main/package.json"]);

  const same = await checkInstall({ root: app, home, env: {}, fetchImpl: github({ "package.json": '{"version":"0.2.0"}', "CHANGES.md": CHANGES }) });
  assert.deepEqual(same, { state: "current" });

  const offline = await checkInstall({ root: app, home, env: {}, fetchImpl: github("offline") });
  assert.equal(offline.state, "failed");
  assert.match(offline.state === "failed" ? offline.message : "", /Could not reach GitHub/);

  const local = await checkInstall({ root: app, home, env: { OPENSOURCEBOOK_ARCHIVE: "/tmp/app.tar.gz" }, fetchImpl: github("offline") });
  assert.equal(local.state, "failed");
  assert.match(local.state === "failed" ? local.message : "", /opensourcebook update/);
});

test("a clone's check is read from opensourcebook update --check: up to date, newer with what is new, blocked with why, or why it could not look", () => {
  assert.deepEqual(cloneFound({ ok: true, available: false }, "0.2.0"), { state: "current" });
  assert.deepEqual(cloneFound({ ok: true, available: true, to: "ab12cd3 of 2026-12-01", toVersion: "0.3.0", changes: [{ date: "2026-12-01", text: "New." }] }, "0.2.0", "https://l"), {
    state: "available",
    latest: { version: "0.3.0", label: "0.3.0 (ab12cd3 of 2026-12-01)", notes: ["New."], link: "https://l" },
  });
  const blocked = cloneFound({ ok: true, available: true, to: "ab12cd3 of 2026-12-01", blocked: "This copy has changes of its own" }, "0.2.0");
  assert.equal(blocked.state === "available" && blocked.blocked, "This copy has changes of its own");
  assert.deepEqual(cloneFound({ ok: false, error: { code: "fetch_failed", message: "Could not fetch." } }, "0.2.0"), { state: "failed", message: "Could not fetch." });
  assert.equal(cloneFound(undefined, "0.2.0").state, "failed");
  assert.deepEqual(lastJson("progress\n{\"ok\":true}\n"), { ok: true });
});

/** A stand-in for `opensourcebook update --check --json`, answering with what it is given. */
const checkSays =
  (answer: unknown, calls: string[][] = []): Step =>
  async (_command, args) => (calls.push(args.slice(1)), { code: 0, out: `${JSON.stringify(answer)}\n`, err: "" });

test("a clone: Settings' look runs the check, the version is the package's with the commit, and Update and restart hands the job on", async () => {
  const { copy, home } = clone();
  const head = git(copy, "rev-parse", "HEAD");
  const calls: string[][] = [];
  const launched: UpdateJob[] = [];
  const updates = new Updates({
    root: copy,
    home,
    env: {},
    step: checkSays({ ok: true, available: true, to: "ab12cd3 of 2026-12-01", toVersion: "0.3.0", changes: [{ date: "2026-12-01", text: "Update and restart." }] }, calls),
    launch: (job) => launched.push(job),
  });
  const first = updates.view();
  assert.equal(first.kind, "clone");
  assert.equal(first.state, "idle");
  assert.match(first.current, new RegExp(`^0\\.2\\.0 \\(${head.slice(0, 7)} of \\d{4}-\\d\\d-\\d\\d\\)$`));
  assert.equal(first.canUpdate, false);
  assert.throws(() => updates.apply(), CannotUpdate, "nothing to update to before a look");

  assert.equal(updates.startCheck().state, "checking");
  const seen = await updates.check();
  assert.deepEqual(calls[0], ["update", "--check", "--json"]);
  assert.equal(seen.state, "available");
  assert.equal(seen.canUpdate, true);
  assert.deepEqual(seen.latest, { version: "0.3.0", label: "0.3.0 (ab12cd3 of 2026-12-01)", notes: ["Update and restart."] });
  assert.ok(seen.checkedAt);

  const going = updates.apply();
  assert.equal(going.state, "updating");
  assert.equal(going.canUpdate, false, "not twice");
  assert.deepEqual(launched, [{ kind: "clone", root: copy, home }]);
  assert.equal(JSON.parse(readFileSync(join(home, UPDATE_RUN_FILE), "utf8")).state, "running");
  assert.equal(updates.apply().state, "updating", "a second press waits for the first");
  assert.equal(launched.length, 1);

  // The update stopped short with this launcher still running: the page hears why, and can try again.
  writeFileSync(join(home, UPDATE_RUN_FILE), JSON.stringify({ state: "failed", at: new Date().toISOString(), message: "git could not move this copy forward." }));
  const after = updates.view();
  assert.equal(after.state, "available");
  assert.equal(after.run?.message, "git could not move this copy forward.");
  assert.equal(after.canUpdate, true);
});

test("a clone with changes of its own: the newer version is shown, and Update and restart is refused with why", async () => {
  const { copy, home } = clone();
  const updates = new Updates({ root: copy, home, env: {}, step: checkSays({ ok: true, available: true, to: "ab12cd3 of 2026-12-01", blocked: "This copy has changes of its own to files that come with Open Sourcebook (web/x.ts)" }), launch: () => assert.fail("never started") });
  const seen = await updates.check();
  assert.equal(seen.state, "available");
  assert.equal(seen.canUpdate, false);
  assert.match(seen.blocked ?? "", /changes of its own/);
  assert.throws(() => updates.apply(), (e: Error) => e instanceof CannotUpdate && /changes of its own/.test(e.message));
  assert.equal(existsSync(join(home, UPDATE_RUN_FILE)), false);
});

test("a clone's quiet look asks the remote first: nothing new or no answer runs no fetch, and keeps what an earlier look found", async () => {
  const { copy, home } = clone();
  const calls: string[][] = [];
  let remote: boolean | undefined = false;
  const updates = new Updates({ root: copy, home, env: {}, step: checkSays({ ok: true, available: true, to: "ab12cd3 of 2026-12-01" }, calls), remoteHasNewer: async () => remote });
  assert.equal((await updates.check({ quiet: true })).state, "current");
  assert.equal(calls.length, 0, "no fetch when the remote has nothing new");
  remote = true;
  assert.equal((await updates.check({ quiet: true })).state, "available");
  assert.equal(calls.length, 1);
  remote = undefined;
  const offline = await updates.check({ quiet: true });
  assert.equal(offline.state, "available", "offline says nothing new and keeps the button");
  assert.equal(offline.message, undefined);
});

test("a clone on another branch: the look says why it cannot update, and the button never shows", async () => {
  const { copy, home } = clone();
  git(copy, "switch", "-q", "-c", "mine");
  const updates = new Updates({ root: copy, home, env: {}, step: () => assert.fail("no check on another branch") });
  const seen = await updates.check();
  assert.equal(seen.state, "failed");
  assert.match(seen.message ?? "", /on the branch "mine"/);
  assert.equal(seen.latest, undefined);
});

test("the one-line install, the desktop app and anything else say what they are", async () => {
  const { home, app, state } = installed();
  const install = new Updates({ root: app, home: state, env: {}, fetchImpl: github({ "package.json": '{"version":"0.3.0"}', "CHANGES.md": CHANGES }) });
  assert.equal(install.kind, "install");
  assert.equal(install.view().current, "0.2.0 of 2026-11-30");
  const seen = await install.check();
  assert.equal(seen.state, "available");
  assert.equal(seen.canUpdate, true);
  const launched: UpdateJob[] = [];
  const again = new Updates({ root: app, home: state, env: {}, fetchImpl: github({ "package.json": '{"version":"0.3.0"}', "CHANGES.md": CHANGES }), launch: (j) => launched.push(j) });
  await again.check();
  again.apply();
  assert.deepEqual(launched, [{ kind: "install", root: app, home: state, install: home }]);

  const desktop = new Updates({ root: app, home: state, env: { OPENSOURCEBOOK_UPDATES: "desktop" } });
  assert.equal(desktop.view().kind, "desktop");
  assert.match(desktop.view().message ?? "", /desktop app keeps Open Sourcebook up to date/);
  assert.equal((await desktop.check()).state, "idle");

  const plain = folder("plain");
  write(plain, "package.json", '{"version":"0.2.0"}');
  const other = new Updates({ root: plain, home: join(plain, "state"), env: {} });
  assert.equal(other.view().kind, "other");
  assert.equal(other.view().canUpdate, false);
  assert.throws(() => other.apply(), CannotUpdate);
});

test("the quiet look in the background is off with OPENSOURCEBOOK_UPDATE_CHECK=0", () => {
  const { copy, home } = clone();
  const updates = new Updates({ root: copy, home, env: { OPENSOURCEBOOK_UPDATE_CHECK: "0" } });
  updates.watch();
  assert.equal((updates as unknown as { timer?: unknown }).timer, undefined);
  const on = new Updates({ root: copy, home, env: {} });
  on.watch();
  assert.ok((on as unknown as { timer?: unknown }).timer);
  on.stop();
});

test("Check for updates automatically: on by default, kept in the state folder, and the look in the background skips while it is off", async (t) => {
  const { copy, home } = clone();
  const calls: string[][] = [];
  const updates = new Updates({ root: copy, home, env: {}, step: checkSays({ ok: true, available: false }, calls), remoteHasNewer: async () => true });
  assert.equal(updates.view().auto, true);
  assert.equal(updates.setAuto(false).auto, false);
  assert.equal(new Updates({ root: copy, home, env: {} }).view().auto, false);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  updates.watch();
  t.mock.timers.tick(61_000);
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.length, 0);
  updates.setAuto(true);
  t.mock.timers.tick(6 * 60 * 60_000);
  await new Promise((r) => setImmediate(r));
  assert.ok(calls.length > 0);
  updates.stop();
});

/** A stand-in for the programs the process that updates runs, answering by the words it is given. */
function steps(answers: Record<string, { code?: number; out?: unknown; err?: string }>) {
  const ran: string[] = [];
  const step: Step = async (_command, args, env) => {
    const words = args.slice(1).join(" ");
    ran.push(env.OPENSOURCEBOOK_NO_OPEN ? `${words} (no open)` : words);
    const a = answers[words] ?? {};
    return { code: a.code ?? 0, out: a.out === undefined ? "" : `${JSON.stringify(a.out)}\n`, err: a.err ?? "" };
  };
  return { step, ran };
}

test("Update and restart on a clone: the update restarts Open Sourcebook, then it opens in the browser even from a launcher in the background", async () => {
  const home = folder("job");
  writeFileSync(join(home, UPDATE_RUN_FILE), "{}");
  const { step, ran } = steps({ "update --json": { out: { ok: true, updated: true, restarted: true, to: "ab12cd3 of 2026-12-01" } } });
  const done = await runJob({ kind: "clone", root: "/copy", home }, { step, env: { OPENSOURCEBOOK_NO_OPEN: "1" }, running: () => true });
  assert.deepEqual(done, { ok: true, message: "Updated to ab12cd3 of 2026-12-01." });
  assert.deepEqual(ran, ["update --json (no open)", "open --json"]);
  assert.equal(existsSync(join(home, UPDATE_RUN_FILE)), false);
});

test("Update and restart on a clone that refuses (its own changes): nothing is changed, the reason is kept for the page, and the running copy is left as it is", async () => {
  const home = folder("job");
  const { step, ran } = steps({ "update --json": { code: 1, out: { ok: false, error: { code: "local_changes", message: "This copy has changes of its own." } } } });
  const done = await runJob({ kind: "clone", root: "/copy", home }, { step, env: {}, running: () => true });
  assert.equal(done.ok, false);
  assert.deepEqual(ran, ["update --json"]);
  const run = JSON.parse(readFileSync(join(home, UPDATE_RUN_FILE), "utf8"));
  assert.equal(run.state, "failed");
  assert.equal(run.message, "This copy has changes of its own.");
});

test("Update and restart on a clone when update exits 1 after restarting (unfinished install): records failure, opens the browser, and does not clear update.json", async () => {
  const home = folder("job");
  const message = 'Engine could not be installed; npm\'s own words are in /tmp/install-engine.log. "opensourcebook start" tries again.';
  const { step, ran } = steps({
    "update --json": { code: 1, out: { ok: true, updated: true, restarted: true, to: "ab12cd3 of 2026-12-01", failed: ["engine"], message } },
  });
  const done = await runJob({ kind: "clone", root: "/copy", home }, { step, env: {}, running: () => true });
  assert.deepEqual(done, { ok: false, message });
  assert.doesNotMatch(done.message, /^Updated to /);
  assert.deepEqual(ran, ["update --json", "open --json"]);
  assert.equal(existsSync(join(home, UPDATE_RUN_FILE)), true);
  const run = JSON.parse(readFileSync(join(home, UPDATE_RUN_FILE), "utf8"));
  assert.equal(run.state, "failed");
  assert.equal(run.message, message);
});

test("Update and restart on a clone when update exits 1 because restart failed: records failure and does not retry start", async () => {
  const home = folder("job");
  const message = 'Open Sourcebook was running and was stopped, but did not start again (port 9500 is in use). Start it with "opensourcebook start".';
  const { step, ran } = steps({
    "update --json": { code: 1, out: { ok: true, updated: true, restarted: false, to: "ab12cd3 of 2026-12-01", message } },
  });
  const done = await runJob({ kind: "clone", root: "/copy", home }, { step, env: {}, running: () => false });
  assert.deepEqual(done, { ok: false, message });
  assert.deepEqual(ran, ["update --json"]);
  const run = JSON.parse(readFileSync(join(home, UPDATE_RUN_FILE), "utf8"));
  assert.equal(run.state, "failed");
  assert.equal(run.message, message);
});

test("Update and restart on a clone when update exits 1 while already up to date (unfinished install): records failure and restarts if nothing runs", async () => {
  const home = folder("job");
  const message = "Engine could not be installed.";
  const { step, ran } = steps({
    "update --json": { code: 1, out: { ok: true, updated: false, message } },
  });
  const done = await runJob({ kind: "clone", root: "/copy", home }, { step, env: {}, running: () => false });
  assert.deepEqual(done, { ok: false, message });
  assert.deepEqual(ran, ["update --json", "start --background --json", "open --json"]);
  const run = JSON.parse(readFileSync(join(home, UPDATE_RUN_FILE), "utf8"));
  assert.equal(run.state, "failed");
  assert.equal(run.message, message);
});

test("Update and restart on a clone when update exits 1 without a message: falls back to a plain failure notice", async () => {
  const home = folder("job");
  const { step, ran } = steps({
    "update --json": { code: 1, out: { ok: true, updated: true, restarted: true, to: "ab12cd3" } },
  });
  const done = await runJob({ kind: "clone", root: "/copy", home }, { step, env: {}, running: () => true });
  assert.equal(done.ok, false);
  assert.equal(done.message, "The update did not finish.");
  assert.deepEqual(ran, ["update --json", "open --json"]);
  const run = JSON.parse(readFileSync(join(home, UPDATE_RUN_FILE), "utf8"));
  assert.equal(run.state, "failed");
  assert.equal(run.message, "The update did not finish.");
});

test("Update and restart on the one-line install: the install's own update, then the browser; when it fails with nothing running, Open Sourcebook starts again as it was", async () => {
  const { home } = installed();
  const own = `${join(home, "launcher", "bin", "opensourcebook.mjs")}`;
  const ok = steps({});
  const seenEnv: NodeJS.ProcessEnv[] = [];
  const step: Step = async (command, args, env) => (seenEnv.push(env), ok.step(command, args, env));
  assert.deepEqual(await runJob({ kind: "install", root: join(home, "app"), home: join(home, "state"), install: home }, { step, env: {}, running: () => true }), { ok: true, message: "Updated." });
  assert.deepEqual(ok.ran, ["update", "open --json"]);
  assert.equal(seenEnv[0]!.OPENSOURCEBOOK_HOME, home, "the install's update acts on its own folder");

  const failing = steps({ update: { code: 1, err: "Open Sourcebook could not be downloaded from https://github.com/x.\nCheck the internet connection and run the same command again." } });
  const calls: string[][] = [];
  const done = await runJob({ kind: "install", root: join(home, "app"), home: join(home, "state"), install: home }, { step: async (c, a, e) => (calls.push([c, ...a]), failing.step(c, a, e)), env: {}, running: () => false });
  assert.equal(done.ok, false);
  assert.deepEqual(failing.ran, ["update", "start --background --json", "open --json"]);
  assert.equal(calls[0]![1], own);
  assert.match(JSON.parse(readFileSync(join(home, "state", UPDATE_RUN_FILE), "utf8")).message, /Check the internet connection/);
});

function call(port: number, method: string, path: string): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method, path, headers: { host: `127.0.0.1:${port}`, "x-phone-token": "phone-token-0123456789" } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(text) }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("the launcher's routes: what this copy is, a look now, and Update and restart, refused with why when it cannot", async () => {
  const { copy, home } = clone();
  const launched: UpdateJob[] = [];
  const updates = new Updates({ root: copy, home, env: {}, step: checkSays({ ok: true, available: true, to: "ab12cd3 of 2026-12-01", toVersion: "0.3.0" }), launch: (j) => launched.push(j) });
  const phone = new Phone({ home, webPort: 1, doorPort: 0, controlPort: 0, token: "phone-token-0123456789", say: () => undefined, ansi: false, listenHost: "127.0.0.1", updates });
  try {
    await phone.start(false);
    const port = phone.controlPort;
    const first = await call(port, "GET", "/launcher/updates");
    assert.equal(first.status, 200);
    assert.equal(first.body.kind, "clone");
    assert.equal(first.body.version, "0.2.0");
    const early = await call(port, "POST", "/launcher/updates/apply");
    assert.equal(early.status, 409);
    assert.equal(early.body.error, "cannot_update");
    const checking = await call(port, "POST", "/launcher/updates/check");
    assert.equal(checking.status, 202);
    assert.equal(checking.body.state, "checking");
    await updates.check();
    assert.equal((await call(port, "GET", "/launcher/updates")).body.state, "available");
    const going = await call(port, "POST", "/launcher/updates/apply");
    assert.equal(going.status, 202);
    assert.equal(going.body.state, "updating");
    assert.equal(launched.length, 1);
    assert.equal(first.body.auto, true);
    const off = await call(port, "POST", "/launcher/updates/auto/off");
    assert.equal(off.status, 200);
    assert.equal(off.body.auto, false);
    assert.equal((await call(port, "GET", "/launcher/updates")).body.auto, false);
    assert.equal((await call(port, "POST", "/launcher/updates/auto/on")).body.auto, true);
  } finally {
    await phone.stop();
  }
});
