import type { IVec, IVec3 } from '../model/index.js';
import { getStroke } from './get-stroke.js';

export type InkStyle = 'pen' | 'pencil' | 'fountain' | 'marker';

export function inkOpacity(style?: InkStyle): number {
  return style === 'pencil' ? 0.62 : style === 'marker' ? 0.4 : 1;
}

export function getSolidStrokePoints(
  points: (IVec | IVec3)[],
  lineWidth: number,
  style: InkStyle = 'pen'
) {
  return getStroke(points, {
    size: lineWidth,
    thinning:
      style === 'marker'
        ? 0
        : style === 'fountain'
          ? 0.85
          : style === 'pencil'
            ? 0.25
            : 0.6,
    streamline: style === 'pencil' ? 0.15 : 0.5,
    smoothing: style === 'pencil' ? 0.25 : 0.5,
    easing: t => Math.sin((t * Math.PI) / 2),
    simulatePressure: points[0]?.length === 2,
  });
}
