// 2.5D isometric CAD & architectural primitives built on geometry.ts and drafting.ts:
// true isometric solids & stacked assemblies with altitude-scaled ground shadows (`iso`),
// live cross-section cutaways with diagonal architectural cross-hatch (`cutaway`),
// 45-degree elbow engineering callouts (`leader`), and animated 2.5D signal paths (`conduit`).
import { EASES } from "../core/ease.ts";
import type { Behavior, CompileContext, Ease, Kit, NodeSpec, Props, Theme } from "../core/types.ts";
import { estimate } from "../language/layout.ts";
import { ISO_ANGLE, ISO_PITCH, isoAxes, isoBoxFaces, isoExtrude, isoProject, isoSolid, toFlat, toPts, walker, type IsoSolid, type Pt, type Vec3 } from "../motion/geometry.ts";
import { decompose, type Mat } from "../motion/matrix.ts";
import { anticipateMove, toward } from "../motion/moves.ts";
import { TRANSFORMS } from "../motion/transforms.ts";
import { num, over, str } from "../motion/util.ts";
import { blend, contrast } from "../style/color.ts";
import { circle } from "./shapes.ts";

// ---------------------------------------------------------------------------------------------------------------------
// Types & part name helpers

export type IsoLayerItem = {
  name?: string;
  w?: number;
  h?: number;
  d?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  hidden?: boolean | number;
  fasteners?: boolean | number;
  label?: string;
  labelOn?: "top" | "front" | "side" | "screen";
  labelSize?: number;
  labelColor?: string;
  profile?: number[] | Pt[];
  depth?: number;
};

export type IsoData = {
  w?: number;
  h?: number;
  d?: number;
  elevation?: number;
  angle?: number;
  pitch?: number;
  fill?: string;
  color?: string;
  stroke?: string;
  strokeWidth?: number;
  hidden?: boolean | number;
  fasteners?: boolean | number;
  shadow?: boolean | number;
  profile?: number[] | Pt[];
  depth?: number;
  layers?: IsoLayerItem[];
  gap?: number;
  label?: string;
  labelOn?: "top" | "front" | "side" | "screen";
  labelSize?: number;
  labelColor?: string;
};

export type CutawayCore = {
  w?: number;
  h?: number;
  d?: number;
  fill?: string;
  label?: string;
};

export type CutawayData = {
  w?: number;
  h?: number;
  d?: number;
  p?: number;
  progress?: number;
  at?: number;
  axis?: "x" | "y" | "z";
  wall?: number;
  angle?: number;
  pitch?: number;
  fill?: string;
  color?: string;
  coreFill?: string;
  sectionFill?: string;
  hatchColor?: string;
  hatchSpacing?: number;
  stroke?: string;
  strokeWidth?: number;
  elevation?: number;
  shadow?: boolean | number;
  hollow?: boolean | number;
  core?: CutawayCore;
  label?: string;
};

export type LeaderSide = "tr" | "tl" | "br" | "bl" | "right" | "left" | "up-right" | "up-left" | "down-right" | "down-left";
export type LeaderEnd = "dot" | "tick" | "arrow";

export type LeaderData = {
  from?: Pt | Vec3;
  point?: Vec3;
  tx?: number;
  ty?: number;
  side?: LeaderSide;
  dir?: LeaderSide;
  rise?: number;
  elbow?: number;
  shelf?: number;
  label?: string;
  text?: string;
  font?: string;
  sub?: string;
  end?: LeaderEnd;
  terminal?: LeaderEnd;
  size?: number;
  stroke?: string;
  color?: string;
  strokeWidth?: number;
  angle?: number;
  pitch?: number;
  margin?: number;
  clamp?: boolean | number;
};

export type ConduitData = {
  points?: Vec3[] | number[];
  waypoints?: Vec3[] | number[];
  angle?: number;
  pitch?: number;
  stroke?: string;
  color?: string;
  pulseColor?: string;
  strokeWidth?: number;
  pulseWidth?: number;
  baseOpacity?: number;
  dash?: number[];
  p?: number;
  progress?: number;
  tail?: number;
  glow?: number;
  terminals?: boolean | number;
};

export const isoPart = {
  body: (id: string) => `${id}.body`,
  shadow: (id: string) => `${id}.shadow`,
  face: (id: string, name: string) => `${id}.face.${name}`,
  edge: (id: string, k: number) => `${id}.edge.${k}`,
  silhouette: (id: string, k: number) => `${id}.silhouette.${k}`,
  hidden: (id: string, k: number) => `${id}.hidden.${k}`,
  layer: (id: string, name: string) => `${id}.${name}`,
  label: (id: string) => `${id}.label`,
  section: (id: string) => `${id}.section`,
  sectionWall: (id: string) => `${id}.section.wall`,
  sectionHatch: (id: string) => `${id}.section.hatch`,
  sectionBorder: (id: string) => `${id}.section.border`,
  coreSection: (id: string) => `${id}.coreSection`,
  coreHatch: (id: string) => `${id}.coreSection.hatch`,
  leaderLine: (id: string) => `${id}.line`,
  leaderTerminal: (id: string) => `${id}.terminal`,
  leaderLabel: (id: string) => `${id}.label`,
  conduitTrace: (id: string) => `${id}.trace`,
  conduitHead: (id: string) => `${id}.head`,
  conduitHalo: (id: string) => `${id}.headHalo`,
  conduitTail: (id: string, k: number) => `${id}.tail.${k}`,
};

// ---------------------------------------------------------------------------------------------------------------------
// Pure math, shading, shadow & hatch helpers

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const round2 = (v: number) => Math.round(v * 100) / 100;
const truthy = (v: unknown) => v === true || v === 1 || v === "1" || v === "true";
const finite = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

function resolveColor(theme: Theme, value: unknown, fallback: string): string {
  const name = typeof value === "string" && value.trim() ? value.trim() : fallback;
  if (name === "none" || name === "transparent") return name;
  return theme.colors[name] ?? name;
}

const isHex = (c: string) => /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c);

/** Distinct sunlit top, shaded left, and deep right face color from a 0..1 face shade value. */
export function shadeHex(base: string, shade: number): string {
  if (!isHex(base)) return base;
  const s = clamp01(shade);
  if (s >= 0.8) {
    const lift = ((s - 0.8) / 0.2) * 0.28;
    return blend(base, "#ffffff", lift);
  }
  const drop = ((0.8 - s) / 0.8) * 0.62;
  return blend(base, "#0a0e14", drop);
}

/** Subtle planar gradient across an isometric face so every plane reads as lit architectural mass. */
function faceGradient(base: string, shade: number, angleDeg = 135): string {
  const mid = shadeHex(base, shade);
  if (!isHex(mid)) return mid;
  const lit = blend(mid, "#ffffff", 0.08);
  const deep = blend(mid, "#0a0e14", 0.08);
  return `linear(${angleDeg}, ${lit} 0, ${deep} 1)`;
}

function readableOnFace(faceBg: string, theme: Theme): string {
  const ink = resolveColor(theme, "ink", "#111111");
  const paper = resolveColor(theme, "paper", "#ffffff");
  const cInk = isHex(ink) && isHex(faceBg) ? contrast(ink, faceBg) : 0;
  const cPaper = isHex(paper) && isHex(faceBg) ? contrast(paper, faceBg) : 0;
  if (Math.max(cInk, cPaper) >= 3.2) return cInk >= cPaper ? ink : paper;
  if (!isHex(faceBg)) return ink;
  return contrast("#ffffff", faceBg) >= contrast("#111111", faceBg) ? "#ffffff" : "#111111";
}

function svgPoly(pts: Pt[], closed = true): string {
  if (!pts.length) return "";
  return `${pts.map(([x, y], i) => `${i ? "L" : "M"}${round2(x)} ${round2(y)}`).join(" ")}${closed ? " Z" : ""}`;
}

/** Altitude-scaled soft ambient drop shadow parameters on the ground plane. */
export function isoShadowProps(altitude: number, onGround = true): { dx: number; dy: number; scale: number; blur: number; opacity: number } {
  const alt = Math.max(0, altitude);
  if (alt <= 1e-4) return { dx: 0, dy: 0, scale: 1, blur: 0, opacity: 0 };
  const t = clamp01(alt / 220);
  // Light comes from upper-left, casting a subtle down-right offset on the ground plane.
  const shift = onGround ? 1 : 0.35;
  const dx = round2(alt * 0.13 * shift);
  const dy = round2(alt * 0.07 * shift);
  const scale = round2(onGround ? 1.02 + 0.24 * t : 0.94 + 0.06 * t);
  const blur = round2(onGround ? 3.5 + 16 * t : 2.5 + 10 * t);
  const opacity = round2(onGround ? Math.max(0.14, 0.34 - 0.17 * t) : Math.max(0.12, 0.28 - 0.12 * t));
  return { dx, dy, scale, blur, opacity };
}

/**
 * Exact scanline-clipped diagonal architectural cross-hatch path (`d`) inside `outer`,
 * optionally excluding an interior `hole` polygon (even-odd scanline pairing).
 */
export function crossHatchPath(outer: Pt[], hole: Pt[] | undefined, spacing = 10, angleDeg = -45): string {
  if (outer.length < 3) return "";
  const step = Math.max(3, spacing);
  const rad = (angleDeg * Math.PI) / 180;
  const [c, s] = [Math.cos(rad), Math.sin(rad)];
  const toRot = ([x, y]: Pt): Pt => [x * c + y * s, -x * s + y * c];
  const fromRot = ([x, y]: Pt): Pt => [x * c - y * s, x * s + y * c];
  const rings = [outer.map(toRot), ...(hole && hole.length >= 3 ? [hole.map(toRot)] : [])];
  const ys = rings[0]!.map((p) => p[1]);
  const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];
  const segs: string[] = [];
  for (let row = Math.ceil(minY / step); row * step <= maxY; row++) {
    const y = row * step;
    const hits: number[] = [];
    for (const poly of rings) {
      for (let i = 0; i < poly.length; i++) {
        const [a, b] = [poly[i]!, poly[(i + 1) % poly.length]!];
        if ((a[1] <= y) !== (b[1] <= y)) {
          hits.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
        }
      }
    }
    hits.sort((a, b) => a - b);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      if (hits[i + 1]! - hits[i]! < 1.2) continue;
      const [p0, p1] = [fromRot([hits[i]!, y]), fromRot([hits[i + 1]!, y])];
      segs.push(`M${round2(p0[0])} ${round2(p0[1])} L${round2(p1[0])} ${round2(p1[1])}`);
    }
  }
  return segs.join(" ");
}

