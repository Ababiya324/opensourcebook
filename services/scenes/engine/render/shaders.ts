import { featureEnabled } from "../core/features.ts";
import type { Scene, Theme } from "../core/types.ts";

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
export const AMBIENT_PRESETS = ['geo-drift', 'wave-mesh', 'dot-pulse', 'grid-flow'] as const;
export type AmbientPreset = typeof AMBIENT_PRESETS[number];
export type AmbientBackdrop = { preset: AmbientPreset; intensity?: number };
export function parseBackdrop(raw: unknown): AmbientBackdrop {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("backdrop must be an object");
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).some(k => !["preset", "intensity"].includes(k))) throw new Error("Unknown backdrop setting");
  if (!AMBIENT_PRESETS.includes(value.preset as AmbientPreset)) throw new Error("Unknown ambient preset");
  if (value.intensity !== undefined && (typeof value.intensity !== "number" || !Number.isFinite(value.intensity) || value.intensity < 0 || value.intensity > 1)) throw new Error("backdrop intensity must be from 0 to 1");
  return { preset: value.preset as AmbientPreset, ...(value.intensity === undefined ? {} : { intensity: value.intensity as number }) };
}
export type AmbientPath = { d: string; fill: string; stroke: string; strokeWidth: number; opacity: number };
export type AmbientField = { width: number; height: number; opacity: number; paths: AmbientPath[] };
export type AmbientRequest = AmbientBackdrop & { frame: number; width: number; height: number; palette: readonly string[]; fps?: number };
export const AMBIENT_MAX_OPACITY = 0.18;

/** Opacity belongs to the composited group: overlapping marks can never exceed this budget. */
export function ambientField({ preset, frame, width: w, height: h, palette, intensity = 1, fps = 30 }: AmbientRequest): AmbientField {
  if (!AMBIENT_PRESETS.includes(preset)) throw new Error('Unknown ambient preset');
  if (![frame, w, h, intensity, fps].every(Number.isFinite) || w <= 0 || h <= 0 || w > 16384 || h > 16384 || fps <= 0) throw new Error('Ambient fields need finite frame, intensity, fps and positive dimensions up to 16384');
  if (!palette.length || palette.some(c => typeof c !== 'string' || !c)) throw new Error('Ambient fields need a palette');
  const t = frame / fps, short = Math.min(w, h), paths: AmbientPath[] = [];
  const color = (i: number) => palette[i % palette.length]!;
  const add = (d: string, i: number, opacity: number, stroke = false, strokeWidth = 1) =>
    paths.push({ d, fill: stroke ? 'none' : color(i), stroke: stroke ? color(i) : 'none', strokeWidth, opacity });
  if (preset === 'geo-drift') {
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

// Scene metadata or a group with backdrop=PRESET overrides world metadata; intensity=0 silences it.
// This adapter keeps the engine's opaque surface and all foreground objects in their existing order.
export function withAmbientBackdrop(scene: Scene, theme: Theme, frame: number): Scene {
  if (!featureEnabled("styleWorlds", scene.features)) return scene;
  const declared = scene.nodes.find(n => n.kind === 'group' && typeof n.props.backdrop === 'string')?.props;
  const config = scene.backdrop
    ?? (declared ? { preset: declared.backdrop as AmbientPreset, intensity: declared.intensity === undefined ? 1 : Number(declared.intensity) } : undefined)
    ?? theme.design?.world?.backdrop;
  if (!config || config.intensity === 0) return scene;
  const field = ambientField({ ...config, frame, width: scene.width, height: scene.height, fps: scene.fps, palette: [theme.colors.accent ?? theme.colors.ink ?? '#808080', theme.colors.ink ?? '#808080'] });
  const ids = new Set(scene.nodes.map(n => n.id));
  let id = '_ambient';
  while (ids.has(id) || scene.nodes.some(n => n.id.startsWith(id + '.'))) id += '_';
  return { ...scene, nodes: [
    { id, kind: 'group', props: { screen: 1, opacity: field.opacity, layer: Math.min(-1, ...scene.nodes.map(n => Number(n.props.layer ?? 0))) - 1 } },
    ...field.paths.map((p, i) => ({ id: `${id}.${i}`, parent: id, kind: 'path' as const, props: { ...p } })),
    ...scene.nodes,
  ] };
}
