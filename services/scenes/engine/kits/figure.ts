import { featureEnabled } from '../core/features.ts';
import { colorOf, inkOn, isRole, readability, roleLook } from '../core/roles.ts';
import type { Kit, NodeSpec, Role } from '../core/types.ts';

export type FigurePart = { id: string; role?: Role; group?: string };
export type FigurePath = FigurePart & { points: number[]; closed?: boolean; fill?: boolean; hole?: boolean; strokeWidth?: number };
export type FigureLabel = FigurePart & { x: number; y: number; text: string; size?: number };
export type FigureSpec = { width: number; height: number; paths: FigurePath[]; labels: FigureLabel[] };
// Leaves room for the rest of a scene (the language permits 2500 nodes).
export const FIGURE_LIMITS = { nodes: 400, points: 512 };
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const positive = (v: unknown): v is number => finite(v) && v > 0;
const name = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]+$/.test(v);
export function validateFigure(raw: unknown): FigureSpec {
  const d = raw as FigureSpec;
  if (!d || !positive(d.width) || !positive(d.height) || !Array.isArray(d.paths) || !Array.isArray(d.labels)) throw new Error('figure needs width, height, paths and labels');
  const ids = new Set<string>(), groups = new Set<string>();
  for (const [kind, parts] of [['path', d.paths], ['label', d.labels]] as const) for (const p of parts) {
    if (!p || !name(p.id) || ids.has(`${kind}.${p.id}`)) throw new Error('figure part IDs must be unique simple names');
    ids.add(`${kind}.${p.id}`);
    if (p.role !== undefined && !isRole(p.role)) throw new Error('Unknown figure role');
    if (p.group !== undefined) { if (!name(p.group)) throw new Error('Invalid figure group'); groups.add(p.group); }
  }
  if (1 + ids.size + groups.size > FIGURE_LIMITS.nodes) throw new Error('figure has too many parts; simplify or split it');
  for (const p of d.paths) {
    if (!Array.isArray(p.points) || p.points.length < 4 || p.points.length % 2 || p.points.length > FIGURE_LIMITS.points * 2 || !p.points.every(finite)) throw new Error('figure paths need finite, bounded [x,y] polylines');
    if (p.strokeWidth !== undefined && !positive(p.strokeWidth)) throw new Error('Invalid figure stroke width');
    for (const k of ['closed', 'fill', 'hole'] as const) if (p[k] !== undefined && typeof p[k] !== 'boolean') throw new Error(`Invalid figure ${k}`);
  }
  for (const l of d.labels) if (!finite(l.x) || !finite(l.y) || typeof l.text !== 'string' || (l.size !== undefined && !positive(l.size))) throw new Error('Invalid figure label');
  return d;
}

/** Bind already loaded JSON assets; the engine itself never reads files. */
export function figureKitWithAssets(assets: Record<string, unknown> = {}): Kit {
  return {
    name: 'figure',
    docs: { figure: '`figure f spec={width,height,paths,labels}` rebuilds vectors. Parts: f.path.ID, f.label.ID, f.group.ID; draw, point or transform each.' },
    kinds: { figure(n, ctx) {
      if (!featureEnabled('rebuiltFigures', ctx.features)) throw new Error('rebuiltFigures feature is disabled');
      const data = n.data ?? {};
      let raw = data.spec ?? (data.asset !== undefined ? assets[String(data.asset)] : data.data ?? data);
      if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { throw new Error('figure spec must be valid JSON'); } }
      const d = validateFigure(raw);
      const surface = typeof data.surface === 'string' && ctx.theme.colors[data.surface] ? data.surface : 'paper';
      const look = (role: Role) => roleLook(ctx.theme, role, surface);
      const ink = (role: Role) => {
        const color = look(role).color ?? inkOn(ctx.theme, surface);
        return colorOf(ctx.theme, readability(ctx.theme, color, surface) >= 3 ? color : inkOn(ctx.theme, surface))!;
      };
      const out: NodeSpec[] = [{ id: n.id, kind: 'group', parent: n.parent, props: n.props }];
      const groups = new Set([...d.paths, ...d.labels].flatMap(p => p.group ? [p.group] : []));
      for (const g of groups) out.push({ id: `${n.id}.group.${g}`, kind: 'group', parent: n.id });
      const parent = (p: FigurePart) => p.group ? `${n.id}.group.${p.group}` : n.id;
      for (const p of d.paths) {
        const role = p.role ?? 'body';
        out.push({ id: `${n.id}.path.${p.id}`, kind: 'path', parent: parent(p), props: {
          points: p.points, closed: p.closed ? 1 : 0, role,
          stroke: p.hole ? 'none' : ink(role), fill: p.fill ? (p.hole ? colorOf(ctx.theme, surface)! : ink(role)) : 'none',
          strokeWidth: (p.strokeWidth ?? Math.max(1, Math.min(d.width, d.height) / 180)) * (look(role).stroke ?? 1),
        } });
      }
      for (const l of d.labels) {
        const role = l.role ?? 'label', style = look(role);
        out.push({ id: `${n.id}.label.${l.id}`, kind: 'text', parent: parent(l), props: {
          x: l.x, y: l.y, text: style.case === 'upper' ? l.text.toUpperCase() : l.text, role, color: ink(role),
          size: l.size ?? (style.size ?? 0.046) * Math.min(d.width, d.height), weight: style.weight ?? 400,
          font: ctx.theme.fonts[style.font ?? 'body'] ?? ctx.theme.fonts.body,
        } });
      }
      return out;
    } },
  };
}
export const figureKit: Kit = figureKitWithAssets();
