import React from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { ambientField, type AmbientBackdrop, type AmbientField } from '../engine/render/shaders.ts';

/** SVG-only marks; composited opacity bounds contrast even where paths overlap. */
export const AmbientPaths: React.FC<{ field: AmbientField }> = ({ field }) => (
  <g opacity={field.opacity}>{field.paths.map((p, i) => <path key={i} {...p} />)}</g>
);
export const ShaderLayer: React.FC<AmbientBackdrop & { palette: readonly string[] }> = (props) => {
  const frame = useCurrentFrame(), { width, height, fps } = useVideoConfig();
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
    <AmbientPaths field={ambientField({ ...props, frame, width, height, fps })} />
  </svg>;
};

export { withAmbientBackdrop } from "../engine/render/shaders.ts";
