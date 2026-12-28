import {
  type ConnectorElementModel,
  ConnectorLabelOffsetAnchor,
  ConnectorMode,
  PointStyle,
  ShapeType,
  StrokeStyle,
} from '@blocksuite/affine/model';
import { describe, expect, it } from 'vitest';
import { Doc, type Text } from 'yjs';

import { connectorStyle, shapeStyle } from './canvas-style';

function textOf(value: Text | undefined) {
  if (!value) return;
  const doc = new Doc();
  try {
    doc.getMap('test').set('text', value);
    return value.toString();
  } finally {
    doc.destroy();
  }
}

describe('canvas operation styles', () => {
  it('keeps stable native preset defaults for the MCP contract', () => {
    const props = shapeStyle({ preset: 'router', fill: '#FFFFFF' });
    expect(props).toMatchObject({
      shapeType: ShapeType.Ellipse,
      radius: 0,
      filled: true,
      fillColor: '#FFFFFF',
      strokeColor: '#2563EB',
    });
    expect(textOf(props.text)).toBe('↔ Router');
    expect(() => shapeStyle({ preset: 'missing' })).toThrow(
      'Unknown shape preset.'
    );
  });

  it('can change a shape icon without duplicating it or replacing its text', () => {
    expect(textOf(shapeStyle({ icon: '★' }, '↔ Existing', '↔').text)).toBe(
      '★ Existing'
    );
    expect(
      textOf(shapeStyle({ text: 'Updated' }, '↔ Existing', '↔').text)
    ).toBe('↔ Updated');
    expect(shapeStyle({ borderStyle: 'dash', borderWidth: 0 })).toEqual({
      strokeStyle: StrokeStyle.Dash,
      strokeWidth: 0,
    });
  });

  const args = { docId: 'd', from: 'a', to: 'b' };
  it('applies connector defaults and explicit endpoint style overrides', () => {
    const props = connectorStyle(
      {
        ...args,
        arrows: 'both',
        endStyle: PointStyle.Diamond,
        lineStyle: 'dot',
        cornerRadius: 16,
        jumpRadius: 0,
        label: 'Link',
      },
      'a',
      'b'
    );
    expect(props).toMatchObject({
      mode: ConnectorMode.Orthogonal,
      dotted: true,
      strokeStyle: StrokeStyle.Solid,
      source: { id: 'a', position: [1, 0.5] },
      target: { id: 'b', position: [0, 0.5] },
      frontEndpointStyle: PointStyle.Arrow,
      rearEndpointStyle: PointStyle.Diamond,
      cornerRadius: 16,
      jumpRadius: 0,
      labelDisplay: true,
    });
    expect(textOf(props.text)).toBe('Link');
  });

  it('retains the existing route and label anchor when only the requested style changes', () => {
    const old = {
      mode: ConnectorMode.Straight,
      waypoints: [[1, 2]],
      source: { position: [0, 0.5] },
      target: { position: [1, 0.5] },
      labelOffset: {
        distance: 0.25,
        anchor: ConnectorLabelOffsetAnchor.Center,
      },
    } as unknown as ConnectorElementModel;
    const props = connectorStyle(
      {
        docId: 'd',
        elementId: 'connector',
        labelDistance: 0.75,
      },
      'a',
      'b',
      old
    );
    expect(props).toMatchObject({
      mode: ConnectorMode.Straight,
      waypoints: [[1, 2]],
      source: { id: 'a', position: [0, 0.5] },
      target: { id: 'b', position: [1, 0.5] },
      labelOffset: {
        distance: 0.75,
        anchor: ConnectorLabelOffsetAnchor.Center,
      },
    });
    expect(old.labelOffset?.distance).toBe(0.25);
    expect(() =>
      connectorStyle({ ...args, mode: 'curve', waypoints: [[1, 2]] }, 'a', 'b')
    ).toThrow('Use straight or orthogonal mode for waypoints.');
    expect(
      connectorStyle({ ...args, mode: 'curve', waypoints: [] }, 'a', 'b')
    ).toMatchObject({ mode: ConnectorMode.Curve, waypoints: [] });
  });
});
