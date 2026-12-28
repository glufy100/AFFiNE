// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  type DatabaseBlockModel,
  databaseCellAuthority,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { expect, it, vi } from 'vitest';

import type { Access, Args } from './access';
import { recoverDatabaseAuthority } from './database-representation';
import {
  changePinnedDatabaseCell,
  inspectPinnedDatabaseCell,
} from './pinned-database-cell';
import { batchSpreadsheet, validateLink } from './sheet-batch';
import { sheetTool } from './sheets';

it('validates stable row IDs and scalar columns before applying only metadata', async () => {
  const w = new TestWorkspace({ id: 'w' });
  w.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const source = w.createDoc('source').getStore({ extensions }),
    dest = w.createDoc('dest').getStore({ extensions });
  initDocFromProps(source);
  initDocFromProps(dest);
  const databaseId = source.addBlock(
    'affine:database',
    { title: new Text('Inventory') },
    source.getModelsByFlavour(['affine:note'])[0]
  );
  const db = source.getModelById(databaseId) as DatabaseBlockModel;
  const data = new DatabaseBlockDataSource(db);
  const column = data.propertyAdd('end', {
    type: 'number',
    name: 'RAM',
  }) as string;
  const a = data.rowAdd('end'),
    b = data.rowAdd('end');
  data.cellValueChange(a, column, 4);
  data.cellValueChange(b, column, 8);
  const op = {
    kind: 'link' as const,
    range: 'A1:A3',
    sourceDocId: source.id,
    databaseId,
    columns: [column],
    rowIds: [b, a],
  };
  expect(validateLink(source, dest.id, op)).toEqual(op);
  for (const invalid of [
    { ...op, rowIds: [a, a] },
    { ...op, rowIds: ['missing', a] },
    { ...op, columns: ['title'] },
    { ...op, range: 'A1:A2' },
    { ...op, sourceRange: 'A1:A3' },
  ])
    expect(() => validateLink(source, dest.id, invalid)).toThrow();
  const stores = new Map([
    [source.id, source],
    [dest.id, dest],
  ]);
  const denied = new Set<string>();
  const can = (p: string, id: string) => !denied.has(p + ':' + id);
  const access = {
    check: vi.fn(),
    grants: () => ({ create: true, edit: true, delete: true }),
    docs: {
      localDatabaseAuthorityEnabled: true,
      list: { nonTrashDocsIds$: { value: [...stores.keys()] } },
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
      can: vi.fn(async (p: string, id: string) => can(p, id)),
      can$: (p: string, id: string) => ({ value: can(p, id) }),
    },
  } as unknown as Access;
  const args: Args<'batch_spreadsheet'> = { docId: dest.id, operations: [op] };
  const preview = await batchSpreadsheet(access, args);
  expect(preview.preview).toBe(true);
  await batchSpreadsheet(access, {
    ...args,
    preview: false,
    expectedRevision: preview.revision,
  });
  const map = spreadsheetMap(dest.spaceDoc);
  expect(JSON.parse(map.get('link:A1:A3') ?? '{}')).toMatchObject({
    rowIds: [b, a],
    columns: [column],
    databaseId,
  });
  expect([...map.keys()]).toEqual(['link:A1:A3']);
  const pinned = { docId: dest.id, cell: 'a2' };
  expect(await inspectPinnedDatabaseCell(access, pinned)).toMatchObject({
    rowId: b,
    columnId: column,
    value: 8,
    authority: 'shared',
  });
  await expect(
    inspectPinnedDatabaseCell(access, { ...pinned, cell: 'A1' })
  ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  const draft = await changePinnedDatabaseCell(access, {
    ...pinned,
    action: 'select_authority',
  });
  expect(draft).toMatchObject({ preview: true, proposedAuthority: 'selected' });
  expect(databaseCellAuthority(db, b, column)).toBeUndefined();
  const apply = async (request: Args<'change_pinned_database_cell'>) => {
    const p = await changePinnedDatabaseCell(access, request);
    return changePinnedDatabaseCell(access, {
      ...request,
      preview: false,
      expectedRevision: p.revision,
      expectedSourceRevision: p.sourceRevision,
      expectedSourceDocId: p.sourceDocId,
    });
  };
  expect(data.cellValueChange(b, column, 9)).toBe(true);
  await expect(
    changePinnedDatabaseCell(access, {
      ...pinned,
      action: 'select_authority',
      preview: false,
      expectedRevision: draft.revision,
      expectedSourceRevision: draft.sourceRevision,
      expectedSourceDocId: draft.sourceDocId,
    })
  ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  await apply({ ...pinned, action: 'select_authority' });
  expect(databaseCellAuthority(db, b, column)).toBe(
    JSON.stringify([
      dest.id,
      'sheet-db',
      'sheet',
      'A1:A3',
      'A2',
      databaseId,
      b,
      column,
    ])
  );
  expect(data.cellValueChange(b, column, 10)).toBe(false);
  await expect(
    changePinnedDatabaseCell(access, {
      ...pinned,
      action: 'write',
      value: true,
    })
  ).rejects.toMatchObject({ code: 'CELL_VALIDATION' });
  await apply({ ...pinned, action: 'write', value: 16 });
  expect(data.cellValueGet(b, column)).toBe(16);
  expect(data.cellValueGet(a, column)).toBe(4);
  expect([...map.keys()]).toEqual(['link:A1:A3']);
  expect(() =>
    sheetTool(dest, {
      name: 'write_cells',
      args: { docId: dest.id, cells: [{ cell: 'A2', value: 99 }] },
    })
  ).toThrow();
  const locked = await recoverDatabaseAuthority(access, {
    docId: source.id,
    databaseId,
    rowId: b,
    columnId: column,
  });
  await recoverDatabaseAuthority(access, {
    docId: source.id,
    databaseId,
    rowId: b,
    columnId: column,
    preview: false,
    expectedRevision: locked.revision,
  });
  expect(databaseCellAuthority(db, b, column)).toBeUndefined();
  const chartId = dest.addBlock(
    'affine:chart',
    {
      sourceMode: 'sheet',
      linkedChart: {
        title: 'Budget',
        type: 'bar',
        labels: 'B2:B3',
        values: 'A2:A3',
      },
    },
    dest.getModelsByFlavour(['affine:note'])[0]
  );
  const chart = { ...pinned, view: 'chart-block:' + chartId };
  expect(await inspectPinnedDatabaseCell(access, chart)).toMatchObject({
    rowId: b,
    columnId: column,
    value: 16,
    authority: 'shared',
  });
  await apply({ ...chart, action: 'select_authority' });
  expect((await inspectPinnedDatabaseCell(access, pinned)).authority).toBe(
    'other'
  );
  await apply({ ...chart, action: 'write', value: 22 });
  expect(data.cellValueGet(b, column)).toBe(22);
  await apply({ ...chart, action: 'release_authority' });
  await expect(
    inspectPinnedDatabaseCell(access, { ...chart, view: 'chart-block:fake' })
  ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  map.set('B1', 'Task');
  map.set('B2', 'First');
  map.set('B3', 'Second');
  const ganttId = dest.addBlock(
    'affine:linked-data',
    {
      kind: 'database',
      layout: 'gantt',
      source: {
        workspaceId: dest.workspace.id,
        docId: dest.id,
        blockId: 'spreadsheet',
        sheet: true,
      },
      ganttFields: { title: 'B', duration: 'A' },
    },
    dest.getModelsByFlavour(['affine:note'])[0]
  );
  const gantt = { ...pinned, view: 'schedule:' + dest.id + ':' + ganttId };
  expect(await inspectPinnedDatabaseCell(access, gantt)).toMatchObject({
    scheduleField: 'duration',
    value: 22,
    rowId: b,
  });
  await expect(
    changePinnedDatabaseCell(access, { ...gantt, action: 'write', value: 2.5 })
  ).rejects.toMatchObject({ code: 'CELL_VALIDATION' });
  await expect(
    changePinnedDatabaseCell(access, { ...gantt, action: 'write', value: 4000 })
  ).rejects.toMatchObject({ code: 'CELL_VALIDATION' });
  await apply({ ...gantt, action: 'select_authority' });
  await apply({ ...gantt, action: 'write', value: 27 });
  expect(data.cellValueGet(b, column)).toBe(27);
  expect((await inspectPinnedDatabaseCell(access, pinned)).authority).toBe(
    'other'
  );
  await apply({ ...gantt, action: 'release_authority' });
  await expect(
    inspectPinnedDatabaseCell(access, {
      ...gantt,
      view: 'schedule:other:' + ganttId,
    })
  ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  // MCP does not evaluate ambient projections or formula dependencies to
  // decide a schedule row's eligibility.
  map.set('C2', '=1+1');
  await expect(inspectPinnedDatabaseCell(access, gantt)).rejects.toMatchObject({
    code: 'INVALID_TARGET',
  });
  map.delete('C2');
  const ganttModel = dest.getModelById(ganttId);
  if (!ganttModel) throw new Error('Missing gantt');
  dest.updateBlock(ganttModel, { filter: 'Second' });
  await expect(inspectPinnedDatabaseCell(access, gantt)).rejects.toMatchObject({
    code: 'INVALID_TARGET',
  });
  dest.updateBlock(ganttModel, { filter: 'First' });
  expect(await inspectPinnedDatabaseCell(access, gantt)).toMatchObject({
    scheduleField: 'duration',
    value: 27,
  });
  denied.add('Doc_Update:' + source.id);
  await expect(
    changePinnedDatabaseCell(access, { ...gantt, action: 'write', value: 28 })
  ).rejects.toMatchObject({ code: 'DOCUMENT_READ_ONLY' });
  denied.clear();
  denied.add('Doc_Read:' + source.id);
  await expect(inspectPinnedDatabaseCell(access, gantt)).rejects.toMatchObject({
    code: 'DOCUMENT_UNAVAILABLE',
  });
  await expect(inspectPinnedDatabaseCell(access, pinned)).rejects.toMatchObject(
    { code: 'DOCUMENT_UNAVAILABLE' }
  );
  await expect(batchSpreadsheet(access, args)).rejects.toMatchObject({
    code: 'DOCUMENT_UNAVAILABLE',
  });
});
