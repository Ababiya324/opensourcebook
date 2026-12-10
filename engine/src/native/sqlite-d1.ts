/**
 * A D1 binding backed by a file on disk (`node:sqlite`), with the engine's
 * migration files applied in order and recorded in `_migrations`.
 */
/// <reference types="node" />
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import type { D1DatabaseLike, D1PreparedStatementLike } from "../types";

const DEFAULT_MIGRATIONS_DIR = join(import.meta.dirname, "..", "..", "migrations");

/**
 * How many compiled statements one connection keeps. Most queries are fixed
 * text, but an `IN (?, ?, ...)` list makes a new text for each length, so the
 * oldest unused ones are dropped past this.
 */
export const STATEMENT_CACHE_SIZE = 256;

export function migrationFiles(migrationsDir: string = DEFAULT_MIGRATIONS_DIR): string[] {
  if (!existsSync(migrationsDir)) return [];
  return readdirSync(migrationsDir)
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort();
}

export interface PersistentSqliteD1 extends D1DatabaseLike {
  readonly path: string;
  raw: DatabaseSync;
  close(): void;
}

export interface OpenSqliteD1Options {
  /** Folder of `NNNN_*.sql` files. Defaults to `engine/migrations`. */
  migrationsDir?: string;
  /** Apply only migration names up to and including this one (tests). */
  upTo?: string;
}

/** Opens (or creates) a SQLite file and applies any migrations not yet recorded. */
export function openSqliteD1(path: string, options: OpenSqliteD1Options = {}): PersistentSqliteD1 {
  mkdirSync(dirname(path), { recursive: true });
  const raw = new DatabaseSync(path);
  raw.exec("PRAGMA foreign_keys = ON");
  raw.exec("PRAGMA journal_mode = WAL");
  // With WAL, NORMAL waits for the disk only at checkpoints, not on every
  // commit. A crash of the app loses nothing; a power cut can lose the last
  // few commits but never corrupts the file.
  raw.exec("PRAGMA synchronous = NORMAL");
  raw.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL)");
  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  const applied = new Set(
    (raw.prepare("SELECT name FROM _migrations").all() as Array<{ name: string }>).map((row) => row.name),
  );
  for (const name of migrationFiles(migrationsDir)) {
    if (options.upTo && name > options.upTo) break;
    if (applied.has(name)) continue;
    raw.exec("BEGIN");
    try {
      raw.exec(readFileSync(join(migrationsDir, name), "utf8"));
      raw.prepare("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)").run(name, new Date().toISOString());
      raw.exec("COMMIT");
    } catch (error) {
      raw.exec("ROLLBACK");
      throw error;
    }
  }
  return wrap(path, raw);
}

function wrap(path: string, raw: DatabaseSync): PersistentSqliteD1 {
  const readRows = new WeakMap<D1PreparedStatementLike, () => { results: unknown[] }>();
  // Compiling SQL (parse, check against the schema, plan) costs more than a
  // simple read itself, so each text is compiled once and reused. Values are
  // passed at each call and node:sqlite runs synchronously, so two requests
  // sharing one compiled statement never see each other's values.
  const compiled = new Map<string, StatementSync>();
  const statementFor = (query: string): StatementSync => {
    let statement = compiled.get(query);
    if (statement) {
      compiled.delete(query);
    } else {
      statement = raw.prepare(query);
      if (compiled.size >= STATEMENT_CACHE_SIZE) compiled.delete(compiled.keys().next().value as string);
    }
    compiled.set(query, statement);
    return statement;
  };
  const prepare = (query: string): D1PreparedStatementLike => {
    let params: SQLInputValue[] = [];
    const read = () => ({ results: statementFor(query).all(...params).map((row) => ({ ...row })) });
    const statement: D1PreparedStatementLike = {
      bind(...values: unknown[]) {
        params = values.map(toSqlValue);
        return statement;
      },
      async first<T>(column?: string): Promise<T | null> {
        const row = statementFor(query).get(...params) as Record<string, unknown> | undefined;
        if (!row) return null;
        return (column ? row[column] : { ...row }) as T;
      },
      async all<T>(): Promise<{ results: T[] }> {
        return read() as { results: T[] };
      },
      async run() {
        const result = statementFor(query).run(...params);
        return { success: true, meta: { changes: Number(result.changes) } };
      },
    };
    readRows.set(statement, read);
    return statement;
  };

  const db: PersistentSqliteD1 = {
    path,
    raw,
    prepare,
    withConstraint: () => db,
    async batch(prepared: D1PreparedStatementLike[]) {
      const reads = prepared.map((statement) => {
        const read = readRows.get(statement);
        if (!read) throw new Error("Batch statements must come from the same SQLite connection");
        return read;
      });
      raw.exec("BEGIN");
      try {
        // Keep the whole transaction in one turn so another request cannot write into it.
        const results = reads.map((read) => read());
        raw.exec("COMMIT");
        return results;
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    },
    close() {
      compiled.clear();
      raw.close();
    },
  };
  return db;
}

function toSqlValue(value: unknown): SQLInputValue {
  if (value === undefined) throw new Error("D1 rejects undefined bind values; pass null.");
  if (typeof value === "boolean") return value ? 1 : 0;
  return value as SQLInputValue;
}
