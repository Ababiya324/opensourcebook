// The counter's handlers, run in Node with a stand-in database (SQLite with the counter's own schema), cache and GitHub:
// node --test install/counter/test/
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { handle, parseUsage, slimRelease, KNOWN, LIMITS, MAX_BODY } from "../worker.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");

/** A stand-in D1 on SQLite in memory, with schema.sql applied: prepare, bind, run, first, all, batch. */
function fakeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(join(HERE, "..", "schema.sql"), "utf8"));
  const statement = (sql, values = []) => ({
    sql,
    values,
    bind: (...bound) => statement(sql, bound),
    run: async () => ({ success: true, meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) }),
  });
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => Promise.all(statements.map((s) => s.run())),
    rows: (sql) => db.prepare(sql).all().map((row) => ({ ...row })),
    /** Every value stored in every table, as text, to look for what must never be there. */
    dump: () => JSON.stringify(["checks", "usage", "installs", "limits"].flatMap((t) => { try { return db.prepare(`SELECT * FROM ${t}`).all(); } catch { return []; } })),
  };
}

function fakeCache() {
  const map = new Map();
  return { map, get: async (k) => map.get(k) ?? null, put: async (k, v) => void map.set(k, v) };
}

const GITHUB = {
  tag_name: "v0.3.1",
  name: "0.3.1",
  body: "## Fixes\n- one",
  html_url: "https://github.com/o/r/releases/tag/v0.3.1",
  tarball_url: "https://api.github.com/repos/o/r/tarball/v0.3.1",
  published_at: "2026-12-07T00:00:00Z",
  draft: false,
  prerelease: false,
  author: { login: "someone" },
  assets: [{ name: "opensourcebook-app.tar.gz", browser_download_url: "https://github.com/o/r/a.tar.gz", size: 10, uploader: {} }],
};

function github(answer = GITHUB, status = 200) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return new Response(JSON.stringify(answer), { status });
  };
  return { calls, fetchImpl };
}

const NOW = new Date("2026-12-07T12:00:00Z");
const latest = (query) => new Request(`https://api.opensourcebook.app/v1/latest${query}`, { headers: { "cf-connecting-ip": "203.0.113.9" } });

test("latest answers with GitHub's release, only the fields the app reads", async () => {
  const env = { DB: fakeDb(), CACHE: fakeCache() };
  const { fetchImpl } = github();
  const res = await handle(latest("?v=0.3.0&os=mac"), env, { fetchImpl, now: NOW });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.tag_name, "v0.3.1");
  assert.equal(body.assets[0].browser_download_url, "https://github.com/o/r/a.tar.gz");
  assert.equal(body.author, undefined);
  assert.equal(body.assets[0].uploader, undefined);
});

test("latest counts by day, version and os, and nothing about the address", async () => {
  const env = { DB: fakeDb(), CACHE: fakeCache() };
  await handle(latest("?v=v0.3.0&os=windows"), env, { fetchImpl: github().fetchImpl, now: NOW });
  await handle(latest("?v=0.3.0&os=windows"), env, { fetchImpl: github().fetchImpl, now: NOW });
  assert.deepEqual(env.DB.rows("SELECT day, version, os, count FROM checks"), [{ day: "2026-12-07", version: "0.3.0", os: "windows", count: 2 }]);
  assert.ok(!env.DB.dump().includes("203.0.113.9"));
  assert.ok(!JSON.stringify([...env.CACHE.map.values()]).includes("203.0.113.9"));
});

test("latest files a version or os it does not know under other", async () => {
  const env = { DB: fakeDb(), CACHE: fakeCache() };
  await handle(latest("?v=<script>&os=amiga"), env, { fetchImpl: github().fetchImpl, now: NOW });
  // Shaped like a version, but no real release's: a major past 9, a part with a leading zero, a made-up pre-release.
  for (const v of ["1234.5.6", "0.03.1", "0.3.1-x.1", "0.3.1-beta.100", "0.3.100"]) await handle(latest(`?v=${v}&os=mac`), env, { fetchImpl: github().fetchImpl, now: NOW });
  assert.deepEqual(env.DB.rows("SELECT version, os, count FROM checks ORDER BY os"), [{ version: "other", os: "mac", count: 5 }, { version: "other", os: "other", count: 1 }]);
});

