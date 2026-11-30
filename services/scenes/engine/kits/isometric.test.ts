import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../core/compile.ts";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, NodeSpec, Resolved, Scene, Step } from "../core/types.ts";
import { build } from "../language/build.ts";
import { isoStack } from "../motion/drafting.ts";
import { isoProject } from "../motion/geometry.ts";
import { crossHatchPath, isometricKit, isoShadowProps } from "./isometric.ts";

const ctx: CompileContext = { fps: 30, width: 1000, height: 1000, frames: 160, kits: [isometricKit], features: { transforms: true, autoCamera: false }, theme: { colors: { ink: "#19364a", paper: "#f1f6fa", accent: "#498eb4", highlight: "#d9a950" }, fonts: { title: "Arial", body: "Arial" }, moveFrames: 10, ease: "linear" } };
const flat = (ns: Resolved[]): Resolved[] => ns.flatMap(n => [n, ...flat(n.children)]);
const at = (s: Scene, id: string, f = 0) => { const n = flat(evaluate(s, f)).find(n => n.id === id); assert.ok(n, id); return n.props; };
const run = (add: NodeSpec[], steps: Step[] = []) => compile({ steps: [{ at: 0, enter: "none", add }, ...steps] }, ctx);
const play = (at: number, behavior: string, target: string, args = {}): Step => ({ at, play: [{ behavior, target, args }] });

test("solid compiles to independently addressable lit faces, creases and dashed hidden edges", () => {
  const s = run([{ id: "a", kind: "iso", props: { x: 500, y: 500 }, data: { hidden: 1, elevation: 50, label: "Housing" } }]);
  const faces = s.nodes.filter(n => n.id.startsWith("a.face."));
  assert.equal(faces.length, 3);
  assert.equal(new Set(faces.map(n => n.props.fill)).size, 3);
  assert.ok(s.nodes.some(n => n.id.startsWith("a.hidden.") && Array.isArray(n.props.dash)));
  assert.ok(s.nodes.some(n => n.id.startsWith("a.silhouette.")));
  assert.ok(Number(at(s, "a.shadow").opacity) > 0);
  assert.ok(Number(at(s, "a.body").y) < 0);
  assert.equal(at(s, "a").x, 500);
  assert.equal(at(s, "a.label").text, "Housing");
});

test("extruded profiles use real geometry and duplicate stack names are refused", () => {
  const s = run([{ id: "p", kind: "iso", data: { profile: [0,0,80,0,80,60,40,90,0,60], depth: 70 } }]);
  assert.ok(s.nodes.filter(n => n.id.startsWith("p.face.")).length >= 2);
  assert.throws(() => run([{ id: "s", kind: "iso", data: { layers: [{ name: "same" }, { name: "same" }] } }]), /duplicate/);
});

test("lift changes geometry altitude and shadow softness then seats exactly", () => {
  const s = run([{ id: "a", kind: "iso" }], [play(10,"isoLift","a",{to:100,frames:20}), play(50,"isoLift","a",{to:0,frames:20})]);
  assert.equal(at(s,"a.shadow",0).opacity,0);
  assert.ok(Number(at(s,"a.body",20).y) < 0);
  assert.ok(Number(at(s,"a.shadow",30).blur) > Number(at(s,"a.shadow",12).blur));
  assert.ok(Math.abs(Number(at(s,"a.body",70).y)) < 1e-9);
  assert.equal(at(s,"a.shadow",70).opacity,0);
  assert.ok(isoShadowProps(100).scale > isoShadowProps(10).scale);
});

for (const native of [true,false]) test(`explode and reassemble retain layer order and moving shadows (${native ? "kit" : "drafting"})`, () => {
  const add: NodeSpec[] = native ? [{ id:"s",kind:"iso",data:{w:180,d:140,h:25,layers:[{name:"a"},{name:"b"},{name:"c"}]}}] : isoStack("s",[{name:"a",h:25},{name:"b",h:25},{name:"c",h:25}],{w:180,d:140});
  const s = run(add,[play(10,"explode","s",{axis:"z",spread:70,frames:20,stagger:0}),play(60,"reassemble","s",{frames:20,stagger:0})]);
  assert.notEqual(at(s,"s.b",30).y,at(s,"s.b",0).y);
  assert.ok(Number(at(s,"s.b.shadow",30).opacity)>0);
  for(const id of ["s.a","s.b","s.c"]) assert.equal(at(s,id,80).y,at(s,id,0).y);
  assert.equal(at(s,"s.b.shadow",80).opacity,0);
});

