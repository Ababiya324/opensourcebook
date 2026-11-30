import { featureEnabled } from "../core/features.ts";
import type { Scene, Theme } from "../core/types.ts";
import { evaluate } from "../core/evaluate.ts";
import { CAMERA } from "../motion/camera.ts";

// Shaders for image parts. A shader is a GLSL function of position and of what the scene hands it, with no clock, no
// randomness and no access to anything else, so a frame stays a pure function of time and a scene can carry one as data.
//
// A source defines `vec4 shade(vec2 uv)`, where uv runs 0 to 1 with y going down, and returns straight (not
// premultiplied) color. It can read u_time, u_size (pixels), u_params[8], and the colors u_a, u_b, u_c.

const HEADER = `precision highp float;
uniform float u_time;
uniform vec2 u_size;
uniform float u_params[8];
uniform vec3 u_a;
uniform vec3 u_b;
uniform vec3 u_c;
varying vec2 v_uv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
`;
const FOOTER = `
void main() { gl_FragColor = shade(v_uv); }`;

export const wrapShader = (source: string) => `${HEADER}#line 1\n${source}${FOOTER}`;

// Starting points, addressed by name. All colors come from the scene, so these work in every style.
export const SHADERS: Record<string, string> = {
  // Soft drifting cloud between two colors. params: scale, speed, contrast.
  cloud: `vec4 shade(vec2 uv) {
  vec2 p = uv * vec2(u_size.x / u_size.y, 1.0) * max(u_params[0], 0.1);
  float v = fbm(p + vec2(u_time * u_params[1], -u_time * u_params[1] * 0.6) + fbm(p + u_time * u_params[1] * 0.3));
  v = clamp((v - 0.5) * max(u_params[2], 0.1) + 0.5, 0.0, 1.0);
  return vec4(mix(u_a, u_b, v), 1.0);
}`,
  // Rays fanning from a point, fading to nothing. params: center x, center y, ray count, speed, reach.
  rays: `vec4 shade(vec2 uv) {
  vec2 d = (uv - vec2(u_params[0], u_params[1])) * vec2(u_size.x / u_size.y, 1.0);
  float angle = atan(d.y, d.x), reach = length(d) / max(u_params[4], 0.01);
  float beams = 0.5 + 0.5 * sin(angle * u_params[2] + u_time * u_params[3]) * sin(angle * u_params[2] * 0.37 - u_time * u_params[3] * 0.6);
  return vec4(u_a, clamp(beams * (1.0 - reach), 0.0, 1.0));
}`,
  // Fine points of light on nothing. params: density, twinkle speed, size.
  stars: `vec4 shade(vec2 uv) {
  vec2 p = uv * vec2(u_size.x / u_size.y, 1.0) * max(u_params[0], 1.0);
  vec2 cell = floor(p), f = fract(p) - 0.5;
  vec2 place = (vec2(hash(cell), hash(cell + 7.0)) - 0.5) * 0.7;
  float size = max(u_params[2], 0.01) * (0.4 + hash(cell + 3.0));
  float twinkle = 0.6 + 0.4 * sin(u_time * u_params[1] + hash(cell + 11.0) * 6.283);
  float light = smoothstep(size, 0.0, length(f - place)) * twinkle;
  return vec4(mix(u_a, u_b, hash(cell + 19.0)), light);
}`,
};
export const shaderSource = (name: string) => SHADERS[name] ?? name;

