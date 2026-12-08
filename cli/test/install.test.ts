import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Writable } from "node:stream";
import { diskFullMessage, feed, openLog, sizeWords } from "../disk.ts";
import { install, linkedLine, linkedPackages, missingPackages, needsInstall, recordInstall } from "../install.ts";
import { stubNpm } from "./stub-npm.ts";

const dir = mkdtempSync(join(tmpdir(), "opensourcebook-install-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const LOCK = { name: "p", lockfileVersion: 3, packages: { "": { name: "p" }, "node_modules/a": { version: "1.0.0" }, "node_modules/b": { version: "2.0.0", optional: true } } };

/** A program folder with a lockfile and, unless told not to, packages installed from it (npm's own record of them). */
function folder(name: string, installed: Record<string, { version: string }> | false = { "node_modules/a": { version: "1.0.0" } }): string {
  const pkg = join(dir, name);
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "p", dependencies: { a: "^1.0.0" } }));
  writeFileSync(join(pkg, "package-lock.json"), JSON.stringify(LOCK, null, 2));
  if (installed) {
    mkdirSync(join(pkg, "node_modules", "a"), { recursive: true });
    writeFileSync(join(pkg, "node_modules", "a", "package.json"), "{}");
    writeFileSync(join(pkg, "node_modules", ".package-lock.json"), JSON.stringify({ name: "p", lockfileVersion: 3, packages: installed }));
  }
  return pkg;
}

test("install: needed without packages, and decided from the lockfile's content, not its file time", () => {
  const home = join(dir, "home-1");
  const pkg = folder("pkg", false);
  assert.equal(needsInstall(pkg, home), true);
  assert.equal(needsInstall(join(dir, "nothing-here"), home), false);
  rmSync(pkg, { recursive: true });
  folder("pkg");
  recordInstall(home, pkg);
  assert.equal(needsInstall(pkg, home), false);
  // A fresh checkout gives the lockfile a new time with the same content: nothing to install.
  const later = new Date(Date.now() + 60_000);
  utimesSync(join(pkg, "package-lock.json"), later, later);
  assert.equal(needsInstall(pkg, home), false);
  // A pull that changes the lockfile does need one.
  writeFileSync(join(pkg, "package-lock.json"), JSON.stringify({ ...LOCK, packages: { ...LOCK.packages, "node_modules/a": { version: "1.1.0" } } }));
  assert.equal(needsInstall(pkg, home), true);
});

test("install: with no record, the installed packages are compared with the lockfile, and a match is recorded", () => {
  const home = join(dir, "home-2");
  const same = folder("same");
  assert.equal(needsInstall(same, home), false);
  assert.ok(Object.keys(JSON.parse(readFileSync(join(home, "installs.json"), "utf8"))).some((k) => k.endsWith("same")));
  // An optional package for another system is not required; a package at another version is.
  assert.equal(needsInstall(folder("older", { "node_modules/a": { version: "0.9.0" } }), home), true);
  assert.equal(needsInstall(folder("short", {}), home), true);
  assert.equal(needsInstall(folder("extra", { "node_modules/a": { version: "1.0.0" }, "node_modules/z": { version: "1.0.0" } }), home), true);
});

test("install: a node_modules that is a symbolic link is never installed into, and says whether its packages answer", async () => {
  const home = join(dir, "home-3");
  const other = folder("other-checkout/engine");
  const root = join(dir, "root");
  const engine = join(root, "engine");
  mkdirSync(engine, { recursive: true });
  writeFileSync(join(engine, "package.json"), readFileSync(join(other, "package.json")));
  // The lockfile differs from what the link's packages were made from: still no install through the link.
  writeFileSync(join(engine, "package-lock.json"), JSON.stringify({ ...LOCK, packages: { ...LOCK.packages, "node_modules/a": { version: "1.1.0" } } }));
  // A junction on Windows, which needs no administrator; the type is ignored elsewhere.
  symlinkSync(join(other, "node_modules"), join(engine, "node_modules"), "junction");
  assert.equal(needsInstall(engine, home), false);
  assert.deepEqual(missingPackages(root, home), []);
  const [linked] = linkedPackages(root);
  assert.deepEqual(linked, { dir: "engine", target: join(other, "node_modules"), answers: true });
  assert.match(linkedLine("Engine", linked!), /^ {2}Engine: engine\/node_modules is a symbolic link to .*other-checkout[\\/]engine[\\/]node_modules, and Open Sourcebook does not install into a link .* The packages there answer, so Open Sourcebook goes on with them/);

  const log = join(dir, "install.log");
  assert.equal(await install(engine, log, home), "failed");
  assert.match(readFileSync(log, "utf8"), /is a symbolic link to .* Open Sourcebook does not install into a link/);
  // The folder the link points at is left as it was.
  assert.ok(existsSync(join(other, "node_modules", "a", "package.json")));

  rmSync(join(other, "node_modules", "a"), { recursive: true });
  const [broken] = linkedPackages(root);
  assert.equal(broken!.answers, false);
  assert.match(linkedLine("Engine", broken!), /The packages there do not answer\. Delete the link itself \(not the folder it points at\) and start again/);
});

