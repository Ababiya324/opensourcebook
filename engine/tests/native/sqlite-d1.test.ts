/// <reference types="node" />
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { migrationFiles, openSqliteD1, STATEMENT_CACHE_SIZE } from "../../src/native/sqlite-d1";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("persistent sqlite D1", () => {
  it("applies migrations once and keeps rows across reopen", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-d1-"));
    dirs.push(dir);
    const path = join(dir, "db.sqlite");
    const first = openSqliteD1(path);
    const names = migrationFiles();
    expect(names.length).toBeGreaterThan(5);
    const applied = await first.prepare("SELECT name FROM _migrations ORDER BY name").all<{ name: string }>();
    expect(applied.results.map((row) => row.name)).toEqual(names);

    await first.prepare("INSERT INTO projects (id, owner_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(
      "p1",
      "owner",
      "Hello",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    ).run();
    first.close();

    const second = openSqliteD1(path);
    const again = await second.prepare("SELECT name FROM _migrations ORDER BY name").all<{ name: string }>();
    expect(again.results.map((row) => row.name)).toEqual(names);
    const project = await second.prepare("SELECT title FROM projects WHERE id = ?").bind("p1").first<{ title: string }>();
    expect(project?.title).toBe("Hello");
    second.close();
  });

  it("writes in WAL mode with synchronous NORMAL", () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-d1-"));
    dirs.push(dir);
    const db = openSqliteD1(join(dir, "db.sqlite"));
    expect(db.raw.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    // 1 is NORMAL; the default, 2, is FULL.
    expect(db.raw.prepare("PRAGMA synchronous").get()).toEqual({ synchronous: 1 });
    db.close();
  });

  it("runs a batch as one transaction", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-d1-"));
    dirs.push(dir);
    const db = openSqliteD1(join(dir, "db.sqlite"));
    const a = db.prepare("INSERT INTO projects (id, owner_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(
      "a",
      "o",
      "A",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    );
    const b = db.prepare("INSERT INTO projects (id, owner_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(
      "b",
      "o",
      "B",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    );
    await db.batch!([a, b]);
    const rows = await db.prepare("SELECT id FROM projects ORDER BY id").all<{ id: string }>();
    expect(rows.results.map((row) => row.id)).toEqual(["a", "b"]);
    db.close();
  });

  it("keeps overlapping batches and single writes in their own transactions", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-d1-"));
    dirs.push(dir);
    const db = openSqliteD1(join(dir, "db.sqlite"));
    db.raw.exec("CREATE TABLE entries (id INTEGER PRIMARY KEY)");
    const insert = (id: number) => db.prepare("INSERT INTO entries (id) VALUES (?)").bind(id);
    const failing = db.batch!([insert(1), insert(1)]);
    const succeeding = db.batch!([insert(2), insert(3)]);
    const single = insert(4).run();
    await expect(failing).rejects.toThrow(/UNIQUE/);
    await succeeding;
    await single;
    expect(db.raw.prepare("SELECT id FROM entries ORDER BY id").all().map((row) => row.id)).toEqual([2, 3, 4]);
    db.close();
  });

  it("compiles each query text once and keeps each call's values apart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-d1-"));
    dirs.push(dir);
    const db = openSqliteD1(join(dir, "db.sqlite"));
    db.raw.exec("CREATE TABLE entries (id INTEGER PRIMARY KEY, label TEXT NOT NULL)");
    const compile = vi.spyOn(db.raw, "prepare");
    for (let id = 1; id <= 20; id += 1) {
      await db.prepare("INSERT INTO entries (id, label) VALUES (?, ?)").bind(id, `entry ${id}`).run();
    }
    const read = (id: number) => db.prepare("SELECT label FROM entries WHERE id = ?").bind(id);
    const third = read(3);
    const seventh = read(7);
    expect(await third.first("label")).toBe("entry 3");
    expect(await seventh.first("label")).toBe("entry 7");
    expect(await third.all()).toEqual({ results: [{ label: "entry 3" }] });
    expect(compile).toHaveBeenCalledTimes(2);
    db.close();
  });

  it("drops the oldest compiled statement past the limit and still answers after a schema change", async () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-d1-"));
    dirs.push(dir);
    const db = openSqliteD1(join(dir, "db.sqlite"));
    db.raw.exec("CREATE TABLE entries (id INTEGER PRIMARY KEY)");
    db.raw.exec("INSERT INTO entries (id) VALUES (1), (2), (3)");
    const inList = (size: number) =>
      db.prepare(`SELECT COUNT(*) AS n FROM entries WHERE id IN (${Array.from({ length: size }, () => "?").join(", ")})`)
        .bind(...Array.from({ length: size }, (_, index) => index + 1));
    const compile = vi.spyOn(db.raw, "prepare");
    for (let size = 1; size <= STATEMENT_CACHE_SIZE + 1; size += 1) await inList(size).first();
    expect(compile).toHaveBeenCalledTimes(STATEMENT_CACHE_SIZE + 1);
    await inList(STATEMENT_CACHE_SIZE + 1).first();
    expect(compile).toHaveBeenCalledTimes(STATEMENT_CACHE_SIZE + 1);
    expect(await inList(1).first("n")).toBe(1);
    expect(compile).toHaveBeenCalledTimes(STATEMENT_CACHE_SIZE + 2);

    db.raw.exec("ALTER TABLE entries ADD COLUMN label TEXT");
    expect(await inList(3).first("n")).toBe(3);
    db.close();
  });
});
