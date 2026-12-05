/**
 * An API key pasted into the app: kept in a file only the person reads, never sent back, and what runs it set up in
 * Open Sourcebook's own folder. Fake keys only, and a stand-in for npm's install.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { ApiKeys, BadKey, connectorKeys, installOpenCode, keyHomeOf } from "../apikey.ts";
import { Phone } from "../phone.ts";
import { PROGRAMS } from "../programs.ts";

const ROOT = resolve(import.meta.dirname, "..", "..");
const FAKE = "sk-or-v1-test-not-a-real-key-1111";
const TOKEN = "phone-token-0123456789";

/** A stand-in for npm: puts the package where npm would, at the version asked for. */
function fakeInstall(calls: string[], ok = true): typeof installOpenCode {
  return async (folder, pkg) => {
    calls.push(`${pkg.name}@${pkg.version}`);
    if (!ok) return false;
    const dir = join(folder, "node_modules", ...pkg.name.split("/"));
    mkdirSync(join(dir, "bin"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: pkg.name, version: pkg.version }));
    writeFileSync(join(dir, "bin", "opencode.exe"), "");
    return true;
  };
}

const settled = async (keys: ApiKeys) => {
  for (let i = 0; i < 50 && (await keys.view()).setup.state === "installing"; i++) await new Promise((r) => setTimeout(r, 10));
  return keys.view();
};

