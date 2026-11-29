import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { rebuildData,rebuildImage,simplifyPolyline } from '../src/toolkit/rebuild.ts';
import { validateFigure,figureKit,FIGURE_LIMITS,type FigureSpec } from '../engine/kits/figure.ts';
import { LIMITS } from '../engine/language/sandbox.ts';
import { toolkit } from '../src/toolkit/cli.ts';
import { build } from '../engine/language/build.ts';
const numeric = {width:600,height:400,bars:[{id:'a',value:-2},{id:'b',value:5,label:'Five'}],lines:[{id:'trend',points:[[0,1],[1,3],[2,2]] as [number,number][]}],axes:{x:'Time',y:'Amount'}};
test('numeric charts retain values, axes and stable editable part IDs',async()=> {
  const d=rebuildData(numeric,{});
  assert.equal(validateFigure(d),d); assert.ok(d.paths.some(p=>p.id==='trend'));
  assert.ok(d.labels.some(l=>l.text==='Five')); assert.ok(d.labels.some(l=>l.text==='Amount'));
  assert.ok(d.labels.some(l=>l.text==='-2')); assert.ok(d.labels.some(l=>l.text==='5'));
  const axis=d.paths.find(p=>p.id==='axis-x')!;
  const negative=d.paths.find(p=>p.id==='a')!;
  assert.equal(negative.points[1],axis.points[1]);
  const result=await build(`@0\nfigure f spec=${JSON.stringify(d)}\n`,{ctx:{fps:30,width:800,height:600,frames:90,words:[{start:0}],theme:{colors:{ink:'#111111',paper:'#ffffff'},fonts:{title:'sans-serif',body:'sans-serif'},moveFrames:10,ease:'linear'},kits:[figureKit],features:{rebuiltFigures:true}},words:['Sample']});
  assert.deepEqual(result.problems,[]); assert.ok(result.scene?.nodes.some(n=>n.id==='f.path.trend'));
});
test('structured diagrams retain labeled nodes and directed flows',()=> {
  const d=rebuildData({width:400,height:200,nodes:[{id:'start',x:50,y:80,width:60,height:40,label:'Start'},{id:'end',x:300,y:80,width:60,height:40,label:'End'}],flows:[{id:'transfer',from:'start',to:'end'}]},{});
  assert.deepEqual(d.paths[0].points.slice(0,4),[80,80,270,80]);
  assert.equal(d.labels.length,2); assert.equal(d.paths.length,3);
  assert.throws(()=>rebuildData({width:100,height:100,flows:[{id:'x',from:'a',to:'b'}]},{}),/endpoints/);
  assert.throws(()=>rebuildData({...numeric,bars:[{id:'bad',value:Infinity}]},{}),/finite/);
});
test('bitmap contours rebuild through CLI, stay lightweight and preserve holes',async()=> {
  const dir=await mkdtemp(join(tmpdir(),'osb-rebuild-'));
  try {
    const image=join(dir,'diagram.png'), out=join(dir,'figure.json');
    await sharp(Buffer.from('<svg width="200" height="140"><rect width="200" height="140" fill="white"/><path d="M20 20H100V110H20Z M40 40V90H80V40Z" fill="black" fill-rule="evenodd"/><path d="M120 30L180 100" stroke="black" stroke-width="5"/></svg>')).png().toFile(image);
    const bytes=await readFile(image);
    const d=await rebuildImage(bytes,{},{});
    assert.equal(validateFigure(d),d); assert.equal(d.width,200);
    assert.ok(d.paths.length>=3); assert.ok(d.paths.some(p=>p.hole));
    assert.ok(d.paths.every(p=>p.points.length<=FIGURE_LIMITS.points*2));
    assert.ok(d.paths.length<LIMITS.nodes/4);
    const cli=await toolkit(['img','rebuild',image,'--crop','10,10,180,120','--out',out],{}) as FigureSpec;
    assert.equal(cli.width,180); assert.deepEqual(JSON.parse(await readFile(out,'utf8')),cli);
    const spec=join(dir,'numbers.json'); await writeFile(spec,JSON.stringify(numeric));
    const fromData=await toolkit(['chart','rebuild',spec,'--out',out],{});
    assert.deepEqual(fromData,rebuildData(numeric,{}));
    assert.deepEqual(await toolkit(['img','rebuild','--data',JSON.stringify(numeric)],{}),fromData);
    await assert.rejects(rebuildImage(bytes,{colors:'100'},{}),/colors/);
  } finally {await rm(dir,{recursive:true,force:true});}
});
test('simplification drops redundant points while retaining corners',()=> {
  const points=[0,0,1,0,2,0,3,0,3,1,3,2,3,3];
  assert.deepEqual(simplifyPolyline(points,0.01),[0,0,3,0,3,3]);
});
test('environment and CLI feature switches refuse rebuilding cleanly',async()=> {
  const env={SCENES_DISABLE:'rebuiltFigures'};
  assert.throws(()=>rebuildData(numeric,env),/rebuiltFigures feature is disabled/);
  await assert.rejects(rebuildImage(Buffer.alloc(0),{},env),/rebuiltFigures feature is disabled/);
  await assert.rejects(toolkit(['img','rebuild','missing.png'],env),/rebuiltFigures feature is disabled/);
  await assert.rejects(toolkit(['img','rebuild','missing.png'],{SCENES_DISABLE:'toolkit'}),/toolkit is disabled/);
  const was=process.env.SCENES_DISABLE;
  try {process.env.SCENES_DISABLE='rebuiltFigures'; assert.throws(()=>rebuildData(numeric),/rebuiltFigures feature is disabled/);}
  finally {if(was===undefined) delete process.env.SCENES_DISABLE; else process.env.SCENES_DISABLE=was;}
});
