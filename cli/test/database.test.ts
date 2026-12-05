import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { after, test } from "node:test";
import { databaseFile, databaseFiles, databaseId, databaseIdIn, earlierDatabases, earlierLine, importLocalDatabase, localOverrideDatabaseId, migrate, pastDatabaseIds, migrationFiles, nativeDbPath, needsMigrations, projectCounts, reconcileLocalDatabases, recoveryMarker } from "../database.ts";

const dir = mkdtempSync(join(tmpdir(), "opensourcebook-database-"));
const previousData = process.env.OPENSOURCEBOOK_APP_DATA;
delete process.env.OPENSOURCEBOOK_APP_DATA;
after(() => {
  if (previousData === undefined) delete process.env.OPENSOURCEBOOK_APP_DATA;
  else process.env.OPENSOURCEBOOK_APP_DATA = previousData;
  rmSync(dir, { recursive: true, force: true });
});

const toml = (id: string, extra = "") => `name = "x"\n[vars]\nA = "1"\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "db"\ndatabase_id = "${id}"\n${extra}migrations_dir = "migrations"\n[[r2_buckets]]\nbinding = "R"\n`;

function engine(name: string, id: string): string {
  const e = join(dir, name);
  mkdirSync(join(e, "migrations"), { recursive: true });
  writeFileSync(join(e, "migrations", "0001_a.sql"), "");
  writeFileSync(join(e, "wrangler.toml"), toml(id));
  return e;
}

/** A local D1 file for an id, with this many projects in it (or no projects table at all). */
function database(e: string, id: string, projects: number | "none"): string {
  mkdirSync(databaseFiles(e), { recursive: true });
  const file = databaseFile(e, id);
  const db = new DatabaseSync(file);
  if (projects !== "none") {
    db.exec("create table projects (id text)");
    for (let i = 0; i < projects; i++) db.exec(`insert into projects values ('p${i}')`);
  }
  db.close();
  return file;
}

/**
 * Leaves a database in WAL mode with committed pages still in its -wal file, and no connection open: Windows cannot
 * rename a file another connection holds, and a start recovers databases before anything has them open. The writes go
 * to a scratch copy whose main file, WAL and index are copied over the database's own names before it closes.
 */
function leaveWal(file: string, sql: string): void {
  const scratch = `${file}.scratch`;
  copyFileSync(file, scratch);
  const writer = new DatabaseSync(scratch);
  try {
    writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;");
    writer.exec(sql);
    for (const end of ["", "-wal", "-shm"]) writeFileSync(`${file}${end}`, readFileSync(`${scratch}${end}`));
  } finally {
    writer.close();
    for (const end of ["", "-wal", "-shm"]) rmSync(`${scratch}${end}`, { force: true });
  }
}

test("the database id is the one local D1 uses: preview_database_id, else database_id, from the d1 block only", () => {
  assert.equal(databaseIdIn(toml("abc")), "abc");
  assert.equal(databaseIdIn(toml("abc", 'preview_database_id = "local-1"\n')), "local-1");
  assert.equal(databaseIdIn('database_id = "elsewhere"\n[[d1_databases]]\nbinding = "DB"\n'), undefined);
});

test("the file local D1 keeps an id in is named the way the Workers runtime names it", () => {
  // Pinned from real files the local engine wrote for these ids, so a change in the naming is caught.
  const e = join(dir, "names");
  assert.equal(databaseFile(e, "00000000-0000-0000-0000-000000000000"), join(databaseFiles(e), "9ba2b04bf514d9facfd57ed57d849e77241a7adc99d1c1545d06688b43d84248.sqlite"));
  assert.equal(databaseFile(e, "558fbbc1-8e4e-4574-a73c-436ae1d3b975"), join(databaseFiles(e), "aba5aa4af54f88251c6133ce42efdcacf211755b87a5e34192eba6e24e0157e2.sqlite"));
});