function zScaleOf(pitchDeg: number): number {
  return Math.sin((pitchDeg * Math.PI) / 180);
}

function isoFacePose(on: "top" | "front" | "side" | "screen", w: number, h: number, d: number, angleDeg: number, pitchDeg: number): Props {
  const axes = isoAxes(angleDeg, pitchDeg);
  if (on === "screen") {
    const [x, y] = isoProject(0, 0, h, angleDeg, pitchDeg);
    return { x: round2(x), y: round2(y), rotate: 0, skew: 0, scaleX: 1, scaleY: 1 };
  }
  const [u, v, pt]: [Pt, Pt, Pt] =
    on === "top" ? [axes.x, axes.y, isoProject(0, 0, h, angleDeg, pitchDeg)]
    : on === "front" ? [axes.x, [-axes.z[0], -axes.z[1]], isoProject(0, d / 2, h / 2, angleDeg, pitchDeg)]
    : [[-axes.y[0], -axes.y[1]], [-axes.z[0], -axes.z[1]], isoProject(w / 2, 0, h / 2, angleDeg, pitchDeg)];
  const dec = decompose([u[0], u[1], v[0], v[1], pt[0], pt[1]] as Mat);
  return { x: round2(dec.x), y: round2(dec.y), rotate: round2(dec.rotate), skew: round2(dec.skew), scaleX: round2(dec.scaleX), scaleY: round2(dec.scaleY) };
}

function parseProfile(raw: number[] | Pt[] | undefined): Pt[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  if (typeof raw[0] === "number") return toPts(raw as number[]);
  return (raw as Pt[]).filter((p) => Array.isArray(p) && p.length >= 2).map((p) => [Number(p[0]), Number(p[1])] as Pt);
}

function shadowFootprint(w: number, d: number, profile: Pt[] | undefined, depth: number, angleDeg: number, pitchDeg: number): Pt[] {
  if (profile && profile.length >= 3) {
    const xs = profile.map((p) => p[0]);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = depth >= 0 ? [-depth, 0] : [0, -depth];
    return [
      isoProject(x0, y0, 0, angleDeg, pitchDeg),
      isoProject(x1, y0, 0, angleDeg, pitchDeg),
      isoProject(x1, y1, 0, angleDeg, pitchDeg),
      isoProject(x0, y1, 0, angleDeg, pitchDeg),
    ];
  }
  return [
    isoProject(-w / 2, -d / 2, 0, angleDeg, pitchDeg),
    isoProject(w / 2, -d / 2, 0, angleDeg, pitchDeg),
    isoProject(w / 2, d / 2, 0, angleDeg, pitchDeg),
    isoProject(-w / 2, d / 2, 0, angleDeg, pitchDeg),
  ];
}

function buildShadowNode(id: string, parent: string, footprint: Pt[], altitude: number, offsetY: number, z: number, forceShadow: boolean, onGround = true): NodeSpec {
  const effectiveAlt = altitude > 0 ? altitude : forceShadow ? 14 : 0;
  const s = isoShadowProps(effectiveAlt, onGround);
  const active = effectiveAlt > 0;
  return {
    id,
    kind: "path",
    parent,
    props: {
      points: toFlat(footprint).map(round2),
      closed: 1,
      // Constant gradient bypasses StyledPath hatching/wobble so the ground shadow renders silky smooth in every style.
      fill: "linear(0, #000000 0, #000000 1)",
      stroke: "none",
      x: s.dx,
      y: round2(offsetY + s.dy),
      scaleX: s.scale,
      scaleY: s.scale,
      blur: s.blur,
      opacity: active ? s.opacity : 0,
      z,
    },
  };
}

