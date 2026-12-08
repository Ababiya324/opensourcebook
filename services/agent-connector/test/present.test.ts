/**
 * Telling whether an agent's own sign-in is there without reading it out: each check answers yes or no, and nothing a
 * file holds comes back from it.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { envFileSets, envSet, filled, firstFile, readSettings, setting, textSetting } from "../src/agents/present.ts";

test("a file that is there and holds something; the first file of several", () => {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-present-"));
  try {
    writeFileSync(join(dir, "full"), "x");
    writeFileSync(join(dir, "empty"), "");
    assert.equal(filled(join(dir, "full")), true);
    assert.equal(filled(join(dir, "empty")), false);
    assert.equal(filled(join(dir, "none")), false);
    assert.equal(filled(dir), false, "a folder is not a sign-in file");
    assert.equal(firstFile([join(dir, "none"), join(dir, "empty"), join(dir, "full")]), join(dir, "empty"), "the first there, even empty, as the agent would read it");
    assert.equal(firstFile([join(dir, "none")]), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a variable set, in the environment or a .env file: only whether it has a value", () => {
  assert.equal(envSet("K", { K: "v" }), true);
  assert.equal(envSet("K", { K: "  " }), false);
  assert.equal(envSet("K", {}), false);
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-present-"));
  const file = join(dir, ".env");
  try {
    const sets = (text: string, name = "MY_KEY") => {
      writeFileSync(file, text);
      return envFileSets(file, name);
    };
    assert.equal(sets("MY_KEY=abc\n"), true);
    assert.equal(sets("export MY_KEY = 'abc'\n"), true);
    assert.equal(sets('MY_KEY="abc" # mine\n'), true);
    assert.equal(sets("MY_KEY=\n"), false);
    assert.equal(sets('MY_KEY=""\n'), false);
    assert.equal(sets("MY_KEY= # nothing\n"), false);
    assert.equal(sets("MY_KEY=\nOTHER=abc\n"), false, "never the next line's value");
    assert.equal(sets("# MY_KEY=abc\n"), false, "a comment");
    assert.equal(sets("NOT_MY_KEY=abc\nMY_KEY_2=abc\n"), false, "another name");
    assert.equal(sets("A.B=abc\n", "A.B"), true, "a name is matched as it is");
    assert.equal(sets("AxB=abc\n", "A.B"), false);
    assert.equal(envFileSets(join(dir, "none"), "MY_KEY"), false);
    const answers = [sets("MY_KEY=sk-SECRET\n"), envSet("MY_KEY", { MY_KEY: "sk-SECRET" })];
    assert.ok(answers.every((answer) => typeof answer === "boolean"), "only yes or no comes back");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a settings file: read, missing or broken; a setting by its path", () => {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-present-"));
  const file = join(dir, "settings.json");
  try {
    assert.deepEqual(readSettings(file), { missing: true });
    writeFileSync(file, "{ nope");
    assert.deepEqual(readSettings(file), { broken: true });
    writeFileSync(file, "[1]");
    assert.deepEqual(readSettings(file), { broken: true }, "not an object");
    writeFileSync(file, "");
    assert.deepEqual(readSettings(file), { read: {} });
    writeFileSync(file, `// its own note\n${JSON.stringify({ a: { b: " way " }, n: 1 })}`);
    const read = readSettings(file);
    assert.ok("read" in read);
    assert.equal(textSetting(read.read, ["a", "b"]), "way");
    assert.equal(textSetting(read.read, ["n"]), undefined, "not a string");
    assert.equal(setting(read.read, ["a", "b", "c"]), undefined);
    assert.equal(setting(read.read, ["toString"]), undefined, "only its own keys");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
