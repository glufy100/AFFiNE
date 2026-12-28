// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  ConnectorElementModel,
  FrameBlockModel,
  GroupElementModel,
  ShapeElementModel,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import type { Access, Args } from './access';
import { auditDocument } from './audit';
import { canvasTool } from './canvas';
import { exportCanvasComponent } from './canvas-component';
import { vectorDiagram } from './canvas-vector';
import {
  changeCellRepresentation,
  inspectCellRepresentation,
} from './cell-representation';
import {
  bindConnectorProperty,
  bindShapeProperty,
} from './connector-style-binding';
import { SessionLog } from './session';
import { bindCanvasLabel } from './shape-binding';
import { sheetTool } from './sheets';

type Request = Args<'change_cell_representation'>;
const representation = { kind: 'spreadsheet', cell: 'C3' } as const;
function fixture(source?: Store, destination?: Store) {
  const make = (id: string) =>
    ({ id, readonly: false, spaceDoc: new Doc() }) as unknown as Store;
  source ??= make('source');
  destination ??= make('alias');
  const sourceMap = spreadsheetMap(source.spaceDoc);
  const destMap = spreadsheetMap(destination.spaceDoc);
  sourceMap.set('A1', '10');
  destMap.set(
    'link:C3:C4',
    JSON.stringify({
      sourceDocId: source.id,
      range: 'C3:C4',
      sourceRange: 'A1:A2',
    })
  );
  const stores = new Map([
    [source.id, source],
    [destination.id, destination],
  ]);
  const visible = { value: [...stores.keys()] };
  const denied = new Set<string>();
  const grants = { edit: true, create: true, delete: true };
  const permission = (p: string, id: string) => !denied.has(p + ':' + id);
  const can = vi.fn(async (p: string, id: string) => permission(p, id));
  const session = new SessionLog();
  const access = {
    session,
    grants: () => grants,
    check: vi.fn(),
    docs: {
      list: { nonTrashDocsIds$: visible },
      open: (id: string) => ({
        release: vi.fn(),
        doc: {
          blockSuiteDoc: stores.get(id),
          title$: { value: id },
          addPriorityLoad: () => vi.fn(),
          waitForSyncReady: async () => {},
        },
      }),
    },
    guard: {
      can,
      can$: (p: string, id: string) => ({ value: permission(p, id) }),
    },
  } as unknown as Access;
  const run = (
    args: Omit<Request, 'docId' | 'representation'> &
      Partial<Pick<Request, 'docId' | 'representation'>>
  ) =>
    changeCellRepresentation(access, {
      name: 'change_cell_representation',
      args: {
        docId: destination!.id,
        representation,
        ...args,
      },
    });
  const apply = async (args: Parameters<typeof run>[0]) => {
    const preview = await run(args);
    return run({
      ...args,
      preview: false,
      expectedSourceDocId: preview.sourceDocId,
      expectedSourceRevision: preview.sourceRevision,
      expectedRevision: preview.revision,
    });
  };
  return {
    source,
    destination,
    sourceMap,
    destMap,
    visible,
    denied,
    grants,
    access,
    can,
    session,
    run,
    apply,
  };
}

it('previews, selects, writes, releases and undoes a linked literal while the destination never acquires copied data', async () => {
  const f = fixture();
  const preview = await f.run({ action: 'select_authority' });
  expect(preview).toMatchObject({
    preview: true,
    authority: 'shared',
    proposedAuthority: 'selected',
    sourceCell: 'A1',
  });
  expect(f.sourceMap.get('authority:A1')).toBeUndefined();
  const selected = await f.apply({ action: 'select_authority' });
  expect(selected).toMatchObject({ preview: false, authority: 'selected' });
  expect(f.sourceMap.get('authority:A1')).toBe(
    JSON.stringify(['alias', 'sheet', 'C3'])
  );
  expect(() =>
    sheetTool(f.source, {
      name: 'write_cells',
      args: { docId: 'source', cells: [{ cell: 'A1', value: '9' }] },
    })
  ).toThrow();
  const written = await f.apply({ action: 'write', value: 27 });
  expect(f.sourceMap.get('A1')).toBe('27');
  expect(f.destMap.get('C3')).toBeUndefined();
  expect(written).toMatchObject({
    changeId: expect.any(String),
    undoDocId: 'source',
  });
  if (!('changeId' in written) || !written.changeId)
    throw new Error('Expected undo');
  await f.session
    .group('source', written.changeId)
    ?.undo(f.access, written.changeId);
  expect(f.sourceMap.get('A1')).toBe('10');
  const release = await f.apply({ action: 'release_authority' });
  expect(release.authority).toBe('shared');
  expect(f.sourceMap.has('authority:A1')).toBe(false);
  f.session.close();
});

