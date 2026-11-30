import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { compile } from "../engine/core/compile.ts";
import { evaluate } from "../engine/core/evaluate.ts";
import type { CompileContext, NodeSpec, Resolved, SceneDoc } from "../engine/core/types.ts";
import { bounds, svgPathSubpaths, toPts, type Pt } from "../engine/motion/geometry.ts";
import { planAutoCamera } from "../engine/motion/auto-camera.ts";
import { DRAFTING } from "../engine/motion/drafting.ts";
import { apply, IDENTITY, local, mul, type Mat } from "../engine/motion/matrix.ts";
import { TRANSFORMS } from "../engine/motion/transforms.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { cameraStyleOf, pointingOf, resolveWorld, worldOf } from "../engine/style/world.ts";
import { defaultWorldSound, EFFECT_GAP, KIT, placements, SPARSE_BED_LEVEL, worldSoundNote } from "../src/sound.ts";

import { isometricKit } from "../engine/kits/isometric.ts";
import { closeRenderer } from "../pipeline/stages/scene.ts";
import { useChrome } from "../src/chrome.ts";
import { NARRATION } from "../src/preview.ts";
import { buildScene, type SceneContext } from "../src/scene.ts";
import { styleFile } from "../src/styles.ts";
import { estimate } from "../src/voice.ts";
useChrome();
after(closeRenderer);

const theme = themeFrom("blueprint");
const world = theme.design.world!;
const ctx: CompileContext = { width: 1080, height: 1920, fps: 30, frames: 300, theme,
  kits: [isometricKit], features: { styleWorlds: true, transforms: true, pointing: true, autoCamera: true } };
const flat = (nodes: Resolved[]): Resolved[] => nodes.flatMap((n) => [n, ...flat(n.children)]);
const at = (doc: SceneDoc, frame: number, id: string) => flat(evaluate(compile(doc, ctx), frame)).find((n) => n.id === id)!.props;
const label = (id: string, text: string, x: number, y: number, size = 40, color = "ink", calloutLine?: string): NodeSpec =>
  ({ id, kind: "text", props: { text, x, y, size, font: theme.fonts.mono!, color, screen: 1, ...(calloutLine ? {calloutLine} : {}) } });
const line = (id: string, points: number[], color = "highlight", opacity = 0.55): NodeSpec =>
  ({ id, kind: "path", props: { points, stroke: color, strokeWidth: 2, opacity, screen: 1 } });
function sheet(title: string, view: string): NodeSpec[] {
  return [
    { id: "heading", kind: "text", props: { text: title, x: 540, y: 225, size: 76, font: theme.fonts.title, weight: 700, color: "ink", screen: 1 } },
    label("view", view, 540, 330, 40, "highlight"),
    line("top-rule", [90,390,990,390]),
    line("border", [65,140,65,1720,1015,1720,1015,140], "highlight", 0.3),
    line("block", [90,1490,990,1490,990,1660,90,1660,90,1490]),
    line("block-row", [90,1575,990,1575]), line("block-col", [740,1490,740,1660]),
    label("block-title", "SECTION / ASSEMBLY", 410,1535,40),
    label("block-unit", "UNITS: mm", 410,1620,40,"highlight"),
    label("block-index", "A–01",865,1535,44,"accent"),
    label("block-scale", "1 : 2",865,1620,40),
  ];
}
const leader = (id: string, text: string, x: number, y: number, side = "tr"): NodeSpec =>
  ({ id, kind: "leader", props: { x,y,screen:1 }, data: { text, label: text, side, rise: 65, shelf: 245, size:40 } });
