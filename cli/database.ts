/**
 * The engine's local database on native Node 24: its migrations (engine/migrations) applied with `node:sqlite` into
 * `db.sqlite` under the engine data folder, on the first start and again whenever a migration file appears that the
 * last run did not apply. On upgrade, the launcher copies the earlier database and files before applying SQL.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { appDataOf, engineState } from "./app-data.ts";
import { feed, openLog } from "./disk.ts";

/** The migration files, in the order wrangler applies them. */
export function migrationFiles(engineDir: string): string[] {
  const dir = join(engineDir, "migrations");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
}

/**
 * Running on this computer always uses wrangler.toml so the desktop app, one-line install and clones share the
 * same local D1 database, R2 store and queues. wrangler.local.toml is only for deploying to Cloudflare with
 * `wrangler deploy --config wrangler.local.toml`.
 */
export function engineConfig(_engineDir?: string): string {
  return "wrangler.toml";
}

/** An earlier local database may have used the deployer's config before local runs shared one config. */
export function localOverrideDatabaseId(engineDir: string): string | undefined {
  const file = join(engineDir, "wrangler.local.toml");
  return existsSync(file) ? databaseIdIn(readFileSync(file, "utf8")) : undefined;
}

/** The database name the engine's settings file binds (its `database_name`). */
export function databaseName(engineDir: string): string {
  const toml = readFileSync(join(engineDir, engineConfig(engineDir)), "utf8");
  const match = /^\s*database_name\s*=\s*"([^"]+)"/m.exec(toml);
  if (!match) throw new Error(`engine/${engineConfig(engineDir)} names no D1 database_name.`);
  return match[1]!;
}

