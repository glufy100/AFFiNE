// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  assignDatabaseAuthority,
  databaseAuthorityMapKey,
  type DatabaseBlockModel,
  databaseCellAuthority,
  databaseCellKey,
  databaseViewWriter,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { expect, it, vi } from 'vitest';

import type { Access, Args } from './access';
import {
  changeDatabaseRepresentation,
  inspectDatabaseRepresentation,
  listDatabaseAuthorities,
  recoverDatabaseAuthority,
} from './database-representation';

function fixture() {
  const workspace = new TestWorkspace({ id: 'test' });
  workspace.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const source = workspace.createDoc('source').getStore({ extensions });
  const destination = workspace.createDoc('alias').getStore({ extensions });
  initDocFromProps(source);
  initDocFromProps(destination);
  const note = source.getModelsByFlavour(['affine:note'])[0];
  const databaseId = source.addBlock(
    'affine:database',
    { title: new Text('Tasks') },
    note
  );
  const db = source.getModelById(databaseId) as DatabaseBlockModel;
  const data = new DatabaseBlockDataSource(db);
  const columnId = data.propertyAdd('end', {
    type: 'number',
    name: 'Cost',
  }) as string;
  const rowId = data.rowAdd('end');
  expect(data.cellValueChange(rowId, columnId, 10)).toBe(true);
  data.viewManager.viewAdd('table');
  const viewId = db.props.views[0].id;
  const aliasId = destination.addBlock(
    'affine:linked-data',
    {
      kind: 'database',
      layout: 'table',
      source: {
        workspaceId: source.workspace.id,
        docId: source.id,
        blockId: db.id,
      },
    },
    destination.getModelsByFlavour(['affine:note'])[0]
  );
  const stores = new Map([
    [source.id, source],
    [destination.id, destination],
  ]);
  const grants = { create: true, edit: true, delete: true };
  const denied = new Set<string>();
  const can = (p: string, id: string) => !denied.has(p + ':' + id);
  const docs = {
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
  };
  const access = {
    check: vi.fn(),
    grants: () => grants,
    docs,
    guard: {
      can: vi.fn(async (p: string, id: string) => can(p, id)),
      can$: (p: string, id: string) => ({ value: can(p, id) }),
    },
  } as unknown as Access;
  const alias = {
    docId: destination.id,
    representation: { kind: 'linked-view', blockId: aliasId } as const,
    rowId,
    columnId,
  };
  const native = {
    docId: source.id,
    representation: { kind: 'native-view', databaseId, viewId } as const,
    rowId,
    columnId,
  };
  const apply = async (args: Args<'change_database_representation'>) => {
    const preview = await changeDatabaseRepresentation(access, args);
    return changeDatabaseRepresentation(access, {
      ...args,
      preview: false,
      expectedRevision: preview.revision,
      expectedSourceRevision: preview.sourceRevision,
      expectedSourceDocId: preview.sourceDocId,
    });
  };
  return {
    source,
    destination,
    db,
    data,
    rowId,
    columnId,
    alias,
    native,
    aliasId,
    access,
    docs,
    denied,
    grants,
    apply,
  };
}