function assembly(): SceneDoc {
  return { steps: [
    { at: 0, enter: "none", add: [ ...sheet("PRECISION ASSEMBLY", "01 / EXPLODE + SEAT"),
      { id:"assembly",kind:"iso",props:{x:540,y:960},data:{w:470,d:330,layers:[{name:"base",h:28},{name:"core",h:110,w:370,d:240,fill:"none",stroke:"none",hidden:0,fasteners:0},{name:"lid",h:24}]} },
      { id:"section",kind:"cutaway",parent:"assembly.core",data:{w:370,d:240,h:110,p:0.48},props:{z:8} },
      label("assembled-note","DATUM / CLOSED",540,1320,40,"highlight"),
    ], set: { camera: { pitch: 12, tilt: 2.5, orbit: -8 } } },
    { at: 8, play: [{behavior:"dimension",target:"assembly",args:{side:"top",label:"470 mm",size:44,offset:75,stroke:"accent",frames:24}}] },
    { at: 12, set: { camera: { orbit: 8 } }, move: {frames:30} },
    { at: 50, remove:["assembled-note","assembly.dimension"], set:{assembly:{y:1110}}, move:{frames:30}, play: [{ behavior: "explode", target: "assembly", args: { axis: "z", spread: 165, stagger: 4, frames: 30, trace: 1 } }] },
    { at: 95, add:[leader("lid-note","COVER",700,660), leader("base-note","MOUNT",320,1150,"bl")], play: [{ behavior: "dimension", target: "assembly.base", args: { side: "bottom", label: "470 mm", size: 44, offset: 100, stroke: "accent", frames: 24 } }] },
    { at: 180, play: [{ behavior: "reassemble", target: "assembly", args: { frames: 30, stagger: 4 } }] },
  ] };
}
function detail(): SceneDoc {
  return { steps: [
    { at: 0, enter: "none", add: [...sheet("INSIDE THE HOUSING", "02 / SECTION + DETAIL"),
      {id:"plate",kind:"cutaway",props:{x:430,y:1200},data:{w:360,d:260,h:200,p:0.52}},
      leader("wall-note","WALL",260,1000,"tl"),
      label("detail-caption","DETAIL A / ×1.6",680,460,40,"accent","detail-link"),
      line("detail-link",[500,960,500,820,740,820,740,740],"accent"),
      leader("core-note","CORE",590,1150,"br"),
    ] },
    { at: 30, play: [{ behavior: "point", target: "plate.section", args: { x: 720, y: 700, frames: 24 } }] },
    { at: 100, play: [{behavior:"sweep",target:"plate",args:{to:0.72,frames:40}}] },
  ] };
}
function overview(): SceneDoc {
  return planAutoCamera({ steps: [
    { at: 0, enter: "none", add: [...sheet("SYSTEM OVERVIEW", "03 / ARCHITECTURAL PLAN"),
      {id:"foundation",kind:"iso",props:{x:350,y:760},data:{w:300,d:240,h:100}},
      label("power-note","INPUT",760,620,40,"highlight","power-line"),
      line("power-line",[535,710,610,650,890,650]),
    ] },
    { at: 110, enter: "draw", add: [
      {id:"roof",kind:"cutaway",props:{x:720,y:1180},data:{w:350,d:270,h:210,p:0.55}},
      {id:"signal",kind:"conduit",props:{x:350,y:760},data:{points:[[0,0,0],[230,0,0],[230,400,0],[600,400,0]],p:0.62,stroke:"highlight",pulseColor:"accent"}},
      label("output-note","OUTPUT",270,1240,40,"highlight","output-line"),
      line("output-line",[500,1150,410,1270,150,1270]),
    ] },
    {at:150,play:[{behavior:"signal",target:"signal",args:{frames:220}}]},
  ] }, ctx, cameraStyleOf(world));
}