it('derives exact names and positions, and rejects missing/stale revisions, formulas, invalid ranges and false owner claims', async () => {
  const f = fixture();
  await expect(
    f.run({ action: 'write', value: '20', preview: false })
  ).rejects.toMatchObject({ code: 'REVISION_REQUIRED' });
  const preview = await f.run({ action: 'write', value: '20' });
  const args = {
    action: 'write' as const,
    value: '20',
    preview: false,
    expectedRevision: preview.revision,
    expectedSourceDocId: preview.sourceDocId,
    expectedSourceRevision: preview.sourceRevision,
  };
  f.sourceMap.set('A1', '11');
  await expect(f.run(args)).rejects.toMatchObject({
    code: 'REVISION_CONFLICT',
  });
  const preview2 = await f.run({ action: 'write', value: '20' });
  f.destMap.set('B1', 'unrelated destination edit');
  await expect(
    f.run({
      ...args,
      expectedSourceRevision: preview2.sourceRevision,
      expectedRevision: preview2.revision,
    })
  ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  await expect(
    f.apply({ action: 'write', value: '=1+2' })
  ).rejects.toMatchObject({ code: 'CELL_VALIDATION' });
  f.sourceMap.set('A1', '=2+2');
  await expect(f.run({ action: 'write', value: '22' })).rejects.toMatchObject({
    code: 'CELL_LOCKED',
  });
  f.sourceMap.set('A1', '11');
  f.sourceMap.set('locked:A1', '1');
  await expect(f.run({ action: 'select_authority' })).rejects.toMatchObject({
    code: 'CELL_LOCKED',
  });
  f.sourceMap.delete('locked:A1');
  f.sourceMap.set('authority:A1', 'sheet');
  await expect(f.run({ action: 'write', value: '22' })).rejects.toMatchObject({
    code: 'CELL_LOCKED',
  });
  await expect(f.run({ action: 'release_authority' })).rejects.toMatchObject({
    code: 'CELL_LOCKED',
  });
  // A verified original representation can reclaim and release authority.
  await f.apply({
    action: 'release_authority',
    docId: 'source',
    representation: { kind: 'spreadsheet', cell: 'A1' },
  });
  expect(f.sourceMap.has('authority:A1')).toBe(false);
  await expect(
    f.run({
      action: 'select_authority',
      representation: { ...representation, view: 'canvas-grid' },
    })
  ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  f.session.close();
});

it('revalidates permissions and source binding after awaits and refuses to undo later edits', async () => {
  const f = fixture();
  const preview = await f.run({ action: 'write', value: '20' });
  const args = {
    action: 'write' as const,
    value: '20',
    preview: false,
    expectedRevision: preview.revision,
    expectedSourceDocId: preview.sourceDocId,
    expectedSourceRevision: preview.sourceRevision,
  };
  f.can.mockImplementation(async (p, id) => {
    if (p === 'Doc_Update' && id === 'source') f.denied.add('Doc_Update:alias');
    return true;
  });
  await expect(f.run(args)).rejects.toMatchObject({
    code: 'DOCUMENT_READ_ONLY',
  });
  expect(f.sourceMap.get('A1')).toBe('10');
  f.denied.clear();
  f.can.mockImplementation(async () => true);
  const written = await f.apply({ action: 'write', value: '20' });
  if (!('changeId' in written) || !written.changeId)
    throw new Error('Expected undo');
  f.destMap.set('B1', 'new edit');
  await expect(
    f.session
      .group('source', written.changeId)
      ?.undo(f.access, written.changeId)
  ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  expect(f.sourceMap.get('A1')).toBe('20');
  f.visible.value = ['alias'];
  await expect(
    inspectCellRepresentation(f.access, { docId: 'alias', representation })
  ).rejects.toMatchObject({ code: 'DOCUMENT_UNAVAILABLE' });
  f.session.close();
});

it('uses a real native bound shape identity, writes through it and switches the exclusive representation', async () => {
  const ws = new TestWorkspace({ id: 'w' });
  ws.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const destination = ws.createDoc('alias').getStore({ extensions });
  initDocFromProps(destination);
  const surface = getSurfaceBlock(destination)!;
  const elementId = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[0,0,100,50]',
  });
  const f = fixture(undefined, destination);
  f.destMap.set(
    'shape-label:' + elementId,
    JSON.stringify({ sourceDocId: 'source', cell: 'A1' })
  );
  const shape = { kind: 'shape', elementId } as const;
  await f.apply({ action: 'select_authority', representation: shape });
  expect(f.sourceMap.get('authority:A1')).toBe(
    JSON.stringify(['alias', 'shape:' + elementId, 'A1'])
  );
  await f.apply({ action: 'write', value: 32, representation: shape });
  expect(f.sourceMap.get('A1')).toBe('32');
  await expect(f.run({ action: 'write', value: '33' })).rejects.toMatchObject({
    code: 'CELL_LOCKED',
  });
  await f.apply({ action: 'select_authority' });
  await expect(
    f.run({ action: 'write', value: '34', representation: shape })
  ).rejects.toMatchObject({ code: 'CELL_LOCKED' });
  const fake = { kind: 'shape', elementId: 'non-existing' } as const;
  await expect(
    f.run({ action: 'select_authority', representation: fake })
  ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  f.session.close();
});

it('refuses reentrant concurrent writes and one-hop/validation violations without making an unsafe undo entry', async () => {
  const f = fixture();
  f.sourceMap.set(
    'link:A1',
    JSON.stringify({ sourceDocId: 'third', range: 'A1', sourceRange: 'B1' })
  );
  await expect(f.run({ action: 'write', value: '21' })).rejects.toMatchObject({
    code: 'CELL_LOCKED',
  });
  f.sourceMap.delete('link:A1');
  f.sourceMap.set(
    'rule:valid',
    JSON.stringify({
      kind: 'validation',
      range: 'A1',
      operator: 'oneOf',
      choices: ['10', '11'],
    })
  );
  await expect(f.run({ action: 'write', value: '999' })).rejects.toMatchObject({
    code: 'CELL_VALIDATION',
  });
  f.sourceMap.delete('rule:valid');
  f.destMap.set(
    'canvasPlacement',
    JSON.stringify({ x: 0, y: 0, width: 500, height: 300 })
  );
  const grid = { ...representation, view: 'canvas-grid' } as const;
  await f.apply({ action: 'select_authority', representation: grid });
  expect(f.sourceMap.get('authority:A1')).toBe(
    JSON.stringify(['alias', 'canvas-grid', 'C3'])
  );
  const preview = await f.run({
    action: 'write',
    representation: grid,
    value: '21',
  });
  const before = f.session.entries.length;
  f.source.spaceDoc.once('update', () => f.sourceMap.set('A1', 'concurrent'));
  await expect(
    f.run({
      action: 'write',
      representation: grid,
      value: '21',
      preview: false,
      expectedRevision: preview.revision,
      expectedSourceRevision: preview.sourceRevision,
      expectedSourceDocId: preview.sourceDocId,
    })
  ).rejects.toMatchObject({ code: 'PARTIAL_COMMIT' });
  expect(f.sourceMap.get('A1')).toBe('concurrent');
  expect(f.session.entries).toHaveLength(before);
  f.session.close();
});

it('does not disclose source values after read access is revoked during an inspection', async () => {
  const f = fixture();
  f.can.mockImplementation(async (permission, id) => {
    if (permission === 'Doc_Read' && id === 'source')
      f.denied.add('Doc_Read:alias');
    return true;
  });
  await expect(
    inspectCellRepresentation(f.access, { docId: 'alias', representation })
  ).rejects.toMatchObject({ code: 'DOCUMENT_UNAVAILABLE' });
  expect(f.sourceMap.get('A1')).toBe('10');
  f.session.close();
});

it('protects an authoritative bound shape against unlink or rebind and rejects inaccessible old sources', async () => {
  const ws = new TestWorkspace({ id: 'w' });
  ws.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const destination = ws.createDoc('alias').getStore({ extensions });
  initDocFromProps(destination);
  const elementId = getSurfaceBlock(destination)!.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[0,0,100,50]',
  });
  const f = fixture(undefined, destination);
  const bind = {
    docId: 'alias',
    elementId,
    action: 'link' as const,
    sourceDocId: 'source',
    cell: 'a1',
  };
  const preview = await bindCanvasLabel(f.access, bind);
  expect(preview.binding?.cell).toBe('A1');
  // Mimic dispatch's capture flag: cross-page identity bindings deliberately
  // do not use single-destination undo that could later orphan authority.
  const bound = await bindCanvasLabel(
    { ...f.access, capture: { name: 'bind_canvas_label', args: bind } },
    {
      ...bind,
      preview: false,
      expectedRevision: preview.revision,
    }
  );
  expect(bound.binding?.cell).toBe('A1');
  expect(f.session.entries).toHaveLength(0);
  const shape = { kind: 'shape', elementId } as const;
  await f.apply({ action: 'select_authority', representation: shape });
  const unlink = { docId: 'alias', elementId, action: 'unlink' as const };
  await expect(bindCanvasLabel(f.access, unlink)).rejects.toMatchObject({
    code: 'CELL_LOCKED',
  });
  await expect(
    bindCanvasLabel(f.access, { ...bind, cell: 'A2' })
  ).rejects.toMatchObject({ code: 'CELL_LOCKED' });
  await f.apply({ action: 'release_authority', representation: shape });
  f.denied.add('Doc_Read:source');
  await expect(bindCanvasLabel(f.access, unlink)).rejects.toMatchObject({
    code: 'DOCUMENT_UNAVAILABLE',
  });
  f.denied.clear();
  const unlinkPreview = await bindCanvasLabel(f.access, unlink);
  await bindCanvasLabel(f.access, {
    ...unlink,
    preview: false,
    expectedRevision: unlinkPreview.revision,
  });
  expect(f.destMap.has('shape-label:' + elementId)).toBe(false);
  expect(f.sourceMap.has('authority:A1')).toBe(false);
  f.session.close();
});