// Ambient fields use SVG paths so seeking a frame needs no graphics context or previous draw.
// `depth` is a field of large flat planes on three layers at different distances behind the board: they drift on their
// own, and as the camera pans or pushes in the far ones slide and grow less than the near ones, so the frame has depth.
export const AMBIENT_PRESETS = ['geo-drift', 'wave-mesh', 'dot-pulse', 'grid-flow', 'depth'] as const;
export type AmbientPreset = typeof AMBIENT_PRESETS[number];
// `seed` rearranges a field's marks (the same seed, the same arrangement); without one each scene gets its own.
export type AmbientBackdrop = { preset: AmbientPreset; intensity?: number; seed?: number };
export function parseBackdrop(raw: unknown): AmbientBackdrop {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("backdrop must be an object");
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).some(k => !["preset", "intensity", "seed"].includes(k))) throw new Error("Unknown backdrop setting");
  if (!AMBIENT_PRESETS.includes(value.preset as AmbientPreset)) throw new Error("Unknown ambient preset");
  if (value.intensity !== undefined && (typeof value.intensity !== "number" || !Number.isFinite(value.intensity) || value.intensity < 0 || value.intensity > 1)) throw new Error("backdrop intensity must be from 0 to 1");
  if (value.seed !== undefined && (typeof value.seed !== "number" || !Number.isInteger(value.seed) || value.seed < 0 || value.seed > 9999)) throw new Error("backdrop seed must be a whole number from 0 to 9999");
  return { preset: value.preset as AmbientPreset, ...(value.intensity === undefined ? {} : { intensity: value.intensity as number }), ...(value.seed === undefined ? {} : { seed: value.seed as number }) };
}
export type AmbientPath = { d: string; fill: string; stroke: string; strokeWidth: number; opacity: number };
export type AmbientField = { width: number; height: number; opacity: number; paths: AmbientPath[] };
// `view` is where the camera looks at this frame (as engine/motion/camera.ts has it), for the presets with depth.
export type AmbientView = { panX: number; panY: number; zoom: number };
export type AmbientRequest = AmbientBackdrop & { frame: number; width: number; height: number; palette: readonly string[]; fps?: number; view?: AmbientView };
export const AMBIENT_MAX_OPACITY = 0.18;

/** Opacity belongs to the composited group: overlapping marks can never exceed this budget. */
export function ambientField({ preset, frame, width: w, height: h, palette, intensity = 1, fps = 30, seed = 0, view }: AmbientRequest): AmbientField {
  if (!AMBIENT_PRESETS.includes(preset)) throw new Error('Unknown ambient preset');
  if (![frame, w, h, intensity, fps].every(Number.isFinite) || w <= 0 || h <= 0 || w > 16384 || h > 16384 || fps <= 0) throw new Error('Ambient fields need finite frame, intensity, fps and positive dimensions up to 16384');
  if (!palette.length || palette.some(c => typeof c !== 'string' || !c)) throw new Error('Ambient fields need a palette');
  const t = frame / fps, short = Math.min(w, h), paths: AmbientPath[] = [];
  const color = (i: number) => palette[i % palette.length]!;
  const add = (d: string, i: number, opacity: number, stroke = false, strokeWidth = 1) =>
    paths.push({ d, fill: stroke ? 'none' : color(i), stroke: stroke ? color(i) : 'none', strokeWidth, opacity });
  if (preset === 'depth') {
    depthPlanes(t, w, h, seed, view, (d, i, opacity) => add(d, i, opacity));
  } else if (preset === 'geo-drift') {
    for (let i = 0; i < 9; i++) {
      const r = short * (0.075 + (i % 3) * 0.022);
      const cx = r + (w - r * 2) * (0.5 + 0.38 * Math.sin(i * 2.4 + t * 0.022));
      const cy = r + (h - r * 2) * (0.5 + 0.38 * Math.cos(i * 1.8 + t * 0.018));
      const pts = Array.from({ length: 4 }, (_, k) => {
        const a = k * Math.PI / 2 + i + t * (i % 2 ? 0.017 : -0.014);
        return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
      });
      add(pts.map((p, k) => `${k ? 'L' : 'M'}${p.join(' ')}`).join(' ') + ' Z', i, 0.28 + (i % 3) * 0.12);
    }
  } else if (preset === 'wave-mesh') {
    for (let i = 0; i < 7; i++) {
      const y = h * (0.25 + i * 0.09), a = h * 0.045;
      const y1 = y + a * Math.sin(t * 0.12 + i * 0.7);
      const y2 = y + a * Math.cos(t * 0.1 + i * 0.8);
      const ridge = `M0 ${y1} C${w / 3} ${y1 - a} ${w * 2 / 3} ${y2 + a} ${w} ${y2}`;
      add(ridge + ` L${w} ${h} L0 ${h} Z`, i, 0.12);
      add(ridge, i, 0.32, true, Math.max(0.6, short / 1100));
    }
  } else if (preset === 'dot-pulse') {
    const cols = 27, rows = Math.max(2, Math.min(60, Math.round(27 * h / w)));
    const gapX = w / cols, gapY = h / rows;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const cx = (x + 0.5) * gapX, cy = (y + 0.5) * gapY;
      const radial = Math.hypot((cx / w - 0.5) * w / short, (cy / h - 0.5) * h / short);
      const pulse = 0.5 + 0.5 * Math.sin(radial * 9 - t * 0.3);
      const r = Math.min(gapX, gapY) * (0.035 + 0.055 * pulse);
      add(`M${cx - r} ${cy} a${r} ${r} 0 1 0 ${r * 2} 0 a${r} ${r} 0 1 0 ${-r * 2} 0`, 0, 0.25 + 0.4 * pulse);
    }
  } else {
    const cols = 16, rows = Math.max(2, Math.min(40, Math.round(16 * h / w)));
    for (let axis = 0; axis < 2; axis++) {
      const count = axis ? rows : cols;
      for (let i = 1; i < count; i++) {
        const p = i / count, opacity = 0.16 + 0.12 * (0.5 + 0.5 * Math.sin(p * 8 + t * 0.16 + axis));
        add(axis ? `M0 ${h * p} L${w} ${h * p}` : `M${w * p} 0 L${w * p} ${h}`, axis, opacity, true, Math.max(0.6, short / 1200));
      }
    }
  }
  return { width: w, height: h, opacity: AMBIENT_MAX_OPACITY * Math.max(0, Math.min(1, intensity)), paths };
}

