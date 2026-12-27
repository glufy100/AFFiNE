import { describe, expect, it } from 'vitest';

import { eraseStroke } from '../gfx/erase-stroke.js';
import {
  getSolidStrokePoints,
  inkOpacity,
} from '../gfx/perfect-freehand/get-solid-stroke-points.js';

describe('partial erasing and pen styles', () => {
  it('splits a sparse stroke and preserves pressure', () => {
    const fragments = eraseStroke(
      [
        [0, 0, 0.2],
        [100, 0, 0.8],
      ],
      [
        [50, -10],
        [50, 10],
      ],
      5
    );
    expect(fragments).toHaveLength(2);
    expect(fragments?.[0][0]).toEqual([0, 0, 0.2]);
    expect(fragments?.[1].at(-1)?.[0]).toBe(100);
    expect(fragments?.[0].at(-1)?.[0]).toBeLessThan(45);
    expect(fragments?.[1][0][0]).toBeGreaterThan(55);
  });
  it('does not rewrite unaffected strokes and removes fully covered ones', () => {
    expect(
      eraseStroke(
        [
          [0, 0],
          [1, 0],
        ],
        [[20, 20]],
        3
      )
    ).toBeNull();
    expect(
      eraseStroke(
        [
          [0, 0],
          [1, 0],
        ],
        [[0, 0]],
        3
      )
    ).toEqual([]);
  });
  it('uses the same opacity and stroke options for pen variants', () => {
    expect(inkOpacity()).toBe(1);
    expect(inkOpacity('marker')).toBe(0.4);
    expect(
      getSolidStrokePoints(
        [
          [0, 0, 0.3],
          [10, 8, 0.8],
        ],
        8,
        'marker'
      )
    ).not.toEqual(
      getSolidStrokePoints(
        [
          [0, 0, 0.3],
          [10, 8, 0.8],
        ],
        8,
        'fountain'
      )
    );
  });
});