it('binds a native connector with no static displayed label, edits through its distinct authority, exports the live label only in authorized visual output, and protects it from orphaning', async () => {
  const ws = new TestWorkspace({ id: 'w' });
  ws.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const destination = ws.createDoc('alias').getStore({ extensions });
  initDocFromProps(destination);
  const surface = getSurfaceBlock(destination)!;
  const a = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[1000,0,100,50]',
  });
  const b = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[1300,0,100,50]',
  });
  const elementId = surface.addElement({
    type: 'connector',
    source: { id: a, position: [1, 0.5] },
    target: { id: b, position: [0, 0.5] },
    labelDisplay: false,
  });
  const connector = surface.getElementById(elementId);
  if (!(connector instanceof ConnectorElementModel))
    throw new Error('Expected native connector');
  const f = fixture(undefined, destination);
  const bind = {
    docId: 'alias',
    action: 'link' as const,
    sourceDocId: 'source',
    cell: 'A1',
    elementId,
  };
  const draft = await bindCanvasLabel(f.access, bind);
  expect(draft).toMatchObject({ preview: true, elementKind: 'connector' });
  expect(f.destMap.has('connector-label:' + elementId)).toBe(false);
  await bindCanvasLabel(f.access, {
    ...bind,
    preview: false,
    expectedRevision: draft.revision,
  });
  expect(JSON.parse(f.destMap.get('connector-label:' + elementId)!)).toEqual({
    sourceDocId: 'source',
    cell: 'A1',
  });
  expect(connector.labelDisplay).toBe(false);
  const representation = { kind: 'connector', elementId } as const;
  const fake = { kind: 'shape', elementId } as const;
  await expect(
    f.run({ action: 'select_authority', representation: fake })
  ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  await f.apply({ action: 'select_authority', representation });
  expect(f.sourceMap.get('authority:A1')).toBe(
    JSON.stringify(['alias', 'connector:' + elementId, 'A1'])
  );
  await f.apply({
    action: 'write',
    representation,
    value: 'private-live',
  });
  expect(f.sourceMap.get('A1')).toBe('private-live');
  const inspected = await inspectCellRepresentation(f.access, {
    docId: 'alias',
    representation,
  });
  expect(inspected).toMatchObject({
    authority: 'selected',
    value: 'private-live',
    sourceCell: 'A1',
  });
  // The live projection layer owns this transient field; it is deliberately
  // not persisted or copied by any MCP canvas export or component import.
  connector.liveLabel = 'private-live';
  const listed = canvasTool(destination, {
    name: 'list_canvas',
    args: { docId: 'alias' },
  });
  if (!('results' in listed)) throw new Error('Expected canvas response');
  const item = (
    listed.results as Array<{
      elementId?: string;
      liveLabel?: string;
      labelBinding?: unknown;
    }>
  ).find(row => row.elementId === elementId);
  expect(item).toMatchObject({
    elementId,
    liveLabel: 'private-live',
    labelBinding: { kind: 'connector', sourceDocId: 'source', cell: 'A1' },
  });
  const portable = exportCanvasComponent(destination, {
    docId: 'alias',
    elementIds: [a, b],
    drawio: true,
  });
  expect(JSON.stringify(portable)).not.toContain('private-live');
  expect(portable.warnings).toContain(
    'Live canvas labels were reduced to their static fallback; references and projected values were omitted.'
  );
  const renderVector = (crop?: Parameters<typeof vectorDiagram>[1]) => {
    // Happy DOM's canvas is only a stub. Exercise the exporter's explicit
    // no-measurement-context fallback without pretending to measure fonts.
    const context = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    try {
      return vectorDiagram(destination, crop, new Map());
    } finally {
      context.mockRestore();
    }
  };
  const vector = renderVector();
  expect(vector.svg.textContent).toContain('private-live');
  const crop = renderVector({ x: -50, y: 2000, width: 100, height: 100 });
  expect(crop.svg.textContent).not.toContain('private-live');
  const unlink = { docId: 'alias', action: 'unlink' as const, elementId };
  await expect(bindCanvasLabel(f.access, unlink)).rejects.toMatchObject({
    code: 'CELL_LOCKED',
  });
  expect(() =>
    canvasTool(destination, {
      name: 'delete_canvas_element',
      args: { docId: 'alias', elementId },
    })
  ).toThrow('unlink');
  expect(() =>
    canvasTool(destination, {
      name: 'batch_canvas',
      args: { docId: 'alias', operations: [{ kind: 'delete', elementId }] },
    })
  ).toThrow('unlink');
  expect(() =>
    canvasTool(destination, {
      name: 'update_connector',
      args: { docId: 'alias', elementId, label: 'static replacement' },
    })
  ).toThrow('change_cell_representation');
  f.destMap.set(
    'connector-label:missing',
    JSON.stringify({ sourceDocId: 'source', cell: 'A1' })
  );
  f.destMap.set('connector-label:invalid', '{');
  expect(auditDocument(destination).findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: 'ORPHAN_LABEL_BINDING',
        elementId: 'missing',
      }),
      expect.objectContaining({
        code: 'INVALID_LABEL_BINDING',
        elementId: 'invalid',
      }),
    ])
  );
  await f.apply({ action: 'release_authority', representation });
  f.denied.add('Doc_Read:source');
  await expect(bindCanvasLabel(f.access, unlink)).rejects.toMatchObject({
    code: 'DOCUMENT_UNAVAILABLE',
  });
  f.denied.clear();
  const unlinkDraft = await bindCanvasLabel(f.access, unlink);
  await bindCanvasLabel(f.access, {
    ...unlink,
    preview: false,
    expectedRevision: unlinkDraft.revision,
  });
  expect(f.destMap.has('connector-label:' + elementId)).toBe(false);
  connector.liveLabel = undefined;
  expect(renderVector().svg.textContent).not.toContain('private-live');
  expect(connector.labelDisplay).toBe(false);
  f.session.close();
});

