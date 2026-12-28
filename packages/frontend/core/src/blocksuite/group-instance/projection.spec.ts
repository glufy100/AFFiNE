// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { prepareDuplicateReferences } from '@affine/core/modules/doc/duplicate-references';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { getAFFiNEWorkspaceSchema } from '@affine/core/modules/workspace/global-schema';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  canvasBindingStorageKey,
  ConnectorElementModel,
  ConnectorMode,
  GroupElementModel,
  ShapeElementModel,
  shapeStyleBindingKey,
  ShapeType,
} from '@blocksuite/affine/model';
import { replaceIdMiddleware } from '@blocksuite/affine/shared/adapters';
import { Slice, type Store, Transformer } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import { captureGroupCell, groupCellReference } from './cell-edit';
import {
  componentInstanceFlavour,
  ComponentInstanceModel,
  insertGroupInstance,
} from './model';
import {
  captureGroupGeometry,
  captureGroupLabel,
  captureGroupShapeProperty,
  inspectGroup,
  projectGroup,
} from './projection';

function setup() {
  const workspace = new TestWorkspace({ id: 'group-workspace' });
  workspace.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const create = (id: string) => {
    const store = workspace.createDoc(id).getStore({ extensions });
    initDocFromProps(store, undefined, {});
    return store;
  };
  return {
    source: create('source'),
    destination: create('destination'),
    sheet: create('sheet'),
    workspace,
    extensions,
    create,
  };
}

function addShape(store: Store, x: number, text: string) {
  const surface = getSurfaceBlock(store);
  if (!surface) throw new Error('missing surface');
  return surface.addElement({
    type: 'shape',
    shapeType: ShapeType.Rect,
    xywh: `[${x},20,100,70]`,
    text: new Y.Text(text),
  });
}

function diagram(source: Store) {
  const surface = getSurfaceBlock(source);
  if (!surface) throw new Error('missing surface');
  const a = addShape(source, 20, 'Router');
  const b = addShape(source, 160, 'Switch');
  const neighbor = addShape(source, 500, 'Hidden neighboring shape');
  const edge = surface.addElement({
    type: 'connector',
    mode: ConnectorMode.Straight,
    source: { id: a, position: [1, 0.5] },
    target: { id: b, position: [0, 0.5] },
  });
  const id = surface.addElement({
    type: 'group',
    title: 'Lab',
    children: { [a]: true, [b]: true, [edge]: true },
  });
  const group = surface.getElementById(id);
  const shape = surface.getElementById(a);
  if (
    !(group instanceof GroupElementModel) ||
    !(shape instanceof ShapeElementModel)
  )
    throw new Error('missing canonical model');
  return { id, a, b, neighbor, edge, group, shape, surface };
}

