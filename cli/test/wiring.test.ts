import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import { cachedChrome, findChrome, percentIn } from "../chrome.ts";
import { databaseFile, databaseId, databaseName, engineConfig, migrateArgs, migrationFiles, nativeDbPath, needsMigrations } from "../database.ts";
import { planBuild } from "../build.ts";
import { formatEnv, namesIn, parseEnv } from "../envfile.ts";
import { parseArgs } from "../main.ts";
import { engineSettings, PROGRAMS, startOrder, type Wiring } from "../programs.ts";
import { SECRET_NAMES, type Secrets } from "../secrets.ts";

const dir = mkdtempSync(join(tmpdir(), "opensourcebook-wiring-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const secrets = Object.fromEntries(SECRET_NAMES.map((n) => [n, `${n.toLowerCase()}-0123456789`])) as Secrets;
const ports = { engine: 9003, web: 9004, connector: 9000, scenes: 9002, "engine-inspector": 9005 };

test("every program gets the secrets it shares, under the names it already reads", () => {
  const w: Wiring = { root: dir, home: join(dir, ".opensourcebook"), ports, secrets, env: {} };
  const env = (id: string) => PROGRAMS.find((p) => p.id === id)!.start(w).env;
  assert.equal(env("connector").OPENSOURCEBOOK_CONNECTOR_TOKEN, secrets.OPENSOURCEBOOK_CONNECTOR_TOKEN);
  assert.equal(env("connector").OPENSOURCEBOOK_USAGE_LOG, join(dir, ".opensourcebook", "logs", "usage.jsonl"));
  assert.equal(env("scenes").SCENES_TOKEN, secrets.SCENES_TOKEN);
  // The scenes service holds its own narrower token, never the connector's full one.
  assert.equal(env("scenes").SCENES_CONNECTOR_TOKEN, secrets.SCENES_CONNECTOR_TOKEN);
  assert.notEqual(env("scenes").SCENES_CONNECTOR_TOKEN, secrets.OPENSOURCEBOOK_CONNECTOR_TOKEN);
  assert.equal(env("connector").OPENSOURCEBOOK_CONNECTOR_SCENES_TOKEN, secrets.SCENES_CONNECTOR_TOKEN);
  assert.equal(env("connector").OPENSOURCEBOOK_CONNECTOR_SCENES_ROOTS, join(dir, "services", "scenes", ".data"));
  assert.ok(!Object.values(env("scenes")).includes(secrets.OPENSOURCEBOOK_CONNECTOR_TOKEN));
  assert.equal(env("scenes").SCENES_CONNECTOR_URL, "http://127.0.0.1:9000");
  assert.equal(env("web").OPENSOURCEBOOK_CLIENT_TOKEN, secrets.OPENSOURCEBOOK_CLIENT_TOKEN);
  assert.equal(env("web").ENGINE_URL, "http://127.0.0.1:9003");
  for (const p of PROGRAMS) {
    const given = Object.values(p.start(w).env).join("\n");
    const theirs = new Set(Object.values(env(p.id)));
    for (const name of SECRET_NAMES) if (!theirs.has(secrets[name])) assert.ok(!given.includes(secrets[name]), `${p.id} gets no secret it does not use`);
  }
});

test("the engine's settings: the person's own keys kept, the wiring always the launcher's, no stand-in mode added", () => {
  const root = join(dir, "repo");
  mkdirSync(join(root, "engine"), { recursive: true });
  // The person's own file and shell still use names from before the rename; the example file may list either.
  writeFileSync(join(root, "engine", ".dev.vars"), "GEMINI_API_KEY=mine\nCHAT_AGENT_URL=http://127.0.0.1:1\nRE_CLIENT_TOKEN=old\nRE_OWN_SETTING=kept\n");
  writeFileSync(join(root, "engine", ".dev.vars.example"), "OPENSOURCEBOOK_CLIENT_TOKEN=\nDEEPSEEK_API_KEY=\n# GENERATION_PROVIDER=offline\n# OPENSOURCEBOOK_NEW_LISTED=\n# RE_OLD_LISTED=\n");
  const w: Wiring = { root, home: join(root, ".opensourcebook"), ports, secrets, env: { DEEPSEEK_API_KEY: "from-shell", HOME: "/home/x", PATH: "/bin", RE_NEW_LISTED: "one", RE_OLD_LISTED: "two" } };
  const s = engineSettings(w);
  assert.deepEqual(Object.keys(s).filter((name) => name.startsWith("RE_")), [], "what the launcher writes has new names only");
  assert.equal(s.OPENSOURCEBOOK_OWN_SETTING, "kept", "an old name in the person's own file is passed on under its new name");
  assert.equal(s.OPENSOURCEBOOK_NEW_LISTED, "one", "a setting the engine lists under its new name is read from the shell under its old one");
  assert.equal(s.OPENSOURCEBOOK_OLD_LISTED, "two", "and one an older example file lists under its old name too");
  assert.equal(s.GEMINI_API_KEY, "mine");
  assert.equal(s.DEEPSEEK_API_KEY, "from-shell");
  assert.equal(s.HOME, undefined, "only settings the engine knows come from the shell");
  assert.equal(s.OPENSOURCEBOOK_CLIENT_TOKEN, secrets.OPENSOURCEBOOK_CLIENT_TOKEN);
  assert.equal(s.CHAT_AGENT_URL, "http://127.0.0.1:9000");
  assert.equal(s.CHAT_AGENT_TOKEN, secrets.OPENSOURCEBOOK_CONNECTOR_TOKEN);
  assert.equal(s.SCENES_SERVICE_URL, "http://127.0.0.1:9002");
  assert.equal(s.SCENES_SERVICE_TOKEN, secrets.SCENES_TOKEN);
  for (const name of ["RENDER_SERVICE_URL", "RENDER_SERVICE_TOKEN"]) assert.equal(s[name], undefined, `${name} is never set by the launcher`);
  for (const name of ["RE_ENGINE_MODE", "OPENSOURCEBOOK_ENGINE_MODE", "GENERATION_PROVIDER", "VIDEO_PROVIDERS"]) assert.equal(s[name], undefined, `${name} is never set by the launcher`);
});

test("the engine starts on native Node with the wiring file, never a Worker runtime", () => {
  const w: Wiring = { root: dir, home: join(dir, ".opensourcebook"), ports, secrets, env: {} };
  const started = PROGRAMS.find((p) => p.id === "engine")!.start(w);
  const args = started.args;
  assert.ok(args.includes("--watch"), "dev reloads as files change");
  assert.ok(args.some((a) => a.endsWith(join("src", "native", "main.ts"))));
  assert.ok(!args.includes("wrangler.js"));
  assert.ok(!args.includes("serve-worker.ts"));
  assert.equal(args[args.indexOf("--port") + 1], "9003");
  assert.equal(args[args.indexOf("--env-file") + 1], join(dir, ".opensourcebook", "engine.env"));
  assert.equal(args[args.indexOf("--data") + 1], join(dir, "engine", ".wrangler", "state"));
  assert.equal(started.env.OPENSOURCEBOOK_ROOT, dir);
  assert.ok(readdirSync(join(dir, ".opensourcebook")).includes("engine.env"));
});

test("start order puts each program after the ones it waits for", () => {
  const order = startOrder().map((p) => p.id);
  assert.ok(order.indexOf("connector") < order.indexOf("scenes"));
  assert.ok(order.indexOf("engine") < order.indexOf("web"));
  assert.equal(order.length, PROGRAMS.length);
});

test("env files: read, written and read back the same", () => {
  const values = { A: "plain", B: "has space", C: "it's", D: "two\nlines", E: "" };
  assert.deepEqual(parseEnv(formatEnv(values, "made here")), values);
  assert.deepEqual(parseEnv("# c\nexport X=1 # note\nY='q # not a note'\n\nbad line\n"), { X: "1", Y: "q # not a note" });
  assert.deepEqual(namesIn("A=\n# B=x\n#   C=\nnot=this\n# words here\n"), ["A", "B", "C"]);
});

test("database: migrations apply locally on first start and when a new file appears", () => {
  const engine = join(dir, "engine-db");
  mkdirSync(join(engine, "migrations"), { recursive: true });
  writeFileSync(join(engine, "wrangler.toml"), 'name = "x"\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "my-db"\ndatabase_id = "id-1"\n');
  writeFileSync(join(engine, "migrations", "0002_b.sql"), "");
  writeFileSync(join(engine, "migrations", "0001_a.sql"), "");
  assert.deepEqual(migrationFiles(engine), ["0001_a.sql", "0002_b.sql"]);
  assert.equal(databaseName(engine), "my-db");
  const applied = { "id-1": ["0001_a.sql", "0002_b.sql"] };
  assert.equal(needsMigrations(engine, applied), true, "no local database yet");
  mkdirSync(join(engine, ".wrangler", "state"), { recursive: true });
  writeFileSync(nativeDbPath(engine), "");
  assert.equal(needsMigrations(engine, applied), false);
  writeFileSync(join(engine, "migrations", "0003_c.sql"), "");
  assert.equal(needsMigrations(engine, applied), true);
  rmSync(join(engine, "migrations", "0003_c.sql"));
  const args = migrateArgs(engine);
  assert.ok(args.includes("native-migrate"));
  assert.ok(!args.includes("--remote"));
  // A deploy config has no effect on local migrations.
  writeFileSync(join(engine, "wrangler.local.toml"), 'name = "mine"\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "my-own-db"\n');
  assert.equal(engineConfig(engine), "wrangler.toml");
  assert.ok(migrateArgs(engine).includes("native-migrate"));
});

test("Chrome: found where the scenes service looks, and the download's progress is read", () => {
  const home = join(dir, "home");
  const root = join(dir, "root");
  assert.equal(findChrome(root, {}, "darwin", home), null);
  assert.equal(cachedChrome(home), join(home, "Library", "Caches", "opensourcebook-scenes", "chrome-headless-shell"), "with no copy yet, the new folder is where one goes");
  // A copy downloaded before the rename is used where it is: never moved, never downloaded again.
  const old = join(home, "Library", "Caches", "re-scenes", "chrome-headless-shell", "mac-arm64");
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, "chrome-headless-shell"), "");
  assert.equal(findChrome(root, {}, "darwin", home), join(old, "chrome-headless-shell"));
  assert.ok(!existsSync(join(home, "Library", "Caches", "opensourcebook-scenes")), "looking makes no new folder");
  // Once there is a copy under the new name, that one is used.
  const cached = join(home, "Library", "Caches", "opensourcebook-scenes", "chrome-headless-shell", "mac-arm64");
  mkdirSync(cached, { recursive: true });
  writeFileSync(join(cached, "chrome-headless-shell"), "");
  assert.equal(findChrome(root, {}, "darwin", home), join(cached, "chrome-headless-shell"));
  assert.equal(findChrome(root, {}, "linux", home), null, "the cached copy is a macOS thing");
  const local = join(root, "services", "scenes", "node_modules", ".remotion", "chrome-headless-shell", "linux64");
  mkdirSync(local, { recursive: true });
  writeFileSync(join(local, "chrome-headless-shell"), "");
  assert.equal(findChrome(root, {}, "linux", home), join(local, "chrome-headless-shell"));
  assert.equal(findChrome(root, { OPENSOURCEBOOK_CHROME: join(dir, "nope") }, "linux", home), null);
  assert.equal(percentIn("Downloading Chrome: 45%"), 45);
  assert.equal(percentIn("something else"), undefined);
});

