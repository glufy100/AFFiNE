import type { CanvasGrid } from '@blocksuite/affine-shared/services';
import { clamp } from '@blocksuite/global/gfx';

import { GRID_GAP_MAX, GRID_GAP_MIN } from '../consts';

export function getBgGridGap(zoom: number, spacing?: number) {
  // At low zoom draw a subset of the model lattice. Rounding the tile
  // would otherwise drift away from exact model coordinates during a pan.
  if (spacing && zoom > 0) {
    const gap = spacing * zoom;
    return gap * 2 ** Math.max(0, Math.ceil(Math.log2(GRID_GAP_MIN / gap)));
  }
  const step = zoom < 0.5 ? 2 : 1 / (Math.floor(zoom) || 1);
  const gap = clamp(20 * step * zoom, GRID_GAP_MIN, GRID_GAP_MAX);

  return Math.round(gap);
}

export function gridStyle(
  {
    zoom,
    translateX,
    translateY,
  }: { zoom: number; translateX: number; translateY: number },
  grid?: CanvasGrid,
  color = 'var(--affine-edgeless-grid-color)'
) {
  const legacy = (!grid || grid.style === 'auto') && !grid?.grid;
  const gap = getBgGridGap(zoom, legacy ? undefined : grid?.step);
  const images: string[] = [],
    sizes: string[] = [],
    positions: string[] = [],
    repeats: string[] = [];
  function layer(
    image: string,
    x: number,
    y: number,
    size: string,
    repeat: string
  ) {
    images.push(image);
    positions.push(x + 'px ' + y + 'px');
    sizes.push(size);
    repeats.push(repeat);
  }
  if (grid?.guides) {
    const ink =
      'linear-gradient(var(--affine-primary-color),var(--affine-primary-color))';
    if (grid.guideX !== undefined)
      layer(ink, translateX + grid.guideX * zoom, 0, '1px 100%', 'no-repeat');
    if (grid.guideY !== undefined)
      layer(ink, 0, translateY + grid.guideY * zoom, '100% 1px', 'no-repeat');
  }
  const tile = gap + 'px ' + gap + 'px';
  if (grid?.style === 'lines') {
    for (const angle of [0, 90])
      layer(
        'linear-gradient(' + angle + 'deg,' + color + ' 1px, transparent 1px)',
        translateX,
        translateY,
        tile,
        'repeat'
      );
  } else if (grid?.style !== 'none') {
    const offset = legacy ? 0 : gap / 2;
    layer(
      'radial-gradient(' + color + ' 1px, transparent 1px)',
      translateX - offset,
      translateY - offset,
      tile,
      'repeat'
    );
  }
  return {
    backgroundImage: images.join(',') || 'none',
    backgroundSize: sizes.join(','),
    backgroundPosition: positions.join(','),
    backgroundRepeat: repeats.join(','),
  };
}