describe('native synchronized component group', () => {
  it('stores two references only, projects only named native descendants and edits the canonical label', () => {
    const { source, destination } = setup();
    const { id, a, neighbor, shape } = diagram(source);
    const beforeSource = Y.encodeStateAsUpdate(source.spaceDoc);
    expect(inspectGroup(source, id)).toMatchObject({
      memberCount: 3,
      shapeCount: 2,
      connectorCount: 1,
    });
    const ref = {
      workspaceId: source.workspace.id,
      docId: source.id,
      groupId: id,
    };
    const first = insertGroupInstance(destination, ref, {
      x: 10,
      y: 20,
      width: 480,
      height: 320,
    });
    const second = insertGroupInstance(destination, ref, {
      x: 580,
      y: 20,
      width: 500,
      height: 320,
    });
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    const placements = destination
      .getModelsByFlavour(componentInstanceFlavour)
      .filter(
        (model): model is ComponentInstanceModel =>
          model instanceof ComponentInstanceModel
      );
    expect(placements).toHaveLength(2);
    expect(placements.map(item => item.props.source)).toEqual([ref, ref]);
    expect(placements.map(item => item.props.xywh)).toEqual([
      '[10,20,480,320]',
      '[580,20,500,320]',
    ]);
    expect(JSON.stringify(destination.spaceDoc.toJSON())).not.toContain(
      'Router'
    );
    expect(JSON.stringify(destination.spaceDoc.toJSON())).not.toContain(
      'Hidden neighboring shape'
    );
    const destinationUpdate = Y.encodeStateAsUpdate(destination.spaceDoc);
    const projection = projectGroup(source, id);
    expect(projection?.shapes.map(item => item.label)).toEqual([
      'Router',
      'Switch',
    ]);
    expect(projection?.shapes.map(item => item.id)).not.toContain(neighbor);
    expect(Y.encodeStateAsUpdate(source.spaceDoc)).toEqual(beforeSource);
    const edit = captureGroupLabel(source, id, a);
    expect(edit?.expected).toBe('Router');
    expect(edit?.write('Updated router')).toBe(true);
    expect(shape.text?.toString()).toBe('Updated router');
    expect(projectGroup(source, id)?.shapes[0]?.label).toBe('Updated router');
    expect(Y.encodeStateAsUpdate(destination.spaceDoc)).toEqual(
      destinationUpdate
    );
    expect(edit?.write('Stale label')).toBe(false);
    expect(shape.text?.toString()).toBe('Updated router');
    shape.xywh = '[30,25,130,90]';
    expect(projectGroup(source, id)?.shapes[0]?.bounds).toEqual({
      x: 30,
      y: 25,
      width: 130,
      height: 90,
    });
    expect(Y.encodeStateAsUpdate(destination.spaceDoc)).toEqual(
      destinationUpdate
    );
  });

  it('edits authored shape styles through the canonical member without rewriting instance data', () => {
    const { source, destination } = setup();
    const { id, a, shape } = diagram(source);
    const ref = {
      workspaceId: source.workspace.id,
      docId: source.id,
      groupId: id,
    };
    const first = insertGroupInstance(destination, ref, {
      x: 10,
      y: 20,
      width: 480,
      height: 320,
    });
    const second = insertGroupInstance(destination, ref, {
      x: 580,
      y: 20,
      width: 500,
      height: 320,
    });
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    const update = Y.encodeStateAsUpdate(destination.spaceDoc);
    const stale = captureGroupShapeProperty(source, id, a, 'filled');
    const fill = captureGroupShapeProperty(source, id, a, 'fillColor');
    expect(fill?.write('url(https://invalid.example)')).toBe(false);
    expect(fill?.write('#123456')).toBe(true);
    expect(shape.fillColor).toBe('#123456');
    expect(shape.filled).toBe(true);
    expect(projectGroup(source, id)?.shapes[0]?.fill).toBe('#123456');
    expect(stale?.write('false')).toBe(false);
    const toggle = captureGroupShapeProperty(source, id, a, 'filled');
    expect(toggle?.write('false')).toBe(true);
    expect(shape.filled).toBe(false);
    expect(projectGroup(source, id)?.shapes[0]?.fill).toBe('none');
    expect(
      captureGroupShapeProperty(source, id, a, 'filled')?.write('true')
    ).toBe(true);
    expect(projectGroup(source, id)?.shapes[0]?.fill).toBe('#123456');
    const stroke = captureGroupShapeProperty(source, id, a, 'strokeColor');
    expect(stroke?.write('#ABCDEF')).toBe(true);
    expect(shape.strokeColor).toBe('#abcdef');
    expect(projectGroup(source, id)?.shapes[0]?.stroke).toBe('#abcdef');
    const width = captureGroupShapeProperty(source, id, a, 'strokeWidth');
    expect(width?.write('17')).toBe(false);
    expect(width?.write('NaN')).toBe(false);
    expect(width?.write('3.5')).toBe(true);
    expect(shape.strokeWidth).toBe(3.5);
    expect(projectGroup(source, id)?.shapes[0]?.width).toBe(3.5);
    expect(Y.encodeStateAsUpdate(destination.spaceDoc)).toEqual(update);
  });

  it('blocks delayed native property edits after shape binding, lock or value changes', () => {
    const { source } = setup();
    const { id, a, shape } = diagram(source);
    const fill = captureGroupShapeProperty(source, id, a, 'fillColor');
    const toggle = captureGroupShapeProperty(source, id, a, 'filled');
    const map = source.spaceDoc.getMap(canvasBindingStorageKey);
    const key = shapeStyleBindingKey(a, 'fillColor');
    map.set(key, 'malformed-but-reserved');
    expect(fill?.write('#123456')).toBe(false);
    expect(toggle?.write('true')).toBe(false);
    expect(
      captureGroupShapeProperty(source, id, a, 'fillColor')
    ).toBeUndefined();
    expect(projectGroup(source, id)?.shapes[0]?.styleFields).toEqual([
      'strokeColor',
      'strokeWidth',
    ]);
    map.delete(key);
    const width = captureGroupShapeProperty(source, id, a, 'strokeWidth');
    shape.strokeWidth = 9;
    expect(width?.write('4')).toBe(false);
    expect(shape.strokeWidth).toBe(9);
    const stroke = captureGroupShapeProperty(source, id, a, 'strokeColor');
    shape.lock();
    expect(stroke?.write('#123456')).toBe(false);
    expect(projectGroup(source, id)?.shapes[0]?.styleFields).toEqual([]);
  });

  it('moves canonical shape geometry and reroutes its native internal connector without touching placements', async () => {
    const { source, destination } = setup();
    const { id, a, edge, shape, surface } = diagram(source);
    const wire = surface.getElementById(edge);
    if (!(wire instanceof ConnectorElementModel))
      throw new Error('Missing connector');
    await Promise.resolve();
    expect(wire.absolutePath[0]?.[0]).toBeCloseTo(120);
    const ref = {
      workspaceId: source.workspace.id,
      docId: source.id,
      groupId: id,
    };
    expect(
      insertGroupInstance(destination, ref, {
        x: 10,
        y: 20,
        width: 480,
        height: 320,
      })
    ).toBeTruthy();
    expect(
      insertGroupInstance(destination, ref, {
        x: 580,
        y: 20,
        width: 500,
        height: 320,
      })
    ).toBeTruthy();
    const unchanged = Y.encodeStateAsUpdate(destination.spaceDoc);
    const sourceBefore = Y.encodeStateAsUpdate(source.spaceDoc);
    const capture = captureGroupGeometry(source, id, a);
    expect(capture?.expected).toEqual({ x: 20, y: 20, width: 100, height: 70 });
    expect(capture?.write({ x: 100_000, y: 20, width: 100, height: 70 })).toBe(
      false
    );
    expect(capture?.write({ x: 20, y: 20, width: 9, height: 70 })).toBe(false);
    expect(
      capture?.write({ x: 1_000_000, y: 20, width: 100, height: 70 })
    ).toBe(false);
    expect(Y.encodeStateAsUpdate(source.spaceDoc)).toEqual(sourceBefore);
    expect(capture?.write({ x: 40, y: 30, width: 100, height: 70 })).toBe(true);
    await Promise.resolve();
    expect(shape.xywh).toBe('[40,30,100,70]');
    expect(wire.absolutePath[0]?.[0]).toBeCloseTo(140);
    expect(wire.absolutePath[0]?.[1]).toBeCloseTo(65);
    expect(wire.source.id).toBe(a);
    expect(projectGroup(source, id)?.connectors[0]?.points[0]).toEqual([
      140, 65,
    ]);
    expect(Y.encodeStateAsUpdate(destination.spaceDoc)).toEqual(unchanged);
    expect(capture?.write({ x: 50, y: 30, width: 100, height: 70 })).toBe(
      false
    );
  });

  it('resizes an authored unlabeled native shape through the normalizer and rejects stale connections', async () => {
    const { source } = setup();
    const surface = getSurfaceBlock(source);
    if (!surface) throw new Error('Missing canvas');
    const a = surface.addElement({
      type: 'shape',
      shapeType: ShapeType.Rect,
      xywh: '[20,20,100,70]',
    });
    const b = addShape(source, 260, 'Switch');
    const edge = surface.addElement({
      type: 'connector',
      mode: ConnectorMode.Straight,
      source: { id: a, position: [1, 0.5] },
      target: { id: b, position: [0, 0.5] },
    });
    const id = surface.addElement({
      type: 'group',
      title: 'Lab',
      children: { [a]: true, [b]: true, [edge]: true },
    });
    const shape = surface.getElementById(a);
    if (!(shape instanceof ShapeElementModel)) throw new Error('Missing shape');
    const capture = captureGroupGeometry(source, id, a);
    expect(capture?.write({ x: 30, y: 25, width: 180, height: 120 })).toBe(
      true
    );
    await Promise.resolve();
    expect(shape.xywh).toBe('[30,25,180,120]');
    expect(
      projectGroup(source, id)?.shapes.find(member => member.id === a)?.bounds
    ).toEqual({ x: 30, y: 25, width: 180, height: 120 });
    const stale = captureGroupGeometry(source, id, a);
    const neighbor = addShape(source, 600, 'External');
    const external = surface.addElement({
      type: 'connector',
      mode: ConnectorMode.Straight,
      source: { id: a, position: [1, 0.5] },
      target: { id: neighbor, position: [0, 0.5] },
    });
    expect(stale?.write({ x: 35, y: 25, width: 180, height: 120 })).toBe(false);
    expect(captureGroupGeometry(source, id, a)).toBeUndefined();
    expect(
      projectGroup(source, id)?.shapes.find(member => member.id === a)
        ?.geometryEditable
    ).toBe(false);
    surface.deleteElement(external);
    const locked = captureGroupGeometry(source, id, a);
    const wire = surface.getElementById(edge);
    if (!(wire instanceof ConnectorElementModel))
      throw new Error('Missing connector');
    wire.lock();
    expect(locked?.write({ x: 35, y: 25, width: 180, height: 120 })).toBe(
      false
    );
    expect(captureGroupGeometry(source, id, a)).toBeUndefined();
    expect(shape.xywh).toBe('[30,25,180,120]');
  });

  it('refuses geometry edits when the canonical shape text binding or group changes', () => {
    const { source } = setup();
    const { id, a, shape, group } = diagram(source);
    const before = captureGroupGeometry(source, id, a);
    const map = source.spaceDoc.getMap(canvasBindingStorageKey);
    map.set('shape-label:' + a, 'malformed');
    expect(before?.write({ x: 40, y: 20, width: 100, height: 70 })).toBe(false);
    expect(captureGroupGeometry(source, id, a)).toBeUndefined();
    map.delete('shape-label:' + a);
    const stale = captureGroupGeometry(source, id, a);
    shape.text?.insert(0, 'Changed ');
    expect(stale?.write({ x: 40, y: 20, width: 100, height: 70 })).toBe(false);
    const after = captureGroupGeometry(source, id, a);
    group.children.delete(a);
    expect(after?.write({ x: 40, y: 20, width: 100, height: 70 })).toBe(false);
    expect(shape.xywh).toBe('[20,20,100,70]');
  });

  it('rejects unsupported/missing children and external route endpoints, never touches neighbors', () => {
    const { source } = setup();
    const { id, a, neighbor, edge, group, surface } = diagram(source);
    group.children.set('missing-element', true);
    expect(inspectGroup(source, id)).toBeNull();
    group.children.delete('missing-element');
    surface.updateElement(edge, {
      target: { id: neighbor, position: [0, 0.5] },
    });
    expect(projectGroup(source, id)).toBeNull();
    expect(captureGroupLabel(source, id, a)).toBeUndefined();
    expect(surface.getElementById(neighbor)).toBeTruthy();
  });

  it('suppresses bound labels from edit-through even if malformed metadata is attached', () => {
    const { source } = setup();
    const { id, a, shape } = diagram(source);
    const capture = captureGroupLabel(source, id, a);
    const map = source.spaceDoc.getMap(canvasBindingStorageKey);
    map.set('shape-label:' + a, 'malformed');
    expect(
      projectGroup(source, id)?.shapes.find(member => member.id === a)
    ).toMatchObject({ label: 'Router', editable: false });
    expect(capture?.write('No bypass')).toBe(false);
    expect(shape.text?.toString()).toBe('Router');
    expect(captureGroupLabel(source, id, a)).toBeUndefined();
  });
});

