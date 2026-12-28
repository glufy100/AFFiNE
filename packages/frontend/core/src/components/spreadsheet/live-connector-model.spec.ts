// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { PointLocation } from '@blocksuite/affine/global/gfx';
import type {
  ConnectorElementModel,
  ShapeElementModel,
} from '@blocksuite/affine/model';
import {
  canvasBindingStorageKey,
  ConnectorMode,
  connectorStyleBindingKey,
  FrameBlockModel,
  GroupElementModel,
  MindmapElementModel,
  shapeStyleBindingKey,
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
    /linked canvas style/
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

it('projects shape styles without geometry or Yjs changes and guards raw bound fields', () => {
  const workspace = new TestWorkspace({ id: 'shape-style' });
  workspace.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const store = workspace.createDoc('shape-style').getStore({ extensions });
  initDocFromProps(store, undefined, {});
  const surface = getSurfaceBlock(store)!;
  const id = surface.addElement({
    type: 'shape',
    xywh: '[0,0,100,100]',
    filled: false,
    fillColor: '#aabbcc',
    strokeColor: '#000000',
    strokeWidth: 3,
  });
  const shape = surface.getElementById(id) as ShapeElementModel;
  const map = store.spaceDoc.getMap(canvasBindingStorageKey);
  const key = shapeStyleBindingKey(id, 'fillColor');
  map.set(key, 'malformed-but-protected');
  const authored = Y.encodeStateAsUpdate(store.spaceDoc);
  const geometry = shape.xywh;
  shape.liveFillColor = '#ff0000';
  shape.liveStrokeColor = '#112233';
  shape.liveStrokeWidth = 8;
  expect(shape.displayFilled).toBe(true);
  expect(shape.filled).toBe(false);
  expect(shape.displayFillColor).toBe('#ff0000');
  expect(shape.displayStrokeColor).toBe('#112233');
  expect(shape.displayStrokeWidth).toBe(8);
  expect(shape.xywh).toBe(geometry);
  expect(shape.includesPoint(20, 20, { ignoreTransparent: true })).toBe(true);
  expect(() => surface.updateElement(id, { fillColor: '#abcdef' })).toThrow(
    /linked canvas style/
  );
  expect(() => surface.updateElement(id, { filled: true })).toThrow(
    /linked canvas style/
  );
  expect(() => surface.deleteElement(id)).toThrow(/unlink canvas values/);
  expect(store.history.undoManager.undo()).toBeNull();
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(authored);
  shape.liveFillColor = undefined;
  shape.liveStrokeColor = undefined;
  shape.liveStrokeWidth = undefined;
  expect(shape.displayFilled).toBe(false);
  expect(shape.displayFillColor).toBe('#aabbcc');
  expect(shape.displayStrokeColor).toBe('#000000');
  expect(shape.displayStrokeWidth).toBe(3);
  expect(shape.includesPoint(20, 20, { ignoreTransparent: true })).toBe(false);
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(authored);
  map.delete(key);
  expect(() => surface.updateElement(id, { filled: true })).not.toThrow();
  expect(() => surface.deleteElement(id)).not.toThrow();
});

it('preflights mindmap node subtrees before removing their bound descendants or incident connectors', () => {
  const workspace = new TestWorkspace({ id: 'mindmap-guard' });
  workspace.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const store = workspace.createDoc('mindmap-guard').getStore({ extensions });
  initDocFromProps(store, undefined, {});
  const surface = getSurfaceBlock(store)!;
  const id = surface.addElement({
    type: 'mindmap',
    children: {
      text: 'Root',
      children: [{ text: 'Branch', children: [{ text: 'Bound leaf' }] }],
    },
  });
  const mindmap = surface.getElementById(id);
  expect(mindmap).toBeInstanceOf(MindmapElementModel);
  if (!(mindmap instanceof MindmapElementModel))
    throw new Error('Missing mindmap');
  const branch = mindmap.tree.children[0];
  const leaf = branch.children[0];
  const wire = surface.addElement({
    type: 'connector',
    mode: ConnectorMode.Straight,
    source: { id: leaf.id, position: [1, 0.5] },
    target: { position: [300, 50] },
  });
  const map = store.spaceDoc.getMap(canvasBindingStorageKey);
  const key = connectorStyleBindingKey(wire, 'strokeWidth');
  map.set(key, 'malformed-but-protected');
  expect(surface.deletionClosure([branch.id])).toEqual(
    expect.arrayContaining([branch.id, leaf.id, wire])
  );
  expect(surface.checkDeletion([branch.id])).toMatch(/unlink canvas values/);
  const before = Y.encodeStateAsUpdate(store.spaceDoc);
  expect(() => surface.deleteElement(branch.id)).toThrow(
    /unlink canvas values/
  );
  // oxlint-disable-next-line unicorn/prefer-dom-node-remove
  expect(() => mindmap.removeChild(branch.element)).toThrow(
    /unlink canvas values/
  );
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(before);
  expect(mindmap.children.has(branch.id)).toBe(true);
  expect(mindmap.children.has(leaf.id)).toBe(true);
  map.delete(key);
  const updates: Uint8Array[] = [];
  store.spaceDoc.on('update', update => updates.push(update));
  // oxlint-disable-next-line unicorn/prefer-dom-node-remove
  mindmap.removeChild(branch.element);
  expect(mindmap.children.has(branch.id)).toBe(false);
  expect(mindmap.children.has(leaf.id)).toBe(false);
  expect(surface.hasElementById(branch.id)).toBe(false);
  expect(surface.hasElementById(leaf.id)).toBe(false);
  expect(surface.hasElementById(wire)).toBe(false);
  expect(updates).toHaveLength(1);
});

it('keeps group title projection local and prevents native rename, deletion and history removal', () => {
  const workspace = new TestWorkspace({ id: 'group-title' });
  workspace.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const store = workspace.createDoc('group-title').getStore({ extensions });
  initDocFromProps(store, undefined, {});
  const surface = getSurfaceBlock(store)!;
  const first = surface.addElement({ type: 'shape', xywh: '[0,0,100,100]' });
  const second = surface.addElement({ type: 'shape', xywh: '[120,0,100,100]' });
  const id = surface.addElement({
    type: 'group',
    children: { [first]: true, [second]: true },
    title: 'Original module',
  });
  const group = surface.getElementById(id);
  if (!(group instanceof GroupElementModel))
    throw new Error('Missing native group');
  const map = store.spaceDoc.getMap(canvasBindingStorageKey);
  const key = 'group-label:' + id;
  map.set(key, JSON.stringify({ sourceDocId: 'other', cell: 'A1' }));
  const before = Y.encodeStateAsUpdate(store.spaceDoc);
  const bound = group.xywh;
  group.liveLabel = 'Private module title';
  expect(group.displayTitle).toBe('Private module title');
  expect(group.title.toString()).toBe('Original module');
  expect(group.xywh).toBe(bound);
  expect(group.childIds).toEqual([first, second]);
  expect(() => surface.updateElement(id, { title: 'Wrong' })).toThrow(
    /linked group title/
  );
  expect(() => surface.deleteElement(id)).toThrow(/unlink canvas values/);
  expect(
    store.checkMutation({ kind: 'canvas-delete', elementIds: [id] })
  ).toMatch(/unlink canvas values/);
  expect(store.history.undoManager.undo()).toBeNull();
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(before);
  group.liveLabel = undefined;
  expect(group.displayTitle).toBe('Original module');
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(before);
  map.delete(key);
  expect(() =>
    surface.updateElement(id, { title: 'Unlinked module' })
  ).not.toThrow();
  expect(group.displayTitle).toBe('Unlinked module');
});

it('projects a native frame title without writing its block props and guards generic frame deletion or renaming', () => {
  const workspace = new TestWorkspace({ id: 'frame-title' });
  workspace.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const store = workspace.createDoc('frame-title').getStore({ extensions });
  initDocFromProps(store, undefined, {});
  const surface = getSurfaceBlock(store)!;
  const id = store.addBlock(
    'affine:frame',
    { xywh: '[100,100,200,100]', presentationIndex: 'a0' },
    surface.id
  );
  const frame = store.getModelById(id);
  if (!(frame instanceof FrameBlockModel))
    throw new Error('Missing native frame');
  frame.props.title.insert('Authored slide', 0);
  const map = store.spaceDoc.getMap(canvasBindingStorageKey);
  const key = 'frame-label:' + id;
  map.set(key, JSON.stringify({ sourceDocId: 'source', cell: 'A1' }));
  const before = Y.encodeStateAsUpdate(store.spaceDoc);
  const events: string[] = [];
  const sub = frame.propsUpdated.subscribe(({ key }) => events.push(key));
  frame.liveLabel = 'Slide 55';
  frame.liveLabel = 'Slide 55';
  expect(frame.displayTitle).toBe('Slide 55');
  expect(frame.props.title.toString()).toBe('Authored slide');
  expect(events).toEqual(['liveLabel']);
  expect(() => store.updateBlock(frame, { title: frame.props.title })).toThrow(
    /unlink canvas values/
  );
  expect(() => store.deleteBlock(frame)).toThrow(/unlink canvas values/);
  expect(() => store.updateBlock(surface, { children: [] })).toThrow(
    /unlink canvas values/
  );
  expect(() => store.updateBlock(surface, () => {})).toThrow(
    /unlink canvas values/
  );
  expect(
    store.checkMutation({ kind: 'canvas-delete', elementIds: [id] })
  ).toMatch(/unlink canvas values/);
  expect(store.history.undoManager.undo()).toBeNull();
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(before);
  frame.liveLabel = undefined;
  expect(frame.displayTitle).toBe('Authored slide');
  expect(events).toEqual(['liveLabel', 'liveLabel']);
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(before);
  sub.unsubscribe();
  map.delete(key);
  expect(() => store.deleteBlock(frame)).not.toThrow();
});

it('discards transient color stashes if a live style is linked before picker completion', () => {
  const workspace = new TestWorkspace({ id: 'style-stash' });
  workspace.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const store = workspace.createDoc('style-stash').getStore({ extensions });
  initDocFromProps(store, undefined, {});
  const surface = getSurfaceBlock(store)!;
  const shapeId = surface.addElement({
    type: 'shape',
    filled: true,
    fillColor: '#112233',
  });
  const wireId = surface.addElement({
    type: 'connector',
    mode: ConnectorMode.Straight,
    source: { position: [0, 0] },
    target: { position: [100, 0] },
    stroke: '#000000',
  });
  const shape = surface.getElementById(shapeId) as ShapeElementModel;
  const wire = surface.getElementById(wireId) as ConnectorElementModel;
  const map = store.spaceDoc.getMap(canvasBindingStorageKey);
  shape.stash('fillColor');
  wire.stash('stroke');
  shape.fillColor = '#aa00ff';
  wire.stroke = '#ff0000';
  expect(shape.yMap.get('fillColor')).toBe('#112233');
  expect(wire.yMap.get('stroke')).toBe('#000000');
  map.set(
    shapeStyleBindingKey(shapeId, 'fillColor'),
    JSON.stringify({ sourceDocId: 'source', cell: 'A1' })
  );
  map.set(
    connectorStyleBindingKey(wireId, 'stroke'),
    JSON.stringify({ sourceDocId: 'source', cell: 'B1' })
  );
  const before = Y.encodeStateAsUpdate(store.spaceDoc);
  shape.discardStash('fillColor');
  wire.discardStash('stroke');
  // Late custom color gesture completion must not persist its preview.
  shape.pop('fillColor');
  wire.pop('stroke');
  expect(shape.fillColor).toBe('#112233');
  expect(wire.stroke).toBe('#000000');
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(before);
  shape.liveFillColor = '#00ff00';
  wire.liveStroke = '#1122ee';
  expect(shape.displayFillColor).toBe('#00ff00');
  expect(wire.displayStroke).toBe('#1122ee');
  expect(Y.encodeStateAsUpdate(store.spaceDoc)).toEqual(before);
});