function buildSolidNodes(
  prefix: string,
  parent: string,
  solid: IsoSolid,
  opts: {
    fillHex: string;
    strokeHex: string;
    strokeWidth: number;
    showHidden: boolean;
    fasteners?: boolean;
    label?: string;
    labelOn: "top" | "front" | "side" | "screen";
    labelSize?: number;
    labelColor?: string;
    w: number;
    h: number;
    d: number;
    angle: number;
    pitch: number;
  },
  theme: Theme,
): NodeSpec[] {
  const out: NodeSpec[] = [];
  const filled = opts.fillHex !== "none" && opts.fillHex !== "transparent";

  // 1. Front-facing shaded faces in exact painter's order.
  const facing = solid.faces.filter((f) => f.facing);
  facing.forEach((f, idx) => {
    const gradAngle = f.name === "top" ? 135 : f.name === "right" ? 115 : 65;
    out.push({
      id: isoPart.face(prefix, f.name),
      kind: "path",
      parent,
      props: {
        points: toFlat(f.pts).map(round2),
        closed: 1,
        fill: filled ? faceGradient(opts.fillHex, f.shade, gradAngle) : "none",
        stroke: "none",
        z: 1 + idx * 0.01,
      },
    });
  });

  // 2. Optional dashed hidden back edges.
  if (opts.showHidden) {
    let hk = 0;
    for (const e of solid.edges) {
      for (const seg of e.hidden) {
        if (seg.length < 2) continue;
        out.push({
          id: isoPart.hidden(prefix, hk++),
          kind: "path",
          parent,
          props: {
            points: toFlat(seg).map(round2),
            fill: "none",
            stroke: opts.strokeHex,
            strokeWidth: round2(Math.max(1, opts.strokeWidth * 0.65)),
            dash: [6, 5],
            lineCap: "butt",
            opacity: 0.38,
            z: 2,
          },
        });
      }
    }
  }

  // 3. Crisp architectural interior creases & outer silhouette edges.
  let ek = 0;
  let sk = 0;
  for (const e of solid.edges) {
    for (const seg of e.visible) {
      if (seg.length < 2) continue;
      const isSil = e.silhouette;
      out.push({
        id: isSil ? isoPart.silhouette(prefix, sk++) : isoPart.edge(prefix, ek++),
        kind: "path",
        parent,
        props: {
          points: toFlat(seg).map(round2),
          fill: "none",
          stroke: opts.strokeHex,
          strokeWidth: round2(isSil ? opts.strokeWidth : Math.max(1, opts.strokeWidth * 0.72)),
          lineCap: "round",
          lineJoin: "round",
          z: isSil ? 4 : 3,
        },
      });
    }
  }

  // Recessed mounting panel and four slotted screw heads lie in the top plane.
  // Profiles have their own topology, so only rectangular solids opt into this geometry.
  if (opts.fasteners) {
    const { w, d, h, angle, pitch } = opts;
    const inset = Math.min(w, d) * 0.15;
    const project = (x: number, y: number) => isoProject(x, y, h, angle, pitch);
    const path = (id: string, points: Pt[], extra: Props = {}) => out.push({ id: `${prefix}.${id}`, kind: "path", parent,
      props: { points: toFlat(points).map(round2), fill: "none", stroke: opts.strokeHex, strokeWidth: 1.5, z: 4.5, ...extra } });
    path("recess", [[-w/2+inset,-d/2+inset],[w/2-inset,-d/2+inset],[w/2-inset,d/2-inset],[-w/2+inset,d/2-inset],[-w/2+inset,-d/2+inset]].map(([x,y]) => project(x!,y!)), { opacity: 0.65 });
    const r = Math.min(w, d) * 0.026;
    for (const [i, [x,y]] of [[-1,-1],[1,-1],[1,1],[-1,1]].entries()) {
      const cx = x! * (w/2-inset*0.48), cy = y! * (d/2-inset*0.48);
      path(`fastener.${i}.rim`, Array.from({length:25}, (_,j) => project(cx+r*Math.cos(j*Math.PI/12), cy+r*Math.sin(j*Math.PI/12))), { closed: 1 });
      path(`fastener.${i}.slot`, [project(cx-r*0.65,cy), project(cx+r*0.65,cy)]);
    }
  }

  // 4. Optional label projected onto the chosen face.
  if (opts.label !== undefined && opts.label !== "") {
    const faceRef = facing.find((f) => (opts.labelOn === "side" ? f.name === "right" : opts.labelOn === "front" ? f.name === "front" : f.name === "top")) ?? facing[0];
    const bgHex = filled && faceRef ? shadeHex(opts.fillHex, faceRef.shade) : resolveColor(theme, "paper", "#ffffff");
    const color = opts.labelColor ? resolveColor(theme, opts.labelColor, opts.strokeHex) : readableOnFace(bgHex, theme);
    const size = opts.labelSize ?? Math.max(14, Math.min(opts.w, opts.d) * 0.17);
    const pose = isoFacePose(opts.labelOn, opts.w, opts.h, opts.d, opts.angle, opts.pitch);
    out.push({
      id: isoPart.label(prefix),
      kind: "text",
      parent,
      props: { text: opts.label, size: round2(size), color, weight: 600, ...pose, z: 5 },
    });
  }

  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kind 1: `iso` — true 2.5D isometric solid or stacked assembly

function expandIso(node: NodeSpec, ctx: CompileContext): NodeSpec[] {
  const d = (node.data ?? {}) as IsoData;
  const angle = finite(d.angle, ISO_ANGLE);
  const pitch = finite(d.pitch, ISO_PITCH);
  const zScale = zScaleOf(pitch);
  const defaultFill = d.fill ?? d.color ?? (ctx.theme.colors.highlight ? "highlight" : "accent");
  const baseFill = resolveColor(ctx.theme, defaultFill, "#5a82a6");
  const strokeHex = resolveColor(ctx.theme, d.stroke, "ink");
  const strokeWidth = finite(d.strokeWidth, 2.5);
  const showHidden = truthy(d.hidden);
  const forceShadow = truthy(d.shadow);
  const disableShadow = d.shadow === false || d.shadow === 0;
  const elevation = Math.max(0, finite(d.elevation, 0));

  // Stacked assembly: direct children of `node.id` are ONLY the layer groups so `explode`/`reassemble` work directly.
  if (Array.isArray(d.layers) && d.layers.length > 0) {
    const gap = Math.max(0, finite(d.gap, 0));
    const sharedW = finite(d.w, 180);
    const sharedD = finite(d.d, 140);
    const sharedH = finite(d.h, 36);
    const out: NodeSpec[] = [{ id: node.id, kind: "group", parent: node.parent, props: { ...(node.props ?? {}), isoZScale: zScale } }];
    const seen = new Set<string>();
    let curElev = elevation;
    d.layers.forEach((layer, i) => {
      const name = layer.name ?? String(i);
      if (seen.has(name)) throw new Error(`iso ${node.id} has duplicate layer name "${name}"`);
      seen.add(name);
      const lw = finite(layer.w, sharedW);
      const ld = finite(layer.d, sharedD);
      const lh = finite(layer.h, sharedH);
      const profile = parseProfile(layer.profile);
      const depth = finite(layer.depth, ld);
      const solid = profile ? isoExtrude(profile, depth, angle, pitch) : isoBoxFaces(lw, lh, ld, angle, pitch);
      const lFill = resolveColor(ctx.theme, layer.fill ?? defaultFill, baseFill);
      const lStroke = resolveColor(ctx.theme, layer.stroke, strokeHex);
      const lStrokeW = finite(layer.strokeWidth, strokeWidth);
      const lHidden = layer.hidden !== undefined ? truthy(layer.hidden) : showHidden;
      const layerId = isoPart.layer(node.id, name);
      const liftY = round2(curElev * zScale);
      const shadowAlt = i === 0 ? curElev : gap;
      const shadowOffsetY = i === 0 ? liftY : round2(gap * zScale);
      out.push({
        id: layerId,
        kind: "group",
        parent: node.id,
        props: { x: 0, y: -liftY, z: i, isoH: lh, isoZScale: zScale, isoElev: curElev },
      });
      if (!disableShadow) {
        const foot = shadowFootprint(lw, ld, profile, depth, angle, pitch);
        out.push(buildShadowNode(isoPart.shadow(layerId), layerId, foot, shadowAlt, shadowOffsetY, -1, forceShadow && i === 0, i === 0));
      }
      out.push(
        ...buildSolidNodes(
          layerId,
          layerId,
          solid,
          {
            fillHex: lFill,
            strokeHex: lStroke,
            strokeWidth: lStrokeW,
            showHidden: lHidden,
            fasteners: !profile && truthy(layer.fasteners ?? d.fasteners),
            label: layer.label,
            labelOn: layer.labelOn ?? d.labelOn ?? "top",
            labelSize: layer.labelSize,
            labelColor: layer.labelColor,
            w: lw,
            h: lh,
            d: ld,
            angle,
            pitch,
          },
          ctx.theme,
        ),
      );
      curElev += lh + gap;
    });
    return out;
  }

  // Single 2.5D solid (box or extruded profile).
  const w = finite(d.w, 180);
  const h = finite(d.h, 80);
  const depthArg = finite(d.d, 140);
  const profile = parseProfile(d.profile);
  const extDepth = finite(d.depth, depthArg);
  const solid = profile ? isoExtrude(profile, extDepth, angle, pitch) : isoBoxFaces(w, h, depthArg, angle, pitch);
  if (!solid.faces.length) throw new Error(`iso ${node.id} produced an empty solid; check w, h, d or profile`);

  const liftY = round2(elevation * zScale);
  const bodyId = isoPart.body(node.id);
  const out: NodeSpec[] = [{ id: node.id, kind: "group", parent: node.parent, props: { ...(node.props ?? {}), isoZScale: zScale, isoH: h } }];
  if (!disableShadow) {
    const foot = shadowFootprint(w, depthArg, profile, extDepth, angle, pitch);
    out.push(buildShadowNode(isoPart.shadow(node.id), node.id, foot, elevation, 0, -10, forceShadow, true));
  }
  out.push({ id: bodyId, kind: "group", parent: node.id, props: { x: 0, y: -liftY, z: 0 } });
  out.push(
    ...buildSolidNodes(
      node.id,
      bodyId,
      solid,
      {
        fillHex: baseFill,
        strokeHex,
        strokeWidth,
        showHidden,
        fasteners: !profile && truthy(d.fasteners),
        label: d.label,
        labelOn: d.labelOn ?? "top",
        labelSize: d.labelSize,
        labelColor: d.labelColor,
        w,
        h,
        d: depthArg,
        angle,
        pitch,
      },
      ctx.theme,
    ),
  );
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kind 2: `cutaway` — live cross-section sweep with diagonal architectural cross-hatch

type CutawayGeom = {
  cutCoord: number;
  active: boolean;
  axisVec: Pt;
  shellFaces: { name: string; pts: Pt[]; shade: number }[];
  uncutFace: { pts: Pt[]; shade: number };
  shellEdges: Pt[][];
  ghostEdges: Pt[][];
  cavityFaces: { name: string; pts: Pt[]; shade: number }[];
  coreFaces: { name: string; pts: Pt[]; shade: number }[];
  coreEdges: Pt[][];
  coreVisible: boolean;
  coreSliced: boolean;
  sectionPos: Pt;
  outerRingLocal: Pt[];
  innerRingLocal: Pt[];
  coreRingLocal: Pt[];
};

type ResolvedCutaway = {
  w: number;
  h: number;
  d: number;
  axis: "x" | "y" | "z";
  wall: number;
  angle: number;
  pitch: number;
  hollow: boolean;
  cw: number;
  ch: number;
  cd: number;
  hatchSpacing: number;
};

function resolveCutawayConfig(d: CutawayData): ResolvedCutaway {
  const w = Math.max(40, finite(d.w, 220));
  const h = Math.max(40, finite(d.h, 140));
  const depth = Math.max(40, finite(d.d, 160));
  const axis = (d.axis === "y" || d.axis === "z" ? d.axis : "x") as "x" | "y" | "z";
  const maxWall = Math.min(w, h, depth) * 0.34;
  const wall = Math.max(6, Math.min(maxWall, finite(d.wall, Math.min(w, h, depth) * 0.14)));
  const angle = finite(d.angle, ISO_ANGLE);
  const pitch = finite(d.pitch, ISO_PITCH);
  const hollow = truthy(d.hollow);
  const clearance = Math.max(8, wall * 0.7);
  const cw = Math.max(16, Math.min(w - wall * 2 - 4, finite(d.core?.w, w - wall * 2 - clearance * 2)));
  const ch = Math.max(16, Math.min(h - wall * 2 - 4, finite(d.core?.h, h - wall * 2 - clearance * 2)));
  const cd = Math.max(16, Math.min(depth - wall * 2 - 4, finite(d.core?.d, depth - wall * 2 - clearance * 2)));
  const hatchSpacing = Math.max(4, finite(d.hatchSpacing, 9));
  return { w, h, d: depth, axis, wall, angle, pitch, hollow, cw, ch, cd, hatchSpacing };
}

function boxSolidAt(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, angle: number, pitch: number): IsoSolid {
  if (x1 <= x0 + 1e-4 || y1 <= y0 + 1e-4 || z1 <= z0 + 1e-4) return { faces: [], edges: [] };
  return isoSolid(
    [
      { name: "top", normal: [0, 0, 1], world: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
      { name: "bottom", normal: [0, 0, -1], world: [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]] },
      { name: "right", normal: [1, 0, 0], world: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]] },
      { name: "left", normal: [-1, 0, 0], world: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]] },
      { name: "front", normal: [0, 1, 0], world: [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]] },
      { name: "back", normal: [0, -1, 0], world: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] },
    ],
    angle,
    pitch,
  );
}

