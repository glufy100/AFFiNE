import { describe, expect, it } from 'vitest';

import { roundedPolylinePath } from '../gfx/rounded-path.js';

describe('rounded polyline', () => {
  it('preserves the endpoints and creates a quadratic bend', () => {
    expect(
      roundedPolylinePath(
        [
          [0, 0],
          [100, 0],
          [100, 80],
        ],
        20
      )
    ).toBe('M 0 0 L 80 0 Q 100 0 100 20 L 100 80');
  });
  it('caps the trim on short consecutive segments', () => {
    expect(
      roundedPolylinePath(
        [
          [0, 0],
          [10, 0],
          [10, 8],
          [20, 8],
        ],
        30
      )
    ).toBe('M 0 0 L 6 0 Q 10 0 10 4 L 10 4 Q 10 8 14 8 L 20 8');
  });
  it('handles degenerate and collinear routes without NaN', () => {
    expect(
      roundedPolylinePath(
        [
          [0, 0],
          [0, 0],
          [5, 0],
          [10, 0],
        ],
        8
      )
    ).toBe('M 0 0 L 0 0 L 5 0 L 10 0');
    expect(roundedPolylinePath([], 4)).toBe('');
    expect(
      roundedPolylinePath(
        [
          [0, 0],
          [2, 0],
          [2, 2],
        ],
        0
      )
    ).not.toContain('Q');
  });
});

it('moves only an interior orthogonal segment', async () => {
  const { moveOrthogonalSegment } = await import('../gfx/rounded-path.js');
  const route = [
    [0, 0],
    [20, 0],
    [20, 30],
    [40, 30],
  ];
  expect(moveOrthogonalSegment(route, 1, 5)).toEqual([
    [25, 0],
    [25, 30],
  ]);
  expect(moveOrthogonalSegment(route, 0, 5)).toBeNull();
  expect(route[1]).toEqual([20, 0]);
});

it('bridges only proper crossings away from corners and shared endpoints', () => {
  const others = [
    [
      [50, -20],
      [50, 20],
    ],
    [
      [0, -10],
      [0, 10],
    ],
    [
      [10, 0],
      [90, 0],
    ],
  ];
  expect(
    roundedPolylinePath(
      [
        [0, 0],
        [100, 0],
      ],
      0,
      others,
      8
    )
  ).toBe('M 0 0 L 42 0 Q 50 16 58 0 L 100 0');
});