test("drafting style validates its paint, shipped fonts and complete world schema", () => {
  const file = JSON.parse(readFileSync(new URL("../styles/blueprint.json", import.meta.url), "utf8"));
  assert.deepEqual(resolveWorld(file.design.world, file.design, file.palette), world);
  assert.equal(theme.style!.line.pen, "drafting");
  assert.deepEqual([theme.style!.surface.grid, theme.style!.surface.major, theme.style!.surface.grain], [48, 5, 0]);
  assert.match(theme.fonts.body, /Barlow Condensed/);
  assert.equal(world.space, "drafting");
  assert.deepEqual([world.camera.feel, world.camera.pitch, world.camera.tilt, world.camera.orbit, world.camera.endPullback], ["orbit", 0, 0, 0, true]);
  assert.equal(world.rules.lineWeight.boldThinRatio, 3);
  assert.ok(world.pacing.holdFrames >= world.rules.pacingMinHoldFrames);
  assert.ok(world.text.maxWordsPerFrame <= 12);
  for (const name of world.transforms) assert.ok(({ ...TRANSFORMS, ...DRAFTING })[name], name);
});
test("world defaults reach camera and pointing and respect the world switch", () => {
  assert.deepEqual(pointingOf(theme, ctx.features), world.pointing);
  assert.equal(pointingOf(theme, { styleWorlds: false }), undefined);
  assert.equal(worldOf(theme, { styleWorlds: false }), undefined);
  assert.equal(cameraStyleOf(world)!.endPullback, true);
  assert.ok(Math.abs(cameraStyleOf(world)!.minZoomGain! - 0.35) < 1e-9);
});
test("world drawing defaults reach registered kinds without overriding authored data", () => {
  const doc: SceneDoc = {steps:[{at:0,enter:"none",add:[{id:"solid",kind:"iso",data:{w:300,d:200,h:60}}]}]};
  const original = structuredClone(doc);
  const scene = compile(doc,ctx);
  assert.ok(scene.nodes.some(n => n.id.includes("fastener")));
  assert.ok(scene.nodes.some(n => n.id.includes("hidden")));
  const off = compile(doc,{...ctx,features:{...ctx.features,styleWorlds:false}});
  assert.ok(!off.nodes.some(n => n.id.includes("fastener")));
  doc.steps[0]!.add![0]!.data!.fasteners = false;
  assert.ok(!compile(doc,ctx).nodes.some(n => n.id.includes("fastener")));
  delete doc.steps[0]!.add![0]!.data!.fasteners;
  assert.deepEqual(doc,original);
});
test("a turned assembly explodes with traces and dimensions and seats exactly home", () => {
  const doc = assembly();
  assert.equal(at(doc, 42, "camera").orbit, 8);
  assert.equal(at(doc, 90, "assembly.lid").y, Number(at(doc, 0, "assembly.lid").y) - 330);
  const built = compile(doc, ctx);
  assert.ok(built.nodes.some((n) => n.id.includes("trace")));
  assert.ok(built.nodes.some((n) => n.id.includes("dimension") && n.kind === "text"));
  for (const id of ["assembly.base", "assembly.core", "assembly.lid"]) {
    assert.equal(at(doc, 225, id).y, at(doc, 0, id).y);
    assert.equal(at(doc, 225, id).x, at(doc, 0, id).x);
  }
  assert.equal(built.events.filter((e) => e.name === "separate").length, 2);
  assert.equal(built.events.filter((e) => e.name === "snap").length, 2);
});
test("pullout defaults enlarge crisp vector primitives in screen space", () => {
  const copies = flat(evaluate(compile(detail(), ctx), 65)).filter((n) => n.id.startsWith("plate.section.point"));
  assert.equal(copies.length, 3);
  for (const copy of copies) {
    assert.equal(copy.kind, "path");
    assert.equal(copy.props.screen, 1);

    assert.ok(Number(copy.props.opacity) >= 0 && Number(copy.props.opacity) <= 1);
  }
});
test("the automatic camera frames successive subjects head-on, never tipped or leaned, and ends on the overview", () => {
  const doc = overview();
  const shots = doc.steps.filter((s) => s.set?.camera).map((s) => s.set!.camera!);
  assert.ok(shots.length >= 3);
  // A flat cross-section stays crisp: depth is shown by an authored camera turn (yaw=, orbit=) on a 3D part, never by default.
  for (const shot of shots) assert.deepEqual([shot.pitch ?? 0, shot.tilt ?? 0], [0, 0]);
  assert.ok(Number(shots.at(-1)!.zoom) < Number(shots[0]!.zoom));
  assert.equal(at(doc, 299, "camera").zoom, shots.at(-1)!.zoom);
});
test("telemetry cues exist and stay sparse across scene boundaries", () => {
  assert.equal(world.sound.sparse, true);
  for (const cue of world.sound.cues!) assert.ok(KIT.sfx[cue]);
  assert.deepEqual(world.sound.cues, ["number-tick", "flip-blip", "pop"]);
  const bed = defaultWorldSound(world, "assembly")!;
  assert.equal(bed.music[0]!.level, SPARSE_BED_LEVEL);
  assert.deepEqual(bed.effects, []);
  const scenes = [0, 1.5, 3, 4.5, 6].map((offset, i) => ({ id: `s${i}`, offset, words: [] }));
  const plan = { music: [], effects: scenes.map((s, i) => ({ scene: s.id, at: 0, name: world.sound.cues![i % 3]!, level: -24, why: "part seated" })) };
  assert.deepEqual(placements(plan, scenes, 9, world.sound).hits.map((h) => h.at), [0, EFFECT_GAP * 2, EFFECT_GAP * 4]);
  assert.equal(placements(plan, scenes, 9).hits.length, 5);
  assert.match(worldSoundNote(world), /3 s apart/);
});
test("assembly motion, pullout and final overview keep paths and text inside the frame", () => {
  for (const [doc, frames] of [[assembly(), Array.from({ length: 60 }, (_, i) => i * 5)], [detail(), Array.from({ length: 60 }, (_, i) => i * 5)], [overview(), [299]]] as const) {
    const scene = compile(doc, ctx);
    for (const frame of frames) {
      const visit = (n: Resolved, parent: Mat, opacity: number) => {
        const p = n.props;
        const num = (key: string, fallback: number) => typeof p[key] === "number" ? p[key] as number : fallback;
        const matrix = mul(parent, local({ x: num("x", 0), y: num("y", 0), rotate: num("rotate", 0), skew: num("skew", 0), scaleX: num("scaleX", 1), scaleY: num("scaleY", 1) }));
        opacity *= num("opacity", 1);
        if (opacity > 0.01) {
          const points: [number, number][] = [];
          if (n.kind === "path" && Array.isArray(p.points)) {
            for (let i = 0; i < p.points.length; i += 2) points.push([Number(p.points[i]), Number(p.points[i + 1])]);
          }
          if (n.kind === "text") {
            const half = num("tw", String(p.text).length * num("size", 40) * 0.65) / 2;
            const height = num("size", 40) * 0.65;
            points.push([-half, -height], [half, height]);
          }
          for (const point of points) {
            const [x, y] = apply(matrix, point);
            assert.ok(x >= 20 && x <= ctx.width - 20 && y >= 20 && y <= ctx.height - 20, `${n.id} at ${frame}: ${x}, ${y}`);
          }
        }
        for (const child of n.children) visit(child, matrix, opacity);
      };
      evaluate(scene, frame).forEach((n) => visit(n, IDENTITY, 1));
    }
  }
});
test("callout label boxes stay clear of every visible part edge in exploded, pullout and overview scenes", () => {
  const cross = (a: Pt, b: Pt, c: Pt) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const intersects = (a: Pt,b: Pt,c: Pt,d: Pt) => {
    if (Math.max(a[0],b[0])<Math.min(c[0],d[0]) || Math.max(c[0],d[0])<Math.min(a[0],b[0]) || Math.max(a[1],b[1])<Math.min(c[1],d[1]) || Math.max(c[1],d[1])<Math.min(a[1],b[1])) return false;
    return cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0;
  };
  for (const [name,doc] of [["exploded",assembly()],["pullout",detail()],["overview",overview()]] as const) {
    const scene = compile(doc,ctx);
    let checked = 0;
    for (let frame=0; frame<ctx.frames; frame++) {
      const labels: {id:string; corners:Pt[]}[] = [];
      const edges: {id:string; a:Pt; b:Pt}[] = [];
      const visit = (nodes: Resolved[],parent:Mat,opacity:number) => {
        for (const n of nodes) {
          const p = n.props;
          const number = (key:string, fallback=0) => typeof p[key] === "number" ? p[key] as number : fallback;
          const matrix = mul(parent,local({x:number("x"),y:number("y"),rotate:number("rotate"),skew:number("skew"),scaleX:number("scaleX",1),scaleY:number("scaleY",1)}));
          const shown = opacity*number("opacity",1);
          if (shown>0.01 && n.kind === "text" && p.calloutLine) {
            const w = Math.max(number("tw"),String(p.text).length*number("size",40)*0.65), h=number("size",40)*0.7;
            const x = p.anchor === "start" ? 0 : p.anchor === "end" ? -w : -w/2;
            labels.push({id:n.id,corners:([[x,-h],[x+w,-h],[x+w,h],[x,h]] as Pt[]).map(pt => apply(matrix,pt))});
          }
          if (shown>0.01 && n.kind === "path" && /^(assembly\.|section\.|plate\.|foundation\.|roof\.|signal\.)/.test(n.id) && number("drawn",1)>0.01 && p.stroke && p.stroke !== "none") {
            const paths = typeof p.d === "string" ? svgPathSubpaths(p.d) : Array.isArray(p.points) ? [toPts(p.points)] : [];
            for (const path of paths) {
              const pts = path.map(pt => apply(matrix,pt));
              if (p.closed && pts.length) pts.push(pts[0]!);
              for (let i=1;i<pts.length;i++) edges.push({id:n.id,a:pts[i-1]!,b:pts[i]!});
            }
          }
          visit(n.children,matrix,shown);
        }
      };
      visit(evaluate(scene,frame),IDENTITY,1);
      for (const label of labels) for (const edge of edges) {
        checked++;
        const b = bounds(label.corners);
        const inside = (pt:Pt) => pt[0]>=b.x0 && pt[0]<=b.x1 && pt[1]>=b.y0 && pt[1]<=b.y1;
        assert.ok(!inside(edge.a) && !inside(edge.b) && !label.corners.some((c,i) => intersects(edge.a,edge.b,c,label.corners[(i+1)%4]!)), `${name} at ${frame}: ${edge.id} crosses ${label.id}`);
      }
    }
    assert.ok(checked>0, `${name}: checked real labels against part edges`);
  }
});
// Opt in while tuning the world; ordinary tests need no browser or image artifacts.
test("blueprint's own preview scene, right after its description, builds cleanly in blueprint: a title, an assembly and a dimension", async () => {
  const file = styleFile("blueprint") as { preview?: unknown };
  assert.deepEqual(Object.keys(file).slice(0, 5), ["name", "label", "offered", "description", "preview"]);
  const preview = file.preview;
  assert.equal(typeof preview, "string");
  assert.match(preview as string, /^@0\ntext t "A sample" role=title\n/);
  assert.match(preview as string, /^iso m /m);
  assert.match(preview as string, /^do dimension m\.body /m);
  const folder = mkdtempSync(join(tmpdir(), "blueprint-preview-"));
  try {
    const c: SceneContext = { title: "Sample", idea: "", brief: "", style: "blueprint", frame: { width: 1080, height: 1920 }, scene: { id: "s1", narration: NARRATION, onScreenText: [], visual: "A sample", cites: [] }, timing: estimate(NARRATION) };
    const built = await buildScene(c, preview as string, folder);
    assert.ok(built.scene, built.problems.join("; "));
    assert.deepEqual(built.problems, []);
    assert.deepEqual(built.serious, []);
    assert.deepEqual(built.warnings, []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("drafting scenes render inspection stills", { skip: !process.env.OPENSOURCEBOOK_WORLD_STILLS }, async () => {
  const { renderStill, selectComposition } = await import("@remotion/renderer");
  const { bundled, releaseBundles } = await import("../engine/render/bundle.ts");
  const dir = resolve(process.env.OPENSOURCEBOOK_WORLD_STILLS!);
  mkdirSync(dir, { recursive: true });
  try {
    const serveUrl = await bundled("engine/render/preview.tsx");
    for (const [name, doc, frame] of [["turned", assembly(), 40], ["exploded", assembly(), 140], ["pullout", detail(), 70], ["overview", overview(), 299]] as const) {
      if (process.env.OPENSOURCEBOOK_WORLD_STILL && process.env.OPENSOURCEBOOK_WORLD_STILL !== name) continue;
      const inputProps = { scene: compile(doc, ctx), theme };
      const browserExecutable = process.env.OPENSOURCEBOOK_CHROME;
      const composition = await selectComposition({ serveUrl, id: "Scene", inputProps, browserExecutable });
      const output = resolve(dir, `${name}.png`);
      await renderStill({ serveUrl, composition, inputProps, frame, imageFormat: "png", output, browserExecutable });
      assert.ok(statSync(output).size > 1000);
    }
  } finally { await releaseBundles(); }
});