it('validates connector style writes, transfers real property authority and preserves authored component styles', async () => {
  const ws = new TestWorkspace({ id: 'w' });
  ws.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const destination = ws.createDoc('alias').getStore({ extensions });
  initDocFromProps(destination);
  const surface = getSurfaceBlock(destination)!;
  const a = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[1000,0,100,50]',
  });
  const b = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[1300,0,100,50]',
  });
  const elementId = surface.addElement({
    type: 'connector',
    source: { id: a, position: [1, 0.5] },
    target: { id: b, position: [0, 0.5] },
    stroke: '#123456',
    strokeWidth: 2,
  });
  const connector = surface.getElementById(elementId);
  if (!(connector instanceof ConnectorElementModel))
    throw new Error('Expected connector');
  const f = fixture(undefined, destination);
  const binding = {
    docId: 'alias',
    elementId,
    property: 'strokeWidth' as const,
    action: 'link' as const,
    sourceDocId: 'source',
    cell: 'a1',
  };
  const draft = await bindConnectorProperty(f.access, binding);
  expect(draft.preview).toBe(true);
  expect(f.destMap.has('connector-style:' + elementId + ':strokeWidth')).toBe(
    false
  );
  const apply = (
    preview: typeof draft,
    args: Args<'bind_connector_property'> = binding
  ) =>
    bindConnectorProperty(f.access, {
      ...args,
      preview: false,
      expectedRevision: preview.revision,
      expectedSourceRevision: preview.sourceRevision,
      expectedPreviousSourceRevision: preview.previousSourceRevision,
    });
  f.sourceMap.set('A1', '9');
  await expect(apply(draft)).rejects.toMatchObject({
    code: 'REVISION_CONFLICT',
  });
  await apply(await bindConnectorProperty(f.access, binding));
  const representation = {
    kind: 'connector' as const,
    elementId,
    property: 'strokeWidth' as const,
  };
  await f.apply({ action: 'select_authority', representation });
  expect(f.sourceMap.get('authority:A1')).toBe(
    JSON.stringify(['alias', 'connector:' + elementId + ':strokeWidth', 'A1'])
  );
  for (const value of [-1, 17, 'red', '=2+2', true])
    await expect(
      f.run({ action: 'write', representation, value })
    ).rejects.toMatchObject({ code: 'CELL_VALIDATION' });
  const previousRevision = (
    await inspectCellRepresentation(f.access, {
      docId: 'alias',
      representation,
    })
  ).revision;
  await f.apply({ action: 'write', representation, value: 12 });
  expect(f.sourceMap.get('A1')).toBe('12');
  expect(
    (
      await inspectCellRepresentation(f.access, {
        docId: 'alias',
        representation,
      })
    ).revision
  ).toBe(previousRevision);
  connector.liveStrokeWidth = 12;
  const list = canvasTool(destination, {
    name: 'list_canvas',
    args: { docId: 'alias' },
  });
  expect(list).toMatchObject({
    results: expect.arrayContaining([
      expect.objectContaining({
        elementId,
        displayStrokeWidth: 12,
        strokeWidth: 2,
      }),
    ]),
  });
  const portable = exportCanvasComponent(destination, {
    docId: 'alias',
    elementIds: [a, b],
  });
  expect(portable.operations).toContainEqual(
    expect.objectContaining({ kind: 'connector', width: 2, stroke: '#123456' })
  );
  expect(portable.warnings).toContain(
    'Live connector styles were reduced to authored styles; references and projected values were omitted.'
  );
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(null);
  try {
    expect(
      vectorDiagram(destination, undefined, new Map()).svg.querySelector(
        '[stroke-width="12"]'
      )
    ).not.toBeNull();
  } finally {
    context.mockRestore();
  }
  const unlink = {
    docId: 'alias',
    elementId,
    property: 'strokeWidth' as const,
    action: 'unlink' as const,
  };
  await expect(bindConnectorProperty(f.access, unlink)).rejects.toMatchObject({
    code: 'CELL_LOCKED',
  });
  expect(() =>
    canvasTool(destination, {
      name: 'update_connector',
      args: { docId: 'alias', elementId, width: 4 },
    })
  ).toThrow('change_cell_representation');
  await f.apply({ action: 'release_authority', representation });
  f.denied.add('Doc_Read:source');
  await expect(bindConnectorProperty(f.access, unlink)).rejects.toMatchObject({
    code: 'DOCUMENT_UNAVAILABLE',
  });
  f.denied.clear();
  await apply(await bindConnectorProperty(f.access, unlink), unlink);
  expect(f.destMap.has('connector-style:' + elementId + ':strokeWidth')).toBe(
    false
  );
  expect(connector.strokeWidth).toBe(2);
  f.session.close();
});