it('writes canonical scalar from real linked view, transfers authority, masks owner identity and rejects stale revision', async () => {
  const f = fixture();
  const preview = await changeDatabaseRepresentation(f.access, {
    ...f.alias,
    action: 'select_authority',
  });
  expect(preview).toMatchObject({
    preview: true,
    authority: 'shared',
    proposedAuthority: 'selected',
    value: 10,
  });
  expect(databaseCellAuthority(f.db, f.rowId, f.columnId)).toBeUndefined();
  expect(f.data.cellValueChange(f.rowId, f.columnId, 11)).toBe(true);
  await expect(
    changeDatabaseRepresentation(f.access, {
      ...f.alias,
      action: 'select_authority',
      preview: false,
      expectedRevision: preview.revision,
      expectedSourceRevision: preview.sourceRevision,
      expectedSourceDocId: preview.sourceDocId,
    })
  ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  await f.apply({ ...f.alias, action: 'select_authority' });
  expect(databaseCellAuthority(f.db, f.rowId, f.columnId)).toBe(
    databaseViewWriter(f.destination.id, f.aliasId)
  );
  const inspect = await inspectDatabaseRepresentation(f.access, f.native);
  expect(inspect).toMatchObject({
    authority: 'other',
    writable: false,
    value: 11,
  });
  expect(JSON.stringify(inspect)).not.toContain(f.aliasId);
  await expect(
    changeDatabaseRepresentation(f.access, {
      ...f.native,
      action: 'write',
      value: 3,
    })
  ).rejects.toMatchObject({ code: 'CELL_LOCKED' });
  await expect(
    changeDatabaseRepresentation(f.access, {
      ...f.alias,
      action: 'write',
      value: true,
    })
  ).rejects.toMatchObject({ code: 'CELL_VALIDATION' });
  const oldDestRevision = preview.revision;
  await f.apply({ ...f.alias, action: 'write', value: 42 });
  expect(f.data.cellValueGet(f.rowId, f.columnId)).toBe(42);
  expect(
    (await inspectDatabaseRepresentation(f.access, f.alias)).revision
  ).toBe(oldDestRevision);
  await f.apply({ ...f.native, action: 'select_authority' });
  await expect(
    changeDatabaseRepresentation(f.access, {
      ...f.alias,
      action: 'release_authority',
    })
  ).rejects.toMatchObject({ code: 'CELL_LOCKED' });
  await f.apply({ ...f.native, action: 'release_authority' });
  expect(databaseCellAuthority(f.db, f.rowId, f.columnId)).toBeUndefined();
});

it('rejects remote workspaces, invalid placement, revoked source permissions, and recovers a masked orphan lock', async () => {
  const f = fixture();
  f.docs.localDatabaseAuthorityEnabled = false;
  await expect(
    inspectDatabaseRepresentation(f.access, f.alias)
  ).rejects.toMatchObject({ code: 'UNSUPPORTED_WORKSPACE' });
  f.docs.localDatabaseAuthorityEnabled = true;
  await expect(
    inspectDatabaseRepresentation(f.access, {
      ...f.alias,
      representation: { kind: 'linked-view', blockId: 'fake' },
    })
  ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  f.denied.add('Doc_Read:' + f.source.id);
  await expect(
    inspectDatabaseRepresentation(f.access, f.alias)
  ).rejects.toMatchObject({ code: 'DOCUMENT_UNAVAILABLE' });
  f.denied.clear();
  f.denied.add('Doc_Update:' + f.source.id);
  await expect(
    changeDatabaseRepresentation(f.access, {
      ...f.alias,
      action: 'select_authority',
    })
  ).rejects.toMatchObject({ code: 'DOCUMENT_READ_ONLY' });
  f.denied.clear();
  expect(
    assignDatabaseAuthority(f.db, f.rowId, f.columnId, 'private-unknown-owner')
  ).toBe(true);
  const orphanRow = 'missing-row';
  f.source.spaceDoc
    .getMap(databaseAuthorityMapKey)
    .set(
      databaseCellKey(f.db.id, orphanRow, f.columnId),
      'private-orphan-owner'
    );
  const list = await listDatabaseAuthorities(f.access, {
    docId: f.source.id,
    databaseId: f.db.id,
  });
  expect(list.results).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        rowId: orphanRow,
        eligible: false,
        authority: 'exclusive',
      }),
    ])
  );
  expect(JSON.stringify(list)).not.toContain('private-');
  const args = {
    docId: f.source.id,
    databaseId: f.db.id,
    rowId: orphanRow,
    columnId: f.columnId,
  };
  const draft = await recoverDatabaseAuthority(f.access, args);
  expect(draft.preview).toBe(true);
  await recoverDatabaseAuthority(f.access, {
    ...args,
    preview: false,
    expectedRevision: draft.revision,
  });
  expect(databaseCellAuthority(f.db, orphanRow, f.columnId)).toBeUndefined();
  expect(f.data.cellValueGet(f.rowId, f.columnId)).toBe(10);
});
