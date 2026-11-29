import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { crop, number, ocr, option, output, required, type Options } from './shared.ts';

type Segment = { type: string; x1: number; y1: number; x2: number; y2: number; x3?: number; y3?: number };
type Trace = { width: number; height: number; palette: { r: number; g: number; b: number; a: number }[]; layers: { segments: Segment[]; isholepath: boolean }[][] };
const tracer = createRequire(import.meta.url)('imagetracerjs') as {
  imagedataToTracedata(image: { width: number; height: number; data: Uint8ClampedArray }, options: object): Trace;
  getsvgstring(trace: Trace, options: object): string;
};
export async function img(action: string, files: string[], o: Options): Promise<unknown> {
  if (!files[0]) throw new Error('An input image is required');
  const bytes = await readFile(files[0]);
  if (action === 'info') {
    const m = await sharp(bytes).metadata();
    return { width: m.width, height: m.height, format: m.format, channels: m.channels, alpha: m.hasAlpha };
  }
  if (action === 'ocr') return ocr(bytes, o);
  if (action === 'palette') {
    const { data, info } = await sharp(bytes).resize({ width: 128, height: 128, fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const colors = new Map<string, number>();
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 3]! < 128) continue;
      const hex = '#' + [0, 1, 2].map(c => Math.min(255, Math.round(data[i + c]! / 17) * 17).toString(16).padStart(2, '0')).join('');
      colors.set(hex, (colors.get(hex) ?? 0) + 1);
    }
    const total = [...colors.values()].reduce((a,b) => a+b, 0);
    return { colors: [...colors].sort((a,b) => b[1]-a[1]).slice(0, number(o,'colors',8)).map(([color, count]) => ({ color, fraction: count / total })) };
  }
  const out = required(o, 'out');
  if (action === 'trace') {
    const input = o.crop ? await crop(bytes, o) : bytes;
    const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const settings = { numberofcolors: number(o,'colors',8), pathomit: number(o,'simplify',8), ltres: 1, qtres: 1, colorsampling: 0 };
    const trace = tracer.imagedataToTracedata({ width: info.width, height: info.height, data: new Uint8ClampedArray(data) }, settings);
    const paths = trace.layers.flatMap((layer, i) => layer.map(path => {
      const points: number[][] = [];
      for (const s of path.segments) {
        if (!points.length) points.push([s.x1, s.y1]);
        if (s.type === 'Q') {
          for (let j = 1; j <= 12; j++) {
            const t = j/12, u = 1-t;
            points.push([u*u*s.x1 + 2*u*t*s.x2 + t*t*s.x3!, u*u*s.y1 + 2*u*t*s.y2 + t*t*s.y3!]);
          }
        } else points.push([s.x2, s.y2]);
      }
      return { color: trace.palette[i], hole: path.isholepath, closed: true, points };
    }));
    await output(out, tracer.getsvgstring(trace, settings));
    const strokes = option(o, 'paths') ?? `${out}.json`;
    await output(strokes, JSON.stringify({ width: trace.width, height: trace.height, coordinates: 'image pixels, origin top-left', paths }));
    return { file: out, paths: strokes, count: paths.length };
  }
  let image = sharp(bytes);
  if (action === 'crop') image = sharp(await crop(bytes, o));
  else if (action === 'trim') image = image.trim({ threshold: number(o,'threshold',10) });
  else if (action === 'resize') {
    if (!o.width && !o.height) throw new Error('Resize needs --width or --height');
    image = image.resize({ width: o.width ? Math.round(number(o,'width',1)) : undefined, height: o.height ? Math.round(number(o,'height',1)) : undefined, fit: 'inside' });
  } else if (action === 'sharpen') image = image.sharpen({ sigma: number(o,'sigma',1) });
  else if (action === 'combine') {
    const inputs = await Promise.all(files.map(async file => { const input = await readFile(file); const meta = await sharp(input).metadata(); return { input, width: meta.width!, height: meta.height! }; }));
    const vertical = option(o,'direction') === 'vertical';
    let offset = 0;
    const layers = inputs.map(m => { const at = offset; offset += vertical ? m.height : m.width; return { input: m.input, left: vertical ? 0 : at, top: vertical ? at : 0 }; });
    image = sharp({ create: { width: vertical ? Math.max(...inputs.map(m=>m.width)) : offset, height: vertical ? offset : Math.max(...inputs.map(m=>m.height)), channels: 4, background: option(o,'background') ?? '#00000000' } }).composite(layers);
  } else throw new Error(`Unknown img command: ${action}`);
  await output(out, await image.png().toBuffer());
  return { file: out, ...(await sharp(out).metadata()) };
}
