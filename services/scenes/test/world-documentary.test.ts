import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { compile } from '../engine/core/compile.ts';
import { evaluate } from '../engine/core/evaluate.ts';
import type { CompileContext, Resolved, Scene, SceneDoc } from '../engine/core/types.ts';
import { roleProps, readability } from '../engine/core/roles.ts';
import { themeFrom } from '../engine/render/theme.ts';
import { bundled, releaseBundles } from '../engine/render/bundle.ts';
import { planAutoCamera } from '../engine/motion/auto-camera.ts';
import { cameraMatrix } from '../engine/motion/camera.ts';
import { apply } from '../engine/motion/matrix.ts';
import { dipCover, matchCut, planBoundaries, transformRect } from '../engine/motion/transitions.ts';
import { measureMany } from '../engine/kits/text-browser.ts';
import { point } from '../engine/language/pointing.ts';
import { cameraStyleOf, worldOf } from '../engine/style/world.ts';
import { KIT, defaultWorldSound, SPARSE_BED_LEVEL, worldSoundNote } from '../src/sound.ts';
import { layOut, type Placed } from '../src/timeline.ts';
import { useChrome } from '../src/chrome.ts';

useChrome();
const theme = themeFrom('documentary');
const world = worldOf(theme)!;
const src = `data:image/png;base64,${readFileSync(new URL('./fixtures/documentary-map.png', import.meta.url)).toString('base64')}`;
const W = 1080, H = 1920, frames = 240;
const flat = (nodes: Resolved[]): Resolved[] => nodes.flatMap(n => [n, ...flat(n.children)]);
const ctx: CompileContext = { width: W, height: H, fps: 30, frames, theme,
  kits: [{ name: 'pointing', behaviors: { point: args => point(args, world.pointing) } }] };
function text(id: string, words: string, role: string, y: number) {
  const props = { text: words, x: W / 2, y, screen: 1, anchor: 'middle' };
  return { id, kind: 'text', props: { ...props, ...roleProps(theme, role, 'text', props, W) } };
}
// Screen-space mats keep type on the world's dark paper while the image moves behind it.
function mats() {
  return [
    { id: 'title-mat', kind: 'path', props: { screen: 1, points: [0,0,W,0,W,470,0,470,0,0], fill: 'paper', stroke: 'none' } },
    { id: 'note-mat', kind: 'path', props: { screen: 1, points: [0,1470,W,1470,W,1660,0,1660,0,1470], fill: 'paper', stroke: 'none' } },
  ];
}
function document(focus = false): SceneDoc {
  return { steps: [{ at: 0, enter: 'none', add: [
    { id: 'archive', kind: 'image', props: { src, x: 540, y: 910, w: 760, h: 836, fit: 'contain', srcW: 1200, srcH: 1320 } },
    ...mats(),
    text('eyebrow', 'SYNTHETIC STUDY', 'heading', 220),
    text('title', focus ? 'Look closer' : 'Read the record', 'title', 345),
    text('note', 'Test map • invented place', 'note', 1600),
    // The bridge's map coordinates, converted into the image's scene coordinates.
    { id: 'detail', kind: 'path', props: { x: 540, y: 963, points: [-90,-60,90,-60,90,60,-90,60,-90,-60], stroke: 'accent', strokeWidth: 4, fill: 'none', opacity: focus ? 1 : 0 } },
  ], ...(focus ? { set: { camera: { panX: 540, panY: 960, zoom: 1 } } } : {}) },
  ...(focus ? [{ at: 90, move: { frames: world.camera.moveFrames }, play: [{ target: 'detail', behavior: 'point', args: { zoom: 1.55 } }] }] : [])] };
}
const hold = compile(planAutoCamera(document(), ctx, cameraStyleOf(world)), ctx);
const focus = compile(document(true), ctx);
const related = compile({ steps: [{ at: 0, enter: 'none', add: [
  { id: 'archive', kind: 'image', props: { src, x: 540, y: 910, w: 760, h: 836, srcW: 1200, srcH: 1320, crop: [.2,.2,.6,.6], fit: 'contain' } },
  ...mats(),
  text('title', 'Follow the detail', 'title', 345), text('note', 'Synthetic crop • same map', 'note', 1600),
  { id: 'detail', kind: 'path', props: { x: 540, y: 998, points: [-150,-100,150,-100,150,100,-150,100,-150,-100], stroke: 'accent', strokeWidth: 4, fill: 'none' } },
] }] }, ctx);
const scenes = [hold, focus, related];
function view(scene: Scene, frame: number) {
  const p = flat(evaluate(scene, frame)).find(n => n.id === 'camera')?.props ?? {};
  return { panX: Number(p.panX ?? 540), panY: Number(p.panY ?? 960), zoom: Number(p.zoom ?? 1) };
}
function timeline() {
  const placed: Placed[] = scenes.map((scene, i) => ({ id: `s${i}`, scene, theme,
    spoken: { id: `s${i}`, seconds: 8, words: [] },
    ...(i === 2 ? { transition: { mode: 'match-cut' as const, anchor: 'detail', frames: 18 } } : {}) }));
  const { timeline } = layOut(placed, 'documentary', { width: W, height: H }, [], [], undefined, true);
  timeline.frames = frames * 3; timeline.clips = timeline.clips.slice(0, 3); timeline.audio = ''; timeline.captions = [];
  return timeline;
}

