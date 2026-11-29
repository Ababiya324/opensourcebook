import type { Behavior, CompileContext, Kit, NodeSpec, Props, Track } from '../core/types.ts';
import { colorOf, inkOn } from '../core/roles.ts';
import { EASES } from '../core/ease.ts';
import { blend } from '../style/color.ts';

const number = (v: unknown, fallback: number) => {
  const n = v === undefined ? fallback : Number(v);
  if (!Number.isFinite(n)) throw new Error('Infographic values must be finite');
  return n;
};
const dimension = (v: unknown, fallback: number) => {
  const n = number(v, fallback);
  if (n < 24 || n > 8192) throw new Error('Dimensions must be between 24 and 8192');
  return n;
};
const path = (id: string, parent: string, d: string, props: Props): NodeSpec => ({ id, parent, kind: 'path', props: { d, ...props } });
// Group point bounds let layout measure curved SVG bodies without changing their paint.
const root = (n: NodeSpec, props: Props = {}): NodeSpec => ({ id: n.id, kind: 'group', parent: n.parent, props: { ...n.props, ...(n.data?.backdrop !== undefined ? { backdrop: String(n.data.backdrop), intensity: number(n.data.intensity, 1) } : {}), ...props } });
function text(id: string, parent: string, value: string, y: number, size: number, width: number, ctx: CompileContext, props: Props = {}): NodeSpec {
  return { id, parent, kind: 'text', props: { text: value, x: 0, y, size: Math.min(size, width / Math.max(1, [...value].length * 0.66)), color: inkOn(ctx.theme, 'paper'), font: ctx.theme.fonts.body, weight: 400, ...props } };
}
function colors(ctx: CompileContext, data: Record<string, unknown>) {
  const paper = colorOf(ctx.theme, 'paper') ?? '#ffffff', ink = colorOf(ctx.theme, 'ink') ?? '#202020';
  const accent = colorOf(ctx.theme, String(data.color ?? 'accent'));
  if (!accent || !/^#[0-9a-f]{6}$/i.test(accent)) throw new Error('Infographic color needs a six-digit hex or theme color');
  return { paper, ink, accent };
}
const rect = (w: number, h: number, r: number) => `M${-w / 2 + r} ${-h / 2} H${w / 2 - r} Q${w / 2} ${-h / 2} ${w / 2} ${-h / 2 + r} V${h / 2 - r} Q${w / 2} ${h / 2} ${w / 2 - r} ${h / 2} H${-w / 2 + r} Q${-w / 2} ${h / 2} ${-w / 2} ${h / 2 - r} V${-h / 2 + r} Q${-w / 2} ${-h / 2} ${-w / 2 + r} ${-h / 2} Z`;
function metric(n: NodeSpec, ctx: CompileContext, gauge: boolean): NodeSpec[] {
  const d = n.data ?? {}, w = dimension(d.width, gauge ? 320 : 480), h = dimension(d.height, gauge ? 320 : 220);
  const value = number(d.value, 0), min = number(d.min, 0), max = number(d.max, 100);
  if (gauge && max <= min) throw new Error('Gauge max must exceed min');
  const decimals = Math.round(number(d.decimals, 0));
  if (decimals < 0 || decimals > 6) throw new Error('Decimals must be between 0 and 6');
  const shown = gauge ? Math.max(min, Math.min(max, value)) : value;
  const suffix = String(d.suffix ?? ''), label = String(d.label ?? ''), sublabel = String(d.sublabel ?? '');
  const readout = shown.toFixed(decimals) + suffix;
  const { paper, ink, accent } = colors(ctx, d), progress = gauge ? (shown - min) / (max - min) : 1;
  const out = [root(n, { points: [-w / 2, -h / 2, w / 2, h / 2], metricValue: shown, metricMin: min, metricProgress: progress, metricDecimals: decimals, metricSuffix: suffix, metricGauge: gauge ? 1 : 0 })];
  if (gauge) {
    const r = Math.min(w, h) * 0.38, a = Math.PI * 0.75, b = Math.PI * 2.25;
    const arc = `M${Math.cos(a) * r} ${Math.sin(a) * r} A${r} ${r} 0 1 1 ${Math.cos(b) * r} ${Math.sin(b) * r}`;
    out.push(path(`${n.id}.track`, n.id, arc, { fill: 'none', stroke: blend(paper, ink, 0.1), strokeWidth: r * 0.11 }));
    out.push(path(`${n.id}.sweep`, n.id, arc, { fill: 'none', stroke: `linear(45, ${accent}, ${blend(accent, ink, 0.18)})`, strokeWidth: r * 0.11, trimEnd: progress }));
  }
  const size = Math.min(w * 0.19, h * (gauge ? 0.2 : 0.36));
  // Fixed digit advances keep the number still during a synchronized sweep.
  out.push(text(`${n.id}.value`, n.id, readout, gauge ? 0 : -h * 0.06, size, w * (gauge ? 0.61 : 0.88), ctx, { font: ctx.theme.fonts.mono ?? 'monospace', weight: 700 }));
  if (label) out.push(text(`${n.id}.label`, n.id, label, gauge ? h * 0.19 : -h * 0.36, h * 0.1, w * 0.8, ctx, { weight: 600 }));
  if (sublabel) out.push(text(`${n.id}.sublabel`, n.id, sublabel, h * (gauge ? 0.32 : 0.33), h * 0.085, w * 0.8, ctx));
  return out;
}
const metricSweep: Behavior = ({ target, start, args, ctx, tools }) => {
  const p = tools.props(target);
  if (typeof p.metricValue !== 'number') throw new Error('metric-sweep needs a gauge or stat-hero');
  const frames = Math.round(number(args.frames, ctx.theme.moveFrames * 3));
  if (frames < 1 || frames > 3600) throw new Error('metric-sweep frames must be between 1 and 3600');
  const gauge = p.metricGauge === 1, end = Number(p.metricValue), from = gauge ? Number(p.metricMin) : number(args.from, 0);
  const keys = Array.from({ length: frames + 1 }, (_, i) => {
    const t = EASES.smooth(i / frames);
    return { at: start + i, value: (from + (end - from) * t).toFixed(Number(p.metricDecimals)) + p.metricSuffix, ease: 'step' as const };
  });
  const tracks: Track[] = [{ target: `${target}.value`, prop: 'text', keys }];
  if (gauge) tracks.push({ target: `${target}.sweep`, prop: 'trimEnd', keys: [{ at: start, value: 0 }, { at: start + frames, value: Number(p.metricProgress), ease: 'smooth' }] });
  return tracks;
};
export const infographicKit: Kit = {
  name: 'infographic',
  kinds: {
    vessel(n, ctx) {
      const d = n.data ?? {}, w = dimension(d.width, 520), h = dimension(d.height, 300), r = Math.min(w, h) * 0.09;
      const { paper, ink, accent } = colors(ctx, d);
      return [root(n, { points: [-w / 2, -h / 2, w / 2, h / 2] }), path(`${n.id}.body`, n.id, rect(w, h, r), {
        fill: `linear(110, ${blend(paper, accent, 0.025)}, ${blend(paper, accent, 0.10)})`,
        stroke: `linear(90, ${blend(paper, ink, 0.08)}, ${blend(paper, accent, 0.23)})`, strokeWidth: 1.2,
        shadowY: 7, shadowBlur: 14, shadowColor: ink, shadowOpacity: 0.09,
      })];
    },
    gauge: (n, ctx) => metric(n, ctx, true),
    'stat-hero': (n, ctx) => metric(n, ctx, false),
    'spline-area'(n, ctx) {
      const d = n.data ?? {}, w = dimension(d.width, 600), h = dimension(d.height, 260);
      if (!Array.isArray(d.values) || d.values.length < 2 || d.values.length > 256 || !d.values.every(v => typeof v === 'number' && Number.isFinite(v))) throw new Error('spline-area needs 2 to 256 finite values');
      const values = d.values as number[], min = number(d.min, Math.min(...values, 0)), max = number(d.max, Math.max(...values));
      if (max < min || values.some(v => v < min || v > max)) throw new Error('Spline values must lie inside min and max');
      const { paper, ink, accent } = colors(ctx, d);
      const pts = values.map((v, i) => [w * (i / (values.length - 1) - 0.5), h * (0.5 - (max === min ? 0.5 : (v - min) / (max - min)))]);
      let curve = `M${pts[0].join(' ')}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 2)], dx = (b[0] - a[0]) / 3;
        const lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]);
        const bound = (v: number) => Math.max(lo, Math.min(hi, v));
        curve += ` C${a[0] + dx} ${bound(a[1] + (b[1] - prev[1]) / 6)} ${b[0] - dx} ${bound(b[1] - (next[1] - a[1]) / 6)} ${b.join(' ')}`;
      }
      const out = [root(n, { points: [-w / 2 - 8, -h / 2 - 8, w / 2 + 8, h / 2 + 8] }),
        path(`${n.id}.area`, n.id, curve + ` L${w / 2} ${h / 2} L${-w / 2} ${h / 2} Z`, { fill: `linear(90, ${accent}55, ${accent}00)`, stroke: 'none' }),
        path(`${n.id}.curve`, n.id, curve, { fill: 'none', stroke: accent, strokeWidth: 3.5 }),
      ];
      const active = Math.round(number(d.active, values.length - 1));
      if (active < 0 || active >= values.length) throw new Error('Active vertex is outside the values');
      for (const i of new Set([values.indexOf(Math.max(...values)), active])) {
        const [x, y] = pts[i], r = i === active ? 6 : 4;
        out.push(path(`${n.id}.vertex.${i}`, n.id, `M${x - r} ${y} a${r} ${r} 0 1 0 ${r * 2} 0 a${r} ${r} 0 1 0 ${-r * 2} 0`, { fill: accent, stroke: blend(paper, ink, 0.04), strokeWidth: 2 }));
      }
      return out;
    },
  },
  behaviors: { 'metric-sweep': metricSweep },
  docs: {
    backdrop: 'Any infographic kind accepts backdrop=PRESET intensity=0.5 to request a video field behind all objects. Presets and pure geometry are exported from render/shaders.ts.',
    vessel: '`vessel v width=520 height=300` centered gradient container; body v.body. Parent content to v.',
    gauge: '`gauge g value=72 min=0 max=100 suffix="%" label="Completion"`; clamped circular gauge. Parts g.sweep, g.value, g.label, g.sublabel.',
    'spline-area': '`spline-area s values=[2,5,3,8] width=600 height=260 active=3`; bounded cubic curve, alpha fill, peak/active markers (zero-based). Parts s.area, s.curve, s.vertex.INDEX.',
    'stat-hero': '`stat-hero s value=1280 suffix=" kg" label="Total" sublabel="Measured" decimals=0`; aligned metric. Parts s.value, s.label, s.sublabel.',
    'metric-sweep': '`play g metric-sweep frames=45` eases gauge arc and readout together; stat-hero counts from optional from=0. Kinds accept color=themeColor.',
  },
};