// ---------------------------------------------------------------------------------------------------------------------
// The depth field: flat planes on three layers. Every mark is clipped to the frame, so nothing is drawn past its edges.

type P2 = [number, number];
// One plane: where its middle sits (shares of the frame), its shape in shares of the frame's shorter side, its color
// (an index into the palette), its own opacity, and its layer (0 far, 1 middle, 2 near).
type Plane = { u: number; v: number; shape: 'disc' | 'ring' | 'pill' | 'dots' | 'tri' | 'plus' | 'square'; size: number; color: number; opacity: number; layer: 0 | 1 | 2; turn?: number };
const PLANES: Plane[] = [
  { u: 0.94, v: 0.09, shape: 'disc', size: 0.56, color: 1, opacity: 0.32, layer: 0 },
  { u: 0.04, v: 0.88, shape: 'pill', size: 0.5, color: 0, opacity: 0.5, layer: 0, turn: -24 },
  { u: -0.02, v: 0.43, shape: 'ring', size: 0.3, color: 1, opacity: 0.42, layer: 1 },
  { u: 0.97, v: 0.66, shape: 'disc', size: 0.13, color: 0, opacity: 0.62, layer: 1 },
  { u: 0.78, v: 0.3, shape: 'dots', size: 0.16, color: 1, opacity: 0.7, layer: 1 },
  { u: 0.15, v: 0.15, shape: 'tri', size: 0.05, color: 0, opacity: 1, layer: 2, turn: 12 },
  { u: 0.88, v: 0.46, shape: 'plus', size: 0.045, color: 1, opacity: 0.9, layer: 2 },
  { u: 0.1, v: 0.63, shape: 'ring', size: 0.034, color: 0, opacity: 1, layer: 2 },
  { u: 0.84, v: 0.8, shape: 'square', size: 0.036, color: 1, opacity: 0.85, layer: 2, turn: 20 },
];
// How far each layer is from the board: the share of the camera's pan and push it follows.
const LAYER_FOLLOW = [0.18, 0.42, 0.7];

