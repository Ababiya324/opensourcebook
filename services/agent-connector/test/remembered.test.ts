import assert from "node:assert/strict";
import { test } from "node:test";
import { Remembered } from "../src/agents/process.ts";

/** Runs `body` with Date.now under the test's hand. */
async function clock(body: (at: (ms: number) => void) => Promise<void>): Promise<void> {
  let now = 0;
  const real = Date.now;
  Date.now = () => now;
  try {
    await body((ms) => (now = ms));
  } finally {
    Date.now = real;
  }
}

test("a failed or empty fetch is not remembered as good, and a good one after it is", () =>
  clock(async (at) => {
    const r = new Remembered<string[]>(5 * 60_000);
    assert.deepEqual(await r.get(async () => []), []);
    at(30_000);
    await assert.rejects(r.get(async () => { throw new Error("down"); }));
    at(90_000);
    assert.deepEqual(await r.get(async () => ["a", "b"]), ["a", "b"]);
    assert.deepEqual(await r.get(async () => ["never asked"]), ["a", "b"]);
  }));

test("a failed or empty fetch after a good one keeps the good list", () =>
  clock(async (at) => {
    const r = new Remembered<string[]>(1000);
    assert.deepEqual(await r.get(async () => ["a"]), ["a"]);
    at(2000);
    assert.deepEqual(await r.get(async () => []), ["a"]);
    at(3000);
    assert.deepEqual(await r.get(async () => { throw new Error("down"); }), ["a"]);
    at(5000);
    assert.deepEqual(await r.get(async () => ["b"]), ["b"]);
  }));

test("while no good list exists it is not asked on every get: 30 seconds after a miss, doubling up to the cache time", () =>
  clock(async (at) => {
    const r = new Remembered<string[]>(5 * 60_000);
    let asked = 0;
    const empty = async () => (asked++, [] as string[]);
    const failing = async (): Promise<string[]> => {
      asked++;
      throw new Error("down");
    };
    assert.deepEqual(await r.get(empty), []);
    assert.deepEqual(await r.get(empty), [], "the same answer, not asked again");
    at(29_999);
    assert.deepEqual(await r.get(empty), []);
    assert.equal(asked, 1);
    at(30_000);
    await assert.rejects(r.get(failing), /down/);
    assert.equal(asked, 2);
    at(89_999);
    await assert.rejects(r.get(failing), /down/, "the same error, not asked again");
    assert.equal(asked, 2);
    // The waits: 30 s, 60 s, 120 s, 240 s, then 5 minutes each.
    let t = 90_000;
    for (const wait of [120_000, 240_000, 300_000, 300_000]) {
      at(t);
      await r.get(empty);
      at(t + wait - 1);
      await r.get(empty);
      t += wait;
    }
    assert.equal(asked, 6);
    at(t);
    assert.deepEqual(await r.get(async () => (asked++, ["a"])), ["a"]);
    assert.deepEqual(await r.get(empty), ["a"], "a good list is kept for its time");
    assert.equal(asked, 7);
  }));

test("asks at the same time share one load", async () => {
  const r = new Remembered<string[]>(60_000);
  let asked = 0;
  const load = async () => (asked++, await new Promise((done) => setTimeout(done, 10)), ["a"]);
  assert.deepEqual(await Promise.all([r.get(load), r.get(load), r.get(load)]), [["a"], ["a"], ["a"]]);
  assert.equal(asked, 1);
});

test("a value put in, as a sign-out the status check just saw, replaces a remembered sign-in at once", () =>
  clock(async (at) => {
    const login = new Remembered<{ signedIn?: boolean }>(30_000);
    assert.deepEqual(await login.get(async () => ({ signedIn: true })), { signedIn: true });
    at(1000);
    login.put({ signedIn: false });
    assert.deepEqual(await login.get(async () => ({ signedIn: true })), { signedIn: false });
    login.clear();
    assert.deepEqual(await login.get(async () => ({ signedIn: true })), { signedIn: true });
  }));