test("latest asks GitHub once an hour, and keeps the old answer for a while when GitHub fails", async () => {
  const env = { DB: fakeDb(), CACHE: fakeCache() };
  const first = github();
  await handle(latest("?v=0.3.0&os=mac"), env, { fetchImpl: first.fetchImpl, now: NOW });
  await handle(latest("?v=0.3.0&os=mac"), env, { fetchImpl: first.fetchImpl, now: new Date(NOW.getTime() + 30 * 60_000) });
  assert.equal(first.calls.length, 1);
  const down = github({}, 500);
  const res = await handle(latest("?v=0.3.0&os=mac"), env, { fetchImpl: down.fetchImpl, now: new Date(NOW.getTime() + 2 * 3600_000) });
  assert.deepEqual(down.calls, ["https://api.github.com/repos/Mikiyas-Meles-Assefa/opensourcebook/releases/latest", "https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest"]);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).tag_name, "v0.3.1");
});

/** GitHub with its API refusing (as it does a Worker's shared address) and github.com redirecting to `tag`. */
function apiRefused(tag, location = `https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/tag/${tag}`) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push(url);
    if (url.startsWith("https://api.github.com/")) return new Response('{"message":"API rate limit exceeded"}', { status: 403 });
    assert.equal(init.redirect, "manual");
    return new Response(null, { status: 302, headers: tag === undefined ? {} : { location } });
  };
  return { calls, fetchImpl };
}

test("latest reads the newest tag from github.com when the API refuses, instead of an old kept answer", async () => {
  const env = { DB: fakeDb(), CACHE: fakeCache() };
  await handle(latest(""), env, { fetchImpl: github({ ...GITHUB, tag_name: "v0.3.0" }).fetchImpl, now: NOW });
  const later = new Date(NOW.getTime() + 2 * 3600_000);
  const res = await handle(latest("?v=0.3.0&os=mac"), env, { fetchImpl: apiRefused("v0.3.1").fetchImpl, now: later });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.tag_name, "v0.3.1");
  assert.equal(body.html_url, "https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/tag/v0.3.1");
  assert.deepEqual(body.assets, []);
  // Kept as fresh: the next request in the hour asks nobody.
  const quiet = apiRefused("v0.3.1");
  await handle(latest(""), env, { fetchImpl: quiet.fetchImpl, now: new Date(later.getTime() + 10 * 60_000) });
  assert.equal(quiet.calls.length, 0);
});

test("latest keeps GitHub's full answer when github.com names the same tag", async () => {
  const env = { DB: fakeDb(), CACHE: fakeCache() };
  await handle(latest(""), env, { fetchImpl: github().fetchImpl, now: NOW });
  const res = await handle(latest(""), env, { fetchImpl: apiRefused("v0.3.1").fetchImpl, now: new Date(NOW.getTime() + 5 * 3600_000) });
  const body = await res.json();
  assert.equal(body.body, GITHUB.body);
  assert.equal(body.assets.length, 1);
});

test("latest gives up an old answer past a few hours when GitHub cannot be asked at all, so the app asks GitHub itself", async () => {
  const env = { DB: fakeDb(), CACHE: fakeCache() };
  await handle(latest(""), env, { fetchImpl: github().fetchImpl, now: NOW });
  const down = github({}, 500).fetchImpl;
  assert.equal((await handle(latest(""), env, { fetchImpl: down, now: new Date(NOW.getTime() + 2.5 * 3600_000) })).status, 200);
  assert.equal((await handle(latest(""), env, { fetchImpl: down, now: new Date(NOW.getTime() + 3.5 * 3600_000) })).status, 502);
  // A redirect that names no release tag is no answer either.
  for (const location of ["https://github.com/login", "https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/tag/not-a-version"]) {
    assert.equal((await handle(latest(""), env, { fetchImpl: apiRefused("x", location).fetchImpl, now: new Date(NOW.getTime() + 4 * 3600_000) })).status, 502, location);
  }
  assert.equal((await handle(latest(""), { DB: fakeDb(), CACHE: fakeCache() }, { fetchImpl: apiRefused(undefined).fetchImpl, now: NOW })).status, 502);
});

test("latest says so when there is no release, or GitHub fails with nothing cached", async () => {
  assert.equal((await handle(latest(""), { DB: fakeDb(), CACHE: fakeCache() }, { fetchImpl: github({}, 404).fetchImpl, now: NOW })).status, 404);
  assert.equal((await handle(latest(""), { DB: fakeDb(), CACHE: fakeCache() }, { fetchImpl: github({}, 503).fetchImpl, now: NOW })).status, 502);
});