function cutawayGeometry(cfg: ResolvedCutaway, pIn: number): CutawayGeom {
  const p = clamp01(pIn);
  const { w, h, d, axis, wall, angle, pitch, hollow, cw, ch, cd } = cfg;
  const proj = (x: number, y: number, z: number) => isoProject(x, y, z, angle, pitch);
  const axes = isoAxes(angle, pitch);
  const [x0, x1Full, y0, y1Full, z0, z1Full] = [-w / 2, w / 2, -d / 2, d / 2, 0, h];
  const [ix0, ix1Full, iy0, iy1Full, iz0, iz1Full] = [x0 + wall, x1Full - wall, y0 + wall, y1Full - wall, z0 + wall, z1Full - wall];
  const [cx0, cx1Full, cy0, cy1Full, cz0, cz1Full] = [-cw / 2, cw / 2, -cd / 2, cd / 2, (h - ch) / 2, (h + ch) / 2];

  const span = axis === "x" ? w - wall : axis === "y" ? d - wall : h - wall;
  const maxCoord = axis === "x" ? x1Full : axis === "y" ? y1Full : z1Full;
  const cutCoord = maxCoord - p * span;
  const active = p > 0.005;
  const cutFaceName = axis === "x" ? "right" : axis === "y" ? "front" : "top";
  const axisVec = axis === "x" ? axes.x : axis === "y" ? axes.y : axes.z;
  const sectionPos: Pt = [round2(axisVec[0] * cutCoord), round2(axisVec[1] * cutCoord)];

  // Remaining shell bounds.
  const sx1 = axis === "x" ? cutCoord : x1Full;
  const sy1 = axis === "y" ? cutCoord : y1Full;
  const sz1 = axis === "z" ? cutCoord : z1Full;
  const rem = boxSolidAt(x0, sx1, y0, sy1, z0, sz1, angle, pitch);
  const full = boxSolidAt(x0, x1Full, y0, y1Full, z0, z1Full, angle, pitch);
  const uncutFound = full.faces.find((f) => f.name === cutFaceName) ?? full.faces[0]!;
  const shellFaces = rem.faces.filter((f) => f.facing && f.name !== cutFaceName).map((f) => ({ name: f.name, pts: f.pts, shade: f.shade }));

  // Exterior shell visible edges (always stable count by collecting outer solid edges on the remaining shell).
  const shellEdges: Pt[][] = [];
  for (const e of rem.edges) {
    for (const seg of e.visible) if (seg.length >= 2) shellEdges.push(seg);
  }

  // Ghost dashed edges of the full original housing volume.
  const ghostEdges: Pt[][] = [];
  for (const e of full.edges) {
    for (const seg of e.visible) if (seg.length >= 2) ghostEdges.push(seg);
  }

  // Interior cavity visible back-walls (floor iz0, back-right iy0, back-left ix0), clipped to the cut plane.
  const cavX1 = axis === "x" ? Math.max(ix0, cutCoord) : ix1Full;
  const cavY1 = axis === "y" ? Math.max(iy0, cutCoord) : iy1Full;
  const cavZ1 = axis === "z" ? Math.max(iz0, cutCoord) : iz1Full;
  const cavityFaces: { name: string; pts: Pt[]; shade: number }[] = [
    { name: "floor", shade: 0.42, pts: [proj(ix0, iy0, iz0), proj(cavX1, iy0, iz0), proj(cavX1, cavY1, iz0), proj(ix0, cavY1, iz0)] },
    { name: "backY", shade: 0.3, pts: [proj(ix0, iy0, iz0), proj(cavX1, iy0, iz0), proj(cavX1, iy0, cavZ1), proj(ix0, iy0, cavZ1)] },
    { name: "backX", shade: 0.22, pts: [proj(ix0, iy0, iz0), proj(ix0, cavY1, iz0), proj(ix0, cavY1, cavZ1), proj(ix0, iy0, cavZ1)] },
  ];

  // Interior core (optional), clipped to the cut plane.
  const coreX1 = axis === "x" ? Math.min(cx1Full, cutCoord) : cx1Full;
  const coreY1 = axis === "y" ? Math.min(cy1Full, cutCoord) : cy1Full;
  const coreZ1 = axis === "z" ? Math.min(cz1Full, cutCoord) : cz1Full;
  const coreVisible = !hollow && active && coreX1 > cx0 + 1 && coreY1 > cy0 + 1 && coreZ1 > cz0 + 1;
  const coreSliced =
    coreVisible &&
    (axis === "x" ? cutCoord < cx1Full - 0.5 && cutCoord > cx0 + 0.5
      : axis === "y" ? cutCoord < cy1Full - 0.5 && cutCoord > cy0 + 0.5
      : cutCoord < cz1Full - 0.5 && cutCoord > cz0 + 0.5);

  const coreSolid = coreVisible ? boxSolidAt(cx0, coreX1, cy0, coreY1, cz0, coreZ1, angle, pitch) : boxSolidAt(cx0, cx1Full, cy0, cy1Full, cz0, cz1Full, angle, pitch);
  const coreFaces = coreSolid.faces.filter((f) => f.facing).map((f) => ({ name: f.name, pts: f.pts, shade: f.shade }));
  const coreEdges: Pt[][] = [];
  for (const e of coreSolid.edges) {
    for (const seg of e.visible) if (seg.length >= 2) coreEdges.push(seg);
  }

  // Cut-plane local cross-section rings (at coordinate 0 along the cut axis; the section group translates by `sectionPos`!).
  const outerRingLocal: Pt[] =
    axis === "x" ? [proj(0, y0, z0), proj(0, y1Full, z0), proj(0, y1Full, z1Full), proj(0, y0, z1Full)]
    : axis === "y" ? [proj(x0, 0, z0), proj(x1Full, 0, z0), proj(x1Full, 0, z1Full), proj(x0, 0, z1Full)]
    : [proj(x0, y0, 0), proj(x1Full, y0, 0), proj(x1Full, y1Full, 0), proj(x0, y1Full, 0)];

  const throughCavity = axis === "x" ? cutCoord > ix0 && cutCoord < ix1Full : axis === "y" ? cutCoord > iy0 && cutCoord < iy1Full : cutCoord > iz0 && cutCoord < iz1Full;
  const innerRingLocal: Pt[] = !throughCavity ? [] :
    axis === "x" ? [proj(0, iy0, iz0), proj(0, iy1Full, iz0), proj(0, iy1Full, iz1Full), proj(0, iy0, iz1Full)]
    : axis === "y" ? [proj(ix0, 0, iz0), proj(ix1Full, 0, iz0), proj(ix1Full, 0, iz1Full), proj(ix0, 0, iz1Full)]
    : [proj(ix0, iy0, 0), proj(ix1Full, iy0, 0), proj(ix1Full, iy1Full, 0), proj(ix0, iy1Full, 0)];

  const coreRingLocal: Pt[] =
    axis === "x" ? [proj(0, cy0, cz0), proj(0, cy1Full, cz0), proj(0, cy1Full, cz1Full), proj(0, cy0, cz1Full)]
    : axis === "y" ? [proj(cx0, 0, cz0), proj(cx1Full, 0, cz0), proj(cx1Full, 0, cz1Full), proj(cx0, 0, cz1Full)]
    : [proj(cx0, cy0, 0), proj(cx1Full, cy0, 0), proj(cx1Full, cy1Full, 0), proj(cx0, cy1Full, 0)];

  return {
    cutCoord,
    active,
    axisVec,
    shellFaces,
    uncutFace: { pts: uncutFound.pts, shade: uncutFound.shade },
    shellEdges,
    ghostEdges,
    cavityFaces,
    coreFaces,
    coreEdges,
    coreVisible,
    coreSliced,
    sectionPos,
    outerRingLocal,
    innerRingLocal,
    coreRingLocal,
  };
}

