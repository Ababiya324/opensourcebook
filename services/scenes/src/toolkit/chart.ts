import { readFile } from 'node:fs/promises';
import { View, parse, type Spec } from 'vega';
import { compile, type TopLevelSpec } from 'vega-lite';
import sharp from 'sharp';
import { number, option, output, required, type Options } from './shared.ts';
export async function chart(action: string, file: string | undefined, o: Options): Promise<unknown> {
  if (!['render','layout'].includes(action)) throw new Error(`Unknown chart command: ${action}`);
  const data = option(o,'data');
  let spec: Spec;
  if (data !== undefined) {
    const values: unknown = JSON.parse(data);
    if (!Array.isArray(values) || !values.length || values.some(n => typeof n !== 'number' || !Number.isFinite(n))) throw new Error('--data needs an array of numbers');
    spec = compile({ data: { values: values.map((y,x)=>({x,y})) }, mark: (option(o,'mark') ?? 'line') as 'line', encoding: { x: { field:'x', type:'quantitative' }, y: { field:'y', type:'quantitative' } }, width: number(o,'width',640), height: number(o,'height',400) }).spec;
  } else {
    const input = JSON.parse(await readFile(file ?? required(o,'spec'),'utf8'));
    spec = (o.vega || input.$schema?.includes('/vega/')) ? input as Spec : compile(input as TopLevelSpec).spec;
  }
  const view = new View(parse(spec), { renderer: 'none' });
  try {
    const svg = await view.toSVG();
    const out = required(o,'out');
    await output(out, out.toLowerCase().endsWith('.png') ? await sharp(Buffer.from(svg)).png().toBuffer() : svg);
    const png = option(o,'png');
    if (png) await output(png, await sharp(Buffer.from(svg)).png().toBuffer());
    return { file: out, ...(png ? { png } : {}) };
  } finally { view.finalize(); }
}