stubNpm(join(dir, "bin"));

/** A repo root with an engine folder that has a lockfile and no packages yet. */
function rootWithEngine(name: string): { root: string; engine: string } {
  const root = join(dir, name);
  const engine = join(root, "engine");
  mkdirSync(engine, { recursive: true });
  writeFileSync(join(engine, "package.json"), JSON.stringify({ name: "engine" }));
  writeFileSync(join(engine, "package-lock.json"), JSON.stringify({ ...LOCK, v: 1 }));
  return { root, engine };
}

async function npmSays<T>(how: string, run: () => Promise<T>): Promise<T> {
  process.env.STUB_NPM = how;
  try {
    return await run();
  } finally {
    delete process.env.STUB_NPM;
  }
}

test("install: one that fails or is stopped midway is never recorded, so the next check (start's and update's) still finds it", async () => {
  for (const how of ["fail", "killed"]) {
    const home = join(dir, `home-${how}`);
    const { root, engine } = rootWithEngine(`midway-${how}`);
    // It was installed before, from the same lockfile: the record says so, until this install starts.
    await npmSays("ok", () => install(engine, join(dir, `${how}-first.log`), home));
    assert.deepEqual(missingPackages(root, home), []);
    // The stub leaves npm's record of the earlier packages in place, as a half install can: only the launcher's own record tells.
    assert.equal(await npmSays(how, () => install(engine, join(dir, `${how}.log`), home)), "failed");
    assert.deepEqual(missingPackages(root, home), ["engine"], `after "${how}" the engine still needs its install`);
    // The next run finishes it, and then leaves it alone.
    assert.equal(await npmSays("ok", () => install(engine, join(dir, `${how}-again.log`), home)), "done");
    assert.deepEqual(missingPackages(root, home), []);
  }
});

test("install: a changed lockfile means install again; an unchanged complete install is left alone", async () => {
  const home = join(dir, "home-lock");
  const { root, engine } = rootWithEngine("lock-change");
  assert.deepEqual(missingPackages(root, home), ["engine"]);
  assert.equal(await npmSays("ok", () => install(engine, join(dir, "lock.log"), home)), "done");
  assert.deepEqual(missingPackages(root, home), []);
  assert.deepEqual(missingPackages(root, home), [], "asked again, still nothing to do");
  writeFileSync(join(engine, "package-lock.json"), JSON.stringify({ ...LOCK, v: 2 }));
  assert.deepEqual(missingPackages(root, home), ["engine"]);
});

test("install: npm saying the disk is full ends as disk-full, with no throw, and is not recorded", async () => {
  const home = join(dir, "home-full");
  const { root, engine } = rootWithEngine("full");
  assert.equal(await npmSays("full", () => install(engine, join(dir, "full.log"), home)), "disk-full");
  assert.deepEqual(missingPackages(root, home), ["engine"]);
});

test("a log whose writes fail with ENOSPC never throws: it stops writing, says the disk was full, and ends", async () => {
  const full = () =>
    new Writable({
      write(_chunk, _encoding, callback) {
        callback(Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }));
      },
    });
  const log = openLog(join(dir, "never.log"), "w", full);
  log.write("first line\n");
  await new Promise((r) => setImmediate(r));
  log.write("second line\n");
  assert.equal(log.diskFull, true);
  await log.end("last\n");

  // A child's output keeps flowing into it, so the child is never held up.
  const child = (await import("node:child_process")).spawn(process.execPath, ["-e", "for (let i = 0; i < 2000; i++) console.log('x'.repeat(100))"], { stdio: ["ignore", "pipe", "pipe"] });
  const fed = openLog(join(dir, "never-2.log"), "w", full);
  feed(fed, child);
  const code = await new Promise((r) => child.once("close", r));
  assert.equal(code, 0);
  assert.equal(fed.diskFull, true);
  await fed.end();
});

test("the disk-full message: plain, with roughly what is free, that nothing of the person's changed, and what to do", () => {
  const text = diskFullMessage("installing Engine, Web app", dir);
  assert.match(text, /^The disk is full( \((about \d+(\.\d)? [MG]B|less than 1 MB) free\))?, so Open Sourcebook could not finish installing Engine, Web app\. Nothing of yours was changed: your projects, your settings and your keys are as they were\. Free some space, then run the same command again; it finishes what is left\.$/);
  assert.doesNotMatch(text, /\n|at .*\(|Error/, "no stack trace");
  assert.equal(sizeWords(85 * 1024 ** 2), "about 85 MB");
  assert.equal(sizeWords(1.25 * 1024 ** 3), "about 1.3 GB");
  assert.equal(sizeWords(1000), "less than 1 MB");
});
