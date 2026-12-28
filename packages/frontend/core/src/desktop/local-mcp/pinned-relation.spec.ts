// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { expect, it, vi } from 'vitest';

import type { Access, Args } from './access';
import { batchSpreadsheet, validateLink } from './sheet-batch';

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
    docs: {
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
  denied.add('Doc_Read:' + source.id);
  await expect(batchSpreadsheet(access, args)).rejects.toMatchObject({
    code: 'DOCUMENT_UNAVAILABLE',
  });
});