test("migrations are kept per database id, and a database that is not there is never taken as set up", () => {
  const e = engine("per-id", "old-id");
  mkdirSync(join(e, ".wrangler", "state"), { recursive: true });
  writeFileSync(nativeDbPath(e), "");
  const applied = { "old-id": ["0001_a.sql"] };
  assert.equal(needsMigrations(e, applied), false);
  // The settings file's id changes (an update's placeholder): the record of the old id says nothing about it.
  writeFileSync(join(e, "wrangler.toml"), toml("new-id"));
  assert.equal(databaseId(e), "new-id");
  assert.equal(needsMigrations(e, applied), true);
  assert.equal(needsMigrations(e, { ...applied, "new-id": ["0001_a.sql"] }), false, "native db is there and the new id's migrations are recorded");
  // A deploy config never changes the local database.
  writeFileSync(join(e, "wrangler.local.toml"), toml("old-id"));
  assert.equal(databaseId(e), "new-id");
  assert.equal(localOverrideDatabaseId(e), "old-id");
  assert.equal(needsMigrations(e, applied), true);
  rmSync(join(e, "wrangler.local.toml"));
  assert.equal(databaseId(e), "new-id");
});

test("a new, empty database beside one with projects is said in one plain line, and nothing is moved or deleted", () => {
  const e = engine("earlier", "new-id");
  const old = database(e, "old-id", 2);
  const now = database(e, "new-id", 0);
  database(e, "never-used", "none");
  const before = readdirSync(databaseFiles(e)).sort();
  assert.deepEqual(projectCounts([old, now]), { [old]: 2, [now]: 0 });

  const known = earlierDatabases(e, ["old-id", "something-else"]);
  assert.deepEqual(known, [{ file: old, projects: 2, id: "old-id" }]);
  const line = earlierLine(e, dir, known)!;
  assert.ok(line.includes(old.slice(dir.length + 1)));
  assert.match(line, /2 projects, database id old-id/);
  assert.match(line, /nothing was merged or deleted/);
  assert.ok(!line.includes("wrangler.local.toml"));
  assert.equal(line.split("\n").length, 1);

  // An id it cannot tell: the line says where the file is instead.
  const unknown = earlierDatabases(e, []);
  assert.equal(unknown[0]!.id, undefined);
  assert.ok(earlierLine(e, dir, unknown)!.includes(old.slice(dir.length + 1)));

  // The database in use has projects: nothing to say. And no other database: nothing to say.
  const withData = engine("in-use", "a");
  database(withData, "a", 1);
  database(withData, "b", 3);
  assert.deepEqual(earlierDatabases(withData, ["b"]), []);
  const alone = engine("alone", "a");
  database(alone, "a", 0);
  assert.deepEqual(earlierDatabases(alone, []), []);
  assert.equal(earlierLine(alone, dir, []), undefined);

  assert.deepEqual(readdirSync(databaseFiles(e)).sort(), before, "no database file was moved or deleted");
  assert.ok(existsSync(old));
});

test("a deploy config's id remains available for identifying earlier databases", () => {
  const root = join(dir, "override-history");
  const e = join(root, "engine");
  mkdirSync(e, { recursive: true });
  assert.equal(localOverrideDatabaseId(e), undefined);
  writeFileSync(join(e, "wrangler.local.toml"), toml("558fbbc1-8e4e-4574-a73c-436ae1d3b975"));
  assert.ok(pastDatabaseIds(root).includes("558fbbc1-8e4e-4574-a73c-436ae1d3b975"));
});