// Sutherland–Hodgman against the frame: a convex or concave outline cut to what lies inside it.
function clipToFrame(pts: P2[], w: number, h: number): P2[] {
  const edges: [(p: P2) => boolean, (a: P2, b: P2) => P2][] = [
    [(p) => p[0] >= 0, (a, b) => [0, a[1] + (b[1] - a[1]) * (0 - a[0]) / (b[0] - a[0])]],
    [(p) => p[0] <= w, (a, b) => [w, a[1] + (b[1] - a[1]) * (w - a[0]) / (b[0] - a[0])]],
    [(p) => p[1] >= 0, (a, b) => [a[0] + (b[0] - a[0]) * (0 - a[1]) / (b[1] - a[1]), 0]],
    [(p) => p[1] <= h, (a, b) => [a[0] + (b[0] - a[0]) * (h - a[1]) / (b[1] - a[1]), h]],
  ];
  let out = pts;
  for (const [inside, cut] of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i]!, b = src[(i + 1) % src.length]!;
      if (inside(a)) { out.push(a); if (!inside(b)) out.push(cut(a, b)); }
      else if (inside(b)) out.push(cut(a, b));
    }
    if (!out.length) break;
  }
  return out.map(([x, y]) => [Math.min(w, Math.max(0, x)), Math.min(h, Math.max(0, y))]);
}
const ring = (cx: number, cy: number, r: number, n = 48, turn = 0): P2[] => Array.from({ length: n }, (_, i) => {
  const a = turn + (i / n) * Math.PI * 2;
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as P2;
});
const spin = (pts: P2[], cx: number, cy: number, deg: number): P2[] => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return pts.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
};
const outline = (pts: P2[], reverse = false) => {
  const list = reverse ? [...pts].reverse() : pts;
  return list.length < 3 ? '' : list.map((p, k) => `${k ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ') + ' Z';
};

function depthPlanes(t: number, w: number, h: number, seed: number, view: AmbientView | undefined, add: (d: string, color: number, opacity: number) => void) {
  const short = Math.min(w, h);
  // A seed mirrors the field and nudges every plane, so neighbouring scenes are not the same picture.
  const mirror = seed % 2 === 1;
  const nudge = (i: number, k: number) => Math.sin(seed * 12.9898 + i * 78.233 + k * 37.719) * 0.035;
  PLANES.forEach((plane, i) => {
    const follow = LAYER_FOLLOW[plane.layer]!;
    const drift = short * (0.012 + plane.layer * 0.006);
    const u = (mirror ? 1 - plane.u : plane.u) + (seed ? nudge(i, 1) : 0);
    const v = plane.v + (seed ? nudge(i, 2) : 0);
    let cx = u * w + Math.sin(t * 0.21 + i * 1.7) * drift;
    let cy = v * h + Math.cos(t * 0.17 + i * 2.3) * drift;
    let scale = 1;
    if (view) {
      // The camera's push grows a layer by its share of it, and its pan slides the layer by its share.
      scale = 1 + (view.zoom - 1) * follow;
      cx = w / 2 + (cx - w / 2) * scale - (view.panX - w / 2) * view.zoom * follow;
      cy = h / 2 + (cy - h / 2) * scale - (view.panY - h / 2) * view.zoom * follow;
    }
    const size = plane.size * short * scale;
    const turn = (mirror ? -1 : 1) * (plane.turn ?? 0) + t * (plane.layer === 2 ? 6 : 1.2) * (i % 2 ? -1 : 1);
    const draw = (pts: P2[], hole?: P2[]) => {
      const d = outline(clipToFrame(pts, w, h)) + (hole ? ' ' + outline(clipToFrame(hole, w, h), true) : '');
      if (d.trim()) add(d.trim(), plane.color, plane.opacity);
      else add(`M0 0 Z`, plane.color, 0);
    };
    if (plane.shape === 'disc') draw(ring(cx, cy, size));
    else if (plane.shape === 'ring') draw(ring(cx, cy, size), ring(cx, cy, size * 0.68));
    else if (plane.shape === 'pill') {
      const len = size * 1.8, r = size * 0.36;
      // The two half circles in order: the right one from its bottom up round its right, then the left from its top down.
      const right = Array.from({ length: 13 }, (_, k) => [cx + len / 2 - r + Math.cos(-Math.PI / 2 + (k / 12) * Math.PI) * r, cy + Math.sin(-Math.PI / 2 + (k / 12) * Math.PI) * r] as P2);
      const left = Array.from({ length: 13 }, (_, k) => [cx - len / 2 + r + Math.cos(Math.PI / 2 + (k / 12) * Math.PI) * r, cy + Math.sin(Math.PI / 2 + (k / 12) * Math.PI) * r] as P2);
      draw(spin([...right, ...left], cx, cy, turn));
    } else if (plane.shape === 'dots') {
      // A small grid of dots, drawn as one mark of many outlines.
      const n = 4, gap = size / (n - 1), r = short * 0.007 * scale;
      const parts: string[] = [];
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
        const x = cx - size / 2 + a * gap, y = cy - size / 2 + b * gap;
        if (x - r < 0 || x + r > w || y - r < 0 || y + r > h) continue;
        parts.push(outline(ring(x, y, r, 12)));
      }
      add(parts.join(' ') || 'M0 0 Z', plane.color, parts.length ? plane.opacity : 0);
    } else if (plane.shape === 'tri') draw(spin(ring(cx, cy, size, 3, -Math.PI / 2), cx, cy, turn));
    else if (plane.shape === 'square') draw(spin(ring(cx, cy, size, 4, Math.PI / 4), cx, cy, turn));
    else {
      const a = size, b = size * 0.32;
      draw(spin([[cx - b, cy - a], [cx + b, cy - a], [cx + b, cy - b], [cx + a, cy - b], [cx + a, cy + b], [cx + b, cy + b], [cx + b, cy + a], [cx - b, cy + a], [cx - b, cy + b], [cx - a, cy + b], [cx - a, cy - b], [cx - b, cy - b]], cx, cy, turn));
    }
  });
}

// Where the camera looks at a frame, from the scene's own camera tracks (none: at rest).
function cameraViewAt(scene: Scene, frame: number): AmbientView | undefined {
  const camera = scene.nodes.find((n) => n.id === CAMERA);
  if (!camera) return undefined;
  const [node] = evaluate({ ...scene, nodes: [camera], tracks: scene.tracks.filter((t) => t.target === CAMERA) }, frame);
  const p = node?.props ?? {};
  const get = (k: string, d: number) => (typeof p[k] === 'number' && Number.isFinite(p[k]) ? (p[k] as number) : d);
  return { panX: get('panX', scene.width / 2), panY: get('panY', scene.height / 2), zoom: get('zoom', 1) };
}

// Scene metadata or a group with backdrop=PRESET overrides world metadata; intensity=0 silences it.
// This adapter keeps the engine's opaque surface and all foreground objects in their existing order.
export function withAmbientBackdrop(scene: Scene, theme: Theme, frame: number): Scene {
  if (!featureEnabled("styleWorlds", scene.features)) return scene;
  const declared = scene.nodes.find(n => n.kind === 'group' && typeof n.props.backdrop === 'string')?.props;
  const config = scene.backdrop
    ?? (declared ? { preset: declared.backdrop as AmbientPreset, intensity: declared.intensity === undefined ? 1 : Number(declared.intensity) } : undefined)
    ?? theme.design?.world?.backdrop;
  if (!config || config.intensity === 0) return scene;
  const seed = config.seed ?? (scene.frames * 7 + scene.nodes.length) % 9973;
  const field = ambientField({ ...config, seed, frame, width: scene.width, height: scene.height, fps: scene.fps, palette: [theme.colors.accent ?? theme.colors.ink ?? '#808080', theme.colors.ink ?? '#808080'], ...(config.preset === 'depth' ? { view: cameraViewAt(scene, frame) } : {}) });
  const ids = new Set(scene.nodes.map(n => n.id));
  let id = '_ambient';
  while (ids.has(id) || scene.nodes.some(n => n.id.startsWith(id + '.'))) id += '_';
  return { ...scene, nodes: [
    { id, kind: 'group', props: { screen: 1, opacity: field.opacity, layer: Math.min(-1, ...scene.nodes.map(n => Number(n.props.layer ?? 0))) - 1 } },
    ...field.paths.map((p, i) => ({ id: `${id}.${i}`, parent: id, kind: 'path' as const, props: { ...p } })),
    ...scene.nodes,
  ] };
}
