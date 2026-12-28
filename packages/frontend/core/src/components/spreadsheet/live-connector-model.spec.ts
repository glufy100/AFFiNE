// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { PointLocation } from '@blocksuite/affine/global/gfx';
import type { ConnectorElementModel } from '@blocksuite/affine/model';
import { ConnectorMode } from '@blocksuite/affine/model';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { expect, it } from 'vitest';
import * as Y from 'yjs';

it('uses fixed local connector bounds and serializes only authored fallback content', () => {
  const workspace = new TestWorkspace({ id: 'diagram' });
  workspace.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const store = workspace.createDoc('diagram').getStore({ extensions });
  initDocFromProps(store, undefined, {});
  const surface = getSurfaceBlock(store)!;
  const id = surface.addElement({
    type: 'connector',
    mode: ConnectorMode.Straight,
    source: { position: [100, 100] },
    target: { position: [300, 100] },
    text: new Y.Text('Fallback'),
    labelXYWH: [175, 90, 50, 20],
    labelDisplay: true,
  });
  const wire = surface.getElementById(id) as ConnectorElementModel;
  wire.xywh = '[100,100,200,0]';
  wire.path = [new PointLocation([0, 0]), new PointLocation([200, 0])];
  const original = Y.encodeStateAsUpdate(store.spaceDoc);
  const authored = wire.yMap.toJSON();
  expect(wire.displayLabelText).toBe('Fallback');

  wire.liveLabel = 'Private rate 31';
  expect(wire.displayLabelText).toBe('Private rate 31');
  expect(wire.displayLabelXYWH).toEqual([120, 84, 160, 32]);
  expect(wire.hasLabel()).toBe(true);
  expect(wire.labelIncludesPoint([200, 100])).toBe(true);

  wire.liveLabel = 'A much longer private rate 441879';
  expect(wire.displayLabelXYWH).toEqual([120, 84, 160, 32]);
  expect(wire.yMap.toJSON()).toEqual(authored);
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(original);

  wire.liveLabel = undefined;
  expect(wire.displayLabelText).toBe('Fallback');
  expect(wire.displayLabelXYWH).toEqual([175, 90, 50, 20]);
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(original);
});
