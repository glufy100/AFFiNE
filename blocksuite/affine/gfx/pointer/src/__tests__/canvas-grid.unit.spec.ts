import { gridStyle } from '@blocksuite/affine-block-surface';
import {
  CanvasGridSchema,
  defaultCanvasGrid,
  preciseBounds,
  snapAxis,
} from '@blocksuite/affine-shared/services';
import { Bound } from '@blocksuite/global/gfx';
import type { GfxController } from '@blocksuite/std/gfx';
import { expect, it, vi } from 'vitest';

import { SnapOverlay } from '../snap/snap-overlay.js';

it('keeps the legacy grid passive and custom tiles on the model origin through zoom', () => {
  const viewport = { zoom: 1, translateX: 0, translateY: 0 };
  expect(gridStyle(viewport).backgroundSize).toBe('20px 20px');
  expect(snapAxis(12, 0, undefined, defaultCanvasGrid, 8)).toBe(0);
  const grid = CanvasGridSchema.parse({ style: 'dots', grid: true, step: 25 });
  expect(
    gridStyle({ ...viewport, zoom: 1.25, translateX: -50 }, grid)
  ).toMatchObject({
    backgroundPosition: '-65.625px -15.625px',
    backgroundSize: '31.25px 31.25px',
  });
  expect(
    gridStyle({ ...viewport, zoom: 0.1 }, { ...grid, style: 'lines' })
      .backgroundSize
  ).toBe('10px 10px,10px 10px');
  expect(gridStyle(viewport, { ...grid, style: 'none' }).backgroundImage).toBe(
    'none'
  );
  expect(CanvasGridSchema.safeParse({ step: 0 }).success).toBe(false);
});

it('prioritizes object anchors including zero, guides and grid independently on each axis', () => {
  const grid = { ...defaultCanvasGrid, grid: true, guideX: 21 };
  const search = vi.fn(
    () => new Set([{ elementBound: new Bound(23, 200, 30, 30) }])
  );
  const gfx = {
    grid: { search },
    viewport: { zoom: 1, viewportBounds: new Bound(0, 0, 500, 500) },
    std: { get: () => ({ canvasGrid: grid }) },
  };
  const overlay = new SnapOverlay(gfx as unknown as GfxController);
  const bound = new Bound(23, -17, 30, 30);
  expect(overlay.align(bound)).toEqual({ dx: 0, dy: -3 });
  grid.objects = false;
  expect(overlay.align(bound)).toEqual({ dx: -2, dy: -3 });
  grid.guides = false;
  search.mockClear();
  expect(overlay.align(bound)).toEqual({ dx: -3, dy: -3 });
  expect(search).not.toHaveBeenCalled();
  expect(overlay.alignResize([23, 17], ['vertical'])).toEqual({ dx: 0, dy: 3 });
  gfx.viewport.zoom = 4;
  expect(overlay.align(bound)).toEqual({ dx: 0, dy: 0 });
  gfx.viewport.zoom = 1;
  grid.grid = false;
  expect(overlay.align(bound)).toEqual({ dx: 0, dy: 0 });
});

it('locks numeric dimensions without moving the origin or accepting invalid geometry', () => {
  const box = new Bound(-2, 3, 100, 40);
  expect(preciseBounds(box, 'h', 50, true)).toEqual({
    x: -2,
    y: 3,
    w: 125,
    h: 50,
  });
  expect(preciseBounds(box, 'w', 50, false)?.h).toBe(40);
  expect(preciseBounds(box, 'w', 0, true)).toBeUndefined();
  expect(preciseBounds(box, 'x', Infinity, false)).toBeUndefined();
});