it('binds and writes typed native shape fill without overwriting authored fill, guards presets and exports fallback components', async () => {
  const ws = new TestWorkspace({ id: 'w' });
  ws.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const destination = ws.createDoc('alias').getStore({ extensions });
  initDocFromProps(destination);
  const surface = getSurfaceBlock(destination)!;
  const elementId = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[0,0,120,80]',
    fillColor: '#abcdef',
    filled: false,
  });
  const model = surface.getElementById(elementId);
  if (!(model instanceof ShapeElementModel)) throw new Error('Expected shape');
  const f = fixture(undefined, destination);
  f.sourceMap.set('A1', '#123456');
  const request = {
    docId: 'alias',
    elementId,
    property: 'fillColor' as const,
    action: 'link' as const,
    sourceDocId: 'source',
    cell: 'A1',
  };
  const preview = await bindShapeProperty(f.access, request);
  await bindShapeProperty(f.access, {
    ...request,
    preview: false,
    expectedRevision: preview.revision,
    expectedSourceRevision: preview.sourceRevision,
  });
  const representation = {
    kind: 'shape' as const,
    elementId,
    property: 'fillColor' as const,
  };
  await f.apply({ action: 'select_authority', representation });
  expect(f.sourceMap.get('authority:A1')).toBe(
    JSON.stringify(['alias', 'shape:' + elementId + ':fillColor', 'A1'])
  );
  await expect(
    f.run({ action: 'write', representation, value: 'red' })
  ).rejects.toMatchObject({ code: 'CELL_VALIDATION' });
  await f.apply({ action: 'write', representation, value: '#654321' });
  expect(f.sourceMap.get('A1')).toBe('#654321');
  model.liveFillColor = '#654321';
  expect(model.displayFilled).toBe(true);
  expect(model.filled).toBe(false);
  const listed = canvasTool(destination, {
    name: 'list_canvas',
    args: { docId: 'alias' },
  });
  expect(listed).toMatchObject({
    results: expect.arrayContaining([
      expect.objectContaining({
        elementId,
        displayFillColor: '#654321',
        displayFilled: true,
        fill: '#abcdef',
      }),
    ]),
  });
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(null);
  try {
    expect(
      vectorDiagram(destination, undefined, new Map()).svg.querySelector(
        '[fill="#654321"]'
      )
    ).not.toBeNull();
  } finally {
    context.mockRestore();
  }
  const component = exportCanvasComponent(destination, {
    docId: 'alias',
    elementIds: [elementId],
  });
  expect(JSON.stringify(component)).not.toContain('#654321');
  expect(component.warnings).toContain(
    'Live shape styles were reduced to authored styles; references and projected values were omitted.'
  );
  expect(() =>
    canvasTool(destination, {
      name: 'style_canvas_element',
      args: { docId: 'alias', elementId, fill: '#ffffff' },
    })
  ).toThrow('change_cell_representation');
  expect(() =>
    canvasTool(destination, {
      name: 'batch_canvas',
      args: {
        docId: 'alias',
        operations: [{ kind: 'update_shape', elementId, fill: '#ffffff' }],
      },
    })
  ).toThrow('change_cell_representation');
  await f.apply({ action: 'release_authority', representation });
  const unlink = {
    docId: 'alias',
    elementId,
    property: 'fillColor' as const,
    action: 'unlink' as const,
  };
  const draft = await bindShapeProperty(f.access, unlink);
  await bindShapeProperty(f.access, {
    ...unlink,
    preview: false,
    expectedRevision: draft.revision,
    expectedSourceRevision: draft.sourceRevision,
  });
  expect(f.destMap.has('shape-style:' + elementId + ':fillColor')).toBe(false);
  expect(model.fillColor).toBe('#abcdef');
  f.session.close();
});

