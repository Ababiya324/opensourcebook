import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { saveImportedFile } from "../local-files.ts";
const hash = "a".repeat(64);
test("imports save real project source files and repeats preserve identical bytes", async () => {
  const root = mkdtempSync(join(tmpdir(), "source-import-"));
  try {
    const folder = await saveImportedFile(root, "project", hash, "folder/note.md", Buffer.from("Faithful quote"));
    assert.equal(readFileSync(join(folder, "folder/note.md"), "utf8"), "Faithful quote");
    assert.equal(await saveImportedFile(root, "project", hash, "folder/note.md", Buffer.from("Faithful quote")), folder);
    await assert.rejects(saveImportedFile(root, "project", hash, "folder/note.md", Buffer.from("Changed")), /different contents/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("imports refuse traversal, hidden paths, absolute names and links out of the library", async () => {
  const root = mkdtempSync(join(tmpdir(), "source-import-"));
  try {
    for (const name of ["../x", "/x", "a/../../x", "a\\x", ".hidden/x", "a//x"]) await assert.rejects(saveImportedFile(root, "project", hash, name, Buffer.from("x")));
    mkdirSync(join(root, "other")); symlinkSync(join(root, "other"), join(root, "project"));
    await assert.rejects(saveImportedFile(root, "project", hash, "x.md", Buffer.from("x")), /stay in their sources/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the launcher accepts authenticated binary imports and refuses unsafe paths", async () => {
  const { LocalFiles } = await import("../local-files.ts");
  const root = mkdtempSync(join(tmpdir(), "source-import-http-"));
  const server = new LocalFiles({ port: 0, state: root, token: "import-test-token", home: root });
  try {
    await server.start();
    const port = server.port;
    const url = `http://127.0.0.1:${port}/sources/import`;
    const headers = { "x-files-token": "import-test-token", "x-project-id": "project", "x-import-id": hash, "x-source-path": encodeURIComponent("nested/Words.md") };
    const response = await fetch(url, { method: "POST", headers, body: "# Words\n\nAn exact quote" });
    assert.equal(response.status, 200);
    const { folder } = await response.json() as { folder: string };
    assert.equal(readFileSync(join(folder, "nested/Words.md"), "utf8"), "# Words\n\nAn exact quote");
    assert.equal((await fetch(url, { method: "POST", headers: { ...headers, "x-files-token": "wrong" }, body: "x" })).status, 401);
    assert.equal((await fetch(url, { method: "POST", headers: { ...headers, "x-source-path": "..%2Fescape" }, body: "x" })).status, 400);
  } finally { await server.stop(); rmSync(root, { recursive: true, force: true }); }
});