function expandCutaway(node: NodeSpec, ctx: CompileContext): NodeSpec[] {
  const d = (node.data ?? {}) as CutawayData;
  const cfg = resolveCutawayConfig(d);
  const p = clamp01(finite(d.p, finite(d.progress, typeof d.at === "number" ? d.at : 0.45)));
  const g = cutawayGeometry(cfg, p);
  const elevation = Math.max(0, finite(d.elevation, 0));
  const zScale = zScaleOf(cfg.pitch);
  const forceShadow = truthy(d.shadow);
  const disableShadow = d.shadow === false || d.shadow === 0;

  const shellFill = resolveColor(ctx.theme, d.fill ?? d.color ?? (ctx.theme.colors.highlight ? "highlight" : "accent"), "#5a82a6");
  const coreFill = resolveColor(ctx.theme, d.core?.fill ?? d.coreFill ?? "accent", "#d97706");
  const strokeHex = resolveColor(ctx.theme, d.stroke, "ink");
  const strokeWidth = finite(d.strokeWidth, 2.5);
  const sectionBase = d.sectionFill ? resolveColor(ctx.theme, d.sectionFill, shellFill) : isHex(shellFill) ? blend(shellFill, resolveColor(ctx.theme, "paper", "#ffffff"), 0.35) : shellFill;
  const hatchStroke = resolveColor(ctx.theme, d.hatchColor ?? strokeHex, strokeHex);
  const coreHatchFill = isHex(coreFill) ? blend(coreFill, resolveColor(ctx.theme, "paper", "#ffffff"), 0.28) : coreFill;
  const coreHatchStroke = isHex(coreFill) && isHex(strokeHex) ? blend(coreFill, strokeHex, 0.55) : strokeHex;

  const specJson = JSON.stringify({ cfg, shellFill, coreFill, strokeHex, strokeWidth, sectionBase, hatchStroke });
  const bodyId = isoPart.body(node.id);
  const out: NodeSpec[] = [{ id: node.id, kind: "group", parent: node.parent, props: { ...(node.props ?? {}), cutawaySpec: specJson, cutawayP: p, isoZScale: zScale } }];

  if (!disableShadow) {
    const foot = shadowFootprint(cfg.w, cfg.d, undefined, cfg.d, cfg.angle, cfg.pitch);
    out.push(buildShadowNode(isoPart.shadow(node.id), node.id, foot, elevation, 0, -10, forceShadow, true));
  }
  out.push({ id: bodyId, kind: "group", parent: node.id, props: { x: 0, y: -round2(elevation * zScale), z: 0 } });

  // 1. Subtle dashed ghost wireframe of the full original housing volume (also anchors layout bounds steadily).
  g.ghostEdges.forEach((seg, k) => {
    out.push({
      id: `${node.id}.ghost.${k}`,
      kind: "path",
      parent: bodyId,
      props: {
        points: toFlat(seg).map(round2),
        fill: "none",
        stroke: strokeHex,
        strokeWidth: round2(Math.max(1, strokeWidth * 0.55)),
        dash: [6, 5],
        lineCap: "butt",
        opacity: g.active ? 0.28 : 0,
        z: 0,
      },
    });
  });

  // 2. Interior cavity walls (recessed darker shading).
  g.cavityFaces.forEach((f, idx) => {
    out.push({
      id: `${node.id}.cavity.${f.name}`,
      kind: "path",
      parent: bodyId,
      props: {
        points: toFlat(f.pts).map(round2),
        closed: 1,
        fill: faceGradient(shellFill, f.shade, 120),
        stroke: strokeHex,
        strokeWidth: round2(Math.max(0.8, strokeWidth * 0.45)),
        opacity: g.active ? 1 : 0,
        z: 1 + idx * 0.01,
      },
    });
  });

  // 3. Interior core solid (visible inside cavity).
  g.coreFaces.forEach((f, idx) => {
    out.push({
      id: `${node.id}.core.face.${f.name}`,
      kind: "path",
      parent: bodyId,
      props: {
        points: toFlat(f.pts).map(round2),
        closed: 1,
        fill: faceGradient(coreFill, f.shade, 130),
        stroke: "none",
        opacity: g.coreVisible ? 1 : 0,
        z: 2 + idx * 0.01,
      },
    });
  });
  g.coreEdges.forEach((seg, k) => {
    out.push({
      id: `${node.id}.core.edge.${k}`,
      kind: "path",
      parent: bodyId,
      props: {
        points: toFlat(seg).map(round2),
        fill: "none",
        stroke: strokeHex,
        strokeWidth: round2(Math.max(1, strokeWidth * 0.65)),
        lineCap: "round",
        opacity: g.coreVisible ? 0.9 : 0,
        z: 2.5,
      },
    });
  });

  // Core cross-section with opposite-angle (+45 deg) diagonal hatch when the cut plane slices through the core.
  const coreSecId = isoPart.coreSection(node.id);
  const coreHatchD = crossHatchPath(g.coreRingLocal, undefined, Math.max(5, cfg.hatchSpacing * 0.85), 45);
  out.push({ id: coreSecId, kind: "group", parent: bodyId, props: { x: g.sectionPos[0], y: g.sectionPos[1], opacity: g.coreSliced ? 1 : 0, z: 2.8 } });
  out.push({
    id: `${coreSecId}.fill`,
    kind: "path",
    parent: coreSecId,
    props: { d: svgPoly(g.coreRingLocal, true), fill: coreHatchFill, stroke: "none", z: 0 },
  });
  out.push({
    id: isoPart.coreHatch(node.id),
    kind: "path",
    parent: coreSecId,
    props: { d: coreHatchD, fill: "none", stroke: coreHatchStroke, strokeWidth: 1.4, lineCap: "butt", opacity: 0.82, z: 1 },
  });
  out.push({
    id: `${coreSecId}.border`,
    kind: "path",
    parent: coreSecId,
    props: { d: svgPoly(g.coreRingLocal, true), fill: "none", stroke: strokeHex, strokeWidth: round2(strokeWidth * 0.85), lineJoin: "round", z: 2 },
  });

  // 4. Exterior remaining shell faces.
  g.shellFaces.forEach((f, idx) => {
    out.push({
      id: `${node.id}.shell.face.${f.name}`,
      kind: "path",
      parent: bodyId,
      props: {
        points: toFlat(f.pts).map(round2),
        closed: 1,
        fill: faceGradient(shellFill, f.shade, f.name === "top" ? 135 : 70),
        stroke: "none",
        z: 3 + idx * 0.01,
      },
    });
  });
  // Uncut front/right/top cap when p === 0.
  out.push({
    id: `${node.id}.shell.uncut`,
    kind: "path",
    parent: bodyId,
    props: {
      points: toFlat(g.uncutFace.pts).map(round2),
      closed: 1,
      fill: faceGradient(shellFill, g.uncutFace.shade, 115),
      stroke: "none",
      opacity: g.active ? 0 : 1,
      z: 3.5,
    },
  });

  // 5. Cut wall cross-section frame with crisp -45 deg diagonal architectural cross-hatch (translates rigidly with `sectionPos`!).
  const secId = isoPart.section(node.id);
  const ringD = `${svgPoly(g.outerRingLocal, true)} ${svgPoly(g.innerRingLocal, true)}`;
  const wallHatchD = crossHatchPath(g.outerRingLocal, g.innerRingLocal, cfg.hatchSpacing, -45);
  out.push({ id: secId, kind: "group", parent: bodyId, props: { x: g.sectionPos[0], y: g.sectionPos[1], opacity: g.active ? 1 : 0, z: 4 } });
  out.push({
    id: isoPart.sectionWall(node.id),
    kind: "path",
    parent: secId,
    props: { d: ringD, fill: sectionBase, fillRule: "evenodd", stroke: "none", z: 0 },
  });
  out.push({
    id: isoPart.sectionHatch(node.id),
    kind: "path",
    parent: secId,
    props: { d: wallHatchD, fill: "none", stroke: hatchStroke, strokeWidth: 1.5, lineCap: "butt", opacity: 0.78, z: 1 },
  });
  out.push({
    id: isoPart.sectionBorder(node.id),
    kind: "path",
    parent: secId,
    props: { d: ringD, fill: "none", stroke: strokeHex, strokeWidth: round2(strokeWidth * 1.05), lineJoin: "round", z: 2 },
  });

  // 6. Crisp exterior shell edges.
  g.shellEdges.forEach((seg, k) => {
    out.push({
      id: `${node.id}.shell.edge.${k}`,
      kind: "path",
      parent: bodyId,
      props: {
        points: toFlat(seg).map(round2),
        fill: "none",
        stroke: strokeHex,
        strokeWidth: round2(strokeWidth * 0.9),
        lineCap: "round",
        lineJoin: "round",
        z: 5,
      },
    });
  });

  if (d.label) {
    const bgHex = shadeHex(shellFill, 0.92);
    const pose = isoFacePose("top", cfg.w, cfg.h, cfg.d, cfg.angle, cfg.pitch);
    out.push({
      id: isoPart.label(node.id),
      kind: "text",
      parent: bodyId,
      props: { text: d.label, size: round2(Math.max(14, Math.min(cfg.w, cfg.d) * 0.14)), color: readableOnFace(bgHex, ctx.theme), weight: 600, ...pose, z: 6 },
    });
  }

  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kind 3: `leader` — 45-degree elbow CAD callout with viewport clearance

function parseSide(raw: LeaderSide | undefined): [1 | -1, 1 | -1] {
  const s = (raw ?? "tr").toLowerCase();
  if (s === "tl" || s === "left" || s === "up-left") return [-1, -1];
  if (s === "br" || s === "down-right") return [1, 1];
  if (s === "bl" || s === "down-left") return [-1, 1];
  return [1, -1];
}

function expandLeader(node: NodeSpec, ctx: CompileContext): NodeSpec[] {
  const d = (node.data ?? {}) as LeaderData;
  const angle = finite(d.angle, ISO_ANGLE);
  const pitch = finite(d.pitch, ISO_PITCH);
  let targetPt: Pt = [0, 0];
  if (Array.isArray(d.point) && d.point.length >= 3) {
    targetPt = isoProject(Number(d.point[0]), Number(d.point[1]), Number(d.point[2]), angle, pitch);
  } else if (Array.isArray(d.from) && d.from.length >= 3) {
    targetPt = isoProject(Number(d.from[0]), Number(d.from[1]), Number(d.from[2]), angle, pitch);
  } else if (Array.isArray(d.from) && d.from.length >= 2) {
    targetPt = [Number(d.from[0]), Number(d.from[1])];
  } else if (d.tx !== undefined || d.ty !== undefined) {
    targetPt = [finite(d.tx, 0), finite(d.ty, 0)];
  }
  const [tx, ty] = [round2(targetPt[0]), round2(targetPt[1])];
  const label = String(d.label ?? d.text ?? "");
  const sub = d.sub !== undefined ? String(d.sub) : undefined;
  const minReadable = Math.round(Math.min(ctx.width, ctx.height) * (ctx.theme.style?.read?.text ?? 0.026));
  const size = Math.max(14, finite(d.size, Math.max(24, minReadable)));
  const subSize = Math.max(12, Math.round(size * 0.76));
  const strokeHex = resolveColor(ctx.theme, d.stroke, "ink");
  const labelHex = resolveColor(ctx.theme, d.color ?? d.stroke, strokeHex);
  const strokeWidth = finite(d.strokeWidth, 2.4);
  const end = (d.end ?? d.terminal ?? "dot") as LeaderEnd;
  const padX = Math.max(10, Math.round(size * 0.35));
  const font = d.font ? (ctx.theme.fonts[d.font as keyof typeof ctx.theme.fonts] ?? d.font) : ctx.theme.fonts.body;
  const textWidth = (text: string, fontSize: number, weight = 600) => {
    const measured = ctx.measure?.({ clusters: [text], font, weight });
    return measured ? (measured.edges.at(-1) ?? 0) * fontSize : estimate(text, fontSize);
  };
  const labelW = Math.max(textWidth(label, size), sub ? textWidth(sub, subSize, 400) : 0);
  let rise = Math.max(18, finite(d.rise, finite(d.elbow, 48)));
  let shelf = Math.max(44, finite(d.shelf, Math.max(64, Math.ceil(labelW + padX * 2.2))));
  let [sx, sy] = parseSide(d.side ?? d.dir);

  // Viewport clearance: when positioned in viewport space (explicit origin/from/clamp), flip/clamp so labels never clip.
  const hasViewportPos = node.props?.x !== undefined || node.props?.y !== undefined || d.from !== undefined || d.point !== undefined || d.tx !== undefined || d.ty !== undefined;
  const shouldClamp = d.clamp === undefined ? hasViewportPos : truthy(d.clamp);
  if (shouldClamp && ctx.width > 0 && ctx.height > 0) {
    const margin = finite(d.margin, Math.max(24, Math.round(Math.min(ctx.width, ctx.height) * 0.035)));
    const ox = finite(node.props?.x, 0) + tx;
    const oy = finite(node.props?.y, 0) + ty;
    const textAbove = size * 1.15 + strokeWidth;
    const textBelow = sub ? subSize * 1.25 + strokeWidth : size * 0.35;

    // Flip horizontally if shelf + label would exceed viewport edge and opposite side has more room.
    const rightNeed = ox + rise + shelf;
    const leftNeed = ox - rise - shelf;
    if (sx > 0 && rightNeed > ctx.width - margin && leftNeed >= margin) sx = -1;
    else if (sx < 0 && leftNeed < margin && rightNeed <= ctx.width - margin) sx = 1;
    else if (sx > 0 && rightNeed > ctx.width - margin && ox > ctx.width / 2) sx = -1;
    else if (sx < 0 && leftNeed < margin && ox < ctx.width / 2) sx = 1;

    // Flip vertically if elbow + label would exceed top/bottom viewport margin.
    const topEdge = oy + sy * rise - textAbove;
    const bottomEdge = oy + sy * rise + textBelow;
    if (sy < 0 && topEdge < margin && oy + rise + textBelow <= ctx.height - margin) sy = 1;
    else if (sy > 0 && bottomEdge > ctx.height - margin && oy - rise - textAbove >= margin) sy = -1;

    // Clamp rise vertically if still close to top/bottom margin.
    const maxRiseY = sy < 0 ? Math.max(12, oy - margin - textAbove) : Math.max(12, ctx.height - margin - textBelow - oy);
    if (rise > maxRiseY) rise = round2(Math.max(12, maxRiseY));

    // Clamp shelf horizontally inside safe viewport width.
    const availX = sx > 0 ? ctx.width - margin - (ox + rise) : ox - rise - margin;
    if (availX > 28 && shelf > availX) shelf = round2(Math.max(28, availX));
  }

  const elbowX = round2(tx + sx * rise);
  const elbowY = round2(ty + sy * rise);
  const shelfEndX = round2(elbowX + sx * shelf);

  const out: NodeSpec[] = [{ id: node.id, kind: "group", parent: node.parent, props: { ...(node.props ?? {}) } }];

  // Terminal mark at target point.
  const dotR = Math.max(3.5, strokeWidth * 1.75);
  if (end === "tick") {
    const t = Math.max(7, strokeWidth * 3.2);
    // Perpendicular to the 45° diagonal (sx, sy) is (-sy, sx).
    const [px, py] = [(-sy * t) / Math.SQRT2, (sx * t) / Math.SQRT2];
    out.push({
      id: isoPart.leaderTerminal(node.id),
      kind: "path",
      parent: node.id,
      props: { points: [round2(tx - px), round2(ty - py), round2(tx + px), round2(ty + py)], fill: "none", stroke: strokeHex, strokeWidth: round2(strokeWidth * 1.25), lineCap: "round", z: 3 },
    });
  } else if (end === "arrow") {
    const len = Math.max(11, strokeWidth * 4.6);
    const [ux, uy] = [sx / Math.SQRT2, sy / Math.SQRT2];
    const [nx, ny] = [-uy, ux];
    const [bx, by] = [tx + ux * len, ty + uy * len];
    const half = len * 0.36;
    out.push({
      id: isoPart.leaderTerminal(node.id),
      kind: "path",
      parent: node.id,
      props: {
        points: [tx, ty, round2(bx + nx * half), round2(by + ny * half), round2(bx - nx * half), round2(by - ny * half), tx, ty],
        closed: 1,
        fill: strokeHex,
        stroke: strokeHex,
        strokeWidth: 1,
        z: 3,
      },
    });
  } else {
    out.push({
      id: `${node.id}.ring`,
      kind: "path",
      parent: node.id,
      props: { points: circle(tx, ty, round2(dotR * 2.05), 24).map(round2), closed: 1, fill: "none", stroke: strokeHex, strokeWidth: round2(Math.max(1, strokeWidth * 0.6)), opacity: 0.45, z: 1 },
    });
    out.push({
      id: isoPart.leaderTerminal(node.id),
      kind: "path",
      parent: node.id,
      props: { points: circle(tx, ty, round2(dotR), 20).map(round2), closed: 1, fill: strokeHex, stroke: strokeHex, strokeWidth: 1, z: 3 },
    });
  }

  // Exact 45° diagonal + horizontal shelf.
  out.push({
    id: isoPart.leaderLine(node.id),
    kind: "path",
    parent: node.id,
    props: {
      points: [tx, ty, elbowX, elbowY, shelfEndX, elbowY],
      fill: "none",
      stroke: strokeHex,
      strokeWidth: round2(strokeWidth),
      lineCap: "round",
      lineJoin: "miter",
      z: 2,
    },
  });

  // Wrap annotations at the available shelf width, retaining readable type size.
  const wrap = (text: string, fontSize: number): string[] => {
    const room = Math.max(fontSize * 2, shelf - padX * 2);
    const lines: string[] = [];
    let line = "";
    const width = (s: string) => textWidth(s, fontSize, fontSize === subSize ? 400 : 600);
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && width(next) > room) { lines.push(line); line = ""; }
      if (width(word) <= room) { line = line ? `${line} ${word}` : word; continue; }
      // Split only a single word too wide for the shelf.
      for (const ch of word) {
        if (line && width(line + ch) > room) { lines.push(line); line = ""; }
        line += ch;
      }
    }
    if (line.trim()) lines.push(line.trim());
    return lines;
  };
  const labelLines = wrap(label, size);
  const subLines = sub ? wrap(sub, subSize) : [];
  const labelHeight = labelLines.length * size * 1.2;
  const above = finite(node.props?.y, 0) + elbowY - labelHeight > finite(d.margin, 24);

  // Crisp annotation label aligned above the horizontal shelf.
  const anchor = sx > 0 ? "start" : "end";
  const labelX = round2(elbowX + sx * padX);
  const labelY = round2(elbowY - size * 0.62 - strokeWidth);
  labelLines.forEach((text, i) => {
    out.push({
      id: i === 0 ? isoPart.leaderLabel(node.id) : `${node.id}.label.${i}`,
      kind: "text", parent: node.id,
      props: { text, font, calloutLine: isoPart.leaderLine(node.id), x: labelX, y: round2(above ? labelY - (labelLines.length - 1 - i) * size * 1.2 : elbowY + size * (0.7 + i * 1.2)), size: round2(size), color: labelHex, anchor, weight: 600, z: 4 },
    });
  });
  subLines.forEach((text, i) => {
    out.push({
      id: i === 0 ? `${node.id}.sub` : `${node.id}.sub.${i}`,
      kind: "text", parent: node.id,
      props: { text, font, calloutLine: isoPart.leaderLine(node.id), x: labelX, y: round2(elbowY + (above ? 0 : labelHeight) + subSize * (0.72 + i * 1.2) + strokeWidth), size: round2(subSize), color: labelHex, anchor, weight: 400, opacity: 0.78, z: 4 },
    });
  });

  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kind 4: `conduit` — animated 2.5D isometric signal / flow path

