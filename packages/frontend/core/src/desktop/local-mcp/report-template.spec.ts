// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import {
  readSpreadsheet,
  restoreSpreadsheet,
  spreadsheetForDuplicate,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { DocCreateOptions } from '@affine/core/modules/doc/types';
import { getAFFiNEWorkspaceSchema } from '@affine/core/modules/workspace/global-schema';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { replaceIdMiddleware } from '@blocksuite/affine/shared/adapters';
import { Slice, type Store, Transformer } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { expect, it, vi } from 'vitest';

import type { Access } from './access';
import { walk } from './blocks';
import { createReportTemplate, reportPlan } from './report-template';

const args = {
  title: 'TP de réseau',
  equipment: [
    { key: 'sw', name: 'Switch', address: '192.0.2.1/24', role: '=notFormula' },
    { key: 'pc', name: 'PC', address: '192.0.2.2/24' },
  ],
  links: [{ from: 'sw', to: 'pc', label: 'Ethernet' }],
};
function fixture() {
  const collection = new TestWorkspace({ id: 'lab' });
  collection.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  let store: Store | undefined;
  const createDoc = vi.fn((options: DocCreateOptions) => {
    store = collection.createDoc('report').getStore({ extensions });
    initDocFromProps(store, options.docProps, options);
    return { id: 'report' };
  });
  const grants = { create: true, edit: true, delete: false };
  const access = {
    docs: { createDoc },
    guard: { can: async () => true, can$: () => ({ value: true }) },
    check: vi.fn(),
    grants: () => grants,
  } as unknown as Access;
  return {
    access,
    grants,
    getStore: () => store!,
    createDoc,
    collection,
    extensions,
  };
}

it('previews the native template, confirms unchanged plan, creates note, editable sheet and connected topology', async () => {
  const { access, createDoc, getStore } = fixture();
  const preview = await createReportTemplate(access, args);
  expect(preview.preview).toBe(true);
  expect(createDoc).not.toHaveBeenCalled();
  if (!('expectedPlan' in preview)) throw new Error('preview expected');
  await expect(
    createReportTemplate(access, {
      ...args,
      title: 'Changed',
      expectedPlan: preview.expectedPlan,
      preview: false,
    })
  ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  const result = await createReportTemplate(access, {
    ...args,
    expectedPlan: preview.expectedPlan,
    preview: false,
  });
  expect(result).toMatchObject({
    docId: 'report',
    template: true,
    preview: false,
  });
  expect(createDoc.mock.calls[0][0].isTemplate).toBe(true);
  const store = getStore();
  expect(walk(store).map(v => v.text?.toString())).toContain(
    'Tests et validations'
  );
  expect(spreadsheetMap(store.spaceDoc).get('B2')).toBe('192.0.2.1/24');
  expect(spreadsheetMap(store.spaceDoc).get('D2')).toBe("'=notFormula");
  const shapes = getSurfaceBlock(store)?.elementModels.filter(
    v => v.type === 'shape'
  );
  expect(shapes).toHaveLength(2);
  const sheet = spreadsheetMap(store.spaceDoc);
  expect(
    shapes?.map(v => JSON.parse(sheet.get('shape-label:' + v.id)!))
  ).toEqual([
    { sourceDocId: 'report', cell: 'A2' },
    { sourceDocId: 'report', cell: 'A3' },
  ]);
  expect(getSurfaceBlock(store)?.elementModels.map(v => v.type)).toEqual(
    expect.arrayContaining(['shape', 'shape', 'connector'])
  );
});

it('rejects malformed topology and requires editing permission before any creation', async () => {
  expect(() =>
    reportPlan({ ...args, links: [{ from: 'sw', to: 'missing' }] })
  ).toThrow();
  const { access, grants, createDoc } = fixture();
  grants.edit = false;
  await expect(createReportTemplate(access, args)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  expect(createDoc).not.toHaveBeenCalled();
});

it('retains native shape IDs through the actual template slice clone and binds them to the independent sheet', async () => {
  const { access, getStore, collection, extensions } = fixture();
  const preview = await createReportTemplate(access, args);
  if (!('expectedPlan' in preview)) throw new Error('preview expected');
  await createReportTemplate(access, {
    ...args,
    preview: false,
    expectedPlan: preview.expectedPlan,
  });
  const from = getStore();
  const to = collection.createDoc('instance').getStore({ extensions });
  initDocFromProps(to);
  const previous = [...to.root!.children];
  using transformer = new Transformer({
    schema: getAFFiNEWorkspaceSchema(),
    blobCRUD: collection.blobSync,
    docCRUD: {
      create: id => collection.createDoc(id).getStore({ extensions }),
      get: id => collection.getDoc(id)?.getStore({ extensions }) ?? null,
      delete: id => collection.removeDoc(id),
    },
    middlewares: [replaceIdMiddleware(collection.idGenerator)],
  });
  const snapshot = transformer.sliceToSnapshot(
    Slice.fromModels(from, [...from.root!.children])
  );
  expect(snapshot).toBeDefined();
  const copy = await transformer.snapshotToSlice(snapshot!, to, to.root!.id);
  expect(copy?.data.content.length).toBe(snapshot!.content.length);
  previous.forEach(block => to.deleteBlock(block));
  const surface = getSurfaceBlock(to);
  const data = spreadsheetForDuplicate(
    readSpreadsheet(from.spaceDoc),
    from.id,
    to.id,
    id => surface?.getElementById(id)?.type === 'shape'
  );
  restoreSpreadsheet(to.spaceDoc, data, true);
  const names = surface?.elementModels
    .filter(v => v.type === 'shape')
    .map(v =>
      JSON.parse(spreadsheetMap(to.spaceDoc).get('shape-label:' + v.id)!)
    );
  expect(names).toEqual([
    { sourceDocId: 'instance', cell: 'A2' },
    { sourceDocId: 'instance', cell: 'A3' },
  ]);
  spreadsheetMap(to.spaceDoc).set('A2', 'New switch');
  expect(spreadsheetMap(from.spaceDoc).get('A2')).toBe('Switch');
});
