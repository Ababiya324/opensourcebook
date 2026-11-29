import assert from 'node:assert/strict';
import { test } from 'node:test';
import { figureKit, figureKitWithAssets, validateFigure, FIGURE_LIMITS, type FigureSpec } from './figure.ts';
import { compile } from '../core/compile.ts';
import { evaluate } from '../core/evaluate.ts';
import type { CompileContext, Resolved } from '../core/types.ts';
import { readability } from '../core/roles.ts';
const spec: FigureSpec = {width:400,height:300,paths:[{id:'curve',group:'plot',role:'key',points:[0,50,100,0,200,80]},{id:'bar',closed:true,fill:true,points:[0,0,10,0,10,10,0,10]}],labels:[{id:'value',text:'Result',x:100,y:120}]};
const context = (dark = false): CompileContext => ({fps:30,width:800,height:600,frames:180,features:{rebuiltFigures:true,transforms:true,pointing:true},theme:{colors:{ink:dark?'#eeeeee':'#111111',paper:dark?'#111111':'#eeeeee',accent:dark?'#111111':'#eeeeee'},roles:{key:{color:'accent'},label:{font:'title',weight:600}},fonts:{title:'Test Title',body:'Test Body'},moveFrames:10,ease:'linear'},kits:[figureKit]});
const flat = (ns: Resolved[]): Resolved[] => ns.flatMap(n=>[n,...flat(n.children)]);
for (const dark of [false,true]) test(`figure uses readable theme inks and fonts on ${dark?'dark':'light'} surfaces`,()=> {
  const ctx=context(dark), ns=figureKit.kinds!.figure({id:'f',kind:'figure',parent:'outer',props:{x:30},data:{spec}},ctx);
  assert.equal(ns[0].parent,'outer'); assert.equal(ns[0].props?.x,30);
  assert.ok(ns.every(n=>['group','path','text'].includes(n.kind)));
  assert.equal(new Set(ns.map(n=>n.id)).size,ns.length);
  assert.equal(ns.find(n=>n.id==='f.path.curve')?.parent,'f.group.plot');
  for (const n of ns.filter(n=>n.kind!=='group')) {
    const color=String(n.props?.[n.kind==='text'?'color':'stroke']);
    assert.ok(readability(ctx.theme,color,'paper')>=3);
  }
  assert.equal(ns.find(n=>n.kind==='text')?.props?.font,'Test Title');
  assert.equal(ns.find(n=>n.id==='f.path.bar')?.props?.fill,ctx.theme.colors.ink);
});
test('inline attributes, string JSON and preloaded assets share the same expansion',()=> {
  const ctx=context(), make=(data:Record<string,unknown>)=>figureKit.kinds!.figure({id:'f',kind:'figure',data},ctx);
  const expected=make({spec});
  assert.deepEqual(make({...spec}),expected);
  assert.deepEqual(make({spec:JSON.stringify(spec)}),expected);
  assert.deepEqual(figureKitWithAssets({chart:spec}).kinds!.figure({id:'f',kind:'figure',data:{asset:'chart'}},ctx),expected);
  assert.throws(()=>make({asset:'absent'}),/figure needs/);
});
test('expanded parts support build-up, lift-out and drawn tracks',()=> {
  const scene=compile({steps:[{at:0,enter:'none',add:[{id:'f',kind:'figure',data:{spec}}]},{at:10,play:[{target:'f.group.plot',behavior:'build-up',args:{frames:20}}]},{at:45,play:[{target:'f.path.curve',behavior:'lift-out',args:{frames:20,rise:50}}]},{at:80,set:{'f.path.curve':{drawn:0}},move:{frames:0}},{at:100,set:{'f.path.curve':{drawn:1}},move:{frames:20}}]},context());
  const get=(frame:number)=>flat(evaluate(scene,frame)).find(n=>n.id==='f.path.curve')!.props;
  assert.equal(get(0).opacity,0); assert.equal(get(30).opacity,1);
  assert.equal(get(65).y,-50); assert.equal(get(81).drawn,0); assert.equal(get(120).drawn,1);
});
test('disabled feature refuses expansion before parsing input',()=> {
  assert.throws(()=>figureKit.kinds!.figure({id:'f',kind:'figure'}, {...context(),features:{rebuiltFigures:false}}),/rebuiltFigures feature is disabled/);
});
test('validation rejects malformed, excessive and ambiguous figure parts',()=> {
  for (const raw of [null,{}, {...spec,width:0},{...spec,paths:[{id:'x',points:[0,NaN,2,3]}]},{...spec,paths:[{id:'x',points:[0,0,2]}]},{...spec,paths:[spec.paths[0],spec.paths[0]]},{...spec,paths:[{...spec.paths[0],role:'unknown'}]},{...spec,labels:[{id:'bad.name',x:0,y:0,text:'x'}]}, {...spec,paths:Array.from({length:FIGURE_LIMITS.nodes},(_,i)=>({id:`p${i}`,points:[0,0,1,1]}))}]) assert.throws(()=>validateFigure(raw));
});
