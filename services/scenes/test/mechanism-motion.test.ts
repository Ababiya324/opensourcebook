import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { compile } from "../engine/core/compile.ts";
import { evaluate } from "../engine/core/evaluate.ts";
import type { Resolved, Scene } from "../engine/core/types.ts";
import { build } from "../engine/language/build.ts";
import { handoff } from "../engine/language/continuity.ts";
import { runProgram } from "../engine/language/sandbox.ts";
import { checkOutput } from "../engine/language/program.ts";
import { themeFrom } from "../engine/render/theme.ts";
import { useChrome } from "../src/chrome.ts";
useChrome();
const theme = themeFrom("flat");
const ctx = { fps: 30, width: 1080, height: 1920, frames: 180, theme, features: { autoCamera: false, styleWorlds: false }, words: Array.from({length: 12}, (_, i) => ({ start: i / 2 })) };
function props(scene: Scene, id: string, frame: number) {
  const find = (ns: Resolved[]): Resolved | undefined => { for (const n of ns) { if (n.id === id) return n; const child = find(n.children); if (child) return child; } };
  return find(evaluate(scene, frame))!.props;
}
const close = (a: unknown, b: number) => assert.ok(Math.abs(Number(a) - b) < 0.02, `${a} != ${b}`);

test("relative set, settle and anticipate compose in local coordinates and repeat", () => {
  const scene = compile({ steps: [
    { at: 0, enter: "none", add: [{ id:"parent",kind:"group",props:{x:400,y:500,rotate:30,scaleX:2,scaleY:2} },{id:"p",kind:"path",parent:"parent",props:{x:10,y:60,points:[0,0,20,0]}}] },
    { at: 10, move:{frames:10}, set:{ p:{dx:20,dy:-40,dr:10,dscale:0.2} } },
    { at: 30, move:{frames:10}, set:{ p:{dx:20} } },
    { at: 50, play:[{behavior:"settle",target:"p",args:{dy:-10,dr:20,frames:10}}] },
    { at: 70, play:[{behavior:"anticipate",target:"p",args:{dx:-10,dscale:0.3,frames:10}}] },
  ] },ctx);
  close(props(scene,"p",20).y,20); close(props(scene,"p",40).x,50);
  close(props(scene,"p",80).x,40); close(props(scene,"p",80).y,10); close(props(scene,"p",80).rotate,30); close(props(scene,"p",80).scaleX,1.5);
  assert.throws(() => compile({ steps:[{at:0,enter:"none",add:[{id:"p",kind:"group"}],set:{p:{dx:2,x:3}}}]},ctx), /either/);
});

const program = `program lock doc="A cut-away cylinder with moving key and pins."
  state({turned:0});
  group("core", {x:W/2,y:H*0.45});
  path("cylinder", {parent:"core",points:rect(-240,-130,480,260),fill:"soft",stroke:"ink",strokeWidth:5});
  path("key", {parent:"core",x:-130,points:[-220,50,160,50,160,20,110,20,90,-20,70,20,30,20,10,-20,-10,20,-50,20,-70,-20,-90,20,-220,20,-220,50],fill:"accent",stroke:"ink",strokeWidth:4});
  for(let i=0;i<3;i++) {
    path("pin"+i,{parent:"core",x:-70+i*80,y:20,points:rect(-12,-100,24,100),fill:"highlight",stroke:"ink",strokeWidth:3});
    path("driver"+i,{x:W/2-70+i*80,y:H*0.45-140,points:rect(-12,0,24,60),fill:"slate",stroke:"ink",strokeWidth:3});
    path("spring"+i,{x:W/2-70+i*80,y:H*0.45-220,points:[0,0,-10,20,10,40,-10,60,0,80],stroke:"ink",strokeWidth:3});
  }
  path("shear",{points:[W/2-260,H*0.45-120,W/2+260,H*0.45-120],stroke:"accent",strokeWidth:3});
  action("turn",[{target:"core",behavior:"settle",args:{dr:20,frames:20}}],{turned:1});
  const points=[W*0.15,H*0.78,W*0.25,H*0.74,W*0.55,H*0.76,W*0.85,H*0.62];
  path("line",{points,stroke:"ink",strokeWidth:5,drawn:0});
  path("dot",{points:circle(0,0,10),fill:"accent"});
  key("line","drawn",0,0); key("line","drawn",80,1,"smooth");
end
`;
const sceneText = `${program}
@0
run lock lk w=800 h=1200
@1 keep move=20
set lk.key dx=130
@2 keep
 do settle lk.pin0 dy=-40 frames=20
 do settle lk.pin1 dy=-40 frames=20
 do settle lk.pin2 dy=-40 frames=20
 do settle lk.driver0 dy=-40 frames=20
 do settle lk.driver1 dy=-40 frames=20
 do settle lk.driver2 dy=-40 frames=20
 do settle lk.spring0 scaleY=0.5 frames=20
 do settle lk.spring1 scaleY=0.5 frames=20
 do settle lk.spring2 scaleY=0.5 frames=20
@4 keep
 do act lk verb=turn
@6 keep
 do act lk verb=turn
`;
// Following runs from the start while its path draws, independently of the mechanism's later actions.
const withFollow = sceneText.replace('@1 keep move=20','do follow lk.dot path=lk.line drawn=yes frames=80\n@1 keep move=20');