for (const empty of [false, true]) {
  for (const wal of [false, true]) {
    test(`copies an earlier ${wal ? "WAL" : "plain journal"} database into a ${empty ? "previously empty" : "missing"} shared database`, () => {
      const e = engine(`copy-${empty}-${wal}`, "current");
      const current = databaseFile(e, "current");
      if (empty) database(e, "current", 0);
      const emptyBytes = empty ? readFileSync(current) : undefined;
      const src = database(e, "earlier", wal ? 0 : 3);
      {
        if (wal) {
          leaveWal(src, "insert into projects values ('one'), ('two'), ('three')");
          assert.ok(readFileSync(`${src}-wal`).length > 0);
          // The original main file alone still has zero rows: the snapshot must read the WAL.
          const mainOnly = join(dir, `main-only-${empty}.sqlite`);
          writeFileSync(mainOnly, readFileSync(src));
          assert.equal(projectCounts([mainOnly])[mainOnly], 0);
        }
        const before = readFileSync(src);
        const walBefore = wal ? readFileSync(`${src}-wal`) : undefined;
        const lines: string[] = [];
        const now = () => new Date("2026-11-28T10:00:00.000Z");
        const result = reconcileLocalDatabases(e, dir, { say: (l) => lines.push(l), ids: ["earlier"], now });
        assert.deepEqual(result, { copied: true });
        assert.equal(projectCounts([current])[current], 3);
        const backupSrc = `${src}.migrated-2026-11-28T10-00-00-000Z.bak`;
        assert.ok(!existsSync(src), "earlier database no longer appears as an active database");
        assert.deepEqual(readFileSync(backupSrc), before, "earlier main file is preserved");
        if (wal) assert.deepEqual(readFileSync(`${src}-wal.migrated-2026-11-28T10-00-00-000Z.bak`), walBefore, "earlier WAL is preserved");
        // Restore the backup with SQLite's sidecar names to check its original projects, including WAL pages.
        const restored = join(dir, `restored-${empty}-${wal}.sqlite`);
        writeFileSync(restored, readFileSync(backupSrc));
        if (wal) writeFileSync(`${restored}-wal`, readFileSync(`${src}-wal.migrated-2026-11-28T10-00-00-000Z.bak`));
        assert.equal(projectCounts([restored])[restored], 3);
        const backups = readdirSync(databaseFiles(e)).filter((f) => f.endsWith(".bak"));
        assert.equal(backups.length, (empty ? 1 : 0) + (wal ? 3 : 1));
        if (empty) {
          const emptyBackup = `${current}.empty-2026-11-28T10-00-00-000Z.bak`;
          assert.ok(existsSync(emptyBackup));
          assert.deepEqual(readFileSync(emptyBackup), emptyBytes);
        }
        assert.equal(lines.length, 1);
        assert.match(lines[0]!, /Copied 3 projects.*earlier local database.*database id earlier.*shared local database.*earlier file is kept beside it as a \.bak backup/);
        assert.equal(lines[0]!.split("\n").length, 1);
        assert.ok(!readdirSync(databaseFiles(e)).some((f) => f.endsWith(".tmp")));
        const again = reconcileLocalDatabases(e, dir, { say: assert.fail });
        assert.deepEqual(again, { copied: false }, "a later start is quiet and never copies over recovered projects");
      }
    });
  }
}

for (const populated of [false, true]) {
  test(`conflicting earlier projects leave every file untouched with shared database ${populated ? "populated" : "empty"}`, () => {
    const e = engine(`conflict-${populated}`, "current");
    const current = database(e, "current", populated ? 2 : 0);
    const first = database(e, "first", 3);
    const files = [current, first];
    if (!populated) files.push(database(e, "second", 4));
    const names = readdirSync(databaseFiles(e)).sort();
    const before = files.map((f) => readFileSync(f));
    const lines: string[] = [];
    const result = reconcileLocalDatabases(e, dir, { say: (l) => lines.push(l), ids: ["first", "second"] });
    assert.equal(result.copied, false);
    assert.equal(result.warning, lines[0]);
    assert.equal(lines.length, 1);
    for (const [i, f] of files.entries()) {
      assert.ok(result.warning!.includes(f.slice(dir.length + 1)));
      assert.deepEqual(readFileSync(f), before[i]);
    }
    assert.match(result.warning!, /3 projects, database id first/);
    assert.match(result.warning!, populated ? /2 projects/ : /4 projects, database id second/);
    assert.match(result.warning!, /nothing was merged or deleted, so nothing was lost/);
    assert.deepEqual(readdirSync(databaseFiles(e)).sort(), names);
  });
}