const TAIL_BANDS = 6;

function parseWaypoints3D(raw: Vec3[] | number[] | undefined): Vec3[] {
  if (!Array.isArray(raw) || !raw.length) return [];
  if (typeof raw[0] === "number") {
    const nums = raw as number[];
    const out: Vec3[] = [];
    for (let i = 0; i + 2 < nums.length; i += 3) out.push([nums[i]!, nums[i + 1]!, nums[i + 2]!]);
    return out;
  }
  return (raw as Vec3[]).filter((p) => Array.isArray(p) && p.length >= 3).map((p) => [Number(p[0]), Number(p[1]), Number(p[2])] as Vec3);
}

function pulseBandState(p: number, band: number, tail: number, baseWidth: number) {
  // band 0 = faintest far tail, band TAIL_BANDS-1 = hottest segment immediately behind leading head.
  if (p < 0 || p > 1 + tail) return { from: 0, to: 0, opacity: 0, width: baseWidth };
  const f0 = 1 - band / TAIL_BANDS;
  const f1 = 1 - (band + 1) / TAIL_BANDS;
  const overlap = tail / (TAIL_BANDS * 5);
  const rawFrom = p - tail * f0;
  const rawTo = p - tail * f1 + (band < TAIL_BANDS - 1 ? overlap : 0);
  const from = clamp01(rawFrom);
  const to = clamp01(rawTo);
  const frac = (band + 1) / TAIL_BANDS; // 1/6 .. 1
  const edgeFade = p < 0.04 ? clamp01(p / 0.04) : p > 1 ? clamp01(1 - (p - 1) / Math.max(0.05, tail)) : 1;
  const opacity = to > from + 1e-4 ? round2(Math.pow(frac, 1.55) * 0.92 * edgeFade) : 0;
  const width = round2(baseWidth * (0.58 + 0.85 * frac));
  return { from: round2(from), to: round2(to), opacity, width };
}

function headState(pts: Pt[], p: number) {
  const active = p >= 0 && p <= 1;
  const at = walker(pts)(clamp01(p));
  const fade = !active ? 0 : p < 0.04 ? clamp01(p / 0.04) : p > 0.96 ? clamp01((1 - p) / 0.04) : 1;
  return { x: round2(at.x), y: round2(at.y), opacity: round2(fade) };
}

