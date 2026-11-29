import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { featureEnabled, type FeatureEnv } from '../features.ts';
import { FIGURE_LIMITS, validateFigure, type FigureSpec, type FigureLabel, type FigurePart } from '../../engine/kits/figure.ts';
import { box } from '../../engine/kits/shapes.ts';
import { crop, number, option, output, type Options } from './shared.ts';
export type { FigureSpec } from '../../engine/kits/figure.ts';
function enabled(env?: FeatureEnv) {
  if (!featureEnabled('rebuiltFigures', undefined, env)) throw new Error('rebuiltFigures feature is disabled');
}
export type NumericFigure = {
  width: number; height: number;
  bars?: (FigurePart & { value: number; label?: string })[];
  lines?: (FigurePart & { points: [number, number][] })[];
  nodes?: (FigurePart & { x: number; y: number; width: number; height: number; label?: string })[];
  flows?: (FigurePart & { from: string; to: string })[];
  axes?: { x?: string; y?: string };
  labels?: FigureLabel[];
};
/** Numeric series share a zero-inclusive domain; diagram nodes use figure coordinates. */
export function rebuildData(input: NumericFigure | FigureSpec, env?: FeatureEnv): FigureSpec {
  enabled(env);
  if ('paths' in input) return validateFigure(input);
  const d = input, { width: w, height: h } = d;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) throw new Error('figure dimensions must be positive');
  const out: FigureSpec = { width: w, height: h, paths: [], labels: [...(d.labels ?? [])] };
  const bars = d.bars ?? [], lines = d.lines ?? [];
  const vals = [...bars.map(b => b.value), ...lines.flatMap(l => l.points.map(p => p[1]))];
  const xs = lines.flatMap(l => l.points.map(p => p[0]));
  if (![...vals, ...xs].every(v => typeof v === 'number' && Number.isFinite(v))) throw new Error('chart values must be finite numbers');
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = hi - lo || 1;
  const left = w * 0.14, right = w * 0.94, top = h * 0.1, bottom = h * 0.8;
  const y = (v: number) => bottom - (v - lo) / span * (bottom - top);
  const xmin = xs.length ? Math.min(...xs) : 0, xmax = xs.length ? Math.max(...xs) : 1;
  const x = (v: number) => left + (v - xmin) / (xmax - xmin || 1) * (right - left);
  if (bars.length || lines.length || d.axes) {
    out.paths.push({ id: 'axis-x', role: 'muted', points: [left,y(0),right,y(0)] }, { id: 'axis-y', role: 'muted', points: [left,top,left,bottom] });
    if (d.axes?.x) out.labels.push({ id: 'axis-x', text: d.axes.x, x: (left+right)/2, y: h*0.95 });
    if (d.axes?.y) out.labels.push({ id: 'axis-y', text: d.axes.y, x: left, y: h*0.04 });
    out.labels.push({ id: 'range-low', text: String(lo), x: left*0.5, y: bottom }, { id: 'range-high', text: String(hi || 1), x: left*0.5, y: top });
  }
  bars.forEach((b, i) => {
    const slot = (right-left)/bars.length, bx = left+slot*(i+0.15);
    out.paths.push({ id: b.id, role: b.role ?? 'key', group: b.group, closed: true, fill: true, points: box(bx, Math.min(y(0),y(b.value)), slot*0.7, Math.abs(y(0)-y(b.value))) });
    out.labels.push({ id: b.id, group: b.group, text: b.label ?? String(b.value), x: bx+slot*0.35, y: h*0.87 });
  });
  for (const l of lines) out.paths.push({ ...l, points: l.points.flatMap(p => [x(p[0]),y(p[1])]) });
  const nodes = new Map((d.nodes ?? []).map(n => [n.id,n]));
  for (const f of d.flows ?? []) {
    const a = nodes.get(f.from), b = nodes.get(f.to);
    if (!a || !b) throw new Error('flow endpoints must name figure nodes');
    const dx = b.x-a.x, dy = b.y-a.y, len = Math.hypot(dx,dy);
    if (!len) throw new Error('flow endpoints must be distinct');
    const ux = dx/len, uy = dy/len;
    const edge = (n: typeof a) => Math.min(ux ? n.width/2/Math.abs(ux) : Infinity, uy ? n.height/2/Math.abs(uy) : Infinity);
    const ax = a.x+ux*edge(a), ay = a.y+uy*edge(a), bx = b.x-ux*edge(b), by = b.y-uy*edge(b), tip = Math.min(w,h)*0.02;
    out.paths.push({ id: f.id, role: f.role ?? 'pointer', group: f.group, points: [ax,ay,bx,by,bx-ux*tip-uy*tip/2,by-uy*tip+ux*tip/2,bx,by,bx-ux*tip+uy*tip/2,by-uy*tip-ux*tip/2] });
  }
  for (const n of d.nodes ?? []) {
    if (!(n.width > 0 && n.height > 0)) throw new Error('node dimensions must be positive');
    out.paths.push({ id: n.id, role: n.role, group: n.group, closed: true, points: box(n.x-n.width/2,n.y-n.height/2,n.width,n.height) });
    if (n.label !== undefined) out.labels.push({ id: n.id, group: n.group, text: n.label, x: n.x, y: n.y });
  }
  return validateFigure(out);
}

