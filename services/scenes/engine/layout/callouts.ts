// Keep technical annotations clear of visible linework after camera and part motion have been solved.
// Kits opt in by linking their text to its leader path with `calloutLine`.
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Props, Scene, Track } from "../core/types.ts";
import { bounds, svgPathSubpaths, toPts, type Pt } from "../motion/geometry.ts";
import { apply, IDENTITY, invert, local, mul, type Mat } from "../motion/matrix.ts";

type Box = { x0: number; x1: number; y0: number; y1: number };
const number = (p: Props, key: string, fallback = 0) => typeof p[key] === "number" ? p[key] as number : fallback;

// Clip a segment against an axis-aligned label box, including edges that pass right through it.
function crosses([a, b]: [Pt, Pt], box: Box): boolean {
  let lo = 0, hi = 1;
  for (const [p, q] of [[a[0], b[0]], [a[1], b[1]]].entries()) {
    const min = p === 0 ? box.x0 : box.y0, max = p === 0 ? box.x1 : box.y1;
    const delta = q[1]! - q[0]!;
    if (Math.abs(delta) < 1e-9) { if (q[0]! < min || q[0]! > max) return false; }
    else {
      const ends = [(min - q[0]!) / delta, (max - q[0]!) / delta].sort((x, y) => x - y);
      lo = Math.max(lo, ends[0]!); hi = Math.min(hi, ends[1]!);
      if (lo > hi) return false;
    }
  }
  return true;
}