it('binds group title as an actual canonical cell representation and blocks static rename or ungroup', async () => {
  const ws = new TestWorkspace({ id: 'w' });
  ws.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const destination = ws.createDoc('alias').getStore({ extensions });
  initDocFromProps(destination);
  const surface = getSurfaceBlock(destination)!;
  const a = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[0,0,120,50]',
  });
  const b = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[200,0,120,50]',
  });
  const result = canvasTool(destination, {
    name: 'group_canvas',
    args: { docId: 'alias', title: 'Static group', elementIds: [a, b] },
  });
  if (!('elementId' in result) || typeof result.elementId !== 'string')
    throw new Error('Missing group');
  const elementId = result.elementId;
  const group = surface.getElementById(elementId);
  if (!(group instanceof GroupElementModel))
    throw new Error('Missing group model');
  const f = fixture(undefined, destination);
  f.sourceMap.set('A1', 'Lab network');
  const bind = {
    docId: 'alias',
    action: 'link' as const,
    elementId,
    sourceDocId: 'source',
    cell: 'A1',
  };
  const draft = await bindCanvasLabel(f.access, bind);
  await bindCanvasLabel(f.access, {
    ...bind,
    preview: false,
    expectedRevision: draft.revision,
  });
  const representation = { kind: 'group' as const, elementId };
  await f.apply({ action: 'select_authority', representation });
  expect(f.sourceMap.get('authority:A1')).toBe(
    JSON.stringify(['alias', 'group:' + elementId, 'A1'])
  );
  await f.apply({
    action: 'write',
    representation,
    value: 'Private live group',
  });
  group.liveLabel = 'Private live group';
  expect(group.displayTitle).toBe('Private live group');
  expect(group.title.toString()).toBe('Static group');
  expect(() =>
    canvasTool(destination, {
      name: 'style_canvas_element',
      args: { docId: 'alias', elementId, text: 'Static replacement' },
    })
  ).toThrow('change_cell_representation');
  expect(() =>
    canvasTool(destination, {
      name: 'ungroup_canvas',
      args: { docId: 'alias', elementId },
    })
  ).toThrow('unlink');
  expect(
    JSON.stringify(
      exportCanvasComponent(destination, {
        docId: 'alias',
        elementIds: [elementId],
      })
    )
  ).not.toContain('Private live group');
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(null);
  try {
    expect(
      vectorDiagram(destination, undefined, new Map()).svg.textContent
    ).toContain('Private live group');
  } finally {
    context.mockRestore();
  }
  await f.apply({ action: 'release_authority', representation });
  const unlink = { docId: 'alias', action: 'unlink' as const, elementId };
  const p = await bindCanvasLabel(f.access, unlink);
  await bindCanvasLabel(f.access, {
    ...unlink,
    preview: false,
    expectedRevision: p.revision,
  });
  expect(f.destMap.has('group-label:' + elementId)).toBe(false);
  f.session.close();
});

