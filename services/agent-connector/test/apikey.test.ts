/**
 * The API key provider: a key the person pasted in, run through the OpenCode installed in Open Sourcebook's own folder.
 * Only fake keys here; the stand-in program records what it was started with.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { apiKeyAdapter, KEY_FILES, KEY_OWN, KEY_PROVIDERS, keyConfig, keyEnv, keyModelId, NO_KEY, NO_KEY_HOME, openCodeBin, readKeyModels, readSavedKey } from "../src/agents/apikey.ts";
import { createDefaultAgents } from "../src/agents/registry.ts";
import { OPENCODE_EFFORTS } from "../src/agents/opencode.ts";
import { fakeCli } from "./fake-cli.ts";

// The turns' own folders go in a temporary folder of this file's, apart from OpenCode's tests, which count theirs.
process.env.TMPDIR = mkdtempSync(join(tmpdir(), "opensourcebook-key-tests-"));
process.env.TEMP = process.env.TMP = process.env.TMPDIR;

const FAKE = "sk-or-v1-test-not-a-real-key-0000";
const base = { turnId: "t1", systemPrompt: "You are Open Sourcebook's chat.", prompt: "hi", cwd: tmpdir(), mcp: { name: "opensourcebook", url: "http://127.0.0.1:8650/mcp/t1", headers: { Authorization: "Bearer s3cret" } } };
const TURN = [
  '{"type":"step_start","part":{"type":"step-start"}}',
  '{"type":"text","part":{"type":"text","text":"Done."}}',
  '{"type":"step_finish","part":{"type":"step-finish","reason":"stop","cost":0.001,"tokens":{"input":10,"output":2,"reasoning":0,"cache":{"read":0,"write":0}}}}',
];
const MODELS = "openrouter/~anthropic/claude-haiku-latest\nopenrouter/deepseek/deepseek-chat-v3:free\nopenrouter/openai/gpt-5\nopencode/big-pickle\nnot a model\n";

function keyHome(saved?: object): string {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-key-"));
  if (saved) writeFileSync(join(home, "key.json"), JSON.stringify(saved), { mode: 0o600 });
  return home;
}

test("the providers offered: each with OpenCode's id and a name, a variable for its key, and one that needs no key", () => {
  assert.ok(KEY_PROVIDERS.length >= 5);
  for (const p of KEY_PROVIDERS) assert.match(p.id, /^[a-z0-9-]+$/);
  const ids = KEY_PROVIDERS.map((p) => p.id);
  for (const id of ["openrouter", "deepseek", "openai", "anthropic"]) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(KEY_PROVIDERS.filter((p) => !p.env).length, 1, "one choice needs no key");
});

test("a saved key is read only for a provider on the list, and only with a key when it needs one", () => {
  const homes = [keyHome({ provider: "openrouter", key: ` ${FAKE}\n` }), keyHome({ provider: "nowhere", key: FAKE }), keyHome({ provider: "openai" }), keyHome({ provider: "opencode" }), keyHome()];
  try {
    assert.deepEqual(readSavedKey(homes[0]!), { provider: "openrouter", key: FAKE });
    assert.equal(readSavedKey(homes[1]!), undefined);
    assert.equal(readSavedKey(homes[2]!), undefined);
    assert.deepEqual(readSavedKey(homes[3]!), { provider: "opencode" });
    assert.equal(readSavedKey(homes[4]!), undefined);
  } finally {
    for (const h of homes) rmSync(h, { recursive: true, force: true });
  }
});

test("a run's environment: OpenCode's own folders inside Open Sourcebook's, the key in its provider's variable, only that provider on", () => {
  const env = keyEnv("/k", { provider: "openrouter", key: FAKE });
  assert.equal(env.OPENROUTER_API_KEY, FAKE);
  for (const name of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) assert.ok(env[name]!.startsWith(join("/k", "opencode", "home")), name);
  assert.equal(Object.keys(keyEnv("/k", { provider: "opencode" })).some((name) => name.endsWith("_API_KEY")), false);
  assert.deepEqual(keyConfig({ provider: "deepseek", key: FAKE }), { enabled_providers: ["deepseek"] });
  assert.equal(openCodeBin("/k"), join("/k", "opencode", "node_modules", "@opencode", "cli", "bin", "opencode.exe"));
});

test("model ids are safe for a pick, and each keeps the name OpenCode takes", () => {
  const { models, names } = readKeyModels(MODELS.split("\n"), "openrouter");
  assert.deepEqual(models, [
    { id: "anthropic_claude-haiku-latest", label: "anthropic/claude-haiku-latest" },
    { id: "deepseek_deepseek-chat-v3_free", label: "deepseek/deepseek-chat-v3:free" },
    { id: "openai_gpt-5", label: "openai/gpt-5" },
  ]);
  assert.equal(names.get("deepseek_deepseek-chat-v3_free"), "openrouter/deepseek/deepseek-chat-v3:free");
  for (const m of models) assert.match(m.id, /^[a-z0-9][a-z0-9._-]{0,63}$/i);
  assert.equal(keyModelId("x".repeat(80)).length, 64);
});

test("what it says about itself: set up by the launcher, no key yet, getting ready, or ready with the key's models", async () => {
  assert.deepEqual(await apiKeyAdapter().info(), { installed: false, unavailable: NO_KEY_HOME });
  const empty = keyHome();
  const saved = keyHome({ provider: "openrouter", key: FAKE });
  const cli = fakeCli([{ args: "--version", out: "opencode v2.4.5\n" }, { args: "models --standalone", out: MODELS }]);
  try {
    assert.deepEqual(await apiKeyAdapter({ home: empty }).info(), { installed: false, unavailable: NO_KEY });
    const notYet = await apiKeyAdapter({ home: saved }).info();
    assert.equal(notYet.installed, false, "its OpenCode is not installed yet");
    const info = await apiKeyAdapter({ home: saved, bin: cli.bin }).info();
    assert.equal(info.installed, true);
    assert.equal(info.models?.length, 3);
    assert.match(info.note!, /OpenRouter key/);
    assert.ok(!JSON.stringify(info).includes(FAKE), "the key itself is never in what it reports");
    const env = cli.env();
    assert.ok(env.includes(`OPENROUTER_API_KEY=${FAKE}`), "the model list is asked with the key");
    assert.ok(env.some((line) => line.startsWith("XDG_CONFIG_HOME=") && line.includes(saved)), "in Open Sourcebook's own folder");
    assert.ok(env.includes('OPENCODE_CONFIG_CONTENT={"enabled_providers":["openrouter"]}'));
    assert.ok(!cli.calls().some((c) => c.startsWith("auth")), "never OpenCode's own sign-ins");
  } finally {
    cli.remove();
    rmSync(empty, { recursive: true, force: true });
    rmSync(saved, { recursive: true, force: true });
  }
});

test("a turn runs on the key with the model's own name, and a model not on the key's list is refused", async () => {
  const home = keyHome({ provider: "openrouter", key: FAKE });
  const cli = fakeCli([{ args: "models --standalone", out: MODELS }, { args: "run --standalone", out: `${TURN.join("\n")}\n` }]);
  try {
    const adapter = apiKeyAdapter({ home, bin: cli.bin });
    const end = await adapter.run({ ...base, model: "deepseek_deepseek-chat-v3_free" }).done;
    assert.equal(end.ok, true);
    assert.equal(end.text, "Done.");
    assert.equal(end.model, "openrouter/deepseek/deepseek-chat-v3:free");
    const run = cli.calls().find((c) => c.startsWith("run"))!;
    assert.ok(run.endsWith("-m openrouter/deepseek/deepseek-chat-v3:free"), run);
    assert.ok(!run.includes(FAKE), "the key is never on the command line");
    const env = cli.env();
    assert.ok(env.includes(`OPENROUTER_API_KEY=${FAKE}`));
    const config = JSON.parse(env.find((line) => line.startsWith("OPENCODE_CONFIG_CONTENT="))!.slice("OPENCODE_CONFIG_CONTENT=".length));
    assert.deepEqual(config.enabled_providers, ["openrouter"]);
    assert.ok(config.agents.opensourcebook, "boxed in as OpenCode's own adapter is");
    assert.ok(!env.some((line) => line.startsWith("OPENSOURCEBOOK_")), "none of Open Sourcebook's own settings");
    const wrong = await adapter.run({ ...base, model: "no-such-model" }).done;
    assert.equal(wrong.ok, false);
    assert.match(wrong.said!, /isn't offered on your key/);
  } finally {
    cli.remove();
    rmSync(home, { recursive: true, force: true });
  }
});

test("with no key saved a turn says so and starts nothing", async () => {
  const home = keyHome();
  try {
    const end = await apiKeyAdapter({ home, bin: "/nonexistent/opencode" }).run(base).done;
    assert.equal(end.problem, "agentSignedOut");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a key the program prints back is hidden from what the turn reports", async () => {
  const home = keyHome({ provider: "openai", key: FAKE });
  const leak = `{"type":"error","error":{"type":"auth","message":"Incorrect API key provided: ${FAKE}","status":401}}\n`;
  const cli = fakeCli([{ args: "run --standalone", out: leak }]);
  try {
    const end = await apiKeyAdapter({ home, bin: cli.bin }).run(base).done;
    assert.equal(end.problem, "agentSignedOut");
    assert.ok(!JSON.stringify(end).includes(FAKE), JSON.stringify(end));
  } finally {
    cli.remove();
    rmSync(home, { recursive: true, force: true });
  }
});

test("it is registered, with its folder from the connector's settings", async () => {
  const home = keyHome();
  mkdirSync(join(home, "opencode"), { recursive: true });
  try {
    const agent = createDefaultAgents({}, {}, { keyHome: home }).get("apikey")!;
    assert.equal(agent.takesKey, true);
    assert.deepEqual(await agent.info(), { installed: false, unavailable: NO_KEY });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("its efforts are OpenCode's: a variant on the model's own name, and none without a model picked", async () => {
  const home = keyHome({ provider: "openrouter", key: FAKE });
  const cli = fakeCli([{ args: "models --standalone", out: MODELS }, { args: "run --standalone", out: `${TURN.join("\n")}\n` }]);
  try {
    const adapter = apiKeyAdapter({ home, bin: cli.bin });
    assert.equal(adapter.efforts, OPENCODE_EFFORTS);
    assert.equal(adapter.defaultEfforts, undefined, "none unless picked");
    const end = await adapter.run({ ...base, model: "openai_gpt-5", effort: "high" }).done;
    assert.equal(end.ok, true);
    const run = cli.calls().find((c) => c.startsWith("run"))!;
    assert.ok(run.endsWith("-m openrouter/openai/gpt-5#high"), run);
    const none = await adapter.run({ ...base, effort: "high" }).done;
    assert.equal(none.ok, false);
    assert.match(none.said!, /needs a model picked/);
    assert.ok(!/opencode/i.test(none.said!), "OpenCode is not named on screen for a key");
  } finally {
    cli.remove();
    rmSync(home, { recursive: true, force: true });
  }
});

test("its shell, files and web on a key only where a sandbox holds OpenCode, which opens the installed program and leaves the key's file shut", { skip: process.platform === "win32" && "a shell script stands in for OpenCode" }, async () => {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-key-lock-"));
  const work = mkdtempSync(join(tmpdir(), "opensourcebook-key-work-"));
  const specs: import("../src/box.ts").BoxSpec[] = [];
  const box = { kind: "seatbelt" as const, wrap: (bin: string, args: string[], spec: import("../src/box.ts").BoxSpec) => (specs.push(spec), { bin, args }) };
  const cli = fakeCli([{ args: "serve", out: "server listening on http://127.0.0.1:1\n" }, { args: "run --server", out: '{"type":"step_finish","sessionID":"ses_1","part":{"type":"step-finish","reason":"stop","tokens":{"input":1,"output":1}}}\n' }]);
  try {
    writeFileSync(join(home, "key.json"), JSON.stringify({ provider: "openrouter", key: "sk-or-secret-key" }));
    assert.equal(apiKeyAdapter({ home, box }).ownLock?.note, KEY_OWN);
    assert.equal(apiKeyAdapter({ home, box: null }).ownLock, undefined);
    assert.equal(apiKeyAdapter({ home, box: null }).filesOnly?.note, KEY_FILES);
    const end = await apiKeyAdapter({ home, bin: cli.bin, box }).run({ turnId: "t1", systemPrompt: "s", prompt: "hi", cwd: work, mcp: { name: "opensourcebook", url: "http://127.0.0.1:1/mcp/t1", headers: {} }, workspace: { access: "full", own: true, connectorPort: 8650 } }).done;
    assert.equal(end.ok, true, end.detail);
    assert.equal(specs.length, 2);
    const own = join(home, "opencode");
    assert.ok(specs[0]!.read.includes(own), "the installed program, read only");
    assert.deepEqual(specs[0]!.write, ["data", "cache", "state"].map((part) => join(own, "home", part, "opencode")), "its own files in the key folder, not the person's");
    assert.ok(![...specs[0]!.read, ...specs[0]!.write].some((path) => path === home || path === join(home, "key.json")), "never the key's file");
  } finally {
    cli.remove();
    rmSync(home, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
});
