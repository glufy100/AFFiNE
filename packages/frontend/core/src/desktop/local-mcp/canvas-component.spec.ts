// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';

import { parseDrawioCanvas, toDrawio } from './canvas-component';

vi.mock('@blocksuite/affine/gfx/connector', () => ({}));

it('round trips a small editable diagram without external ids or executable markup', () => {
  const xml = toDrawio([
    {
      kind: 'shape',
      key: 'a',
      shape: 'rect',
      bounds: { x: 0, y: 0, width: 100, height: 40 },
      text: '<server>&',
      fill: '#ffffff',
    },
    {
      kind: 'shape',
      key: 'b',
      shape: 'ellipse',
      bounds: { x: 200, y: 40, width: 100, height: 50 },
      text: 'Switch',
    },
    {
      kind: 'connector',
      key: 'e',
      from: 'a',
      to: 'b',
      mode: 'orthogonal',
      waypoints: [
        [150, 20],
        [150, 60],
      ],
      label: 'LAN',
      cornerRadius: 8,
    },
  ]);
  expect(xml).toContain('&lt;server&gt;&amp;');
  const result = parseDrawioCanvas({ xml, origin: [10, 20] });
  expect(result.operations[0]).toMatchObject({
    key: 'node-1',
    bounds: { x: 10, y: 20, width: 100, height: 40 },
    text: '<server>&',
  });
  expect(result.operations[1]).toMatchObject({
    key: 'node-2',
    shape: 'ellipse',
  });
  expect(result.operations[2]).toMatchObject({
    from: 'node-1',
    to: 'node-2',
    waypoints: [
      [160, 40],
      [160, 80],
    ],
    label: 'LAN',
  });
});
it('refuses XML entities, compressed files and unsupported-only diagrams', () => {
  expect(() =>
    parseDrawioCanvas({
      xml: '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><mxGraphModel/>',
    })
  ).toThrow();
  expect(() =>
    parseDrawioCanvas({ xml: '<mxfile><diagram>compressed</diagram></mxfile>' })
  ).toThrow();
  expect(() =>
    parseDrawioCanvas({
      xml: '<mxGraphModel><root><mxCell id="0"/></root></mxGraphModel>',
    })
  ).toThrow();
});