// Iterative distance-to-segment simplification avoids recursion on long traced contours.
export function simplifyPolyline(points: number[], tolerance = 1): number[] {
  if (points.length <= 4) return points;
  const keep = new Set([0, points.length-2]), stack = [[0,points.length-2]];
  while (stack.length) {
    const [a,b] = stack.pop()!;
    const dx = points[b]-points[a], dy = points[b+1]-points[a+1], len = dx*dx+dy*dy;
    let far = tolerance*tolerance, at = -1;
    for (let i = a+2; i < b; i += 2) {
      const t = len ? Math.max(0,Math.min(1,((points[i]-points[a])*dx+(points[i+1]-points[a+1])*dy)/len)) : 0;
      const dist = (points[i]-points[a]-t*dx)**2+(points[i+1]-points[a+1]-t*dy)**2;
      if (dist > far) { far = dist; at = i; }
    }
    if (at >= 0) { keep.add(at); stack.push([a,at],[at,b]); }
  }
  return [...keep].sort((a,b)=>a-b).flatMap(i=>[points[i],points[i+1]]);
}
type Segment = { type: string; x1: number; y1: number; x2: number; y2: number; x3: number; y3: number };
type Contour = { segments: Segment[]; isholepath: boolean };
const tracer = createRequire(import.meta.url)('imagetracerjs') as { imagedataToTracedata(image: object, options: object): { layers: Contour[][]; palette: {r:number;g:number;b:number;a:number}[] } };
export async function rebuildImage(bytes: Buffer, o: Options = {}, env?: FeatureEnv): Promise<FigureSpec> {
  enabled(env);
  const input = o.crop ? await crop(bytes,o) : bytes;
  const { data, info } = await sharp(input).resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const colors = number(o,'colors',8);
  if (!Number.isInteger(colors) || colors < 2 || colors > 32) throw new Error('--colors must be an integer from 2 to 32');
  const tolerance = number(o,'simplify',1);
  const trace = tracer.imagedataToTracedata({width:info.width,height:info.height,data:new Uint8ClampedArray(data)}, {numberofcolors:colors,colorsampling:0,pathomit:8,ltres:1,qtres:1});
  // The border's most frequent color is the cropped page surface, not an object.
  const border = new Map<string,number>();
  for (let y=0;y<info.height;y++) for (let x=0;x<info.width;x++) if (!x || !y || x===info.width-1 || y===info.height-1) {
    const i=(y*info.width+x)*4, key=[...data.subarray(i,i+4)].join(','); border.set(key,(border.get(key)??0)+1);
  }
  const bg = [...border].sort((a,b)=>b[1]-a[1])[0][0].split(',').map(Number);
  const background = trace.palette.reduce((best,c,i,all)=> {
    const dist=(v:typeof c)=>(v.r-bg[0])**2+(v.g-bg[1])**2+(v.b-bg[2])**2+(v.a-bg[3])**2;
    return dist(c)<dist(all[best]) ? i : best;
  },0);
  const out: FigureSpec = {width:info.width,height:info.height,paths:[],labels:[]};
  trace.layers.forEach((layer,i)=> {
    if (i===background || trace.palette[i].a < 128) return;
    for (const p of layer) {
      const points: number[] = [];
      for (const s of p.segments) {
        if (!points.length) points.push(s.x1,s.y1);
        if (s.type==='Q') for (let j=1;j<=12;j++) { const t=j/12,u=1-t; points.push(u*u*s.x1+2*u*t*s.x2+t*t*s.x3,u*u*s.y1+2*u*t*s.y2+t*t*s.y3); }
        else points.push(s.x2,s.y2);
      }
      const clean = simplifyPolyline(points,tolerance);
      if (clean.length > FIGURE_LIMITS.points*2) throw new Error('trace is too detailed; increase --simplify or crop a smaller part');
      if (clean.length >= 6) out.paths.push({id:`part-${out.paths.length+1}`,role:'body',points:clean,closed:true,fill:true,hole:p.isholepath});
    }
  });
  if (!out.paths.length) throw new Error('No figure outlines found; crop the diagram with some surrounding surface');
  return validateFigure(out);
}
export async function rebuild(file: string | undefined, o: Options, env?: FeatureEnv): Promise<FigureSpec> {
  enabled(env);
  let result: FigureSpec;
  if (o.data || o.spec || file?.toLowerCase().endsWith('.json')) {
    const raw = option(o,'data') ?? await readFile(option(o,'spec') ?? file!, 'utf8');
    result = rebuildData(JSON.parse(raw),env);
  } else {
    if (!file) throw new Error('rebuild needs an image, JSON file, --spec or --data');
    result = await rebuildImage(await readFile(file),o,env);
  }
  const out = option(o,'out');
  if (out) await output(out,JSON.stringify(result,null,2));
  return result;
}