describe('canonical group-bound literal cell editing', () => {
  it('edits exact authorized shared cell, typed styles and no destination writes', () => {
    const { source, sheet, destination } = setup();
    const { id, a, edge, neighbor } = diagram(source);
    const refs = spreadsheetMap(source.spaceDoc);
    const data = spreadsheetMap(sheet.spaceDoc);
    const bind = (key: string, cell: string) =>
      refs.set(key, JSON.stringify({ sourceDocId: sheet.id, cell }));
    const labelKey = 'shape-label:' + a;
    const styleKey = 'connector-style:' + edge + ':strokeWidth';
    bind(labelKey, 'A1');
    bind(styleKey, 'B1');
    bind('shape-label:' + neighbor, 'C1');
    data.set('A1', '42');
    data.set('B1', '2');
    const destBefore = Y.encodeStateAsUpdate(destination.spaceDoc);
    const defBefore = Y.encodeStateAsUpdate(source.spaceDoc);
    expect(
      groupCellReference(source, id, 'shape-label:' + neighbor)
    ).toBeUndefined();
    const capture = (key: string) =>
      captureGroupCell(source, id, key, sheet, () => true, 'instance:shared');
    const edit = capture(labelKey);
    expect(edit?.expected).toBe('42');
    expect(edit?.write('43')).toBe(true);
    expect(data.get('A1')).toBe('43');
    expect(edit?.write('44')).toBe(false);
    expect(capture(labelKey)?.write(' =A1')).toBe(false);
    expect(capture(styleKey)?.write('17')).toBe(false);
    expect(capture(styleKey)?.write('5')).toBe(true);
    expect(data.get('B1')).toBe('5');
    expect(Y.encodeStateAsUpdate(source.spaceDoc)).toEqual(defBefore);
    expect(Y.encodeStateAsUpdate(destination.spaceDoc)).toEqual(destBefore);
  });
  it('refuses stale source, raw binding, permission, lock, authority, and protected cells', () => {
    const { source, sheet, destination } = setup();
    const { id, a, shape } = diagram(source);
    const map = spreadsheetMap(source.spaceDoc);
    const data = spreadsheetMap(sheet.spaceDoc);
    const key = 'shape-label:' + a;
    const ref = JSON.stringify({ sourceDocId: sheet.id, cell: 'A1' });
    map.set(key, ref);
    data.set('A1', 'initial');
    let authorized = true;
    const capture = () =>
      captureGroupCell(
        source,
        id,
        key,
        sheet,
        () => authorized,
        'instance:shared'
      );
    const pending = capture();
    authorized = false;
    expect(pending?.write('revoked')).toBe(false);
    authorized = true;
    const stale = capture();
    map.set(key, JSON.stringify({ sourceDocId: sheet.id, cell: 'B1' }));
    expect(stale?.write('rebound')).toBe(false);
    map.set(key, ref);
    expect(
      captureGroupCell(
        source,
        id,
        key,
        destination,
        () => true,
        'instance:shared'
      )
    ).toBeUndefined();
    const beforeLock = capture();
    shape.lockedBySelf = true;
    expect(beforeLock?.write('locked')).toBe(false);
    shape.lockedBySelf = false;
    for (const [marker, value] of [
      ['authority:A1', 'instance:shared'],
      ['locked:A1', '1'],
      ['checkbox:A1', '1'],
      ['merge:A1', 'A1:B2'],
      ['link:A1:A2', 'malformed'],
      ['link:bad', 'malformed'],
    ]) {
      const previous = capture();
      data.set(marker, value);
      expect(previous?.write('protected')).toBe(false);
      expect(capture()).toBeUndefined();
      data.delete(marker);
    }
    data.set('A1', '=B1');
    expect(capture()).toBeUndefined();
    data.set('A1', 'initial');
    const concurrent = capture();
    data.set('A1', 'external');
    expect(concurrent?.write('stale')).toBe(false);
    expect(data.get('A1')).toBe('external');
  });
});

