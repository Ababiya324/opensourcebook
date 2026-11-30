import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AMBIENT_MAX_OPACITY, AMBIENT_PRESETS, ambientField, parseBackdrop } from './shaders.ts';

const request = { frame: 0, width: 1080, height: 1920, palette: ['#4288cc', '#162538'] };
const numbers = (d: string) => [...d.matchAll(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g)].map(m => Number(m[0]));
for (const preset of AMBIENT_PRESETS) {
  test(`${preset} is deterministic under shuffled seeks and has smooth adjacent frames`, () => {
    const get = (frame: number) => ambientField({ ...request, preset, frame });
    const expected = get(120);
    for (const frame of [10000, -70, 0, 121, 119]) get(frame);
    assert.deepEqual(get(120), expected);
    const next = get(121);
    assert.equal(next.paths.length, expected.paths.length);
    expected.paths.forEach((p, i) => {
      const a = numbers(p.d), b = numbers(next.paths[i].d);
      assert.equal(a.length, b.length);
      assert.ok(a.every((v, j) => Math.abs(v - b[j]) < 1), 'less than one pixel of motion per frame');
      assert.ok(Math.abs(p.opacity - next.paths[i].opacity) < 0.01);
    });
  });
  test(`${preset} stays finite, bounded and contrast-safe across frames and aspect ratios`, () => {
    for (const [width, height] of [[1080, 1920], [1920, 1080], [24, 24]]) for (const frame of [-10000, 0, 71, 100000]) for (const intensity of [-1, 0, 0.5, 1, 50]) {
      const field = ambientField({ ...request, preset, frame, width, height, intensity });
      assert.ok(field.opacity >= 0 && field.opacity <= AMBIENT_MAX_OPACITY);
      for (const p of field.paths) {
        assert.ok(p.opacity >= 0 && p.opacity <= 1);
        assert.ok(numbers(p.d).every(Number.isFinite));
        // Every absolute coordinate/control point remains inside the viewport. Dot arcs use relative radii.
        if (preset !== 'dot-pulse') {
          const coords = numbers(p.d);
          for (let i = 0; i < coords.length; i += 2) {
            assert.ok(coords[i] >= 0 && coords[i] <= width);
            assert.ok(coords[i + 1] >= 0 && coords[i + 1] <= height);
          }
        } else {
          const v = numbers(p.d), [x, y, r] = v;
          assert.ok(x >= 0 && x + r * 2 <= width);
          assert.ok(y - r >= 0 && y + r <= height);
        }
      }
    }
  });
}
test('ambient field rejects invalid inputs', () => {
  for (const patch of [{ width: 0 }, { height: Infinity }, { frame: NaN }, { intensity: NaN }, { fps: 0 }, { palette: [] }, { preset: 'absent' }]) {
    assert.throws(() => ambientField({ ...request, preset: 'grid-flow', ...patch } as Parameters<typeof ambientField>[0]));
  }
});

import { withAmbientBackdrop } from './shaders.ts';
import type { Scene, Theme } from '../core/types.ts';
test('backdrops are opt-in, immutable and below foreground layers', () => {
  const scene: Scene = { fps: 30, width: 800, height: 600, frames: 100, background: '#eeeeee', nodes: [{ id: '_ambient', kind: 'group', props: { layer: -4 } }], tracks: [], events: [] };
  const theme: Theme = { colors: { paper: '#eeeeee', ink: '#222222', accent: '#3377bb' }, fonts: { title: 'Arial', body: 'Arial' }, ease: 'smooth', moveFrames: 10 };
  assert.equal(withAmbientBackdrop(scene, theme, 0), scene);
  const configured = { ...scene, backdrop: { preset: 'geo-drift' as const } };
  const before = JSON.stringify(configured);
  const drawn = withAmbientBackdrop(configured, theme, 20);
  assert.equal(JSON.stringify(configured), before);
  assert.equal(new Set(drawn.nodes.map(n => n.id)).size, drawn.nodes.length);
  assert.ok(Number(drawn.nodes[0].props.layer) < -4);
  assert.equal(drawn.nodes.at(-1), scene.nodes[0]);
  assert.deepEqual(withAmbientBackdrop(configured, theme, 20), drawn);
  assert.equal(withAmbientBackdrop({ ...configured, backdrop: { ...configured.backdrop, intensity: 0 } }, theme, 0).nodes, scene.nodes);
});

test('compiled group properties provide an opt-in', () => {
  const scene: Scene = { fps: 30, width: 800, height: 600, frames: 100, background: '#eeeeee', nodes: [{ id: 'field', kind: 'group', props: { backdrop: 'grid-flow', intensity: 0.5 } }], tracks: [], events: [] };
  const theme: Theme = { colors: { paper: '#eeeeee', ink: '#222222', accent: '#3377bb' }, fonts: { title: 'Arial', body: 'Arial' }, ease: 'smooth', moveFrames: 10 };
  assert.equal(withAmbientBackdrop(scene, theme, 0).nodes[0].props.opacity, AMBIENT_MAX_OPACITY / 2);
});

test('the depth field slides its far layers less than its near ones as the camera pans and pushes', () => {
  const at = (view?: { panX: number; panY: number; zoom: number }) => ambientField({ ...request, preset: 'depth', frame: 30, seed: 4, view }).paths.map(p => numbers(p.d));
  const rest = at(), panned = at({ panX: 740, panY: 960, zoom: 1 });
  // Plane 1 is far, plane 2 (the ring) is in the middle; a near mark comes later. Each moves left by its share of the pan.
  const shift = (i: number) => Math.abs((panned[i]![0]! - rest[i]![0]!));
  assert.ok(shift(1) > 0 && shift(1) < shift(2), `far ${shift(1)} < middle ${shift(2)}`);
  assert.ok(shift(2) < shift(6), `middle ${shift(2)} < near ${shift(6)}`);
  assert.ok(shift(6) < 200, 'nothing moves as far as the board itself');
  assert.notDeepEqual(at({ panX: 540, panY: 960, zoom: 1.4 }), rest, 'a push grows the field');
  assert.notDeepEqual(ambientField({ ...request, preset: 'depth', frame: 30, seed: 5 }).paths, ambientField({ ...request, preset: 'depth', frame: 30, seed: 4 }).paths, 'a seed rearranges it');
  assert.deepEqual(parseBackdrop({ preset: 'depth', seed: 3 }), { preset: 'depth', seed: 3 });
  for (const seed of [-1, 1.5, 10000, '2']) assert.throws(() => parseBackdrop({ preset: 'depth', seed }));
});
