import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { extractImages, getDocumentProxy, renderPageAsImage } from 'unpdf';
import sharp from 'sharp';
import { pagePicture, parsePages } from '../toolbox/pdf.ts';
import { crop, number, ocr, option, output, required, type Options } from './shared.ts';

export async function pdf(action: string, file: string, o: Options): Promise<unknown> {
  if (!file) throw new Error('An input PDF is required');
  const bytes = await readFile(file);
  const doc = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const selection = option(o,'pages') ?? option(o,'page') ?? (action === 'render' ? '1' : `1-${doc.numPages}`);
    if (!/^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(selection)) throw new Error('Pages must be 1-based numbers or ranges');
    if (selection.split(/[-,]/).some(n => !Number.isSafeInteger(Number(n)) || Number(n) < 1 || Number(n) > doc.numPages)) throw new Error('Page is outside the PDF');
    const pages = parsePages(selection, doc.numPages, doc.numPages);
    if (!pages.length) throw new Error('Page selection is empty');
    const results: unknown[] = [];
    for (const page of pages) {
      const p = await doc.getPage(page);
      const viewport = p.getViewport({ scale: 1 });
      if (action === 'info') { results.push({ page, width: viewport.width, height: viewport.height, rotation: p.rotate }); continue; }
      if (action === 'images') {
        const images = await extractImages(doc, page);
        const listed = [];
        for (const [i, image] of images.entries()) {
          const out = option(o,'out');
          const file = out ? join(out, `page-${page}-image-${i+1}.png`) : undefined;
          if (file) await output(file, await sharp(Buffer.from(image.data), { raw: { width: image.width, height: image.height, channels: image.channels as 1|2|3|4 } }).png().toBuffer());
          listed.push({ index: i+1, width: image.width, height: image.height, channels: image.channels, ...(file ? { file } : {}) });
        }
        results.push({ page, images: listed }); continue;
      }
      if (action === 'text') {
        const content = await p.getTextContent();
        const items = content.items.flatMap(item => 'str' in item ? [{ text: item.str, transform: item.transform, width: item.width, height: item.height, font: item.fontName, direction: item.dir }] : []);
        const recognized = o.ocr && !items.some(i => i.text.trim()) ? await ocr(Buffer.from(await renderPageAsImage(doc, page, { canvasImport: () => import('@napi-rs/canvas'), scale: number(o,'scale',2) })), o) : undefined;
        results.push({ page, width: viewport.width, height: viewport.height, coordinates: 'PDF points, text transform in PDF user space', text: items.map(i => i.text).join(' '), items, ...(recognized ? { ocr: recognized } : {}) });
        continue;
      }
      if (action !== 'render' && action !== 'pages') throw new Error(`Unknown pdf command: ${action}`);
      const target = required(o,'out');
      const file = pages.length === 1 ? target : join(target, `page-${page}.png`);
      if (!o.scale && !o.dpi && !o.crop) { await output(file, ''); await pagePicture(bytes, page, file); }
      else {
        const scale = o.dpi ? number(o,'dpi',144)/72 : number(o,'scale',2);
        let png: Buffer = Buffer.from(await renderPageAsImage(doc, page, { canvasImport: () => import('@napi-rs/canvas'), scale }));
        if (o.crop) png = await crop(png, o);
        await output(file, png);
      }
      const meta = await sharp(file).metadata();
      results.push({ page, file, width: meta.width, height: meta.height });
    }
    return { totalPages: doc.numPages, pages: results };
  } finally { await doc.cleanup(); }
}