test("a key is kept for a provider on the list in a file only the person reads, and never sent back", async () => {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-keys-"));
  const calls: string[] = [];
  const keys = new ApiKeys({ root: ROOT, home, install: fakeInstall(calls) });
  try {
    const first = await keys.view();
    assert.equal(first.saved, undefined);
    assert.equal(first.setup.state, "idle");
    assert.ok(first.providers.some((p) => p.id === "openrouter" && p.needsKey));
    assert.ok(first.providers.some((p) => !p.needsKey), "one choice needs no key");
    const after = await keys.save({ provider: "openrouter", key: `  ${FAKE}\n` });
    assert.deepEqual(after.saved, { provider: "openrouter", label: "OpenRouter" });
    assert.ok(!JSON.stringify(after).includes(FAKE), "the key is never in what the app is told");
    const file = join(keyHomeOf(home), "key.json");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { provider: "openrouter", key: FAKE });
    if (process.platform !== "win32") {
      assert.equal(statSync(file).mode & 0o777, 0o600);
      assert.equal(statSync(keyHomeOf(home)).mode & 0o777, 0o700);
    }
    const done = await settled(keys);
    assert.equal(done.setup.state, "done");
    const m = await connectorKeys(ROOT);
    assert.deepEqual(calls, [`${m.OPENCODE_PACKAGE.name}@${m.OPENCODE_PACKAGE.version}`], "installed once, at the version asked for");
    assert.equal(done.runner.installed, m.OPENCODE_PACKAGE.version);
    await keys.save({ provider: "deepseek", key: FAKE });
    assert.equal(calls.length, 1, "a second key needs no second install");
    const removed = await keys.remove();
    assert.equal(removed.saved, undefined);
    assert.ok(!existsSync(file));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a key is refused when it is missing or not a key, or for a provider not on the list; free models need none", async () => {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-keys-"));
  const keys = new ApiKeys({ root: ROOT, home, install: fakeInstall([]) });
  try {
    await assert.rejects(keys.save({ provider: "nowhere", key: FAKE }), BadKey);
    await assert.rejects(keys.save({ provider: "openai" }), BadKey);
    await assert.rejects(keys.save({ provider: "openai", key: "has spaces in it" }), BadKey);
    await assert.rejects(keys.save({ provider: "openai", key: "short" }), BadKey);
    await assert.rejects(keys.save("nope"), BadKey);
    const free = (await keys.view()).providers.find((p) => !p.needsKey)!;
    const saved = await keys.save({ provider: free.id, key: "ignored-for-free-models" });
    assert.equal(saved.saved?.provider, free.id);
    assert.deepEqual(JSON.parse(readFileSync(join(keyHomeOf(home), "key.json"), "utf8")), { provider: free.id }, "no key kept for models that need none");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("a setup that fails says so in plain words, and can be tried again", async () => {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-keys-"));
  const calls: string[] = [];
  let ok = false;
  const keys = new ApiKeys({ root: ROOT, home, install: (...args) => fakeInstall(calls, ok)(...args) });
  try {
    await keys.save({ provider: "anthropic", key: FAKE });
    const failed = await settled(keys);
    assert.equal(failed.setup.state, "failed");
    assert.match((failed.setup as { message: string }).message, /didn't finish/);
    ok = true;
    await keys.settle(true);
    assert.equal((await settled(keys)).setup.state, "done");
    assert.equal(calls.length, 2);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("at a start, a key kept from before gets what runs it; with none nothing is installed", async () => {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-keys-"));
  const calls: string[] = [];
  try {
    await new ApiKeys({ root: ROOT, home, install: fakeInstall(calls) }).start();
    assert.equal(calls.length, 0);
    mkdirSync(keyHomeOf(home), { recursive: true });
    writeFileSync(join(keyHomeOf(home), "key.json"), JSON.stringify({ provider: "openrouter", key: FAKE }));
    const keys = new ApiKeys({ root: ROOT, home, install: fakeInstall(calls) });
    await keys.start();
    await settled(keys);
    assert.equal(calls.length, 1);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the connector is told where the key folder is, never the key", () => {
  const connector = PROGRAMS.find((p) => p.id === "connector")!;
  const w = { root: ROOT, home: "/state", ports: { connector: 1 }, secrets: {} as never, env: {} };
  const env = connector.start(w as never).env!;
  assert.equal(env.OPENSOURCEBOOK_KEY_HOME, keyHomeOf("/state"));
  assert.ok(!Object.keys(env).some((name) => name.endsWith("_API_KEY") && name !== "OPENSOURCEBOOK_ANTHROPIC_API_KEY"));
});

function call(port: number, method: string, path: string, body?: string): Promise<{ status: number; body: any }> {
  return new Promise((done, fail) => {
    const req = request({ host: "127.0.0.1", port, method, path, headers: { host: `127.0.0.1:${port}`, "x-phone-token": TOKEN, ...(body ? { "content-type": "application/json" } : {}) } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => done({ status: res.statusCode!, body: JSON.parse(text) }));
    });
    req.on("error", fail);
    req.end(body);
  });
}

test("the app reaches it through the launcher's control: the view, keeping a key, a refused one, and forgetting it", async () => {
  const home = mkdtempSync(join(tmpdir(), "opensourcebook-keys-"));
  const apiKeys = new ApiKeys({ root: ROOT, home, install: fakeInstall([]) });
  const phone = new Phone({ home, webPort: 1, doorPort: 0, controlPort: 0, token: TOKEN, say: () => undefined, ansi: false, listenHost: "127.0.0.1", apiKeys });
  try {
    await phone.start(false);
    const port = phone.controlPort;
    assert.equal((await call(port, "GET", "/launcher/api-key")).status, 200);
    const saved = await call(port, "POST", "/launcher/api-key", JSON.stringify({ provider: "openrouter", key: FAKE }));
    assert.equal(saved.status, 200);
    assert.equal(saved.body.saved.provider, "openrouter");
    assert.ok(!JSON.stringify(saved.body).includes(FAKE));
    const bad = await call(port, "POST", "/launcher/api-key", JSON.stringify({ provider: "openrouter", key: "no" }));
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "bad_key");
    assert.equal((await call(port, "POST", "/launcher/api-key", "not json")).status, 400);
    assert.equal((await call(port, "POST", "/launcher/api-key/install")).status, 202);
    assert.equal((await call(port, "DELETE", "/launcher/api-key")).body.saved, undefined);
  } finally {
    await phone.stop();
    rmSync(home, { recursive: true, force: true });
  }
});