test("named mechanism actions repeat and continuity retains poses and declared state", async () => {
  const first = await build(withFollow, {ctx});
  assert.deepEqual(first.problems, []); assert.ok(first.scene);
  close(props(first.scene,"lk.key",55).x,0); close(props(first.scene,"lk.pin0",55).y,-20);
  close(props(first.scene,"lk.core",115).rotate,40);
  close(props(first.scene,"lk",55).stateturned,0);
  close(props(first.scene,"lk",115).stateturned,1);
  const second = await build(`${program}\n@0 carry\nrun lock lk w=800 h=1200\n@2 keep\ndo act lk verb=turn`, {ctx, previous:handoff(first.scene)});
  assert.deepEqual(second.problems, []); assert.ok(second.scene);
  for(const f of [0,5,20]) { close(props(second.scene,"lk.core",f).rotate,40); close(props(second.scene,"lk.key",f).x,0); close(props(second.scene,"lk",f).stateturned,1); }
  close(props(second.scene,"lk.core",60).rotate,60);
  const cut = await build(`${program}\n@0 cut\nrun lock lk w=800 h=1200`,{ctx,previous:handoff(first.scene)});
  assert.deepEqual(cut.problems,[]); close(props(cut.scene!,"lk.core",20).rotate,0);
  if (process.env.OPENSOURCEBOOK_MECHANISM_STILLS) {
    const { bundled, releaseBundles } = await import("../engine/render/bundle.ts");
    const { renderStill, selectComposition } = await import("@remotion/renderer");
    const dir = process.env.OPENSOURCEBOOK_MECHANISM_STILLS; mkdirSync(dir,{recursive:true});
    try {
      const serveUrl = await bundled("engine/render/preview.tsx");
      for (const [name,scene,frame] of [["inserting",first.scene,25],["pins-lifted",first.scene,55],["turned",first.scene,115],["carried",second.scene,0]] as const) {
        const inputProps={scene,theme}; const browserExecutable=process.env.OPENSOURCEBOOK_CHROME;
        const composition=await selectComposition({serveUrl,id:"Scene",inputProps,browserExecutable});
        await renderStill({serveUrl,composition,inputProps,frame,imageFormat:"png",output:resolve(dir,`${name}.png`),browserExecutable});
      }
    } finally { await releaseBundles(); }
  }
});

test("draw follower matches arc length every frame with unequal segments, camera and parent transforms", () => {
  const scene=compile({steps:[{at:0,enter:"none",add:[{id:"g",kind:"group",props:{x:100,y:200,rotate:15,scaleX:2,scaleY:2}},{id:"line",kind:"path",parent:"g",props:{points:[0,0,10,0,10,90],drawn:0}},{id:"dot",kind:"group",parent:"g"}],set:{camera:{zoom:1.2}},play:[{target:"dot",behavior:"follow",args:{path:"line",drawn:1,frames:60}}]},{at:0,move:{frames:60,ease:"smooth"},set:{line:{drawn:1}}}]},ctx);
  for(let f=0;f<=60;f++) { const d=Number(props(scene,"line",f).drawn)*100; const p=props(scene,"dot",f); close(p.x,Math.min(10,d));close(p.y,Math.max(0,d-10)); }
});

test("program arc-length helpers and action validation", async () => {
  const r=await runProgram('const p=[0,0,10,0,10,90]; path("p",{points:p}); measure("fraction",0,pathFraction(p,1)); const q=pathAt(p,0.5); measure("x",0,q[0]); measure("y",0,q[1]); action("bad",[{target:"missing",behavior:"settle",args:{dx:1}}]);',{W:800,H:600,T0:0,T1:100,frames:180,fps:30,seed:1,args:{},on:{},words:[],colors:["ink"]});
  assert.ok(r.ok); assert.deepEqual(r.output.measures?.map(m=>m.value),[0.1,10,40]);
  assert.match(checkOutput(r.output,{mount:"p",on:[],offset:{x:0,y:0},frames:180,colors:new Set(["ink"])}).errors.join(" "),/unknown part/);
});