it('round-trips native component snapshots with local group remap and external references preserved', async () => {
  const { source, destination, workspace, extensions, create } = setup();
  const local = diagram(source);
  const external = diagram(destination);
  const sourceRef = {
    workspaceId: workspace.id,
    docId: source.id,
    groupId: local.id,
  };
  const externalRef = {
    workspaceId: workspace.id,
    docId: destination.id,
    groupId: external.id,
  };
  const bounds = { x: 10, y: 20, width: 480, height: 320 };
  expect(insertGroupInstance(source, sourceRef, bounds)).toBeTruthy();
  expect(
    insertGroupInstance(source, externalRef, { ...bounds, x: 540 })
  ).toBeTruthy();
  const target = create('duplicate');
  const previous = [...target.root!.children];
  const preparedIds = new Map<string, string>();
  using transformer = new Transformer({
    schema: getAFFiNEWorkspaceSchema(),
    blobCRUD: workspace.blobSync,
    docCRUD: {
      create: id => workspace.createDoc(id).getStore({ extensions }),
      get: id => workspace.getDoc(id)?.getStore({ extensions }) ?? null,
      delete: id => workspace.removeDoc(id),
    },
    middlewares: [replaceIdMiddleware(workspace.idGenerator, preparedIds)],
  });
  const snapshot = transformer.sliceToSnapshot(
    Slice.fromModels(source, [...source.root!.children])
  );
  expect(snapshot).toBeDefined();
  if (!snapshot) throw new Error('Missing component snapshot');
  const surface = snapshot.content.find(
    block => block.flavour === 'affine:surface'
  );
  const refs = surface?.children.filter(
    block => block.flavour === componentInstanceFlavour
  );
  expect(refs?.length).toBe(2);
  expect(refs?.map(block => block.props.source)).toEqual([
    sourceRef,
    externalRef,
  ]);
  for (const block of refs ?? []) {
    expect(Object.keys(block.props).sort()).toEqual(
      ['index', 'lockedBySelf', 'rotate', 'source', 'xywh'].sort()
    );
    expect(JSON.stringify(block.props)).not.toContain('Router');
    expect(block.children).toEqual([]);
  }
  prepareDuplicateReferences(
    snapshot,
    target.id,
    workspace.idGenerator,
    preparedIds
  );
  const copy = await transformer.snapshotToSlice(
    snapshot,
    target,
    target.root!.id
  );
  expect(copy?.data.content.length).toBe(snapshot.content.length);
  previous.forEach(block => target.deleteBlock(block));
  const instances = target
    .getModelsByFlavour(componentInstanceFlavour)
    .filter(
      (model): model is ComponentInstanceModel =>
        model instanceof ComponentInstanceModel
    );
  expect(instances.map(model => model.props.source)).toEqual([
    { ...sourceRef, docId: target.id },
    externalRef,
  ]);
  expect(inspectGroup(target, local.id)).toMatchObject({
    shapeCount: 2,
    connectorCount: 1,
  });
  expect(
    captureGroupLabel(target, local.id, local.a)?.write('Only clone')
  ).toBe(true);
  expect(projectGroup(target, local.id)?.shapes[0]?.label).toBe('Only clone');
  expect(projectGroup(source, local.id)?.shapes[0]?.label).toBe('Router');
  expect(projectGroup(destination, external.id)?.shapes[0]?.label).toBe(
    'Router'
  );
});