for (const axis of ["x","y","z"]) test(`cutaway ${axis} sweep updates section, shell, core and end-wall hatch`, () => {
  const s = run([{id:"c",kind:"cutaway",data:{axis,p:0}}],[play(10,"sweep","c",{to:1,frames:60})]);
  assert.equal(at(s,"c.section",0).opacity,0);
  assert.equal(at(s,"c.shell.uncut",0).opacity,1);
  assert.equal(at(s,"c.section",40).opacity,1);
  assert.equal(at(s,"c.coreSection",40).opacity,1);
  assert.equal(at(s,"c.coreSection",70).opacity,0);
  assert.notDeepEqual(at(s,"c.section",20),at(s,"c.section",50));
  assert.notDeepEqual(at(s,"c.shell.face."+(axis==="z"?"right":"top"),20).points,at(s,"c.shell.face."+(axis==="z"?"right":"top"),50).points);
  assert.notEqual(at(s,"c.section.hatch",40).d,at(s,"c.section.hatch",70).d);
});

test("crosshatch is clipped to outer ring and excludes the interior hole", () => {
  const d = crossHatchPath([[0,0],[100,0],[100,100],[0,100]],[[20,20],[80,20],[80,80],[20,80]],10,0);
  const segments = [...d.matchAll(/M([\d.-]+) ([\d.-]+) L([\d.-]+) ([\d.-]+)/g)];
  assert.ok(segments.length>8);
  for (const m of segments) { const [x,y,u,v]=m.slice(1).map(Number); assert.ok(x>=0&&u<=100&&y>=0&&v<=100); if(y>20&&y<80) assert.ok(u<=20||x>=80); }
});

test("leader keeps exact diagonal and a readable shelf at viewport corners", () => {
  for(const [x,y] of [[80,80],[920,80],[80,920],[920,920]]) {
    const s=run([{id:"l",kind:"leader",props:{x,y},data:{text:"Housing",sub:"Section A",rise:70,size:24}}]);
    const p=at(s,"l.line").points as number[];
    assert.equal(Math.abs(p[2]-p[0]),Math.abs(p[3]-p[1]));
    assert.equal(p[3],p[5]);
    const label=at(s,"l.label");
    assert.equal(label.text,"Housing");
    assert.ok(Number(label.y)+y>20&&Number(label.y)+y<980);
    assert.ok(p[4]+x>=24&&p[4]+x<=976);
  }
});

test("signal moves by projected distance with a fading tail and repeatable evaluation", () => {
  const s=run([{id:"c",kind:"conduit",data:{points:[[0,0,0],[120,0,0],[120,0,100]],p:0}}],[play(10,"signal","c",{to:1,frames:60})]);
  const start=isoProject(0,0,0), end=isoProject(120,0,100);
  assert.equal(at(s,"c.head",10).x,start[0]);
  assert.equal(at(s,"c.head",70).x,Math.round(end[0]*100)/100);
  assert.notDeepEqual(at(s,"c.head",30),at(s,"c.head",50));
  assert.ok(Number(at(s,"c.tail.5",40).opacity)>Number(at(s,"c.tail.0",40).opacity));
  assert.ok(Number(at(s,"c.tail.5",40).trimEnd)>Number(at(s,"c.tail.5",40).trimStart));
  assert.deepEqual(at(s,"c.head",30),at(s,"c.head",30));
});