export function clearCallouts(scene: Scene, ctx: CompileContext): Scene {
  const annotations = scene.nodes.filter(n => n.kind === "text" && typeof n.props.calloutLine === "string");
  if (!annotations.length) return scene;
  const groups = new Map<string, typeof annotations>();
  for (const n of annotations) {
    const id = String(n.props.calloutLine);
    groups.set(id, [...(groups.get(id) ?? []), n]);
  }
  const tracks = new Map<string, Track>();
  const key = (id: string, prop: string, frame: number, value: number | number[]) => {
    const name = `${id}:${prop}`;
    const track = tracks.get(name) ?? { target: id, prop, keys: [] };
    track.keys.push({ at: frame, value, ease: "linear" }); tracks.set(name, track);
  };
  for (let frame = 0; frame < scene.frames; frame++) {
    const seen = new Map<string, { props: Props; matrix: Mat; opacity: number }>();
    const edges: { id: string; segment: [Pt, Pt]; pad: number }[] = [];
    const visit = (nodes: ReturnType<typeof evaluate>, parent: Mat, opacity: number) => {
      for (const n of nodes) {
        const p = n.props;
        const matrix = mul(parent, local({ x: number(p,"x"), y: number(p,"y"), rotate: number(p,"rotate"), skew: number(p,"skew"), scaleX: number(p,"scaleX",1), scaleY: number(p,"scaleY",1) }));
        const shown = opacity * number(p,"opacity",1);
        seen.set(n.id, {props:p,matrix,opacity:shown});
        if (n.kind === "path" && shown > 0.01 && number(p,"drawn",1) > 0.01 && p.stroke !== "none" && p.stroke !== "transparent" && p.stroke !== undefined) {
          const paths = typeof p.d === "string" ? svgPathSubpaths(p.d) : Array.isArray(p.points) ? [toPts(p.points)] : [];
          for (const path of paths) {
            const points = path.map(pt => apply(matrix,pt));
            if (p.closed && points.length) points.push(points[0]!);
            for (let i=1; i<points.length; i++) edges.push({id:n.id,segment:[points[i-1]!,points[i]!],pad:number(p,"strokeWidth",2)/2+3});
          }
        }
        visit(n.children,matrix,shown);
      }
    };
    visit(evaluate(scene,frame),IDENTITY,1);
    const textBox = (p: Props, matrix: Mat) => {
      const size = number(p,"size",40), text = String(p.text ?? "");
      const font = String(p.font ?? ctx.theme.fonts.body);
      const measured = ctx.measure?.({clusters:[text],font,weight:number(p,"weight",600)});
      const tracking = number(p,"tracking",ctx.theme.style?.type.tracking ?? 0);
      const width = Math.max(number(p,"tw"), ((measured?.edges.at(-1) ?? text.length*0.7) + Math.max(0,text.length-1)*tracking)*size);
      const x0 = p.anchor === "start" ? 0 : p.anchor === "end" ? -width : -width/2;
      return bounds([[x0,-size*0.8],[x0+width,-size*0.8],[x0+width,size*0.8],[x0,size*0.8]].map(pt => apply(matrix,pt as Pt)));
    };
    const reserved: Box[] = [...seen.values()].filter(n => n.opacity>0.01 && typeof n.props.text === "string" && !n.props.calloutLine).map(n => textBox(n.props,n.matrix));
    for (const [lineId, labels] of groups) {
      const boxes = labels.map(n => {
        const {props:p,matrix} = seen.get(n.id)!;
        return textBox(p,matrix);
      });
      const line = seen.get(lineId);
      const originalLine = line && Array.isArray(line.props.points) ? toPts(line.props.points).map(pt => apply(line.matrix,pt)) : [];
      const fits = (dx: number, dy: number) => boxes.every(b => {
        const box = {x0:b.x0+dx-8,x1:b.x1+dx+8,y0:b.y0+dy-8,y1:b.y1+dy+8};
        if (box.x0<20 || box.x1>scene.width-20 || box.y0<20 || box.y1>scene.height-20) return false;
        if (reserved.some(r => box.x0<=r.x1 && box.x1>=r.x0 && box.y0<=r.y1 && box.y1>=r.y0)) return false;
        return !edges.some(e => e.id !== lineId && crosses(e.segment,{x0:box.x0-e.pad,x1:box.x1+e.pad,y0:box.y0-e.pad,y1:box.y1+e.pad}));
      });
      const routeClear = (dx: number,dy: number) => originalLine.every((p,i) => {
        if (i===0) return true;
        const a: Pt = i===1 ? originalLine[0]! : [originalLine[i-1]![0]+dx,originalLine[i-1]![1]+dy];
        const b: Pt = [p[0]+dx,p[1]+dy];
        return !reserved.some(box => crosses([a,b],{x0:box.x0-8,x1:box.x1+8,y0:box.y0-8,y1:box.y1+8}));
      });
      let dx = 0, dy = 0;
      if (!fits(0,0) || !routeClear(0,0)) {
        search: for (let distance=8; distance<Math.max(scene.width,scene.height); distance+=8) {
          for (const [x,y] of [[0,distance],[0,-distance],[-distance,0],[distance,0],[-distance,distance],[distance,distance],[-distance,-distance],[distance,-distance]]) {
            if (fits(x!,y!) && routeClear(x!,y!)) { dx=x!; dy=y!; break search; }
          }
        }
      }
      for (const [i,n] of labels.entries()) {
        const {props:p} = seen.get(n.id)!;
        const b = boxes[i]!;
        if (seen.get(n.id)!.opacity>0.01) reserved.push({x0:b.x0+dx-8,x1:b.x1+dx+8,y0:b.y0+dy-8,y1:b.y1+dy+8});
        // Translate in parent coordinates, preserving the label's orientation and scale.
        const parent = n.parent ? seen.get(n.parent)!.matrix : IDENTITY;
        const delta = Math.abs(parent[0]*parent[3]-parent[1]*parent[2]) < 1e-12 ? [0,0] : apply(invert(parent),[parent[4]+dx,parent[5]+dy]);
        key(n.id,"x",frame,number(p,"x")+delta[0]); key(n.id,"y",frame,number(p,"y")+delta[1]);
      }
      if (line && Array.isArray(line.props.points) && Math.abs(line.matrix[0]*line.matrix[3]-line.matrix[1]*line.matrix[2]) >= 1e-12) {
        const points = toPts(line.props.points);
        const back = invert(line.matrix);
        // The terminal stays on the part; the elbow and shelf follow the lettering.
        const moved = points.map((pt,i) => { const world = apply(line.matrix,pt); return i===0 ? pt : apply(back,[world[0]+dx,world[1]+dy]); });
        key(lineId,"points",frame,moved.flat());
      }
    }
  }
  return {...scene,tracks:[...scene.tracks.filter(t => !tracks.has(`${t.target}:${t.prop}`)),...tracks.values()]};
}