const GOOD = { install: "a".repeat(32), event: "video_made", agent: "claude", model: "opus", style: "chalkboard", seconds: 94.6, version: "0.3.1", os: "mac" };
const usage = (body, headers = {}) =>
  new Request("https://api.opensourcebook.app/v1/usage", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

test("usage adds one to the day's count and notes the install, nothing else", async () => {
  const env = { DB: fakeDb() };
  const res = await handle(usage(GOOD), env, { now: NOW });
  assert.equal(res.status, 204);
  assert.equal((await handle(usage(GOOD), env, { now: NOW })).status, 204);
  assert.deepEqual(env.DB.rows("SELECT * FROM usage"), [
    { day: "2026-12-07", event: "video_made", agent: "claude", model: "opus", style: "chalkboard", error_code: "", version: "0.3.1", os: "mac", count: 2, seconds: 190 },
  ]);
  assert.deepEqual(env.DB.rows("SELECT * FROM installs"), [{ day: "2026-12-07", install: "a".repeat(32) }]);
  assert.ok(!env.DB.dump().includes("203.0.113.9"));
});

test("usage takes a failure with its error code", async () => {
  const parsed = parseUsage(JSON.stringify({ ...GOOD, event: "video_failed", errorCode: "timed_out" }));
  assert.equal(parsed.usage.errorCode, "timed_out");
});

test("usage refuses unknown fields, missing fields, wrong kinds and long text", () => {
  assert.match(parseUsage(JSON.stringify({ ...GOOD, email: "x@y.z" })).error, /^unknown_field:email/);
  const { model: _m, ...noModel } = GOOD;
  assert.equal(parseUsage(JSON.stringify(noModel)).error, "missing_field:model");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, event: "opened" })).error, "bad_field:event");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, os: "amiga" })).error, "bad_field:os");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, seconds: "94" })).error, "bad_field:seconds");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, seconds: -1 })).error, "bad_field:seconds");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, style: "x".repeat(49) })).error, "bad_field:style");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, agent: "has space" })).error, "bad_field:agent");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, install: "not-an-id" })).error, "bad_field:install");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, errorCode: "x" })).error, "bad_field:errorCode");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, version: "9999.1.1" })).error, "bad_field:version");
  assert.equal(parseUsage(JSON.stringify({ ...GOOD, agent: 3 })).error, "bad_field:agent");
  assert.equal(parseUsage("[1]").error, "not_json_object");
  assert.equal(parseUsage("{").error, "not_json_object");
});

test("usage refuses a body over the size limit, whatever Content-Length says", async () => {
  const big = JSON.stringify({ ...GOOD, pad: "x".repeat(MAX_BODY) });
  assert.equal((await handle(usage(big), { DB: fakeDb() }, { now: NOW })).status, 413);
  assert.equal((await handle(usage(big, { "content-length": "10" }), { DB: fakeDb() }, { now: NOW })).status, 413);
});

test("usage takes JSON only, by POST only; other paths are not found", async () => {
  assert.equal((await handle(usage(GOOD, { "content-type": "text/plain" }), { DB: fakeDb() }, { now: NOW })).status, 415);
  assert.equal((await handle(new Request("https://api.opensourcebook.app/v1/usage"), { DB: fakeDb() })).status, 405);
  assert.equal((await handle(new Request("https://api.opensourcebook.app/v1/latest", { method: "POST" }), {})).status, 405);
  assert.equal((await handle(new Request("https://api.opensourcebook.app/"), {})).status, 404);
});

test("no answer carries CORS headers", async () => {
  const res = await handle(usage(GOOD), { DB: fakeDb() }, { now: NOW });
  assert.equal(res.headers.get("access-control-allow-origin"), null);
});

test("slimRelease drops what is not a release", () => {
  assert.equal(slimRelease(null), undefined);
  assert.equal(slimRelease({ name: "x" }), undefined);
});

test("a name not on its field's fixed list is stored as other", async () => {
  const typed = parseUsage(JSON.stringify({ ...GOOD, event: "video_failed", agent: "my-own-agent", model: "my-private-finetune", style: "secret-style", errorCode: "my_code" })).usage;
  assert.deepEqual([typed.agent, typed.model, typed.style, typed.errorCode], ["other", "other", "other", "other"]);
  const built = parseUsage(JSON.stringify({ ...GOOD, event: "video_failed", agent: "auto", model: "auto", style: "auto", errorCode: "timed_out" })).usage;
  assert.deepEqual([built.agent, built.model, built.style, built.errorCode], ["auto", "auto", "auto", "timed_out"]);
  const env = { DB: fakeDb() };
  await handle(usage({ ...GOOD, model: "my-private-finetune" }), env, { now: NOW });
  assert.equal(env.DB.rows("SELECT model FROM usage")[0].model, "other");
  assert.ok(!env.DB.dump().includes("finetune"));
});

