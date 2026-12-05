/**
 * Fits an inline tool picture under the size a model will take: downscale and recompress a copy, never the file on
 * disk. Uses ffmpeg, which Open Sourcebook already needs for video, so the same path works on Linux, macOS and Windows.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolImage } from "./mcp.ts";

/** Base64 characters; about 3 MB of bytes. Larger inline copies are shrunk to this. */
export const MAX_IMAGE_BASE64 = 4_000_000;

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/**
 * Returns the picture as-is when it already fits, else a JPEG copy scaled and compressed under `maxBase64`.
 * Null when the bytes are not a picture ffmpeg can read, or nothing under the limit can be made.
 */
export async function fitImage(
  mimeType: string,
  dataBase64: string,
  maxBase64: number = MAX_IMAGE_BASE64,
  run: typeof runFfmpeg = runFfmpeg,
): Promise<ToolImage | null> {
  if (dataBase64.length <= maxBase64) return { mimeType, dataBase64 };
  let bytes: Buffer;
  try {
    bytes = Buffer.from(dataBase64, "base64");
  } catch {
    return null;
  }
  if (!bytes.length) return null;
  const dir = await mkdtemp(join(tmpdir(), "osb-img-"));
  try {
    const ext = EXT[mimeType] ?? "bin";
    const input = join(dir, `in.${ext}`);
    await writeFile(input, bytes);
    // Start from a scale that roughly matches the overshoot, then step down; JPEG quality last.
    const overshoot = dataBase64.length / maxBase64;
    const start = overshoot > 16 ? 0.0625 : overshoot > 8 ? 0.125 : overshoot > 4 ? 0.25 : overshoot > 2 ? 0.5 : 1;
    const scales = [1, 0.5, 0.25, 0.125, 0.0625].filter((s) => s <= start);
    const qualities = [5, 10, 18, 28];
    for (const scale of scales) {
      for (const quality of qualities) {
        const output = join(dir, `out-${scale}-${quality}.jpg`);
        const filter = scale === 1 ? undefined : `scale=iw*${scale}:-2`;
        if (!(await run(input, output, filter, quality))) continue;
        let out: Buffer;
        try {
          out = await readFile(output);
        } catch {
          continue;
        }
        const next = out.toString("base64");
        if (next.length <= maxBase64 && next.length > 0) return { mimeType: "image/jpeg", dataBase64: next };
      }
    }
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Runs ffmpeg once to write a single JPEG. False when ffmpeg is missing or the encode fails. */
export function runFfmpeg(input: string, output: string, scaleFilter: string | undefined, quality: number): Promise<boolean> {
  const args = ["-y", "-i", input, "-frames:v", "1"];
  if (scaleFilter) args.push("-vf", scaleFilter);
  args.push("-q:v", String(quality), "-update", "1", output);
  return new Promise((resolve) => {
    const child = spawn("ffmpeg", args, { stdio: "ignore", windowsHide: true });
    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0));
  });
}
