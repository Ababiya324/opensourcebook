import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { toolkit } from '../src/toolkit/cli.ts';
import { featureEnabled } from '../src/features.ts';
const exec = promisify(execFile);
// A complete tiny PDF, built here so fixtures contain no outside material.
function document(): Buffer {
  const stream = 'BT /F1 20 Tf 20 60 Td (Inspection sample) Tj ET\nq 20 0 0 20 20 10 cm /Im1 Do Q';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 100] /Resources << /Font << /F1 4 0 R >> /XObject << /Im1 6 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,'<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 7 >>\nstream\nff0000>\nendstream'];
  let text = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((o,i)=> { offsets.push(Buffer.byteLength(text)); text += `${i+1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(text);
  text += `xref\n0 7\n0000000000 65535 f \n${offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(text);
}
test('feature switch and CLI errors are clean and script friendly', async () => {
  for (const disabled of ['toolkit','all']) {
    assert.equal(featureEnabled('toolkit',undefined,{SCENES_DISABLE:disabled}),false);
    await assert.rejects(toolkit(['img','info','absent'],{SCENES_DISABLE:disabled}),/disabled/);
  }
  await assert.rejects(exec(process.execPath,['--experimental-strip-types','--no-warnings',resolve('src/toolkit/cli.ts'),'img','info','absent'],{env:{...process.env,SCENES_DISABLE:'toolkit'}}), e => {
    assert.match(JSON.parse((e as {stderr:string}).stderr).error,/disabled/); return true;
  });
  await assert.rejects(toolkit(['img','info','x','--unknown']),/Unknown option/);
});
test('images prepare, describe, trace and report dominant colors', async () => {
  const dir = await mkdtemp(join(tmpdir(),'osb-img-'));
  try {
    const file = join(dir,'input.png'), out = join(dir,'out.png');
    await sharp({create:{width:80,height:60,channels:4,background:'#ff0000'}}).png().toFile(file);
    assert.deepEqual(await toolkit(['img','info',file]),{width:80,height:60,format:'png',channels:4,alpha:true});
    const palette = await toolkit(['img','palette',file]) as {colors:{color:string;fraction:number}[]};
    assert.equal(palette.colors[0]?.color,'#ff0000'); assert.equal(palette.colors[0]?.fraction,1);
    await toolkit(['img','crop',file,'--crop','0.25,0.25,0.5,0.5','--normalized','--out',out]);
    assert.equal((await sharp(out).metadata()).width,40);
    await assert.rejects(toolkit(['img','crop',file,'--crop','70,50,20,20','--out',out]),/outside/);
    for (const action of ['trim','sharpen','resize']) await toolkit(['img',action,file,'--width','20','--out',out]);
    assert.equal((await sharp(out).metadata()).width,20);
    await toolkit(['img','combine',file,file,'--out',out]);
    assert.equal((await sharp(out).metadata()).width,160);
    const svg = join(dir,'trace.svg');
    await toolkit(['img','trace',file,'--out',svg]);
    assert.match(await readFile(svg,'utf8'),/<svg/);
    const traced = JSON.parse(await readFile(svg+'.json','utf8'));
    assert.ok(traced.paths.length); assert.ok(traced.paths[0].points.length>=4);
    // Windows runs the toolkit through its .cmd launcher, which only cmd.exe can start.
    const {stdout} = process.platform === 'win32' ? await exec('cmd.exe',['/d','/s','/c',resolve('bin/osb.cmd'),'img','info',file]) : await exec(resolve('bin/osb'),['img','info',file]);
    assert.equal(JSON.parse(stdout).height,60);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test('PDF page information, positioned text, embedded images, render and crop', async () => {
  const dir = await mkdtemp(join(tmpdir(),'osb-pdf-'));
  try {
    const file = join(dir,'input.pdf'), out = join(dir,'page.png'); await writeFile(file,document());
    const run = (action:string,...flags:string[]) => toolkit(['pdf',action,file,...flags]) as Promise<{totalPages:number;pages:any[]}>;
    const cli = await exec(process.execPath,['--experimental-strip-types','--no-warnings',resolve('src/toolkit/cli.ts'),'pdf','info',file]);
    assert.equal(JSON.parse(cli.stdout).totalPages,1);
    const info = await run('info'); assert.equal(info.totalPages,1); assert.equal(info.pages[0].width,240);
    const text = await run('text','--ocr'); assert.match(text.pages[0].text,/Inspection sample/); assert.equal(text.pages[0].items[0].transform.length,6);
    const images = await run('images','--out',join(dir,'images')); assert.equal(images.pages[0].images.length,1);
    assert.equal((await sharp(images.pages[0].images[0].file).metadata()).width,1);
    await run('render','--scale','1','--out',out); assert.equal((await sharp(out).metadata()).width,240);
    await run('pages','--dpi','72','--crop','0,0,40,30','--out',out); assert.equal((await sharp(out).metadata()).height,30);
    await run('render','--out',out); assert.equal((await sharp(out).metadata()).width,960);
    await assert.rejects(run('render','--page','2','--out',out),/outside/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test('charts render from numbers, Vega-Lite and Vega to SVG and PNG', async () => {
  const dir = await mkdtemp(join(tmpdir(),'osb-chart-'));
  try {
    const svg = join(dir,'chart.svg'), png = join(dir,'chart.png');
    await toolkit(['chart','render','--data','[1,4,2]','--out',svg,'--png',png]);
    assert.match(await readFile(svg,'utf8'),/<svg/); assert.ok((await sharp(png).metadata()).width!>100);
    const spec = join(dir,'spec.json');
    await writeFile(spec,JSON.stringify({data:{values:[{x:1,y:2}]},mark:'bar',encoding:{x:{field:'x',type:'ordinal'},y:{field:'y',type:'quantitative'}}}));
    await toolkit(['chart','layout',spec,'--out',png]);
    await writeFile(spec,JSON.stringify({$schema:'https://vega.github.io/schema/vega/v6.json',width:100,height:80,marks:[]}));
    await toolkit(['chart','render',spec,'--out',svg]);
    await assert.rejects(toolkit(['chart','render','--data','["x"]','--out',svg]),/numbers/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('OCR returns positions and terminates its worker on success and failure', async () => {
  const { ocr } = await import('../src/toolkit/shared.ts');
  for (const fail of [false, true]) {
    let terminated = false;
    const factory = async () => ({
      recognize: async () => { if (fail) throw new Error('read failed'); return { data: { text: 'Sample', confidence: 98, blocks: [{ bbox: { x0: 1, y0: 2, x1: 10, y1: 12 } }] } }; },
      terminate: async () => { terminated = true; },
    });
    const result = ocr(Buffer.alloc(0), {}, factory as unknown as typeof import('tesseract.js').createWorker);
    if (fail) await assert.rejects(result, /read failed/);
    else { const data = await result; assert.equal(data.text, 'Sample'); assert.ok(data.blocks?.length); }
    assert.equal(terminated, true);
  }
});
