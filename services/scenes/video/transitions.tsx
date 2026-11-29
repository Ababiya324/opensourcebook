// The changes between scenes, drawn. All the timing and geometry is engine/motion/transitions.ts; this file only turns
// its numbers into layers. A change runs across the cut in a Sequence of its own: the scene before shows the frames it
// draws there (held on its last), the scene after shows its own (held on its first until its time comes), each
// frozen at exactly that frame, so a change never draws a frame neither scene would.
import React, { useId, useMemo } from "react";
import { AbsoluteFill, Freeze, useCurrentFrame, useVideoConfig } from "remotion";
import type { Scene, Theme } from "../engine/core/types.ts";
import { SceneView } from "../engine/render/SceneView.tsx";
import { Surface } from "../engine/style/draw.tsx";
import {
  cssMatrix,
  dipCover,
  irisCenters,
  iris,
  matchCut,
  morph,
  planMorph,
  progressAt,
  sideFrames,
  whipPan,
  wipe,
  type ClipTransition,
  type MorphOutline,
} from "../engine/motion/transitions.ts";

type Size = { width: number; height: number };

/** A color a change passes through: a theme color by name, a CSS color as it is, the page when none is given. */
export const paintOf = (theme: Theme, color: string | undefined): string => (color ? theme.colors[color] ?? color : theme.colors.paper ?? "#ffffff");

