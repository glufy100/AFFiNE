import { describe, expect, it } from 'vitest';

import { arrange, inspectLayout, type Link, routeLinks } from './layout';

const node = (x: number, y: number) => ({ x, y, width: 60, height: 40 });
function edge(from: string, to: string): Link {
  return { from, to, start: [1, 0.5], end: [0, 0.5], via: [] };
}

describe('Edgeless layout', () => {
  it('reports crossings, avoids fixed shapes and keeps preview immutable', () => {
    const boxes = new Map([
      ['a', node(0, 0)],
      ['b', node(0, 120)],
      ['c', node(210, 120)],
      ['d', node(210, 0)],
      ['fixed', node(100, 0)],
    ]);
    const links = [edge('a', 'c'), edge('b', 'd')];
    expect(inspectLayout(boxes, links).crossings).toBe(1);
    const preview = arrange(boxes, links, ['a', 'b', 'c', 'd'], true, 40);
    expect(inspectLayout(preview, links)).toMatchObject({
      overlaps: 0,
      crossings: 0,
    });
    expect(boxes.get('c')).toEqual(node(210, 120));
    expect(preview.get('fixed')).toEqual(boxes.get('fixed'));
  });
  it('terminates on cycles and accounts for bends in connector routes', () => {
    const boxes = new Map([
      ['a', node(0, 0)],
      ['b', node(0, 120)],
      ['c', node(210, 120)],
      ['d', node(210, 0)],
    ]);
    const links = [edge('a', 'd'), edge('b', 'c')];
    links[0].via = [[120, 200]];
    expect(inspectLayout(boxes, links).crossings).toBe(1);
    links.push(edge('d', 'a'));
    const preview = arrange(boxes, links, [...boxes.keys()], false, 40);
    expect(inspectLayout(preview, links).overlaps).toBe(0);
  });
});

it('routes around an unselected obstacle and reports overlapping labels and lines', () => {
  const boxes = new Map([
    ['a', node(0, 0)],
    ['b', node(300, 0)],
    ['c', node(150, 0)],
  ]);
  const link = {
    ...edge('a', 'b'),
    label: { width: 42, height: 20, distance: 0.5 },
  };
  const before = inspectLayout(boxes, [link, link]);
  const kinds = before.collisions.map(c => c.kind);
  expect(kinds).toEqual(
    expect.arrayContaining([
      'line-shape',
      'label-shape',
      'label-label',
      'line-label',
    ])
  );
  const rerouted = routeLinks(boxes, [link], new Set(['a']));
  expect(inspectLayout(boxes, rerouted).intersections).toBe(0);
  expect(
    routeLinks(boxes, [{ ...link, locked: true }], new Set(['a']))[0].via
  ).toEqual([]);
});