test('documentary resolves a readable editorial world with deliberate holds and spare real-kit sound', () => {
  assert.equal(world.space, 'editorial'); assert.equal(world.transition.mode, 'dip');
  assert.equal(world.camera.feel, 'glide'); assert.equal(world.camera.drift, .04);
  assert.equal(world.pointing.mode, 'zoom'); assert.ok(world.pacing.holdFrames >= 36);
  assert.ok(world.rules.pacingMinHoldFrames >= 36); assert.ok(world.text.maxWordsPerFrame <= 10);
  assert.ok(world.text.titleRatio >= 2); assert.notEqual(theme.fonts.title, theme.fonts.body);
  for (const back of ['paper', 'card', 'film']) for (const ink of ['ink', 'smoke', 'accent']) assert.ok(readability(theme, ink, back) >= 4.5, `${ink} on ${back}`);
  for (const bed of world.sound.beds!) assert.ok(KIT.music[bed]);
  for (const cue of world.sound.cues!) assert.ok(KIT.sfx[cue]);
  const sound = defaultWorldSound(world, 's0')!;
  assert.equal(sound.music![0]!.level, SPARSE_BED_LEVEL); assert.deepEqual(sound.effects, []);
  assert.match(worldSoundNote(world), /sound spare/);
});

test('world camera settings produce a slow bounded push; disabling drift changes compiled behavior', () => {
  const still = compile(planAutoCamera(document(), ctx, { ...cameraStyleOf(world), drift: 0 }), ctx);
  assert.ok(view(hold, 60).zoom > 1, 'automatic framing actually moves');
  assert.ok(view(hold, 210).zoom > view(hold, 60).zoom, 'photo breathes during the hold');
  assert.equal(view(still, 210).zoom, view(still, 60).zoom);
  assert.ok(view(hold, 210).zoom / view(hold, 60).zoom < 1.1, 'bounded rather than a continuing runaway zoom');
  for (let f = 0; f < frames; f++) {
    const v = view(hold, f), m = cameraMatrix(v, ctx);
    for (const p of [[160,492],[920,1328]] as [number, number][]) {
      const [x,y] = apply(m,p); assert.ok(x >= 0 && x <= W && y >= 0 && y <= H, `whole photo at ${f}`);
    }
    assert.ok(v.zoom <= world.camera.maxZoom!);
  }
});

test('zoom points at a real map detail while every title and note remains readable across frames', () => {
  assert.equal(view(focus, 89).zoom, 1); assert.equal(view(focus, 150).zoom, 1.55);
  const texts = scenes.flatMap(s => s.nodes.filter(n => n.kind === 'text'));
  const measured = measureMany(texts.map(n => ({ clusters: [String(n.props.text)], font: String(n.props.font), weight: Number(n.props.weight) })));
  const widths = new Map(texts.map((n,i) => [String(n.props.text), (measured[i]!.edges.at(-1) ?? 0) * Number(n.props.size)]));
  for (const scene of scenes) for (let f = 0; f < frames; f++) {
    for (const n of flat(evaluate(scene,f)).filter(n => n.kind === 'text')) {
      const p = n.props, size = Number(p.size), text = String(p.text);
      const width = widths.get(text)!;
      assert.equal(p.screen, 1); assert.ok(Number(p.x) - width / 2 >= 54);
      assert.ok(Number(p.x) + width / 2 <= W - 54);
      assert.ok(Number(p.y) - size >= 0 && Number(p.y) + size < 1660, 'caption region stays free');
      const top = Number(p.y) - size, bottom = Number(p.y) + size;
      assert.ok((top >= 0 && bottom <= 470) || (top >= 1470 && bottom <= 1660), 'type stays on its opaque mat throughout the photo push');
    }
    const v = view(scene,f), m = cameraMatrix(v,ctx);
    const [x,y] = apply(m,[540,963]); assert.ok(x > 100 && x < 980 && y > 440 && y < 1440, `focus at ${f}`);
  }
});

