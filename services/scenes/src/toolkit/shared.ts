import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import sharp from 'sharp';

export type Options = Record<string, string | boolean>;
export function option(o: Options, key: string): string | undefined {
  const value = o[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error(`--${key} needs a value`);
  return value;
}
export function required(o: Options, key: string): string {
  const value = option(o, key);
  if (!value) throw new Error(`--${key} is required`);
  return value;
}
export function number(o: Options, key: string, fallback: number): number {
  const value = option(o, key);
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--${key} must be positive`);
  return n;
}
export async function output(file: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, data);
}
/** Crop coordinates are pixels, or fractions when --normalized is set. */
export async function crop(bytes: Buffer, o: Options): Promise<Buffer> {
  const spec = option(o, 'crop');
  if (!spec) throw new Error('--crop x,y,w,h is required');
  const values = spec.split(',').map(Number);
  if (values.length !== 4 || values.some(n => !Number.isFinite(n))) throw new Error('Crop needs x,y,w,h');
  const meta = await sharp(bytes).metadata();
  const [x, y, w, h] = values.map((v, i) => Math.round(v * (o.normalized ? (i % 2 ? meta.height! : meta.width!) : 1)));
  if (x! < 0 || y! < 0 || w! <= 0 || h! <= 0 || x! + w! > meta.width! || y! + h! > meta.height!) throw new Error('Crop is outside the image');
  return sharp(bytes).extract({ left: x!, top: y!, width: w!, height: h! }).png().toBuffer();
}

export async function ocr(bytes: Buffer, o: Options, factory?: typeof import("tesseract.js").createWorker) {
  const { createWorker } = await import('tesseract.js');
  // The cache belongs to this job, including in a workspace-write sandbox.
  const worker = await (factory ?? createWorker)(option(o, 'lang') ?? 'eng', undefined, { cachePath: option(o, 'cache') ?? process.cwd(), logger: () => undefined, errorHandler: () => undefined });
  try {
    const { data } = await worker.recognize(bytes, {}, { blocks: true });
    return { text: data.text, confidence: data.confidence, blocks: data.blocks, coordinates: 'image pixels, origin top-left' };
  } finally {
    await worker.terminate();
  }
}