test("arguments: start by default, check and status, plain errors", () => {
  assert.equal(parseArgs([], {}).command, "start");
  assert.equal(parseArgs([], {}).open, true);
  assert.equal(parseArgs([], { CI: "true" }).open, false);
  assert.equal(parseArgs(["check"], {}).command, "check");
  assert.equal(parseArgs(["--no-open", "--ports-from", "9100"], {}).portsFrom, 9100);
  assert.throws(() => parseArgs(["--ports-from", "80"], {}), /between 1024 and 65000/);
  assert.throws(() => parseArgs(["--what"], {}), /is not something opensourcebook knows/);
});

test("a clone's deploy config changes neither local storage nor the shared engine build", () => {
  const root = join(dir, "same-engine-build");
  const e = join(root, "engine");
  mkdirSync(e, { recursive: true });
  mkdirSync(join(root, "cli"), { recursive: true });
  writeFileSync(join(e, "wrangler.toml"), '[[d1_databases]]\ndatabase_name = "shared-db"\ndatabase_id = "00000000-0000-0000-0000-000000000000"\n');
  writeFileSync(join(root, "cli", "database.ts"), "initial database config");
  const program = PROGRAMS.find((p) => p.id === "engine")!;
  const w: Wiring = { root, home: join(root, "state"), ports, secrets, env: {} };
  const without = planBuild(w, program)!;
  const checkConfig = () => {
    assert.equal(engineConfig(e), "wrangler.toml");
    assert.equal(engineConfig(), "wrangler.toml");
    assert.equal(databaseId(e), "00000000-0000-0000-0000-000000000000");
    assert.equal(basename(databaseFile(e, databaseId(e))), "9ba2b04bf514d9facfd57ed57d849e77241a7adc99d1c1545d06688b43d84248.sqlite");
    assert.ok(migrateArgs(e).includes("native-migrate"));
    for (const step of planBuild(w, program)!.steps) assert.ok(!step.includes("wrangler.js"));
  };
  checkConfig();
  writeFileSync(join(e, "wrangler.local.toml"), '[[d1_databases]]\ndatabase_name = "deployed-db"\ndatabase_id = "558fbbc1-8e4e-4574-a73c-436ae1d3b975"\n');
  checkConfig();
  assert.equal(planBuild(w, program)!.key, without.key);
  writeFileSync(join(root, "cli", "database.ts"), "shared database config");
  assert.notEqual(planBuild(w, program)!.key, without.key, "a prepared runtime rebuilds when database config selection changes");
});
