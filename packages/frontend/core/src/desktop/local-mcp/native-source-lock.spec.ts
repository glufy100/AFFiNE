// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import {
  assignNativeSourceWriter,
  nativeSourceLocked,
  nativeSourceWriter,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { expect, it, vi } from 'vitest';

import type { Access, Args } from './access';
import {
  changeNativeSourceLock,
  inspectNativeSourceLock,
  listNativeSourceLocks,
} from './native-source-lock';

it('locks actual native or linked text/table identity without exposing text, verifies revisions and recovers from source', async () => {
  const w = new TestWorkspace({ id: 'w' });
  w.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const source = w.createDoc('source').getStore({ extensions }),
    destination = w.createDoc('alias').getStore({ extensions });
  initDocFromProps(source);
  initDocFromProps(destination);
  const note = source.getModelsByFlavour(['affine:note'])[0],
    other = destination.getModelsByFlavour(['affine:note'])[0];
  const id = source.addBlock(
    'affine:paragraph',
    { text: new Text('private original text') },
    note
  );
  const table = source.addBlock(
    'affine:table',
    {
      rows: { r: { rowId: 'r', order: 'a' } },
      columns: { c: { columnId: 'c', order: 'a' } },
      cells: { 'r:c': { text: new Text('private table value') } },
    },
    note
  );
  const alias = destination.addBlock(
    'affine:linked-data',
    {
      kind: 'sync',
      source: {
        workspaceId: source.workspace.id,
        docId: source.id,
        blockId: id,
      },
    },
    other
  );
  const stores = new Map([
    [source.id, source],
    [destination.id, destination],
  ]);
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
    docs,
    check: vi.fn(),
    grants: () => ({ create: true, edit: true, delete: true }),
    guard: {
      can: vi.fn(async (p: string, id: string) => can(p, id)),
      can$: (p: string, id: string) => ({ value: can(p, id) }),
    },
  } as unknown as Access;
  const linked = {
    docId: destination.id,
    representation: { kind: 'linked', blockId: alias } as const,
    field: { kind: 'text' } as const,
  };
  const native = {
    docId: source.id,
    representation: { kind: 'native', blockId: id } as const,
    field: { kind: 'text' } as const,
  };
  const cell = {
    docId: source.id,
    representation: { kind: 'native', blockId: table } as const,
    field: { kind: 'cell', rowId: 'r', columnId: 'c' } as const,
  };
  const draft = await changeNativeSourceLock(access, {
    ...linked,
    locked: true,
  });
  expect(draft).toMatchObject({
    preview: true,
    locked: false,
    proposedLocked: true,
  });
  expect(JSON.stringify(draft)).not.toContain('private original text');
  const model = source.getModelById(id);
  if (!model?.text) throw new Error('Missing text');
  model.text.insert('!', 0);
  await expect(
    changeNativeSourceLock(access, {
      ...linked,
      locked: true,
      preview: false,
      expectedRevision: draft.revision,
      expectedSourceRevision: draft.sourceRevision,
      expectedSourceDocId: draft.sourceDocId,
    })
  ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  const apply = async (args: Args<'change_native_source_lock'>) => {
    const p = await changeNativeSourceLock(access, args);
    return changeNativeSourceLock(access, {
      ...args,
      preview: false,
      expectedRevision: p.revision,
      expectedSourceRevision: p.sourceRevision,
      expectedSourceDocId: p.sourceDocId,
    });
  };
  await apply({ ...linked, locked: true });
  expect(nativeSourceLocked(model, native.field)).toBe(true);
  expect(await inspectNativeSourceLock(access, linked)).toMatchObject({
    locked: true,
    writable: false,
  });
  expect(await inspectNativeSourceLock(access, native)).toMatchObject({
    locked: true,
    writable: true,
  });
  await apply({ ...cell, locked: true });
  const records = await listNativeSourceLocks(access, { docId: source.id });
  expect(records.results).toHaveLength(2);
  expect(JSON.stringify(records)).not.toContain('private');
  await expect(
    inspectNativeSourceLock(access, {
      ...cell,
      field: { kind: 'cell', rowId: 'bad', columnId: 'c' },
    })
  ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  await apply({ ...native, locked: false });
  expect(nativeSourceLocked(model, native.field)).toBe(false);
  // Alias writer metadata is private even on the original document.
  const owner = JSON.stringify(['private-doc', 'private-view']);
  expect(
    assignNativeSourceWriter(
      model,
      native.field,
      model.text.yText,
      undefined,
      owner
    )
  ).toBe(true);
  const aliasLock = await inspectNativeSourceLock(access, native);
  expect(aliasLock).toMatchObject({
    authority: 'linked-source',
    writable: false,
    canRelease: true,
  });
  expect(JSON.stringify(aliasLock)).not.toContain('private-doc');
  expect(
    JSON.stringify(await listNativeSourceLocks(access, { docId: source.id }))
  ).not.toContain('private-doc');
  await expect(
    changeNativeSourceLock(access, { ...linked, locked: false })
  ).rejects.toMatchObject({ code: 'BLOCK_LOCKED' });
  await apply({ ...native, locked: false });
  expect(nativeSourceWriter(model, native.field)).toBeUndefined();

  // Only a real linked plain paragraph can select itself.
  const aliasRequest = {
    ...linked,
    owner: 'representation' as const,
    locked: true,
  };
  expect(await inspectNativeSourceLock(access, linked)).toMatchObject({
    aliasEligible: true,
    canSelectAlias: true,
    aliasSelected: false,
  });
  await apply(aliasRequest);
  expect(await inspectNativeSourceLock(access, linked)).toMatchObject({
    aliasSelected: true,
    writable: true,
    canReleaseAlias: true,
  });
  expect(await inspectNativeSourceLock(access, native)).toMatchObject({
    writable: false,
    canRelease: true,
    aliasSelected: false,
  });
  const otherAlias = destination.addBlock(
    'affine:linked-data',
    {
      kind: 'sync',
      source: {
        workspaceId: source.workspace.id,
        docId: source.id,
        blockId: id,
      },
    },
    other
  );
  const otherRequest = {
    ...aliasRequest,
    representation: { kind: 'linked' as const, blockId: otherAlias },
  };
  await expect(
    changeNativeSourceLock(access, otherRequest)
  ).rejects.toMatchObject({ code: 'BLOCK_LOCKED' });
  await expect(
    changeNativeSourceLock(access, { ...otherRequest, locked: false })
  ).rejects.toMatchObject({ code: 'BLOCK_LOCKED' });
  await expect(
    changeNativeSourceLock(access, {
      ...cell,
      owner: 'representation',
      locked: true,
    })
  ).rejects.toMatchObject({ code: 'BLOCK_LOCKED' });
  denied.add('Doc_Update:' + source.id);
  await expect(
    changeNativeSourceLock(access, { ...aliasRequest, locked: false })
  ).rejects.toMatchObject({ code: 'DOCUMENT_READ_ONLY' });
  denied.clear();
  await apply({ ...aliasRequest, locked: false });
  expect(nativeSourceWriter(model, native.field)).toBeUndefined();
  await apply(aliasRequest);
  await apply({ ...native, locked: false });
  expect(nativeSourceWriter(model, native.field)).toBeUndefined();
  denied.add('Doc_Read:' + source.id);
  await expect(inspectNativeSourceLock(access, linked)).rejects.toMatchObject({
    code: 'DOCUMENT_UNAVAILABLE',
  });
  denied.clear();
  docs.localDatabaseAuthorityEnabled = false;
  await expect(inspectNativeSourceLock(access, native)).rejects.toMatchObject({
    code: 'UNSUPPORTED_WORKSPACE',
  });
});
