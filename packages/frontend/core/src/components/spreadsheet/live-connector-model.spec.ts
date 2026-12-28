// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { PointLocation } from '@blocksuite/affine/global/gfx';
import type { ConnectorElementModel } from '@blocksuite/affine/model';
import {
  canvasBindingStorageKey,
  ConnectorMode,
  connectorStyleBindingKey,
} from '@blocksuite/affine/model';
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

it('protects grouped descendants, incident bound connectors, and history until unlink', () => {
  const workspace = new TestWorkspace({ id: 'guard' });
  workspace.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const store = workspace.createDoc('guard').getStore({ extensions });
  initDocFromProps(store, undefined, {});
  const surface = getSurfaceBlock(store)!;
  const shape = surface.addElement({ type: 'shape', xywh: '[0,0,100,100]' });
  const wire = surface.addElement({
    type: 'connector',
    mode: ConnectorMode.Straight,
    source: { id: shape, position: [1, 0.5] },
    target: { position: [300, 50] },
    strokeWidth: 4,
  });
  const group = surface.addElement({
    type: 'group',
    children: { [shape]: true },
    title: 'Group',
  });
  const map = store.spaceDoc.getMap(canvasBindingStorageKey);
  const key = connectorStyleBindingKey(wire, 'strokeWidth');
  map.set(key, 'malformed-but-protected');
  expect(surface.deletionClosure([group])).toEqual(
    expect.arrayContaining([group, shape, wire])
  );
  const before = Y.encodeStateAsUpdate(store.spaceDoc);
  expect(() => surface.deleteElement(wire)).toThrow(/unlink canvas values/);
  expect(() => surface.updateElement(wire, { strokeWidth: 16 })).toThrow(
    /linked connector style/
  );
  expect(surface.canRemoveEmptyGroup(shape)).toBe(false);
  expect(() => surface.deleteElement(group)).toThrow(/unlink canvas values/);
  expect(store.history.undoManager.canUndo()).toBe(false);
  expect(store.history.undoManager.undo()).toBeNull();
  expect(store.history.undoManager.redo()).toBeNull();
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(before);
  expect(surface.hasElementById(shape)).toBe(true);
  expect(surface.hasElementById(group)).toBe(true);
  expect(surface.hasElementById(wire)).toBe(true);
  const model = surface.getElementById(wire) as ConnectorElementModel;
  model.liveStrokeWidth = 6;
  model.liveStroke = '#123456';
  expect(model.displayStrokeWidth).toBe(6);
  expect(model.displayStroke).toBe('#123456');
  expect(model.strokeWidth).toBe(4);
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(before);
  map.delete(key);
  map.set(
    'shape-label:' + shape,
    JSON.stringify({ sourceDocId: 'other', cell: 'A1' })
  );
  expect(() => surface.deleteElement(group)).toThrow(/unlink canvas values/);
  expect(surface.hasElementById(shape)).toBe(true);
  map.delete('shape-label:' + shape);
  model.liveStrokeWidth = undefined;
  expect(model.displayStrokeWidth).toBe(4);
  expect(() => surface.deleteElement(wire)).not.toThrow();
  expect(() => surface.deleteElement(group)).not.toThrow();
  expect(surface.hasElementById(group)).toBe(false);
  expect(surface.hasElementById(shape)).toBe(false);
});
