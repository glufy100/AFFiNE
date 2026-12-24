// @vitest-environment happy-dom
import type { Text } from '@blocksuite/affine/store';
import { describe, expect, it, vi } from 'vitest';

import { displayValue, filterRows, patchText } from './data';

describe('linked data', () => {
  it('filters labels and sorts titles without changing source order or row identity', () => {
    const rows = [
      { id: 'one', title: 'VM 10', values: ['Debian'] },
      { id: 'two', title: 'VM 2', values: ['Debian'] },
      { id: 'three', title: 'Other', values: ['Alpine'] },
    ];
    expect(filterRows(rows, ' debian ', 'asc')).toEqual([rows[1], rows[0]]);
    expect(filterRows(rows, 'VM', 'desc')).toEqual([rows[0], rows[1]]);
    expect(rows.map(row => row.id)).toEqual(['one', 'two', 'three']);
    expect(
      displayValue(
        {
          id: 'c',
          type: 'select',
          name: 'OS',
          data: { options: [{ id: 'linux', value: 'Debian' }] },
        },
        'linux'
      )
    ).toBe('Debian');
  });

  it('patches just the changed characters and keeps emoji intact', () => {
    const before = 'A😀B';
    const replace = vi.fn();
    const text = {
      toString: () => before,
      length: before.length,
      replace,
    } as unknown as Text;
    patchText(text, before, 'A😁B');
    expect(replace).toHaveBeenCalledWith(1, 2, '😁');
  });

  it('never applies an edit to a stale source value', () => {
    const replace = vi.fn();
    const text = {
      toString: () => 'remote',
      length: 6,
      replace,
    } as unknown as Text;
    patchText(text, 'before', 'local');
    expect(replace).not.toHaveBeenCalled();
  });
});