test("scene language parses JSON parameters, quoted leaders, layout and live behaviors", async () => {
  const r=await build('@0 cut\niso stack layers=[{"name":"base"},{"name":"lid"}] w=240 h=100\nleader note "Housing" w=260 h=100\ncutaway section p=0 axis=y w=240 h=180\nconduit wire points=[[0,0,0],[120,0,0],[120,0,80]] w=240 h=100\n@1 keep\ndo sweep section to=0.6 frames=30\ndo signal wire frames=30', {ctx: {...ctx, words: [{start:0},{start:1}]}});
  assert.deepEqual(r.problems,[]);
  assert.ok(r.scene);
  assert.equal(at(r.scene,"note.label").text,"Housing");
  assert.notDeepEqual(at(r.scene,"section.section",30),at(r.scene,"section.section",60));
});

// Opt in to real Chrome renders, retaining evidence outside the checkout for visual inspection.
test("real stills show intermediate lift, sweep and signal states", { skip: !process.env.OPENSOURCEBOOK_ISO_EVIDENCE }, async () => {
  const { mkdirSync, writeFileSync, statSync } = await import("node:fs");
  const { join, resolve } = await import("node:path");
  const { bundled } = await import("../render/bundle.ts");
  const { renderStill, selectComposition } = await import("@remotion/renderer");
  const sharp = (await import("sharp")).default;
  const folder = resolve(process.env.OPENSOURCEBOOK_ISO_EVIDENCE!);
  mkdirSync(folder, { recursive: true });
  const text = (id: string, value: string, x: number, y: number, size = 22): NodeSpec => ({ id, kind: "text", props: { text: value, x, y, size, anchor: "start", color: "ink", weight: 600 } });
  const scene = run([
    text("title", "ASSEMBLY / SECTION / SIGNAL", 64, 66, 32),
    text("meta", "ISOMETRIC STUDY     •     dimensions in scene units", 64, 108, 18),
    text("aTitle", "01   LAYER SEPARATION", 64, 175),
    { id: "assembly", kind: "iso", props: { x: 260, y: 480 }, data: { w: 220, d: 180, h: 24, hidden: 1, layers: [{name:"base",fill:"#6a9fbc"},{name:"core",fill:"#d8ad61"},{name:"lid",fill:"#98becf"}] } },
    { id: "callout", kind: "leader", props: { x: 415, y: 319 }, data: { text: "Cover plate", sub: "Lift / seat", size: 22, rise: 38, shelf: 140, end: "dot" } },
    text("cTitle", "02   LIVE CROSS-SECTION", 570, 175),
    { id: "housing", kind: "cutaway", props: { x: 755, y: 410 }, data: { w: 220, h: 160, d: 180, p: 0, fill: "#75a3bc", coreFill: "#d9ac52", hatchSpacing: 8, shadow: 1 } },
    text("sTitle", "03   ROUTED SIGNAL", 64, 600),
    { id: "wire", kind: "conduit", props: { x: 400, y: 785 }, data: { points: [[-300,0,0],[-100,0,0],[-100,-150,0],[100,-150,0],[100,-150,120],[300,-150,120]], stroke:"#40627b", pulseColor:"#db8c22", strokeWidth: 4, pulseWidth: 7, p: 0 } },
    { id: "riser", kind: "leader", props: { x: 577, y: 667 }, data: { text: "Vertical riser", sub: "3D route / projected", rise: 44, side:"tr", end:"tick", size:22 } },
    text("footer", "Explode → inspect → reassemble     /     Swept housing with clipped material hatch",64,925,19),
  ], [play(5,"explode","assembly",{axis:"z",spread:65,frames:30,stagger:0}),play(75,"reassemble","assembly",{frames:25,stagger:0}),play(5,"sweep","housing",{to:0.85,frames:90}),play(5,"signal","wire",{frames:90,to:1})]);
  const inputProps = { scene, theme: ctx.theme };
  const serveUrl = await bundled(resolve("engine/render/preview.tsx"));
  const browserExecutable = process.env.OPENSOURCEBOOK_CHROME;
  const composition = await selectComposition({ serveUrl, id:"Scene", inputProps, browserExecutable });
  const images: Buffer[] = [];
  for (const frame of [0,25,50,100]) {
    const output = join(folder, `isometric-${frame}.png`);
    await renderStill({ serveUrl, composition, inputProps, frame, output, browserExecutable, logLevel:"error" });
    assert.ok(statSync(output).size>10000);
    const pixels = await sharp(output).removeAlpha().raw().toBuffer();
    const ink = pixels.filter((v,i)=>Math.abs(v-[241,246,250][i%3])>20).length;
    assert.ok(ink > 10000,"visible drawing occupies the frame");
    images.push(pixels);
  }
  for(let i=1;i<images.length;i++) assert.notDeepEqual(images[i],images[i-1],"motion changes rendered pixels");
  writeFileSync(join(folder,"scene.json"),JSON.stringify(inputProps));
});

