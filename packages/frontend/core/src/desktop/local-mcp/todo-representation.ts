import {
  isScheduleLayout,
  LinkedDataModel,
} from '@affine/core/blocksuite/linked-data/model';
import {
  assignTodoAuthority,
  ListBlockModel,
  nativeTodoWriter,
  todoAuthorityRecords,
  todoCheckedAuthority,
  todoCheckedWritable,
  todoViewWriter,
  writeTodoChecked,
} from '@blocksuite/affine/model';
import type { BlockModel, Store } from '@blocksuite/affine/store';

import {
  type Access,
  type Args,
  assertReadableNow,
  assertWritableNow,
  checkRevision,
  McpError,
  pageOf,
  withPage,
} from './access';
import { revisionOf } from './revision';

type Request = Args<'inspect_todo_representation'>;
function localOnly(access: Access) {
  if (
    access.docs.localDatabaseAuthorityEnabled !== true ||
    access.services?.synced === true
  )
    throw new McpError(
      'Todo checked authority is local-workspace only.',
      'UNSUPPORTED_WORKSPACE'
    );
}
function nativeTask(store: Store, id: string, requireTodo = true) {
  const model = store.getModelById(id);
  return model instanceof ListBlockModel &&
    model.parent?.flavour !== 'affine:database' &&
    (!requireTodo || model.props.type === 'todo')
    ? model
    : undefined;
}
function target(store: Store, representation: Request['representation']) {
  if (representation.kind === 'native') {
    const model = nativeTask(store, representation.blockId);
    if (model)
      return {
        sourceDocId: store.id,
        sourceBlockId: model.id,
        writer: nativeTodoWriter,
        placement: model,
        native: true,
      };
  } else {
    const model = store.getModelById(representation.blockId);
    if (model instanceof LinkedDataModel) {
      const { kind, source, layout } = model.props;
      if (
        kind === 'sync' &&
        source &&
        source.workspaceId === store.workspace.id &&
        !source.sheet &&
        !isScheduleLayout(layout) &&
        layout !== 'dashboard'
      )
        return {
          sourceDocId: source.docId,
          sourceBlockId: source.blockId,
          writer: todoViewWriter(store.id, model.id),
          placement: model,
          native: false,
        };
    }
  }
  return undefined;
}
function unlocked(model: BlockModel) {
  const seen = new Set<string>();
  for (
    let parent: BlockModel | null | undefined = model;
    parent;
    parent = parent.parent
  ) {
    if (
      seen.has(parent.id) ||
      (parent.props as Record<string, unknown>).lockedBySelf
    )
      return false;
    seen.add(parent.id);
  }
  return true;
}
function withTodo<T>(
  access: Access,
  args: Request,
  edit: boolean,
  run: (loaded: {
    destination: Store;
    source: Store;
    model: ListBlockModel;
    writer: string;
    native: boolean;
    canWrite: () => boolean;
  }) => T
) {
  localOnly(access);
  const scoped = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources: new Set<string>(),
  };
  return withPage(scoped, args.docId, destination => {
    const first = target(destination, args.representation);
    if (!first)
      throw new McpError(
        'Choose an existing native or linked todo.',
        'INVALID_TARGET'
      );
    const use = async (source: Store) => {
      if (edit) {
        if (!access.grants?.().edit)
          throw new McpError('Editing grant required.', 'FORBIDDEN');
        for (const id of new Set([destination.id, source.id]))
          if (!(await access.guard.can('Doc_Update', id)))
            throw new McpError('Document is read-only.', 'DOCUMENT_READ_ONLY');
        localOnly(access);
        assertWritableNow(access, destination);
        assertWritableNow(access, source);
      }
      assertReadableNow(access, destination.id);
      assertReadableNow(access, source.id);
      const current = target(destination, args.representation);
      if (
        !current ||
        current.placement !== first.placement ||
        current.sourceDocId !== source.id ||
        current.sourceBlockId !== first.sourceBlockId ||
        current.writer !== first.writer ||
        source.workspace.id !== destination.workspace.id
      )
        throw new McpError(
          'Todo reference changed. Preview again.',
          'REVISION_CONFLICT'
        );
      const model = nativeTask(source, current.sourceBlockId);
      if (!model)
        throw new McpError('Canonical todo unavailable.', 'INVALID_TARGET');
      const canWrite = () =>
        access.docs.localDatabaseAuthorityEnabled === true &&
        access.services?.synced !== true &&
        access.grants?.().edit === true &&
        !destination.readonly &&
        !source.readonly &&
        unlocked(model) &&
        unlocked(current.placement) &&
        [destination.id, source.id].every(
          id =>
            access.docs.list.nonTrashDocsIds$.value.includes(id) &&
            access.guard.can$('Doc_Read', id).value === true &&
            access.guard.can$('Doc_Update', id).value === true
        );
      scoped.readSources.add(source.id);
      return run({
        destination,
        source,
        model,
        writer: current.writer,
        native: current.native,
        canWrite,
      });
    };
    return first.sourceDocId === destination.id
      ? use(destination)
      : withPage(scoped, first.sourceDocId, use);
  });
}
function describe(loaded: Parameters<Parameters<typeof withTodo>[3]>[0]) {
  const { destination, source, model, writer, native, canWrite } = loaded;
  const owner = todoCheckedAuthority(model);
  const authority =
    owner === undefined ? 'shared' : owner === writer ? 'selected' : 'other';
  return {
    docId: destination.id,
    revision: revisionOf(destination.spaceDoc),
    sourceDocId: source.id,
    sourceRevision: revisionOf(source.spaceDoc),
    sourceBlockId: model.id,
    checked: model.props.checked,
    authority,
    canSelect: canWrite(),
    canRelease: canWrite() && (native || authority !== 'other'),
    writable: canWrite() && todoCheckedWritable(model, writer),
  };
}
export async function inspectTodoRepresentation(access: Access, args: Request) {
  return withTodo(access, args, false, describe);
}
export async function changeTodoRepresentation(
  access: Access,
  args: Args<'change_todo_representation'>
) {
  if ((args.action === 'write') !== (args.checked !== undefined))
    throw new McpError('Specify checked for write only.', 'INVALID_ARGUMENT');
  const preview = args.preview !== false;
  if (
    !preview &&
    (!args.expectedRevision ||
      !args.expectedSourceRevision ||
      !args.expectedSourceDocId)
  )
    throw new McpError(
      'Preview first and provide both revisions and expectedSourceDocId.',
      'REVISION_REQUIRED'
    );
  return withTodo(access, args, true, loaded => {
    const { destination, source, model, writer } = loaded;
    if (!preview) {
      if (source.id !== args.expectedSourceDocId)
        throw new McpError(
          'Source changed. Preview again.',
          'REVISION_CONFLICT'
        );
      checkRevision(destination, args.expectedRevision);
      checkRevision(source, args.expectedSourceRevision);
    }
    const before = describe(loaded);
    const owner = todoCheckedAuthority(model);
    const allowed =
      args.action === 'write'
        ? before.writable
        : args.action === 'select_authority'
          ? before.canSelect
          : before.canRelease;
    if (!allowed)
      throw new McpError(
        'This representation cannot change the task or authority.',
        'CELL_LOCKED'
      );
    if (preview)
      return {
        ...before,
        preview,
        action: args.action,
        proposedChecked: args.checked,
        proposedAuthority:
          args.action === 'select_authority'
            ? 'selected'
            : args.action === 'release_authority'
              ? 'shared'
              : before.authority,
      };
    let changed = false;
    if (args.action === 'write' && args.checked !== undefined)
      changed = writeTodoChecked(model, before.checked, args.checked, writer);
    else if (
      args.action === 'select_authority' ||
      args.action === 'release_authority'
    )
      changed = assignTodoAuthority(
        model,
        owner,
        args.action === 'select_authority' ? writer : null
      );
    if (!changed)
      throw new McpError(
        'Task changed. Inspect before retrying.',
        'REVISION_CONFLICT'
      );
    const current = todoCheckedAuthority(model);
    if (
      source.getModelById(model.id) !== model ||
      model.props.type !== 'todo' ||
      (args.action === 'write' && model.props.checked !== args.checked) ||
      (args.action === 'select_authority' && current !== writer) ||
      (args.action === 'release_authority' && current !== undefined)
    )
      throw new McpError(
        'Concurrent task update. Inspect before retrying.',
        'PARTIAL_COMMIT'
      );
    return { ...describe(loaded), preview: false, action: args.action };
  });
}
export async function listTodoAuthorities(
  access: Access,
  args: Args<'list_todo_authorities'>
) {
  localOnly(access);
  return withPage(access, args.docId, store => ({
    ...pageOf(
      todoAuthorityRecords(store.spaceDoc).map(([blockId]) => ({
        blockId,
        authority: 'exclusive',
        eligible: !!nativeTask(store, blockId),
      })),
      args.offset
    ),
    revision: revisionOf(store.spaceDoc),
  }));
}
export async function recoverTodoAuthority(
  access: Access,
  args: Args<'recover_todo_authority'>
) {
  localOnly(access);
  const preview = args.preview !== false;
  if (!preview && !args.expectedRevision)
    throw new McpError(
      'Preview first and supply expectedRevision.',
      'REVISION_REQUIRED'
    );
  return withPage(
    { ...access, capture: undefined },
    args.docId,
    store => {
      localOnly(access);
      if (!access.grants?.().edit)
        throw new McpError('Editing grant required.', 'FORBIDDEN');
      const model = nativeTask(store, args.blockId, false);
      if (!model)
        throw new McpError(
          'Original native list unavailable.',
          'INVALID_TARGET'
        );
      checkRevision(store, args.expectedRevision);
      const owner = todoCheckedAuthority(model);
      if (owner === undefined)
        throw new McpError('No task authority to release.', 'INVALID_TARGET');
      if (!preview && !assignTodoAuthority(model, owner, null))
        throw new McpError('Task changed. Preview again.', 'REVISION_CONFLICT');
      return {
        docId: store.id,
        blockId: model.id,
        preview,
        revision: revisionOf(store.spaceDoc),
        authority: preview ? 'exclusive' : 'shared',
        proposedAuthority: 'shared',
      };
    },
    true
  );
}
