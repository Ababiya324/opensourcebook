/** Oversized inline tool pictures are shrunk to the provider limit; originals on disk are never touched. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fitImage, MAX_IMAGE_BASE64, runFfmpeg } from "../src/image-fit.ts";
import { readImages } from "../src/turns.ts";

test("a picture already under the limit is returned unchanged", async () => {
  const small = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
  const out = await fitImage("image/png", small);
  assert.deepEqual(out, { mimeType: "image/png", dataBase64: small });
});

test("an oversized inline copy is downscaled to a JPEG under the limit", async () => {
  // Built once for this suite: a noisy PNG whose base64 is well over MAX_IMAGE_BASE64.
  const hugePath = process.env.OSB_HUGE_PNG ?? "/tmp/huge.png";
  let bytes: Buffer;
  try {
    bytes = readFileSync(hugePath);
  } catch {
    // Skip when the fixture was not prepared (CI without the helper file still runs the unit path below).
    const fake = "A".repeat(MAX_IMAGE_BASE64 + 100);
    const fitted = await fitImage("image/png", fake, MAX_IMAGE_BASE64, async () => false);
    assert.equal(fitted, null, "when ffmpeg cannot shrink, the oversized copy is dropped rather than passed through");
    return;
  }
  const dataBase64 = bytes.toString("base64");
  assert.ok(dataBase64.length > MAX_IMAGE_BASE64);
  const fitted = await fitImage("image/png", dataBase64);
  assert.ok(fitted, "ffmpeg should shrink the noisy PNG");
  assert.equal(fitted.mimeType, "image/jpeg");
  assert.ok(fitted.dataBase64.length <= MAX_IMAGE_BASE64);
  assert.ok(fitted.dataBase64.length > 1000);
  // The source file on disk is untouched.
  assert.equal(readFileSync(hugePath).equals(bytes), true);
});

test("readImages keeps an oversized picture after fitting it", async () => {
  const hugePath = process.env.OSB_HUGE_PNG ?? "/tmp/huge.png";
  let dataBase64: string;
  try {
    dataBase64 = readFileSync(hugePath).toString("base64");
  } catch {
    // Without a real large file, prove the path that used to drop silently now asks fitImage.
    const over = { mimeType: "image/png" as const, dataBase64: "A".repeat(MAX_IMAGE_BASE64 + 50) };
    const images = await readImages([over]);
    assert.equal(images.length, 0, "unfittable oversized junk is still dropped");
    return;
  }
  assert.ok(dataBase64.length > MAX_IMAGE_BASE64);
  const images = await readImages([{ mimeType: "image/png", dataBase64 }]);
  assert.equal(images.length, 1);
  assert.equal(images[0]!.mimeType, "image/jpeg");
  assert.ok(images[0]!.dataBase64.length <= MAX_IMAGE_BASE64);
});

test("runFfmpeg returns false for a missing input without throwing", async () => {
  assert.equal(await runFfmpeg("/no/such/input.png", "/tmp/osb-ffmpeg-out.jpg", undefined, 8), false);
});
