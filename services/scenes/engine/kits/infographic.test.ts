import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../core/compile.ts';
import { evaluate } from '../core/evaluate.ts';
import type { CompileContext, Resolved } from '../core/types.ts';
import { infographicKit } from './infographic.ts';
const ctx: CompileContext = { fps: 30, width: 1080, height: 1920, frames: 180, theme: { colors: { paper: '#f5f6fa', ink: '#18263a', accent: '#3377bb' }, fonts: { title: 'sans-serif', body: 'sans-serif', mono: 'monospace' }, moveFrames: 15, ease: 'smooth' }, kits: [infographicKit] };
const flat = (nodes: Resolved[]): Resolved[] => nodes.flatMap(n => [n, ...flat(n.children)]);
for (const kind of ['vessel', 'gauge', 'spline-area', 'stat-hero']) test(`${kind} compiles with only infographicKit and preserves placement`, () => {
  const scene = compile({ steps: [{ at: 0, enter: 'none', add: [{ id: 'outer', kind: 'group' }, { id: 'part', kind, parent: 'outer', props: { x: 400, y: 600 }, data: { value: 72, values: [1, 4, 2, 7], label: 'Measured', sublabel: 'Current reading' } }] }] }, ctx);
  assert.ok(scene.nodes.length > 2);
  assert.equal(scene.nodes.find(n => n.id === 'part')!.parent, 'outer');
  assert.equal(scene.nodes.find(n => n.id === 'part')!.props.x, 400);
  assert.equal(new Set(scene.nodes.map(n => n.id)).size, scene.nodes.length);
  assert.ok(scene.nodes.every(n => ['group', 'path', 'text'].includes(n.kind)));
  assert.doesNotMatch(JSON.stringify(scene), /NaN|Infinity|undefined/);
});
test('gauge sweep and numeric readout share smooth progress and clamp values', () => {
  const scene = compile({ steps: [{ at: 0, enter: 'none', add: [{ id: 'g', kind: 'gauge', data: { value: 200, min: 20, max: 100, suffix: '%', decimals: 1 } }] }, { at: 10, play: [{ target: 'g', behavior: 'metric-sweep', args: { frames: 40 } }] }] }, ctx);
  for (const frame of [10, 20, 30, 40, 50]) {
    const nodes = flat(evaluate(scene, frame)), sweep = Number(nodes.find(n => n.id === 'g.sweep')!.props.trimEnd);
    assert.equal(nodes.find(n => n.id === 'g.value')!.props.text, (20 + 80 * sweep).toFixed(1) + '%');
  }
  assert.deepEqual(evaluate(scene, 30), evaluate(scene, 30));
});
test('stat-hero supports count-up and spline handles constant and negative data', () => {
  const scene = compile({ steps: [{ at: 0, enter: 'none', add: [{ id: 's', kind: 'stat-hero', data: { value: -42, suffix: ' kg' } }] }, { at: 0, play: [{ target: 's', behavior: 'metric-sweep', args: { frames: 20 } }] }] }, ctx);
  assert.equal(flat(evaluate(scene, 0)).find(n => n.id === 's.value')!.props.text, '0 kg');
  assert.equal(flat(evaluate(scene, 20)).find(n => n.id === 's.value')!.props.text, '-42 kg');
  for (const values of [[0, 0], [-4, -2, -6], [7, 7]]) assert.doesNotThrow(() => infographicKit.kinds!['spline-area']({ id: 's', kind: 'spline-area', data: { values } }, ctx));
});
test('invalid infographic data fails before rendering', () => {
  for (const [kind, data] of [['gauge', { max: 0 }], ['gauge', { value: NaN }], ['stat-hero', { decimals: 20 }], ['vessel', { width: -1 }], ['spline-area', { values: [1] }], ['spline-area', { values: [1, 5], max: 2 }], ['spline-area', { values: [1, 2], active: 5 }]] as const) assert.throws(() => infographicKit.kinds![kind]({ id: 's', kind, data }, ctx));
});

test('kit backdrop data survives compilation as renderer metadata', () => {
  const scene = compile({ steps: [{ at: 0, enter: 'none', add: [{ id: 'v', kind: 'vessel', data: { backdrop: 'grid-flow', intensity: 0.5 } }] }] }, ctx);
  assert.equal(scene.nodes[0].props.backdrop, 'grid-flow');
  assert.equal(scene.nodes[0].props.intensity, 0.5);
});

import { expandKitItem } from '../language/build.ts';
test('scene-language layout measures all four kinds at their declared size', () => {
  for (const kind of Object.keys(infographicKit.kinds!)) {
    const item = { id: 'piece', kind, line: 1, attrs: { width: '400', height: '240', values: '[1,3,2]' }, children: [] };
    const expanded = expandKitItem(item, { kinds: infographicKit.kinds!, ctx });
    assert.deepEqual(expanded.errors, []);
    assert.ok(expanded.box.w >= 400 && expanded.box.w <= 416);
    assert.ok(expanded.box.h >= 240 && expanded.box.h <= 256);
  }
});