function expandConduit(node: NodeSpec, ctx: CompileContext): NodeSpec[] {
  const d = (node.data ?? {}) as ConduitData;
  const wps = parseWaypoints3D(d.points ?? d.waypoints);
  if (wps.length < 2) throw new Error(`conduit ${node.id} needs at least 2 3D waypoints in points=[[x,y,z],...]`);
  const angle = finite(d.angle, ISO_ANGLE);
  const pitch = finite(d.pitch, ISO_PITCH);
  const pts = wps.map(([x, y, z]) => isoProject(x, y, z, angle, pitch));
  const flat = toFlat(pts).map(round2);
  const traceColor = resolveColor(ctx.theme, d.stroke, "ink");
  const pulseColor = resolveColor(ctx.theme, d.pulseColor ?? d.color, "accent");
  const hotCore = isHex(pulseColor) ? blend(pulseColor, "#ffffff", 0.72) : "#ffffff";
  const strokeWidth = finite(d.strokeWidth, 3);
  const pulseWidth = finite(d.pulseWidth, strokeWidth * 1.85);
  const baseOpacity = clamp01(finite(d.baseOpacity, 0.3));
  const tail = Math.max(0.06, Math.min(0.8, finite(d.tail, 0.28)));
  const glow = Math.max(0, finite(d.glow, 6));
  const p = finite(d.p, finite(d.progress, 0.58));
  const showTerminals = d.terminals === undefined ? true : truthy(d.terminals);

  const specJson = JSON.stringify({ pts, tail, pulseWidth, glow });
  const out: NodeSpec[] = [{ id: node.id, kind: "group", parent: node.parent, props: { ...(node.props ?? {}), conduitSpec: specJson } }];

  // Subtle base trace along projected 2.5D waypoints.
  out.push({
    id: isoPart.conduitTrace(node.id),
    kind: "path",
    parent: node.id,
    props: {
      points: flat,
      fill: "none",
      stroke: traceColor,
      strokeWidth: round2(strokeWidth),
      lineCap: "round",
      lineJoin: "round",
      opacity: baseOpacity,
      ...(Array.isArray(d.dash) ? { dash: d.dash } : {}),
      z: 0,
    },
  });

  // Optional crisp start/end terminal pads.
  if (showTerminals) {
    const padR = round2(Math.max(3.5, strokeWidth * 1.55));
    const endpoints: [string, Pt][] = [["start", pts[0]!], ["end", pts.at(-1)!]];
    for (const [label, pt] of endpoints) {
      out.push({
        id: `${node.id}.pad.${label}`,
        kind: "path",
        parent: node.id,
        props: {
          points: circle(round2(pt[0]), round2(pt[1]), padR, 20).map(round2),
          closed: 1,
          fill: resolveColor(ctx.theme, "paper", "#ffffff"),
          stroke: traceColor,
          strokeWidth: round2(Math.max(1.5, strokeWidth * 0.7)),
          opacity: Math.min(1, baseOpacity + 0.45),
          z: 1,
        },
      });
    }
  }

  // Smoothly fading 6-band phosphor tail following exact 2.5D corners via trimStart/trimEnd.
  for (let b = 0; b < TAIL_BANDS; b++) {
    const st = pulseBandState(p, b, tail, pulseWidth);
    const bandColor = isHex(pulseColor) ? blend(pulseColor, "#ffffff", (b / TAIL_BANDS) * 0.35) : pulseColor;
    out.push({
      id: isoPart.conduitTail(node.id, b),
      kind: "path",
      parent: node.id,
      props: {
        points: flat,
        fill: "none",
        stroke: bandColor,
        strokeWidth: st.width,
        lineCap: "round",
        lineJoin: "round",
        trimStart: st.from,
        trimEnd: st.to,
        opacity: st.opacity,
        ...(b >= TAIL_BANDS - 2 && glow > 0 ? { glow: round2(glow * (b === TAIL_BANDS - 1 ? 0.9 : 0.45)), glowColor: pulseColor, glowOpacity: 0.7 } : {}),
        z: 2 + b * 0.05,
      },
    });
  }

  // Bright leading head + luminous halo right at the signal wavefront.
  const head = headState(pts, p);
  const headR = round2(Math.max(3.2, pulseWidth * 0.85));
  const haloR = round2(headR * 2.15);
  out.push({
    id: isoPart.conduitHalo(node.id),
    kind: "path",
    parent: node.id,
    props: {
      x: head.x,
      y: head.y,
      points: circle(0, 0, haloR, 20).map(round2),
      closed: 1,
      fill: pulseColor,
      stroke: "none",
      blur: round2(Math.max(2, glow * 0.5)),
      opacity: round2(head.opacity * 0.75),
      z: 3,
    },
  });
  out.push({
    id: isoPart.conduitHead(node.id),
    kind: "path",
    parent: node.id,
    props: {
      x: head.x,
      y: head.y,
      points: circle(0, 0, headR, 20).map(round2),
      closed: 1,
      fill: hotCore,
      stroke: pulseColor,
      strokeWidth: round2(Math.max(1.2, strokeWidth * 0.55)),
      ...(glow > 0 ? { glow: round2(glow), glowColor: pulseColor, glowOpacity: 0.9 } : {}),
      opacity: head.opacity,
      z: 4,
    },
  });

  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Behaviors: `explode` (with dynamic altitude shadows), `isoLift`, `sweep`, `signal`

const shadowedParts = new WeakMap<object, Set<string>>();

function isIsoLayerGroup(tools: Parameters<Behavior>[0]["tools"], id: string): boolean {
  return tools.has(`${id}.top`) && tools.has(`${id}.left`) && tools.has(`${id}.right`);
}

function footprintFromIsoLayer(tools: Parameters<Behavior>[0]["tools"], id: string): { foot: Pt[]; h: number } {
  const topPts = toPts((tools.props(`${id}.top`).points as number[]) ?? []);
  const leftPts = toPts((tools.props(`${id}.left`).points as number[]) ?? []);
  const hPx = leftPts.length >= 3 ? Math.abs(leftPts[2]![1] - leftPts[1]![1]) : 24;
  // Bottom footprint is the top polygon shifted down by hPx.
  const ring = topPts.length >= 4 ? topPts.slice(0, 4) : [[-60, 0], [0, -30], [60, 0], [0, 30]] as Pt[];
  return { foot: ring.map(([x, y]) => [x, y + hPx] as Pt), h: hPx };
}

const explodeWithShadows: Behavior = (a) => {
  const { target, start, args, ctx, tools } = a;
  // Collect assembly children BEFORE explode spawns trace helper lines.
  const preChildren = tools.children(target).filter((c) => !c.includes(".trace."));
  const homes = preChildren.map((id) => ({
    id,
    x: num(tools.value(id, "x", start), 0),
    y: num(tools.value(id, "y", start), 0),
    h: num(tools.props(id).isoH, 0),
    zScale: num(tools.props(id).isoZScale, zScaleOf(ISO_PITCH)),
    hasShadow: tools.has(isoPart.shadow(id)),
    isoLayer: isIsoLayerGroup(tools, id),
  }));

  // Delegate directly to TRANSFORMS.explode (keeps feature flag & exact DRAFTING.explode semantics).
  const tracks = TRANSFORMS.explode!(a);

  const axis = str(args.axis, "");
  const angle = num(args.angle, -90);
  const vertical = axis === "z" || (!axis && Math.abs(((angle + 90) % 360 + 360) % 360) < 1e-3);
  const tracked = shadowedParts.get(tools) ?? shadowedParts.set(tools, new Set()).get(tools)!;

  homes.forEach((item, i) => {
    if (!item.hasShadow && !item.isoLayer) return;
    const shadowId = isoPart.shadow(item.id);
    let layerHPx = item.h * item.zScale;
    if (!item.hasShadow && item.isoLayer) {
      const info = footprintFromIsoLayer(tools, item.id);
      layerHPx = info.h;
      const spec = buildShadowNode(shadowId, item.id, info.foot, 0, 0, -1, false, i === 0);
      tools.spawn(spec, { before: `${item.id}.left` });
    }
    if (tracked.has(shadowId)) return;
    tracked.add(shadowId);

    const prev = i > 0 ? homes[i - 1]! : undefined;
    const prevHPx = prev ? (prev.h > 0 ? prev.h * prev.zScale : prev.isoLayer ? footprintFromIsoLayer(tools, prev.id).h : layerHPx) : 0;
    const onGround = i === 0 || !vertical;
    const homeElev = Math.max(0, -item.y);

    tools.constrain({
      target: shadowId,
      props: ["x", "y", "scaleX", "scaleY", "blur", "opacity"],
      start,
      end: ctx.frames,
      solve: (frame, read) => {
        const curY = num(read.value(item.id, "y", frame), item.y);
        let liftPx: number;
        if (vertical) {
          const surfY = prev ? num(read.value(prev.id, "y", frame), prev.y) - prevHPx : 0;
          liftPx = Math.max(0, surfY - curY);
        } else {
          liftPx = homeElev;
        }
        const alt = liftPx / (item.zScale || 1);
        const s = isoShadowProps(alt, onGround);
        return {
          x: s.dx,
          y: round2(liftPx + s.dy),
          scaleX: s.scale,
          scaleY: s.scale,
          blur: s.blur,
          opacity: alt > 0.25 ? s.opacity : 0,
        };
      },
    });
  });

  return tracks;
};

const isoLift: Behavior = ({ target, start, args, ctx, tools }) => {
  const to = Math.max(0, num(args.to, num(args.elevation, 60)));
  const frames = Math.max(2, Math.round(num(args.frames, ctx.theme.moveFrames * 2)));
  const feel = { back: num(args.back, 0.04), lead: 0.16, bounce: num(args.bounce, 0.1) };
  const p = (t: number) => anticipateMove(t, feel);

  // Case 1: Single `iso` solid (`target.body` + `target.shadow`).
  const bodyId = isoPart.body(target);
  const shadowId = isoPart.shadow(target);
  if (tools.has(bodyId)) {
    const zScale = num(tools.props(target).isoZScale, zScaleOf(ISO_PITCH));
    const fromY = num(tools.value(bodyId, "y", start), 0);
    const toY = -to * zScale;
    tools.write({ target: bodyId, prop: "y", keys: over(start, frames, (t) => round2(toward(fromY, toY, p(t), t))) });
    if (tools.has(shadowId)) {
      tools.constrain({
        target: shadowId,
        props: ["x", "y", "scaleX", "scaleY", "blur", "opacity"],
        start,
        end: ctx.frames,
        solve: (frame, read) => {
          const curY = num(read.value(bodyId, "y", frame), 0);
          const alt = Math.max(0, -curY / zScale);
          const s = isoShadowProps(alt, true);
          return { x: s.dx, y: s.dy, scaleX: s.scale, scaleY: s.scale, blur: s.blur, opacity: alt > 0.25 ? s.opacity : 0 };
        },
      });
    }
    return [];
  }

  // Case 2: `isoLayer` from drafting.ts or a layer inside an `iso` stack.
  const zScale = num(tools.props(target).isoZScale, 1);
  const fromY = num(tools.value(target, "y", start), 0);
  const groundY = num(args.ground, fromY + num(tools.props(target).isoElev, 0) * zScale);
  const toY = groundY - to * zScale;
  tools.write({ target, prop: "y", keys: over(start, frames, (t) => round2(toward(fromY, toY, p(t), t))) });
  if (!tools.has(shadowId) && isIsoLayerGroup(tools, target)) {
    const info = footprintFromIsoLayer(tools, target);
    tools.spawn(buildShadowNode(shadowId, target, info.foot, 0, 0, -1, false, true), { before: `${target}.left` });
  }
  if (tools.has(shadowId)) {
    tools.constrain({
      target: shadowId,
      props: ["x", "y", "scaleX", "scaleY", "blur", "opacity"],
      start,
      end: ctx.frames,
      solve: (frame, read) => {
        const curY = num(read.value(target, "y", frame), fromY);
        const liftPx = Math.max(0, groundY - curY);
        const alt = liftPx / zScale;
        const s = isoShadowProps(alt, true);
        return { x: s.dx, y: round2(liftPx + s.dy), scaleX: s.scale, scaleY: s.scale, blur: s.blur, opacity: alt > 0.25 ? s.opacity : 0 };
      },
    });
  }
  return [];
};

const sweepCutaway: Behavior = ({ target, start, args, ctx, tools }) => {
  const props = tools.props(target);
  if (typeof props.cutawaySpec !== "string") throw new Error(`sweep targets a cutaway, and ${target} is not one`);
  const { cfg } = JSON.parse(props.cutawaySpec) as { cfg: ResolvedCutaway };
  const from = clamp01(num(args.from, num(tools.value(target, "cutawayP", start), num(props.cutawayP, 0))));
  const to = clamp01(num(args.to, num(args.at, num(args.p, 0.65))));
  const frames = Math.max(2, Math.round(num(args.frames, ctx.theme.moveFrames * 3)));
  const easeName = str(args.ease, "smooth") as Ease;
  const easeFn = EASES[easeName] ?? EASES.smooth;
  const atP = (t: number) => from + (to - from) * easeFn(t);

  tools.write({ target, prop: "cutawayP", keys: over(start, frames, (t) => round2(atP(t))) });

  const secId = isoPart.section(target);
  const coreSecId = isoPart.coreSection(target);
  const samples = new Map<number, CutawayGeom>();
  const sample = (t: number) => {
    let g = samples.get(t);
    if (!g) { g = cutawayGeometry(cfg, atP(t)); samples.set(t, g); }
    return g;
  };

  // End walls are solid; between them the section is a hollow ring.
  tools.write({ target: isoPart.sectionWall(target), prop: "d", keys: over(start, frames, (t) => { const g = sample(t); return `${svgPoly(g.outerRingLocal)} ${svgPoly(g.innerRingLocal)}`; }) });
  tools.write({ target: isoPart.sectionBorder(target), prop: "d", keys: over(start, frames, (t) => { const g = sample(t); return `${svgPoly(g.outerRingLocal)} ${svgPoly(g.innerRingLocal)}`; }) });
  tools.write({ target: isoPart.sectionHatch(target), prop: "d", keys: over(start, frames, (t) => { const g = sample(t); return crossHatchPath(g.outerRingLocal, g.innerRingLocal, cfg.hatchSpacing); }) });

  // Rigidly translate the hatched cut-wall section & core cross-section.
  tools.write({ target: secId, prop: "x", keys: over(start, frames, (t) => sample(t).sectionPos[0]) });
  tools.write({ target: secId, prop: "y", keys: over(start, frames, (t) => sample(t).sectionPos[1]) });
  tools.write({ target: secId, prop: "opacity", keys: over(start, frames, (t) => (sample(t).active ? 1 : 0)) });

  tools.write({ target: coreSecId, prop: "x", keys: over(start, frames, (t) => sample(t).sectionPos[0]) });
  tools.write({ target: coreSecId, prop: "y", keys: over(start, frames, (t) => sample(t).sectionPos[1]) });
  tools.write({ target: coreSecId, prop: "opacity", keys: over(start, frames, (t) => (sample(t).coreSliced ? 1 : 0)) });

  // Uncut cap vs ghost wireframe.
  tools.write({ target: `${target}.shell.uncut`, prop: "opacity", keys: over(start, frames, (t) => (sample(t).active ? 0 : 1)) });
  const initG = sample(0);
  initG.ghostEdges.forEach((_, k) => {
    const id = `${target}.ghost.${k}`;
    if (tools.has(id)) tools.write({ target: id, prop: "opacity", keys: over(start, frames, (t) => (sample(t).active ? 0.28 : 0)) });
  });

  // Update exterior shell faces, cavity back-walls, core faces, and shell edges cleanly every frame.
  initG.shellFaces.forEach((f, idx) => {
    const id = `${target}.shell.face.${f.name}`;
    if (tools.has(id)) tools.write({ target: id, prop: "points", keys: over(start, frames, (t) => toFlat(sample(t).shellFaces[idx]!.pts).map(round2)) });
  });
  initG.cavityFaces.forEach((f, idx) => {
    const id = `${target}.cavity.${f.name}`;
    if (!tools.has(id)) return;
    tools.write({ target: id, prop: "points", keys: over(start, frames, (t) => toFlat(sample(t).cavityFaces[idx]!.pts).map(round2)) });
    tools.write({ target: id, prop: "opacity", keys: over(start, frames, (t) => (sample(t).active ? 1 : 0)) });
  });
  initG.coreFaces.forEach((f, idx) => {
    const id = `${target}.core.face.${f.name}`;
    if (!tools.has(id)) return;
    tools.write({ target: id, prop: "points", keys: over(start, frames, (t) => toFlat(sample(t).coreFaces[idx]!.pts).map(round2)) });
    tools.write({ target: id, prop: "opacity", keys: over(start, frames, (t) => (sample(t).coreVisible ? 1 : 0)) });
  });
  initG.coreEdges.forEach((_, k) => {
    const id = `${target}.core.edge.${k}`;
    if (!tools.has(id)) return;
    tools.write({ target: id, prop: "points", keys: over(start, frames, (t) => toFlat(sample(t).coreEdges[k] ?? [[0, 0], [0, 0]]).map(round2)) });
    tools.write({ target: id, prop: "opacity", keys: over(start, frames, (t) => (sample(t).coreVisible ? 0.9 : 0)) });
  });
  initG.shellEdges.forEach((_, k) => {
    const id = `${target}.shell.edge.${k}`;
    if (tools.has(id)) tools.write({ target: id, prop: "points", keys: over(start, frames, (t) => toFlat(sample(t).shellEdges[k] ?? [[0, 0], [0, 0]]).map(round2)) });
  });

  return [];
};

const signalConduit: Behavior = ({ target, start, args, ctx, tools }) => {
  const props = tools.props(target);
  if (typeof props.conduitSpec !== "string") throw new Error(`signal targets a conduit, and ${target} is not one`);
  const { pts, tail: defaultTail, pulseWidth } = JSON.parse(props.conduitSpec) as { pts: Pt[]; tail: number; pulseWidth: number };
  const tail = Math.max(0.06, Math.min(0.8, num(args.tail, defaultTail)));
  const from = num(args.from, 0);
  const to = num(args.to, 1 + tail * 0.95);
  const frames = Math.max(4, Math.round(num(args.frames, ctx.theme.moveFrames * 3)));
  const repeat = Math.max(1, Math.round(num(args.repeat, 1)));
  const easeName = str(args.ease, "linear") as Ease;
  const easeFn = EASES[easeName] ?? EASES.linear;
  const total = frames * repeat;
  const pAt = (t: number) => {
    const cyc = repeat > 1 ? (t * repeat) % 1 : t;
    const u = t >= 1 ? 1 : cyc;
    return from + (to - from) * easeFn(u);
  };

  if (typeof args.color === "string") {
    const color = resolveColor(ctx.theme, args.color, "accent");
    for (let b = 0; b < TAIL_BANDS; b++) {
      const bandColor = isHex(color) ? blend(color, "#ffffff", (b / TAIL_BANDS) * 0.35) : color;
      tools.write({ target: isoPart.conduitTail(target, b), prop: "stroke", keys: [{ at: start, value: bandColor }] });
    }
    tools.write({ target: isoPart.conduitHead(target), prop: "stroke", keys: [{ at: start, value: color }] });
  }

  for (let b = 0; b < TAIL_BANDS; b++) {
    const tid = isoPart.conduitTail(target, b);
    tools.write({ target: tid, prop: "trimStart", keys: over(start, total, (t) => pulseBandState(pAt(t), b, tail, pulseWidth).from) });
    tools.write({ target: tid, prop: "trimEnd", keys: over(start, total, (t) => pulseBandState(pAt(t), b, tail, pulseWidth).to) });
    tools.write({ target: tid, prop: "opacity", keys: over(start, total, (t) => pulseBandState(pAt(t), b, tail, pulseWidth).opacity) });
  }

  const headId = isoPart.conduitHead(target);
  const haloId = isoPart.conduitHalo(target);
  tools.write({ target: headId, prop: "x", keys: over(start, total, (t) => headState(pts, pAt(t)).x) });
  tools.write({ target: headId, prop: "y", keys: over(start, total, (t) => headState(pts, pAt(t)).y) });
  tools.write({ target: headId, prop: "opacity", keys: over(start, total, (t) => headState(pts, pAt(t)).opacity) });
  tools.write({ target: haloId, prop: "x", keys: over(start, total, (t) => headState(pts, pAt(t)).x) });
  tools.write({ target: haloId, prop: "y", keys: over(start, total, (t) => headState(pts, pAt(t)).y) });
  tools.write({ target: haloId, prop: "opacity", keys: over(start, total, (t) => round2(headState(pts, pAt(t)).opacity * 0.75)) });

  return [];
};

// ---------------------------------------------------------------------------------------------------------------------
// Exported kit

export const isometricKit: Kit = {
  name: "isometric",
  kinds: {
    iso: expandIso,
    cutaway: expandCutaway,
    leader: expandLeader,
    conduit: expandConduit,
  },
  behaviors: {
    explode: explodeWithShadows,
    isoLift,
    sweep: sweepCutaway,
    signal: signalConduit,
  },
  docs: {
    iso: "`iso id w=180 h=80 d=140 elevation=0 hidden=1 fasteners=1` 2.5D isometric solid (or `profile=[...]` `depth=80`, or `layers=[...]` stack with `gap=0`); altitude ground shadows, works with `do explode`/`do reassemble`/`do dimension`.",
    cutaway: "`cutaway id w=220 h=140 d=160 p=0.45 axis=x` 2.5D cross-section cutaway revealing interior cavity and core with diagonal hatch; sweep live with `do sweep id to=0.7`.",
    leader: "`leader id \"Label\" side=tr rise=48 end=dot` Elbow CAD callout with terminal mark, horizontal shelf and automatic clearance from visible outlines and other text.",
    conduit: "`conduit id points=[[0,0,0],[120,0,0],[120,0,80]] p=0.6` 2.5D isometric trace with glowing head and fading phosphor tail; animate with `do signal id`.",
    sweep: "`do sweep id to=0.7 frames=30` sweeps a `cutaway` cross-section plane smoothly to progress `to` (0 to 1).",
    signal: "`do signal id frames=40 repeat=1` sends a glowing signal pulse with fading phosphor tail along a `conduit`.",
    isoLift: "`do isoLift id to=60 frames=24` lifts an `iso` solid or `isoLayer` to altitude `to` while scaling its ground shadow.",
  },
};