test("empty earlier databases are quiet, whether the shared database is populated or empty", () => {
  for (const count of [0, 2]) {
    const e = engine(`quiet-${count}`, "current");
    database(e, "current", count);
    database(e, "empty-earlier", 0);
    database(e, "no-projects-table", "none");
    const lines: string[] = [];
    assert.deepEqual(reconcileLocalDatabases(e, dir, { say: (l) => lines.push(l) }), { copied: false });
    assert.deepEqual(lines, []);
  }
  assert.deepEqual(reconcileLocalDatabases(engine("no-databases", "current"), dir, { say: assert.fail }), { copied: false });
});

test("a failed snapshot leaves the existing shared file and source in place and cleans its temporary file", () => {
  const e = engine("failed-snapshot", "current");
  const current = database(e, "current", 0);
  const src = databaseFile(e, "broken");
  writeFileSync(src, "not a database");
  const before = readFileSync(current);
  assert.throws(() => reconcileLocalDatabases(e, dir, { say: assert.fail, counts: () => ({ [current]: 0, [src]: 1 }) }), /Could not copy/);
  assert.deepEqual(readFileSync(current), before);
  assert.equal(readFileSync(src, "utf8"), "not a database");
  assert.ok(!readdirSync(databaseFiles(e)).some((f) => f.endsWith(".tmp") || f.endsWith(".bak")));
});

test("paths outside the copy are shown in full in recovery and warning messages", () => {
  // A sibling sharing the root's prefix is still outside it.
  const root = join(dir, "copy");
  const e = engine("copy-app-data", "current");
  const src = database(e, "earlier", 2);
  const current = databaseFile(e, "current");
  const lines: string[] = [];
  const earlier = earlierLine(e, root, [{ file: src, projects: 2 }])!;
  assert.ok(earlier.includes(src));
  assert.ok(!earlier.includes(`..${sep}`));
  assert.deepEqual(reconcileLocalDatabases(e, root, { say: (line) => lines.push(line) }), { copied: true });
  assert.ok(lines[0]!.includes(src));
  assert.ok(lines[0]!.includes(current));
  assert.ok(!lines[0]!.includes(`..${sep}`));
  const other = database(e, "other", 1);
  const conflict = reconcileLocalDatabases(e, root, { say: (line) => lines.push(line) });
  assert.ok(conflict.warning!.includes(other));
  assert.ok(conflict.warning!.includes(databaseFiles(e)));
  assert.ok(!conflict.warning!.includes(`..${sep}`));
});

test("an existing earlier backup stops recovery before any database is replaced", () => {
  const e = engine("backup-collision", "current");
  const src = database(e, "earlier", 2);
  const current = database(e, "current", 0);
  const backup = `${src}.migrated-2026-11-28T10-00-00-000Z.bak`;
  writeFileSync(backup, "keep this backup");
  assert.throws(() => reconcileLocalDatabases(e, dir, {
    say: assert.fail, now: () => new Date("2026-11-28T10:00:00.000Z"),
  }), /backup already exists/);
  assert.deepEqual(projectCounts([src, current]), { [src]: 2, [current]: 0 });
  assert.equal(readFileSync(backup, "utf8"), "keep this backup");
});

test("a copied count mismatch leaves the earlier database in place", () => {
  const e = engine("count-mismatch", "current");
  const src = database(e, "earlier", 2);
  const current = database(e, "current", 0);
  assert.throws(() => reconcileLocalDatabases(e, dir, {
    say: assert.fail,
    counts: (files) => files.length === 1 ? { [files[0]!]: 1 } : projectCounts(files),
  }), /Could not verify.*expected 2 projects, found 1/);
  assert.equal(projectCounts([src])[src], 2);
  assert.ok(existsSync(src));
  assert.equal(projectCounts([current])[current], 0, "the shared database is verified before replacement");
});