test("the fixed lists are this repository's built-in names: the connector's agents and models, the styles and the failure codes", async () => {
  const { createDefaultAgents } = await import(pathToFileURL(join(ROOT, "services", "agent-connector", "src", "agents", "registry.ts")).href);
  const agents = createDefaultAgents().list();
  const sorted = (list) => [...new Set(list)].sort();
  assert.deepEqual(sorted(KNOWN.agent), sorted(["auto", ...agents.map((a) => a.id)]));
  const models = agents.flatMap((a) => [...(a.models ?? []).map((m) => m.id), a.defaultModels?.chat, a.defaultModels?.work].filter(Boolean));
  assert.deepEqual(sorted(KNOWN.model), sorted(["auto", ...models]));
  const styles = readdirSync(join(ROOT, "services", "scenes", "styles")).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
  assert.deepEqual(sorted(KNOWN.style), sorted(["auto", ...styles]));
  const words = readFileSync(join(ROOT, "engine", "src", "jobs", "failure-words.ts"), "utf8");
  const codes = [...(/JOB_FAILURE_CODES = \[([\s\S]*?)\] as const/.exec(words)?.[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(codes.length > 10);
  // "dead" for a job that gave up for good, "unknown" for a failure with no code: what the engine sends besides its codes.
  assert.deepEqual(sorted(KNOWN.errorCode), sorted([...codes, "dead", "unknown"]));
});

test("one install id is counted at most so many times a day; past it, 429 and nothing counted", async () => {
  const env = { DB: fakeDb() };
  for (let i = 0; i < LIMITS.installEvents; i++) assert.equal((await handle(usage(GOOD), env, { now: NOW })).status, 204);
  const over = await handle(usage(GOOD), env, { now: NOW });
  assert.equal(over.status, 429);
  assert.equal(env.DB.rows("SELECT count FROM usage")[0].count, LIMITS.installEvents);
  // A new day starts again.
  assert.equal((await handle(usage(GOOD), env, { now: new Date("2026-12-08T12:00:00Z") })).status, 204);
});

test("new install ids, new usage rows and new check rows are capped a day, so the tables cannot be grown on purpose", async (t) => {
  const saved = { ...LIMITS };
  t.after(() => Object.assign(LIMITS, saved));
  Object.assign(LIMITS, { newInstalls: 3, newUsageRows: 2, newCheckRows: 2 });
  const env = { DB: fakeDb(), CACHE: fakeCache() };
  const id = (n) => n.toString(16).padStart(32, "0");
  // New ids: three a day, then 429 and no row for the fourth.
  for (let n = 1; n <= 3; n++) assert.equal((await handle(usage({ ...GOOD, install: id(n) }), env, { now: NOW })).status, 204);
  assert.equal((await handle(usage({ ...GOOD, install: id(4) }), env, { now: NOW })).status, 429);
  assert.equal(env.DB.rows("SELECT * FROM installs").length, 3);
  assert.equal(env.DB.rows(`SELECT * FROM limits WHERE key = 'install:${id(4)}'`).length, 0);
  // New rows: one exists, one more may be added, then a new combination is refused while the existing ones still count.
  const seen = { ...GOOD, install: id(1) };
  assert.equal((await handle(usage({ ...seen, style: "ink" }), env, { now: NOW })).status, 204);
  assert.equal((await handle(usage({ ...seen, style: "neon" }), env, { now: NOW })).status, 429);
  assert.equal((await handle(usage(seen), env, { now: NOW })).status, 204);
  assert.equal(env.DB.rows("SELECT * FROM usage").length, 2);
  // Checks: past the cap of new rows, a check is still answered and counted under version other.
  for (const v of ["0.3.0", "0.3.1", "0.2.9", "0.2.8"]) assert.equal((await handle(latest(`?v=${v}&os=mac`), env, { fetchImpl: github().fetchImpl, now: NOW })).status, 200);
  assert.deepEqual(env.DB.rows("SELECT version, count FROM checks ORDER BY version"), [{ version: "0.3.0", count: 1 }, { version: "0.3.1", count: 1 }, { version: "other", count: 2 }]);
  assert.ok(!env.DB.dump().includes("203.0.113.9"));
});
