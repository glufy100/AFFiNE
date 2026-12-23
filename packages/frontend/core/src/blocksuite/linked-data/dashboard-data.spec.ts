import { describe, expect, it } from 'vitest';

import {
  type DashboardData,
  dashboardRows,
  defaultTiles,
  pointsFor,
} from './dashboard-data';

const source: DashboardData = {
  fields: [
    { id: 'os', name: 'System' },
    { id: 'cost', name: 'Cost' },
  ],
  rows: [
    ['Linux', '-1,5'],
    ['Linux', '20'],
    ['BSD', '0'],
    ['Linux', ''],
    ['Windows', '#REF!'],
  ].map(
    ([os, cost]) =>
      new Map([
        ['os', os],
        ['cost', cost],
      ])
  ),
};
const [count, total, bars] = defaultTiles(source);

describe('dashboard measures', () => {
  it('counts source rows separately from numeric observations', () => {
    expect(pointsFor(count, source.rows)).toEqual([{ name: '', value: 5 }]);
    expect(pointsFor(total, source.rows)).toEqual([{ name: '', value: 18.5 }]);
    expect(pointsFor(bars, source.rows)).toEqual([
      { name: 'Linux', value: 18.5 },
      { name: 'BSD', value: 0 },
    ]);
  });
  it('filters without changing the order or contents of the source', () => {
    const rows = dashboardRows(source, 'linux', 'desc');
    expect(pointsFor({ ...total, operation: 'average' }, rows)[0].value).toBe(
      9.25
    );
    expect(pointsFor({ ...total, operation: 'minimum' }, rows)[0].value).toBe(
      -1.5
    );
    expect(pointsFor({ ...total, operation: 'maximum' }, rows)[0].value).toBe(
      20
    );
    expect(
      pointsFor({ ...total, operation: 'distinct', field: 'os' }, rows)[0].value
    ).toBe(1);
    expect(source.rows).toHaveLength(5);
  });
  it('distinguishes no data from zero', () => {
    expect(pointsFor(total, [])).toEqual([]);
    expect(pointsFor(count, [])).toEqual([{ name: '', value: 0 }]);
    expect(pointsFor(total, [source.rows[2]])[0].value).toBe(0);
  });
});
