import {
  isScheduleLayout,
  LinkedDataModel,
} from '@affine/core/blocksuite/linked-data/model';
import {
  assignNativeSourceWriter,
  databaseViewWriter,
  type NativeSourceField,
  nativeSourceRecords,
  nativeSourceText,
  nativeSourceWriter,
  plainParagraphAliasEligible,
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

type Request = Args<'inspect_native_source_lock'>;
function localOnly(access: Access) {
  if (
    access.docs.localDatabaseAuthorityEnabled !== true ||
    access.services?.synced === true
  )
    throw new McpError(
      'Native source locks are local-workspace only.',
      'UNSUPPORTED_WORKSPACE'
    );
}
function native(store: Store, id: string, field: NativeSourceField) {
  const model = store.getModelById(id);
  if (
    !model ||
    model.parent?.flavour === 'affine:database' ||
    !nativeSourceText(model, field)
  )
    return;
  return model;
}
function resolve(store: Store, args: Request) {
  if (args.representation.kind === 'native') {
    const model = native(store, args.representation.blockId, args.field);
    if (model)
      return {
        placement: model,
        sourceDocId: store.id,
        sourceBlockId: model.id,
        native: true,
      };
  } else {
    const model = store.getModelById(args.representation.blockId);
    if (model instanceof LinkedDataModel) {
      const { kind, source, layout } = model.props;
      if (
        model.parent &&
        source &&
        source.workspaceId === store.workspace.id &&
        !source.sheet &&
        kind === 'sync' &&
        !isScheduleLayout(layout) &&
        layout !== 'dashboard'
      )
        return {
          placement: model,
          sourceDocId: source.docId,
          sourceBlockId: source.blockId,
          native: false,
        };
    }
  }
  return undefined;
}
function unlocked(model: BlockModel) {
  const seen = new Set<string>();
  for (let p: BlockModel | null | undefined = model; p; p = p.parent) {
    if (seen.has(p.id) || (p.props as Record<string, unknown>).lockedBySelf)
      return false;
    seen.add(p.id);
  }
  return true;
}
type Loaded = {
  destination: Store;
  source: Store;
  model: BlockModel;
  field: NativeSourceField;
  native: boolean;
  writer?: string;
  eligible: () => boolean;
  canWrite: () => boolean;
};
function withNative<T>(
  access: Access,
  args: Request,
  write: boolean,
  run: (loaded: Loaded) => T
) {
  localOnly(access);
  const scoped = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources: new Set<string>(),
  };
  return withPage(scoped, args.docId, destination => {
    const first = resolve(destination, args);
    if (!first)
      throw new McpError(
        'Choose an existing native text/table field or its actual linked placement.',
        'INVALID_TARGET'
      );
    const open = async (source: Store) => {
      if (write) {
        if (!access.grants?.().edit)
          throw new McpError('Editing grant required.', 'FORBIDDEN');
        for (const id of new Set([source.id, destination.id]))
          if (!(await access.guard.can('Doc_Update', id)))
            throw new McpError('Document is read-only.', 'DOCUMENT_READ_ONLY');
        localOnly(access);
        assertWritableNow(access, destination);
        assertWritableNow(access, source);
      }
      assertReadableNow(access, source.id);
      assertReadableNow(access, destination.id);
      const current = resolve(destination, args);
      if (
        !current ||
        first.placement !== current.placement ||
        first.sourceDocId !== source.id ||
        first.sourceBlockId !== current.sourceBlockId ||
        source.workspace.id !== destination.workspace.id
      )
        throw new McpError(
          'Linked field changed. Inspect again.',
          'REVISION_CONFLICT'
        );
      const model = native(source, current.sourceBlockId, args.field);
      if (!model)
        throw new McpError(
          'Existing canonical text/table field unavailable.',
          'INVALID_TARGET'
        );
      const writer = current.native
        ? undefined
        : databaseViewWriter(destination.id, current.placement.id);
      const eligible = () =>
        !!writer &&
        args.field.kind === 'text' &&
        plainParagraphAliasEligible(model);
      const canWrite = () =>
        access.docs.localDatabaseAuthorityEnabled === true &&
        access.services?.synced !== true &&
        access.grants?.().edit === true &&
        !source.readonly &&
        !destination.readonly &&
        native(source, model.id, args.field) === model &&
        resolve(destination, args)?.placement === current.placement &&
        resolve(destination, args)?.sourceDocId === source.id &&
        resolve(destination, args)?.sourceBlockId === model.id &&
        unlocked(model) &&
        unlocked(current.placement) &&
        [source.id, destination.id].every(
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
        field: args.field,
        native: current.native,
        writer,
        eligible,
        canWrite,
      });
    };
    return first.sourceDocId === destination.id
      ? open(destination)
      : withPage(scoped, first.sourceDocId, open);
  });
}
function describe(loaded: Loaded) {
  const {
    destination,
    source,
    model,
    field,
    native,
    writer,
    eligible,
    canWrite,
  } = loaded;
  const owner = nativeSourceWriter(model, field);
  const locked = owner !== undefined;
  const aliasOwned = typeof owner === 'string';
  return {
    docId: destination.id,
    revision: revisionOf(destination.spaceDoc),
    sourceDocId: source.id,
    sourceRevision: revisionOf(source.spaceDoc),
    sourceBlockId: model.id,
    field,
    locked,
    authority: aliasOwned
      ? 'linked-source'
      : locked
        ? 'native-source'
        : 'shared',
    native,
    canChangeLock: canWrite() && (!aliasOwned || native),
    canRelease: canWrite() && (!aliasOwned || native),
    canSelectNative: canWrite() && !aliasOwned,
    aliasEligible: eligible(),
    aliasSelected: !!writer && owner === writer,
    canSelectAlias:
      canWrite() && eligible() && (owner === undefined || owner === writer),
    canReleaseAlias: canWrite() && eligible() && owner === writer,
    writable:
      canWrite() &&
      (aliasOwned
        ? !!writer && owner === writer && eligible()
        : native || !locked),
  };
}
export async function inspectNativeSourceLock(access: Access, args: Request) {
  return withNative(access, args, false, describe);
}
export async function changeNativeSourceLock(
  access: Access,
  args: Args<'change_native_source_lock'>
) {
  const preview = args.preview !== false;
  if (
    !preview &&
    (!args.expectedRevision ||
      !args.expectedSourceRevision ||
      !args.expectedSourceDocId)
  )
    throw new McpError(
      'Preview first and supply both revisions and sourceDocId.',
      'REVISION_REQUIRED'
    );
  return withNative(access, args, true, loaded => {
    const { source, destination, model, field, canWrite } = loaded;
    if (!preview) {
      if (source.id !== args.expectedSourceDocId)
        throw new McpError(
          'Source changed. Preview again.',
          'REVISION_CONFLICT'
        );
      checkRevision(source, args.expectedSourceRevision);
      checkRevision(destination, args.expectedRevision);
    }
    if (!canWrite())
      throw new McpError(
        'Field cannot change its native source lock.',
        'BLOCK_LOCKED'
      );
    const before = describe(loaded);
    const owner = nativeSourceWriter(model, field);
    const alias = args.owner === 'representation';
    if (
      alias &&
      (!loaded.writer ||
        !loaded.eligible() ||
        (args.locked
          ? owner !== undefined && owner !== loaded.writer
          : owner !== loaded.writer))
    )
      throw new McpError(
        'Choose an eligible linked plain paragraph with shared or selected authority.',
        'BLOCK_LOCKED'
      );
    if (!alias && typeof owner === 'string' && (!loaded.native || args.locked))
      throw new McpError(
        'An exclusive linked source owns this field. Release from the canonical original first.',
        'BLOCK_LOCKED'
      );
    if (preview)
      return {
        ...before,
        preview,
        proposedLocked: args.locked,
        proposedOwner: args.locked
          ? alias
            ? 'representation'
            : 'native'
          : 'shared',
      };
    const text = nativeSourceText(model, field);
    const next = args.locked ? (alias ? loaded.writer : true) : undefined;
    if (
      !canWrite() ||
      !assignNativeSourceWriter(model, field, text, owner, next)
    )
      throw new McpError(
        'Field changed. Inspect before retrying.',
        'REVISION_CONFLICT'
      );
    if (
      source.getModelById(model.id) !== model ||
      nativeSourceText(model, field) !== text ||
      nativeSourceWriter(model, field) !== next
    )
      throw new McpError(
        'Concurrent field change. Inspect before retrying.',
        'PARTIAL_COMMIT'
      );
    return { ...describe(loaded), preview: false };
  });
}
export async function listNativeSourceLocks(
  access: Access,
  args: Args<'list_native_source_locks'>
) {
  localOnly(access);
  return withPage(access, args.docId, store => ({
    ...pageOf(
      nativeSourceRecords(store.spaceDoc).map(record => ({
        blockId: record.blockId,
        field: record.field,
        eligible: !!native(store, record.blockId, record.field),
        authority:
          typeof record.writer === 'string' ? 'linked-source' : 'native-source',
      })),
      args.offset
    ),
    revision: revisionOf(store.spaceDoc),
  }));
}