/** The database id the engine's settings file gives its D1 database: `preview_database_id` (what local D1 uses) or `database_id`. */
export function databaseIdIn(toml: string): string | undefined {
  const block = toml.split(/^\s*\[\[d1_databases\]\]\s*$/m)[1]?.split(/^\s*\[/m)[0] ?? "";
  return /^\s*preview_database_id\s*=\s*"([^"]+)"/m.exec(block)?.[1] ?? /^\s*database_id\s*=\s*"([^"]+)"/m.exec(block)?.[1];
}

export function databaseId(engineDir: string): string {
  const id = databaseIdIn(readFileSync(join(engineDir, engineConfig(engineDir)), "utf8"));
  if (!id) throw new Error(`engine/${engineConfig(engineDir)} names no D1 database_id.`);
  return id;
}

/** Where an older Miniflare copy kept the local database (v3/d1): beside the engine, or the app data folder's `data/`. */
export const localStateDir = (engineDir: string) => join(engineState(engineDir), "v3", "d1");

/** The folder of an older local D1's database files (Miniflare). */
export const databaseFiles = (engineDir: string) => join(localStateDir(engineDir), "miniflare-D1DatabaseObject");

/** The native engine's SQLite file (`engine/src/native`). */
export const nativeDbPath = (engineDir: string, env: NodeJS.ProcessEnv = process.env) => join(engineState(engineDir, env), "db.sqlite");

/**
 * The file local D1 keeps a database id in. Each database is a storage object of the local Workers runtime, named
 * from the id the way the runtime names any object from a name: an HMAC-SHA256 of the name under the SHA-256 of its
 * class's key, the first 16 bytes, then an HMAC of those, the first 16 bytes. The file name is the data a person has,
 * so the runtime keeps it the same from version to version.
 */
export function databaseFile(engineDir: string, id: string): string {
  const key = createHash("sha256").update("miniflare-D1DatabaseObject").digest();
  const first = createHmac("sha256", key).update(id).digest().subarray(0, 16);
  const second = createHmac("sha256", key).update(first).digest().subarray(0, 16);
  return join(databaseFiles(engineDir), `${Buffer.concat([first, second]).toString("hex")}.sqlite`);
}

/** What `.opensourcebook/state.json` keeps about the database: the migrations applied, per database id. */
export type Applied = Record<string, string[]>;

/**
 * True when the native database needs its migrations: its file is not there, a recovery is unfinished, or a
 * migration file is not in the list applied to that database id (kept for the launcher's state file).
 */
export function needsMigrations(engineDir: string, applied: Applied): boolean {
  const id = databaseId(engineDir);
  if (!existsSync(nativeDbPath(engineDir)) || existsSync(recoveryMarker(engineDir))) return true;
  return migrationFiles(engineDir).some((f) => !(applied[id] ?? []).includes(f));
}

/** A recovery must finish migrations even if a previous start stopped after installing the snapshot. */
export const recoveryMarker = (engineDir: string) => `${databaseFile(engineDir, databaseId(engineDir))}.recovered`;

/** How many projects each database holds; unreadable files are omitted, never mistaken for empty databases. */
export function projectCounts(files: string[]): Record<string, number> {
  if (!files.length) return {};
  // In a child with warnings off: Node's SQLite says it is experimental on stderr, which is not for the person.
  const script = `const { DatabaseSync } = require("node:sqlite"); const out = {};
for (const f of JSON.parse(process.argv[1])) { try { const d = new DatabaseSync(f, { readOnly: true });
  const has = d.prepare("select 1 from sqlite_master where type = 'table' and name = 'projects'").get();
  out[f] = has ? Number(d.prepare("select count(*) as n from projects").get().n) : 0; d.close(); } catch {} }
process.stdout.write(JSON.stringify(out));`;
  const r = spawnSync(process.execPath, ["--no-warnings", "-e", script, JSON.stringify(files)], { encoding: "utf8", timeout: 20_000, windowsHide: true });
  try {
    return JSON.parse(r.stdout) as Record<string, number>;
  } catch {
    return {};
  }
}

/** The database ids this copy's engine settings file has had in its history, newest first (from git, when there is one). */
export function pastDatabaseIds(root: string): string[] {
  const r = spawnSync("git", ["-C", root, "log", "--format=", "-p", "--", "engine/wrangler.toml"], { encoding: "utf8", timeout: 10_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  const ids = [...(r.stdout ?? "").matchAll(/^[-+]\s*(?:preview_)?database_id\s*=\s*"([^"]+)"/gm)].map((m) => m[1]!);
  const override = localOverrideDatabaseId(join(root, "engine"));
  return [...new Set([...ids, ...(override ? [override] : [])])];
}

/** Another local database that holds projects, beside the empty one in use, and its id when it can be told. */
export interface Earlier {
  file: string;
  id?: string;
  projects: number;
}

/**
 * The local databases other than the one in use that hold projects, when the one in use holds none: what a person
 * whose database id changed is missing. `ids` are the ids that file names are checked against.
 */
export function earlierDatabases(engineDir: string, ids: string[], counts: (files: string[]) => Record<string, number> = projectCounts): Earlier[] {
  const dir = databaseFiles(engineDir);
  if (!existsSync(dir)) return [];
  const current = databaseFile(engineDir, databaseId(engineDir));
  // The one used most recently first: the database a person was using before the id changed.
  const used = (f: string) => Math.max(...[f, `${f}-wal`].map((x) => (existsSync(x) ? statSync(x).mtimeMs : 0)));
  const others = readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite").map((f) => join(dir, f)).filter((f) => f !== current).sort((a, b) => used(b) - used(a));
  if (!others.length) return [];
  const n = counts([current, ...others]);
  if ((n[current] ?? 0) > 0) return [];
  const byFile = new Map(ids.map((id) => [databaseFile(engineDir, id), id]));
  return others.filter((f) => (n[f] ?? 0) > 0).map((file) => ({ file, projects: n[file]!, ...(byFile.has(file) ? { id: byFile.get(file)! } : {}) }));
}

/** Keep paths within the copy short; show app data paths outside it in full. */
function showPath(root: string, file: string): string {
  const base = resolve(root);
  const full = resolve(file);
  return full === base || full.startsWith(base + sep) ? relative(root, file) : file;
}

/** Copies a sole earlier database with projects, or explains conflicting databases without changing them. */
export function reconcileLocalDatabases(engineDir: string, root: string, options: {
  say: (line: string) => void;
  ids?: string[];
  counts?: (files: string[]) => Record<string, number>;
  now?: () => Date;
}): { copied: boolean; warning?: string } {
  const dir = databaseFiles(engineDir);
  if (!existsSync(dir)) return { copied: false };
  const current = databaseFile(engineDir, databaseId(engineDir));
  const used = (f: string) => Math.max(...[f, `${f}-wal`].map((x) => existsSync(x) ? statSync(x).mtimeMs : 0));
  const others = readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")
    .map((f) => join(dir, f)).filter((f) => f !== current).sort((a, b) => used(b) - used(a));
  if (!others.length) return { copied: false };
  const n = (options.counts ?? projectCounts)([current, ...others]);
  const unreadable = [current, ...others].filter((file) => existsSync(file) && !Number.isSafeInteger(n[file]));
  if (unreadable.length) throw new Error(`Could not read local database ${unreadable.map((file) => showPath(root, file)).join("; ")}; no database was replaced.`);
  const currentCount = n[current] ?? 0;
  const nonEmptyOthers = others.filter((f) => (n[f] ?? 0) > 0);
  const byFile = new Map((options.ids ?? []).map((id) => [databaseFile(engineDir, id), id]));
  const describe = (file: string) => `${showPath(root, file)} (${n[file] ?? 0} project${n[file] === 1 ? "" : "s"}${byFile.has(file) ? `, database id ${byFile.get(file)}` : ""})`;
  if (currentCount === 0 && nonEmptyOthers.length === 1) {
    const src = nonEmptyOthers[0]!;
    const stamp = (options.now ?? (() => new Date()))().toISOString().replace(/[:.]/g, "-");
    const backupSrc = `${src}.migrated-${stamp}.bak`;
    const backup = `${current}.empty-${stamp}.bak`;
    const sourceFiles = [src, `${src}-wal`, `${src}-shm`].filter(existsSync);
    const currentFiles = [current, `${current}-wal`, `${current}-shm`].filter(existsSync);
    const emptyBackup = (file: string) => file === current ? backup : `${backup}${file.slice(current.length)}`;
    for (const target of [...sourceFiles.map((file) => `${file}.migrated-${stamp}.bak`), ...currentFiles.map(emptyBackup)]) {
      if (existsSync(target)) throw new Error(`The database backup already exists: ${showPath(root, target)}`);
    }
    const temp = `${current}.copy-${process.pid}.tmp`;
    // Read-only VACUUM INTO includes committed WAL pages without checkpointing or writing to the earlier database.
    const script = `const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.argv[1], { readOnly: true });
try { db.prepare("VACUUM INTO ?").run(process.argv[2]); } finally { db.close(); }
const copy = new DatabaseSync(process.argv[2], { readOnly: true });
try { if (copy.prepare("PRAGMA quick_check").get().quick_check !== "ok") throw new Error("Snapshot integrity check failed"); } finally { copy.close(); }`;
    const moved: Array<[string, string]> = [];
    let installed = false;
    try {
      const result = spawnSync(process.execPath, ["--no-warnings", "-e", script, src, temp], { encoding: "utf8", timeout: 120_000, windowsHide: true });
      if (result.error || result.status !== 0) throw new Error(`Could not copy the earlier local database: ${result.error?.message ?? result.stderr}`);
      const copiedCount = (options.counts ?? projectCounts)([temp])[temp];
      if (copiedCount !== n[src]) throw new Error(`Could not verify the copied local database ${showPath(root, temp)}: expected ${n[src]} projects, found ${copiedCount ?? "an unknown count"}; the earlier database remains at ${showPath(root, src)}.`);
      // Written before replacing anything: a crash or failed migration must not trust the empty database's old record.
      writeFileSync(recoveryMarker(engineDir), "Migrations pending after database recovery.\n", { mode: 0o600 });
      const move = (from: string, to: string) => { renameSync(from, to); moved.push([from, to]); };
      for (const file of currentFiles) move(file, emptyBackup(file));
      renameSync(temp, current);
      installed = true;
      for (const file of sourceFiles) move(file, `${file}.migrated-${stamp}.bak`);
    } catch (error) {
      // Roll back failed renames too, preserving the original database together with all of its sidecars.
      if (installed) rmSync(current, { force: true });
      for (const [from, to] of moved.reverse()) renameSync(to, from);
      throw error;
    } finally {
      rmSync(temp, { force: true });
    }
    options.say(`  Copied ${n[src]} project${n[src] === 1 ? "" : "s"} from the earlier local database ${describe(src)} into the shared local database ${showPath(root, current)}; the earlier file is kept beside it as a .bak backup at ${showPath(root, backupSrc)}.`);
    return { copied: true };
  }
  if (nonEmptyOthers.length) {
    const warning = `  More than one local database holds projects in ${showPath(root, dir)}: the shared local database is ${describe(current)}; earlier databases are ${nonEmptyOthers.map(describe).join("; ")}; nothing was merged or deleted, so nothing was lost.`;
    options.say(warning);
    return { copied: false, warning };
  }
  return { copied: false };
}

/** A fallback description of earlier projects, without suggesting that a deploy config changes local storage. */
export function earlierLine(engineDir: string, root: string, earlier: Earlier[]): string | undefined {
  if (!earlier.length) return undefined;
  return `  Open Sourcebook uses engine/${engineConfig(engineDir)} for the shared local database; earlier projects remain in ${earlier.map((e) => `${showPath(root, e.file)} (${e.projects} project${e.projects === 1 ? "" : "s"}${e.id ? `, database id ${e.id}` : ""})`).join("; ")}; nothing was merged or deleted.`;
}

/** Import saved work before the native migration runner can create an empty database. */
export async function importLocalDatabase(engineDir: string, root: string, ids: string[], say: (line: string) => void): Promise<void> {
  const dataDir = engineState(engineDir);
  const wranglerV3 = join(dataDir, "v3");
  if (!existsSync(wranglerV3)) return;
  const { migrateFromWrangler, MIGRATED_FROM_WRANGLER } = await import("../engine/src/native/migrate-wrangler.ts");
  if (existsSync(join(dataDir, MIGRATED_FROM_WRANGLER))) return;
  const earlier = existsSync(nativeDbPath(engineDir)) ? [] : earlierDatabases(engineDir, ids);
  if (earlier.length > 1) {
    throw new Error(earlierLine(engineDir, root, earlier));
  }
  migrateFromWrangler({
    dataDir,
    wranglerV3,
    databaseId: databaseId(engineDir),
    ...(earlier[0] ? { databaseFile: earlier[0].file } : {}),
    log: say,
  });
}

/**
 * Applies every migration to the native `db.sqlite` with `node:sqlite` (the same order as the engine's own opener).
 * Writes what happened to `log`. Resolves with whether it worked.
 */
export function migrate(engineDir: string, log: string): Promise<boolean> {
  const out = openLog(log);
  const dbPath = nativeDbPath(engineDir);
  const migrations = migrationFiles(engineDir);
  const script = `
const { DatabaseSync } = require("node:sqlite");
const { readFileSync, mkdirSync } = require("node:fs");
const { dirname, join } = require("node:path");
const dbPath = process.argv[1];
const migrationsDir = process.argv[2];
const names = JSON.parse(process.argv[3]);
mkdirSync(dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);
db.exec("PRAGMA foreign_keys = ON");
db.exec("PRAGMA journal_mode = WAL");
db.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL)");
const applied = new Set(db.prepare("SELECT name FROM _migrations").all().map((r) => r.name));
for (const name of names) {
  if (applied.has(name)) continue;
  db.exec("BEGIN");
  try {
    db.exec(readFileSync(join(migrationsDir, name), "utf8"));
    db.prepare("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)").run(name, new Date().toISOString());
    db.exec("COMMIT");
    process.stdout.write("applied " + name + "\\n");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
db.close();
process.stdout.write("ok\\n");
`;
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--no-warnings", "-e", script, dbPath, join(engineDir, "migrations"), JSON.stringify(migrations)],
      { cwd: engineDir, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    feed(out, child);
    let ended = false;
    const finish = (ok: boolean, last?: string) => {
      if (ended) return;
      ended = true;
      void out.end(last).then(() => resolve(ok));
    };
    child.once("error", (error) => finish(false, `\n${error.message}\n`));
    child.once("close", (code) => finish(code === 0));
  });
}

/** @deprecated Kept for tests that still name the old wrangler apply line; native migrate no longer shells out. */
export function migrateArgs(engineDir: string): string[] {
  return ["--no-warnings", "-e", "native-migrate", nativeDbPath(engineDir), engineConfig(engineDir)];
}
