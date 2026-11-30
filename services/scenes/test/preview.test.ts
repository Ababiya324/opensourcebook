/**
 * A style's picture is kept under a key of what draws it, so a style whose file changes is drawn again and its old
 * picture is removed; the style's own scene comes first, then its world's, then the shared sample.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { forgetOldPreviews, previewFile, previewKey, previewSource, SAMPLE } from "../src/preview.ts";
import { allStyles, listStyles } from "../src/styles.ts";

const root = mkdtempSync(join(tmpdir(), "scenes-preview-"));
after(() => rmSync(root, { recursive: true, force: true }));

test("a style's own preview scene comes first and the shared sample last", () => {
  const file = JSON.stringify({ label: "X", description: "x", preview: "@0\ntext t \"own\"\n" });
  const source = previewSource("blueprint", () => file);
  assert.equal(source.file, file);
  assert.equal(source.scenes[0], "@0\ntext t \"own\"\n");
  assert.equal(source.scenes.at(-1), SAMPLE);
  // Without one of its own, its world's whole scenes, then the sample.
  const plain = previewSource("blueprint", () => JSON.stringify({ label: "X", description: "x" }));
  assert.equal(plain.scenes.at(-1), SAMPLE);
  assert.ok(plain.scenes.every((scene) => scene !== "@0\ntext t \"own\"\n"));
});

test("the key changes with the style's file and the scenes, and nothing else", () => {
  const a = previewSource("flat", () => JSON.stringify({ label: "Flat", description: "one" }));
  const same = previewSource("flat", () => JSON.stringify({ label: "Flat", description: "one" }));
  const changed = previewSource("flat", () => JSON.stringify({ label: "Flat", description: "two" }));
  assert.match(previewKey(a), /^[0-9a-f]{16}$/);
  assert.equal(previewKey(a), previewKey(same));
  assert.notEqual(previewKey(a), previewKey(changed));
  assert.notEqual(previewKey(a), previewKey({ ...a, scenes: [SAMPLE] }));
});

test("every offered style is listed with its picture's key, and a kept picture under another key is removed", () => {
  for (const style of listStyles()) assert.match(style.picture ?? "", /^[0-9a-f]{16}$/, style.id);
  assert.ok(allStyles().every((style) => style.picture === undefined || /^[0-9a-f]{16}$/.test(style.picture)));

  const dir = join(root, "previews");
  mkdirSync(dir, { recursive: true });
  const keep = previewFile(root, "flat", "0123456789abcdef");
  const older = previewFile(root, "flat", "fedcba9876543210");
  const unkeyed = join(dir, "flat.jpg");
  const other = previewFile(root, "flat-two", "fedcba9876543210");
  for (const file of [keep, older, unkeyed, other]) writeFileSync(file, "jpg");
  forgetOldPreviews(root, "flat", keep);
  assert.deepEqual([keep, older, unkeyed, other].map(existsSync), [true, false, false, true]);
});