test('timeline mixes the actual style dip with an authored measured match cut on the detail', () => {
  const t = timeline();
  const boundaries = planBoundaries(t.clips.map(c => ({ ...c, scene: !!c.scene })), { fps: 30, style: theme.style!.motion });
  assert.deepEqual(boundaries.map(b => b.transition.mode), ['dip', 'match-cut']);
  assert.equal(boundaries[0]!.frames, 18); assert.equal(dipCover(.5), 1);
  const anchors = boundaries[1]!.transition.anchors!;
  const m = matchCut(.5, { width: W, height: H, anchors });
  const a = transformRect(m.outgoing, anchors.from.box), b = transformRect(m.incoming, anchors.to.box);
  assert.ok(Math.abs(a.x-b.x) < .001 && Math.abs(a.y-b.y) < .001);
  assert.ok(Math.abs(a.w-b.w) < .001 && Math.abs(a.h-b.h) < .001);
});

test('the real timeline renders photo holds, drift, dip midpoint, focus and match cut', async () => {
  const folder = process.env.DOCUMENTARY_EVIDENCE_DIR ?? mkdtempSync(join(tmpdir(), 'osb-documentary-'));
  mkdirSync(folder, { recursive: true });
  const { openBrowser, renderStill, selectComposition } = await import('@remotion/renderer');
  const browser = await openBrowser('chrome', { browserExecutable: process.env.OPENSOURCEBOOK_CHROME ?? null, chromiumOptions: { gl: 'angle' } });
  try {
    const serveUrl = await bundled(resolve(import.meta.dirname, '../video/index.ts'));
    const inputProps = { timeline: timeline(), scenes: {}, imageCredits: {} };
    const composition = await selectComposition({ serveUrl, id: 'OpenSourcebook', inputProps, puppeteerInstance: browser });
    const images = new Map<string, Buffer>();
    for (const [name, frame] of [['photo-hold',60],['photo-drift',210],['dip-midpoint',240],['focus',400],['match-midpoint',480],['detail-crop',600]] as const) {
      const output = join(folder, `${name}.png`);
      await renderStill({ serveUrl, composition, inputProps, frame, output, imageFormat: 'png', scale: .5, puppeteerInstance: browser });
      const { data, info } = await sharp(output).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      assert.equal(info.width, W/2); assert.equal(info.height,H/2); images.set(name,data);
      if(name === 'dip-midpoint') {
        const paper = theme.colors.paper!.match(/\w\w/g)!.map(v => parseInt(v,16));
        // The page is drawn with its surface (grain, a soft central light and a vignette), so the dip is read as a
        // patch at the centre: close to the page's colour, and even, with nothing of the photo showing through.
        const mean = [0,0,0], lo = [255,255,255], hi = [0,0,0]; let n = 0;
        for (let y = 470; y <= 490; y++) for (let x = 260; x <= 280; x++, n++) for (let c = 0; c < 3; c++) {
          const v = data[(y*info.width+x)*3+c]!; mean[c] += v; lo[c] = Math.min(lo[c]!, v); hi[c] = Math.max(hi[c]!, v);
        }
        paper.forEach((v,i)=>assert.ok(Math.abs(mean[i]!/n-v)<=16,`dip covers with the page colour (channel ${i}: ${(mean[i]!/n).toFixed(1)} against ${v})`));
        hi.forEach((v,i)=>assert.ok(v-lo[i]!<=12,`dip is even, no photo through it (channel ${i} spans ${lo[i]}..${v})`));
      }
    }
    assert.notDeepEqual(images.get('photo-hold'), images.get('photo-drift'), 'rendered drift changes pixels');
    assert.notDeepEqual(images.get('focus'), images.get('detail-crop'));
  } finally {
    await browser.close({ silent: true }); await releaseBundles();
    if (!process.env.DOCUMENTARY_EVIDENCE_DIR) rmSync(folder,{ recursive: true,force: true });
  }
});
