import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { placeCached } from "./text-browser.ts";

const refused = (code: string) => Object.assign(new Error(`${code}: operation not permitted, rename`), { code });

function folder(run: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "osb-measure-cache-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("an entry another process already placed stands when the move is refused, and the copy is dropped", () => {
  for (const code of ["EPERM", "EBUSY", "EEXIST", "EACCES"]) {
    folder((dir) => {
      const [temp, dest] = [join(dir, "entry.json.2.tmp"), join(dir, "entry.json")];
      writeFileSync(dest, '{"by":"first"}');
      writeFileSync(temp, '{"by":"second"}');
      let calls = 0;
      placeCached(temp, dest, () => {
        calls++;
        throw refused(code);
      });
      assert.equal(calls, 1, `${code}: no retry once the entry is there`);
      assert.equal(readFileSync(dest, "utf8"), '{"by":"first"}');
      assert.equal(existsSync(temp), false, `${code}: the copy is removed`);
    });
  }
});

test("a busy name is tried once more, and an entry that still cannot be placed is left out without failing", () => {
  folder((dir) => {
    const [temp, dest] = [join(dir, "entry.json.2.tmp"), join(dir, "entry.json")];
    writeFileSync(temp, "{}");
    let calls = 0;
    placeCached(temp, dest, (from, to) => {
      if (++calls === 1) throw refused("EBUSY");
      renameSync(from, to);
    });
    assert.equal(calls, 2);
    assert.equal(readFileSync(dest, "utf8"), "{}");
  });
  folder((dir) => {
    const [temp, dest] = [join(dir, "entry.json.2.tmp"), join(dir, "entry.json")];
    writeFileSync(temp, "{}");
    let calls = 0;
    placeCached(temp, dest, () => {
      calls++;
      throw refused("EPERM");
    });
    assert.equal(calls, 2, "one retry, then given up");
    assert.equal(existsSync(temp), false);
    assert.equal(existsSync(dest), false);
  });
});

test("a move that fails for another reason still says so, and a plain move places the entry", () => {
  folder((dir) => {
    const [temp, dest] = [join(dir, "missing.tmp"), join(dir, "entry.json")];
    assert.throws(() => placeCached(temp, dest), /ENOENT/);
    writeFileSync(temp, '{"w":1}');
    placeCached(temp, dest);
    assert.equal(readFileSync(dest, "utf8"), '{"w":1}');
    assert.equal(existsSync(temp), false);
  });
});
