import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { featureEnabled, type FeatureEnv } from '../features.ts';
import { output, type Options } from './shared.ts';
const flags = ['ocr','normalized','vega','help'];
const values = ['page','pages','crop','scale','dpi','out','lang','cache','width','height','colors','simplify','paths','threshold','sigma','direction','background','data','mark','spec','png','json'];
export async function toolkit(argv: string[], env: FeatureEnv = process.env): Promise<unknown> {
  if (!featureEnabled('toolkit', undefined, env)) throw new Error('The osb toolkit is disabled by the scenes feature settings');
  const { positionals, values: opts } = parseArgs({ args: argv, allowPositionals: true, options: Object.fromEntries([...flags.map(k=>[k,{type:'boolean' as const}]), ...values.map(k=>[k,{type:'string' as const}])]) });
  if ((opts as Options).help || !positionals.length) return { usage: 'osb pdf|img|chart COMMAND INPUT [--out FILE] [--help]', pdf: ['info','images','text','render','pages'], img: ['info','crop','trim','resize','combine','sharpen','palette','ocr','trace','rebuild'], chart: ['render','layout','rebuild'], flags: { boolean: flags, value: values } };
  const [group, action, ...files] = positionals;
  if (!action) throw new Error('A command is required; use --help');
  const o = opts as Options;
  let result: unknown;
  if (group === 'pdf') result = await (await import('./pdf.ts')).pdf(action, files[0]!, o);
  else if ((group === 'img' || group === 'chart') && action === 'rebuild') result = await (await import('./rebuild.ts')).rebuild(files[0], o, env);
  else if (group === 'img') result = await (await import('./img.ts')).img(action, files, o);
  else if (group === 'chart') result = await (await import('./chart.ts')).chart(action, files[0], o);
  else throw new Error(`Unknown command group: ${group}`);
  if (typeof o.json === 'string') await output(o.json, JSON.stringify(result,null,2));
  return result;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { process.stdout.write(JSON.stringify(await toolkit(process.argv.slice(2))) + '\n'); }
  catch (error) { process.stderr.write(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }) + '\n'); process.exitCode = 1; }
}