test("narrow leader shelves wrap annotations without shrinking readable text", () => {
  const s=run([{id:"l",kind:"leader",props:{x:500,y:500},data:{text:"Inspection access panel",shelf:100,size:24}}]);
  const lines=s.nodes.filter(n=>n.id==="l.label"||n.id.startsWith("l.label."));
  assert.ok(lines.length>1);
  assert.equal(lines.map(n=>String(n.props.text)).join("").replace(/ /g, ""),"Inspection access panel".replace(/ /g, ""));
  assert.ok(lines.every(n=>n.props.size===24));
});

test("dimensions measure the expanded solid and retain its containing group", () => {
  const s=run([{id:"outer",kind:"group",props:{x:150,y:250}},{id:"block",kind:"iso",parent:"outer",data:{w:200,h:100,d:160}}],[play(10,"dimension","block",{frames:20,label:"Width",side:"bottom"})]);
  const label=s.nodes.find(n=>n.id.startsWith("block.dimension")&&n.kind==="text");
  assert.ok(label);
  assert.equal(at(s,label.id,30).text,"Width");
  const dimension=s.nodes.find(n=>n.id===label.parent);
  assert.equal(dimension?.parent,"outer");
});

test("leaders use the compile context's font measurement for shelf width and wrapping", () => {
  const requests: string[]=[];
  const wide: CompileContext={...ctx,measure:r=>{requests.push(r.font);return {edges:[r.clusters.join("").length*1.4],ascent:0.8,descent:0.2};}};
  const specs=isometricKit.kinds!.leader({id:"l",kind:"leader",props:{x:500,y:500},data:{text:"Wide font",size:24}},wide);
  const points=specs.find(n=>n.id==="l.line")!.props!.points as number[];
  assert.ok(Math.abs(points[4]-points[2])>300);
  assert.ok(requests.length>0&&requests.every(font=>font===ctx.theme.fonts.body));
});

test("mounting details project four slotted fasteners onto each rectangular layer and remain opt-in", () => {
  const plain = run([{ id: "plain", kind: "iso" }]);
  assert.ok(!plain.nodes.some(n => n.id.includes("fastener")));
  const scene = run([{ id: "assembly", kind: "iso", data: { fasteners: 1, layers: [{ name: "base" }, { name: "cover", fasteners: 0 }] } }]);
  assert.equal(scene.nodes.filter(n => n.id.includes("fastener")).length, 8);
  assert.ok(scene.nodes.some(n => n.id === "assembly.base.recess"));
  assert.ok(!scene.nodes.some(n => n.id.startsWith("assembly.cover.fastener")));
  const profile = run([{ id: "profile", kind: "iso", data: { fasteners: 1, profile: [0,0,80,0,80,60,0,60] } }]);
  assert.ok(!profile.nodes.some(n => n.id.includes("fastener")));
});

test("technical callouts measure and render their chosen font", () => {
  const fonts: string[] = [];
  const scene = compile({steps:[{at:0,add:[{id:"note",kind:"leader",data:{text:"Housing",font:"mono"}}]}]}, {
    ...ctx, theme:{...ctx.theme,fonts:{...ctx.theme.fonts,mono:"PT Mono"}},
    measure: ({font,clusters}) => { fonts.push(font!); return {edges:[0,clusters.join("").length * 0.6],ascent:0.8,descent:0.2}; },
  });
  assert.equal(scene.nodes.find(n => n.id === "note.label")!.props.font,"PT Mono");
  assert.ok(fonts.length > 0 && fonts.every(font => font === "PT Mono"));
});