const masked = (mask: string | undefined): React.CSSProperties => (mask ? { maskImage: mask, WebkitMaskImage: mask, maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat" } : {});

/** The page, or a color, with the style's surface on it: what a dip, a wipe, an iris or a morph passes through. */
export const Page: React.FC<Size & { theme: Theme; color: string; style?: React.CSSProperties; children?: React.ReactNode }> = ({ theme, color, width, height, style, children }) => (
  <AbsoluteFill style={{ backgroundColor: color, ...style }}>
    {theme.style && <Surface style={theme.style} color={color} theme={theme} width={width} height={height} />}
    {children}
  </AbsoluteFill>
);

/**
 * The style's own change between scenes, a dip through the page or the page wiped across the frame, drawn over the
 * cut with nothing of either scene in it. `frames` is the whole change.
 */
export const Cover: React.FC<Size & { theme: Theme; transition: ClipTransition; frames: number }> = ({ theme, transition: tr, frames, width, height }) => {
  const t = progressAt(useCurrentFrame(), frames);
  const color = paintOf(theme, tr.color);
  if (tr.mode === "dip") return <Page theme={theme} color={color} width={width} height={height} style={{ opacity: dipCover(t) }} />;
  if (tr.mode === "wipe") {
    const w = wipe(t, { width, height, direction: tr.direction, feather: tr.feather, through: true });
    return <Page theme={theme} color={color} width={width} height={height} style={w.mask ? masked(w.mask) : { clipPath: w.clipPath }} />;
  }
  if (tr.mode === "iris") {
    const c = irisCenters(tr, width, height);
    const i = iris(t, { width, height, from: c.from, to: c.to, feather: tr.feather, through: true });
    return <Page theme={theme} color={color} width={width} height={height} style={masked(i.mask)} />;
  }
  return null;
};

/** Whether a change draws over the two scenes as they play (true) or draws both scenes itself (false). */
export const coversOnly = (tr: ClipTransition) => tr.mode === "dip" || tr.mode === "morph" || ((tr.mode === "wipe" || tr.mode === "iris") && !!tr.color);

export type ChangeProps = Size & {
  transition: ClipTransition;
  /** The whole change, both sides of the cut. */
  frames: number;
  /** How long the scene before is, so it is held on its last frame. */
  beforeFrames: number;
  /** The theme the change is drawn in: the scene after's. */
  theme: Theme;
  /** The scene before and the scene after as shots: each reads its frame from Remotion, which the change freezes. */
  outgoing: React.ReactNode;
  incoming: React.ReactNode;
};

/** One change between two scenes, any mode the engine names except the seamless ones, which draw nothing. */
export const Change: React.FC<ChangeProps> = (props) => {
  const { transition: tr, frames, beforeFrames, theme, width, height } = props;
  const frame = useCurrentFrame();
  const t = progressAt(frame, frames);
  const at = sideFrames(frame, frames, beforeFrames);
  const out = <Freeze frame={at.outgoing}>{props.outgoing}</Freeze>;
  const inn = <Freeze frame={at.incoming}>{props.incoming}</Freeze>;
  const size = { width, height };
  switch (tr.mode) {
    case "dip":
      return <Cover theme={theme} transition={tr} frames={frames} {...size} />;
    case "wipe": {
      if (tr.color) return <Cover theme={theme} transition={tr} frames={frames} {...size} />;
      const w = wipe(t, { ...size, direction: tr.direction, feather: tr.feather, through: false });
      return (
        <AbsoluteFill>
          <AbsoluteFill>{out}</AbsoluteFill>
          <AbsoluteFill style={w.mask ? masked(w.mask) : { clipPath: w.clipPath }}>{inn}</AbsoluteFill>
        </AbsoluteFill>
      );
    }
    case "iris": {
      if (tr.color) return <Cover theme={theme} transition={tr} frames={frames} {...size} />;
      const c = irisCenters(tr, width, height);
      const i = iris(t, { ...size, from: c.from, to: c.to, feather: tr.feather, through: false });
      return (
        <AbsoluteFill>
          <AbsoluteFill>{out}</AbsoluteFill>
          <AbsoluteFill style={i.mask ? masked(i.mask) : { clipPath: i.clipPath }}>{inn}</AbsoluteFill>
        </AbsoluteFill>
      );
    }
    case "whip-pan":
      return <Whip {...props} t={t} out={out} inn={inn} />;
    case "match-cut": {
      if (!tr.anchors) throw new Error("a match-cut needs its anchors measured from the scenes");
      const m = matchCut(t, { ...size, anchors: tr.anchors });
      const showing = m.showing === "outgoing";
      return (
        <Page theme={theme} color={paintOf(theme, undefined)} {...size}>
          <div style={{ position: "absolute", left: 0, top: 0, width, height, overflow: "hidden", transformOrigin: "0 0", transform: cssMatrix(showing ? m.outgoing : m.incoming) }}>{showing ? out : inn}</div>
        </Page>
      );
    }
    case "morph":
      return <Morph theme={theme} transition={tr} frames={frames} {...size} />;
    default:
      return null;
  }
};

// The two scenes as one strip flying across the frame, smeared along the way it travels by a blur of its own speed.
const Whip: React.FC<ChangeProps & { t: number; out: React.ReactNode; inn: React.ReactNode }> = ({ transition: tr, frames, theme, width, height, t, out, inn }) => {
  const id = `whip${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const w = whipPan(t, { width, height, frames, direction: tr.direction });
  // The strip holds both scenes side by side: the scene before at (ox, oy), the scene after one frame behind it.
  const [ox, oy] = [Math.max(0, w.span[0]), Math.max(0, w.span[1])];
  const [sw, sh] = [width + Math.abs(w.span[0]), height + Math.abs(w.span[1])];
  const blurred = w.blur[0] > 0.05 || w.blur[1] > 0.05;
  const transform = `translate(${width / 2}px, ${height / 2}px) scale(${w.stretch[0]}, ${w.stretch[1]}) translate(${-width / 2}px, ${-height / 2}px) translate(${w.outgoing[0] - ox}px, ${w.outgoing[1] - oy}px)`;
  const at = (x: number, y: number, children: React.ReactNode) => <div style={{ position: "absolute", left: x, top: y, width, height, overflow: "hidden" }}>{children}</div>;
  return (
    <Page theme={theme} color={paintOf(theme, undefined)} width={width} height={height}>
      {blurred && (
        <svg width={0} height={0} style={{ position: "absolute" }} aria-hidden>
          <filter id={id} x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation={`${w.blur[0].toFixed(3)} ${w.blur[1].toFixed(3)}`} edgeMode="duplicate" />
          </filter>
        </svg>
      )}
      <div style={{ position: "absolute", left: 0, top: 0, width: sw, height: sh, transformOrigin: "0 0", transform, filter: blurred ? `url(#${id})` : undefined }}>
        {at(ox, oy, out)}
        {at(ox - w.span[0], oy - w.span[1], inn)}
      </div>
    </Page>
  );
};

// The page over both scenes while one part's outline becomes the other's, drawn in the style's own line as a scene of
// one path, so it looks like the part it leaves from and the part it arrives at.
const Morph: React.FC<Size & { theme: Theme; transition: ClipTransition; frames: number }> = ({ theme, transition: tr, frames, width, height }) => {
  const t = progressAt(useCurrentFrame(), frames);
  const { fps } = useVideoConfig();
  const given = tr.outlines;
  const ready = useMemo(() => {
    if (!given) return undefined;
    // Theme colors by their values, so the two parts' colors can mix on the way.
    const real = (o: MorphOutline): MorphOutline => ({ ...o, ...(o.stroke ? { stroke: paintOf(theme, o.stroke) } : {}), ...(o.fill ? { fill: paintOf(theme, o.fill) } : {}) });
    const outlines = { from: real(given.from), to: real(given.to) };
    return { outlines, plan: planMorph(outlines) };
  }, [given, theme]);
  if (!ready) throw new Error("a morph needs its outlines measured from the scenes");
  const m = morph(t, ready.plan, ready.outlines);
  const scene: Scene = {
    fps,
    width,
    height,
    frames: 1,
    background: paintOf(theme, tr.color),
    nodes: [{ id: m.id ?? "morph", kind: "path", props: { points: m.points, closed: m.closed ? 1 : 0, strokeWidth: m.width, ...(m.stroke ? { stroke: m.stroke } : {}), ...(m.fill ? { fill: m.fill } : {}) } }],
    tracks: [],
    events: [],
  };
  return (
    <AbsoluteFill style={{ opacity: m.cover }}>
      <SceneView scene={scene} theme={theme} frame={0} />
    </AbsoluteFill>
  );
};