test("unreadable databases prevent recovery rather than being treated as empty", () => {
  const e = engine("unreadable", "current");
  const src = database(e, "earlier", 2);
  const current = databaseFile(e, "current");
  writeFileSync(current, "unreadable database");
  assert.equal(projectCounts([current])[current], undefined);
  assert.throws(() => reconcileLocalDatabases(e, dir, { say: assert.fail }), /Could not read local database/);
  assert.equal(readFileSync(current, "utf8"), "unreadable database");
  assert.equal(projectCounts([src])[src], 2);
  rmSync(current);
  const unknown = databaseFile(e, "unknown");
  writeFileSync(unknown, "also unreadable");
  assert.throws(() => reconcileLocalDatabases(e, dir, { say: assert.fail }), /Could not read local database/);
  assert.ok(!existsSync(current));
  assert.ok(existsSync(src));
});

test("recovery keeps an empty destination's committed WAL and requires migrations after a restart", () => {
  const e = engine("empty-wal", "current");
  const current = database(e, "current", 0);
  database(e, "earlier", 2);
  leaveWal(current, "CREATE TABLE settings (value TEXT); INSERT INTO settings VALUES ('kept');");
  {
    const wal = readFileSync(`${current}-wal`);
    assert.deepEqual(reconcileLocalDatabases(e, dir, { say: () => {}, now: () => new Date("2026-11-28T10:00:00.000Z") }), { copied: true });
    const backup = `${current}.empty-2026-11-28T10-00-00-000Z.bak`;
    assert.deepEqual(readFileSync(`${backup}-wal`), wal);
    const restored = join(dir, "empty-wal-restored.sqlite");
    writeFileSync(restored, readFileSync(backup));
    writeFileSync(`${restored}-wal`, readFileSync(`${backup}-wal`));
    const db = new DatabaseSync(restored);
    assert.equal(db.prepare("SELECT value FROM settings").get()!.value, "kept");
    db.close();
    const applied = { current: migrationFiles(e) };
    assert.equal(needsMigrations(e, applied), true, "old shared migration record cannot describe the recovered database");
    assert.deepEqual(reconcileLocalDatabases(e, dir, { say: assert.fail }), { copied: false });
    assert.equal(needsMigrations(e, applied), true, "a later start still must migrate");
    rmSync(recoveryMarker(e));
    assert.equal(needsMigrations(e, applied), true, "native database is still missing until migrate runs");
    mkdirSync(dirname(nativeDbPath(e)), { recursive: true });
    writeFileSync(nativeDbPath(e), "");
    assert.equal(needsMigrations(e, applied), false);
  }
});

test("launcher imports legacy projects before applying pending SQL to the native database", async () => {
  const e = engine("native-upgrade", "current");
  const current = database(e, "current", 0);
  const earlier = database(e, "earlier", 3);
  const legacy = new DatabaseSync(earlier);
  legacy.exec(`
    CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT UNIQUE, applied_at TEXT);
    INSERT INTO d1_migrations (name, applied_at) VALUES ('0001_a.sql', '2026-01-01 00:00:00');
  `);
  legacy.close();
  writeFileSync(join(e, "migrations", "0001_a.sql"), "CREATE TABLE projects (id TEXT);");
  writeFileSync(join(e, "migrations", "0002_project_title.sql"), "ALTER TABLE projects ADD COLUMN title TEXT;");
  const original = readFileSync(earlier);

  await importLocalDatabase(e, dir, ["earlier"], () => {});
  assert.equal(await migrate(e, join(e, "migrate.log")), true);
  const native = new DatabaseSync(nativeDbPath(e), { readOnly: true });
  try {
    assert.equal(native.prepare("SELECT COUNT(*) AS n FROM projects").get()?.n, 3);
    assert.equal(native.prepare("SELECT COUNT(*) AS n FROM _migrations").get()?.n, 2);
    assert.equal(native.prepare("SELECT title FROM projects LIMIT 1").get()?.title, null);
  } finally {
    native.close();
  }
  assert.equal(projectCounts([current])[current], 0);
  assert.deepEqual(readFileSync(earlier), original);
});
