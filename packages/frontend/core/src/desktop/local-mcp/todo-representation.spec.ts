// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import {
  assignTodoAuthority,
  ListBlockModel,
  todoCheckedAuthority,
  todoViewWriter,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { expect, it, vi } from 'vitest';

import type { Access, Args } from './access';
import {
  changeTodoRepresentation,
  inspectTodoRepresentation,
  listTodoAuthorities,
  recoverTodoAuthority,
} from './todo-representation';

function fixture() {
  const w = new TestWorkspace({ id: 'w' });
  w.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const source = w.createDoc('source').getStore({ extensions }),
    destination = w.createDoc('alias').getStore({ extensions });
  initDocFromProps(source);
  initDocFromProps(destination);
  const id = source.addBlock(
    'affine:list',
    { type: 'todo', checked: false, text: new Text('Task') },
    source.getModelsByFlavour(['affine:note'])[0]
  );
  const model = source.getModelById(id);
  if (!(model instanceof ListBlockModel)) throw new Error('Expected list');
  const aliasId = destination.addBlock(
    'affine:linked-data',
    {
      kind: 'sync',
      source: {
        workspaceId: source.workspace.id,
        docId: source.id,
        blockId: id,
      },
    },
    destination.getModelsByFlavour(['affine:note'])[0]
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
    grants: () => ({ edit: true, create: true, delete: true }),
    guard: {
      can: vi.fn(async (p: string, id: string) => can(p, id)),
      can$: (p: string, id: string) => ({ value: can(p, id) }),
    },
  } as unknown as Access;
  const alias = {
    docId: destination.id,
    representation: { kind: 'linked', blockId: aliasId } as const,
  };
  const native = {
    docId: source.id,
    representation: { kind: 'native', blockId: id } as const,
  };
  const apply = async (args: Args<'change_todo_representation'>) => {
    const p = await changeTodoRepresentation(access, args);
    return changeTodoRepresentation(access, {
      ...args,
      preview: false,
      expectedRevision: p.revision,
      expectedSourceRevision: p.sourceRevision,
      expectedSourceDocId: p.sourceDocId,
    });
  };
  return {
    docs,
    access,
    source,
    destination,
    model,
    aliasId,
    alias,
    native,
    denied,
    apply,
  };
}
it('writes actual checked through alias, masks other owner and previews revisions before selecting/releasing', async () => {
  const f = fixture();
  const draft = await changeTodoRepresentation(f.access, {
    ...f.alias,
    action: 'select_authority',
  });
  expect(draft).toMatchObject({
    preview: true,
    authority: 'shared',
    checked: false,
    proposedAuthority: 'selected',
  });
  expect(todoCheckedAuthority(f.model)).toBeUndefined();
  f.source.updateBlock(f.model, { checked: true });
  await expect(
    changeTodoRepresentation(f.access, {
      ...f.alias,
      action: 'select_authority',
      preview: false,
      expectedRevision: draft.revision,
      expectedSourceRevision: draft.sourceRevision,
      expectedSourceDocId: draft.sourceDocId,
    })
  ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  await f.apply({ ...f.alias, action: 'select_authority' });
  expect(todoCheckedAuthority(f.model)).toBe(
    todoViewWriter(f.destination.id, f.aliasId)
  );
  const native = await inspectTodoRepresentation(f.access, f.native);
  expect(native).toMatchObject({
    authority: 'other',
    writable: false,
    checked: true,
  });
  expect(JSON.stringify(native)).not.toContain(f.aliasId);
  await expect(
    changeTodoRepresentation(f.access, {
      ...f.native,
      action: 'write',
      checked: false,
    })
  ).rejects.toMatchObject({ code: 'CELL_LOCKED' });
  await f.apply({ ...f.alias, action: 'write', checked: false });
  expect(f.model.props.checked).toBe(false);
  expect((await inspectTodoRepresentation(f.access, f.alias)).revision).toBe(
    draft.revision
  );
  await f.apply({ ...f.native, action: 'select_authority' });
  await expect(
    changeTodoRepresentation(f.access, {
      ...f.alias,
      action: 'release_authority',
    })
  ).rejects.toMatchObject({ code: 'CELL_LOCKED' });
  await f.apply({ ...f.native, action: 'release_authority' });
  expect(todoCheckedAuthority(f.model)).toBeUndefined();
});
it('is local-only, rejects fake aliases and read/write revocation, recovers orphaned owner only from real source', async () => {
  const f = fixture();
  f.docs.localDatabaseAuthorityEnabled = false;
  await expect(
    inspectTodoRepresentation(f.access, f.alias)
  ).rejects.toMatchObject({ code: 'UNSUPPORTED_WORKSPACE' });
  f.docs.localDatabaseAuthorityEnabled = true;
  await expect(
    inspectTodoRepresentation(f.access, {
      ...f.alias,
      representation: { kind: 'linked', blockId: 'fake' },
    })
  ).rejects.toMatchObject({ code: 'INVALID_TARGET' });
  f.denied.add('Doc_Read:' + f.source.id);
  await expect(
    inspectTodoRepresentation(f.access, f.alias)
  ).rejects.toMatchObject({ code: 'DOCUMENT_UNAVAILABLE' });
  f.denied.clear();
  f.denied.add('Doc_Update:' + f.source.id);
  await expect(
    changeTodoRepresentation(f.access, {
      ...f.alias,
      action: 'select_authority',
    })
  ).rejects.toMatchObject({ code: 'DOCUMENT_READ_ONLY' });
  f.denied.clear();
  expect(
    assignTodoAuthority(
      f.model,
      undefined,
      todoViewWriter('private', 'missing')
    )
  ).toBe(true);
  const list = await listTodoAuthorities(f.access, { docId: f.source.id });
  expect(list.results).toMatchObject([
    { blockId: f.model.id, authority: 'exclusive', eligible: true },
  ]);
  expect(JSON.stringify(list)).not.toContain('private');
  const args = { docId: f.source.id, blockId: f.model.id };
  const draft = await recoverTodoAuthority(f.access, args);
  await recoverTodoAuthority(f.access, {
    ...args,
    preview: false,
    expectedRevision: draft.revision,
  });
  expect(todoCheckedAuthority(f.model)).toBeUndefined();
  expect(f.model.props.checked).toBe(false);
});