it('links a real frame title through the canonical cell, preserving authored props and guarding static rename', async () => {
  const ws = new TestWorkspace({ id: 'w' });
  ws.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const destination = ws.createDoc('alias').getStore({ extensions });
  initDocFromProps(destination);
  const placed = canvasTool(destination, {
    name: 'add_canvas_element',
    args: {
      docId: 'alias',
      kind: 'frame',
      bounds: { x: 0, y: 0, width: 350, height: 200 },
      text: 'Authored frame',
    },
  });
  if (!('elementId' in placed) || typeof placed.elementId !== 'string')
    throw new Error('Missing frame ID');
  const elementId = placed.elementId;
  const frame = destination.getModelById(elementId);
  if (!(frame instanceof FrameBlockModel)) throw new Error('Missing frame');
  const f = fixture(undefined, destination);
  f.sourceMap.set('A1', 'Live frame');
  const bind = {
    docId: 'alias',
    elementId,
    action: 'link' as const,
    sourceDocId: 'source',
    cell: 'A1',
  };
  const p = await bindCanvasLabel(f.access, bind);
  await bindCanvasLabel(f.access, {
    ...bind,
    preview: false,
    expectedRevision: p.revision,
  });
  const representation = { kind: 'frame' as const, elementId };
  await f.apply({ action: 'select_authority', representation });
  expect(f.sourceMap.get('authority:A1')).toBe(
    JSON.stringify(['alias', 'frame:' + elementId, 'A1'])
  );
  await f.apply({ action: 'write', representation, value: 'Authorized frame' });
  frame.liveLabel = 'Authorized frame';
  expect(frame.props.title.toString()).toBe('Authored frame');
  expect(frame.displayTitle).toBe('Authorized frame');
  expect(
    canvasTool(destination, { name: 'list_canvas', args: { docId: 'alias' } })
  ).toMatchObject({
    results: expect.arrayContaining([
      expect.objectContaining({
        elementId,
        title: 'Authored frame',
        displayTitle: 'Authorized frame',
      }),
    ]),
  });
  expect(() =>
    canvasTool(destination, {
      name: 'style_canvas_element',
      args: { docId: 'alias', elementId, text: 'Replacement' },
    })
  ).toThrow('change_cell_representation');
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(null);
  try {
    expect(
      vectorDiagram(destination, undefined, new Map()).svg.textContent
    ).toContain('Authorized frame');
  } finally {
    context.mockRestore();
  }
  await f.apply({ action: 'release_authority', representation });
  const unlink = { docId: 'alias', elementId, action: 'unlink' as const };
  const draft = await bindCanvasLabel(f.access, unlink);
  await bindCanvasLabel(f.access, {
    ...unlink,
    preview: false,
    expectedRevision: draft.revision,
  });
  expect(f.destMap.has('frame-label:' + elementId)).toBe(false);
  f.session.close();
});
