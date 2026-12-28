import {
  captureDatabaseRepresentation,
  type DatabaseRepresentation,
  recoverDatabaseAuthority as captureRecovery,
  resolveDatabaseRepresentation,
} from '@affine/core/blocksuite/linked-data/database-representation';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  databaseAuthorityRecords,
  type DatabaseBlockModel,
  databaseCellAuthority,
  supportsDatabaseAuthority,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import {
  type Access,
  type Args,
  assertReadableNow,
  assertWritableNow,
  checkRevision,
  McpError,
  pageOf,
  requireBlock,
  withPage,
} from './access';
import { revisionOf } from './revision';

function localOnly(access: Access) {
  if (
    access.docs.localDatabaseAuthorityEnabled !== true ||
    access.services?.synced === true
  )
    throw new McpError(
      'Database scalar authority is local-workspace only.',
      'UNSUPPORTED_WORKSPACE'
    );
}
type Request = Args<'inspect_database_representation'>;
type Capture = NonNullable<ReturnType<typeof captureDatabaseRepresentation>>;
function withDatabase<T>(
  access: Access,
  args: Request,
  edit: boolean,
  run: (destination: Store, source: Store, capture: Capture) => T
) {
  localOnly(access);
  const scoped = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources: new Set<string>(),
  };
  return withPage(scoped, args.docId, destination => {
    const representation: DatabaseRepresentation = args.representation;
    const first = resolveDatabaseRepresentation(destination, representation);
    if (!first)
      throw new McpError(
        'Choose an existing eligible database representation.',
        'INVALID_TARGET'
      );
    const open = async (source: Store) => {
      const canWrite = () =>
        access.docs.localDatabaseAuthorityEnabled === true &&
        access.services?.synced !== true &&
        access.grants?.().edit === true &&
        !destination.readonly &&
        !source.readonly &&
        [destination.id, source.id].every(
          id =>
            access.docs.list.nonTrashDocsIds$.value.includes(id) &&
            access.guard.can$('Doc_Read', id).value === true &&
            access.guard.can$('Doc_Update', id).value === true
        );
      if (edit) {
        access.check(true);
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
      const current = resolveDatabaseRepresentation(
        destination,
        representation
      );
      if (
        !current ||
        current.sourceDocId !== first.sourceDocId ||
        current.databaseId !== first.databaseId ||
        current.writer !== first.writer ||
        current.placement !== first.placement ||
        current.layout !== first.layout ||
        source.id !== current.sourceDocId ||
        source.workspace.id !== destination.workspace.id
      )
        throw new McpError(
          'Representation changed. Preview again.',
          'REVISION_CONFLICT'
        );
      const captured = captureDatabaseRepresentation(
        destination,
        source,
        representation,
        args.rowId,
        args.columnId,
        canWrite
      );
      if (!captured)
        throw new McpError(
          'Choose an eligible visible scalar property.',
          'INVALID_TARGET'
        );
      scoped.readSources.add(source.id);
      return run(destination, source, captured);
    };
    return first.sourceDocId === destination.id
      ? open(destination)
      : withPage(scoped, first.sourceDocId, open);
  });
}
function describe(
  destination: Store,
  source: Store,
  capture: Capture,
  args: Request
) {
  return {
    docId: destination.id,
    revision: revisionOf(destination.spaceDoc),
    sourceDocId: source.id,
    sourceRevision: revisionOf(source.spaceDoc),
    databaseId: capture.target.databaseId,
    rowId: args.rowId,
    columnId: args.columnId,
    columnType: capture.columnType,
    value: capture.value,
    authority: capture.authority,
    writable: capture.writable(),
    canSelect: capture.canSelect(),
    canRelease: capture.canRelease(),
  };
}

export async function inspectDatabaseRepresentation(
  access: Access,
  args: Request
) {
  return withDatabase(access, args, false, (destination, source, capture) =>
    describe(destination, source, capture, args)
  );
}
export async function changeDatabaseRepresentation(
  access: Access,
  args: Args<'change_database_representation'>
) {
  if ((args.action === 'write') !== (args.value !== undefined))
    throw new McpError(
      'Provide a typed value for write only.',
      'INVALID_ARGUMENT'
    );
  const preview = args.preview !== false;
  if (
    !preview &&
    (!args.expectedRevision ||
      !args.expectedSourceRevision ||
      !args.expectedSourceDocId)
  )
    throw new McpError(
      'Preview first and provide paired revisions and expectedSourceDocId.',
      'REVISION_REQUIRED'
    );
  return withDatabase(access, args, true, (destination, source, capture) => {
    if (!preview) {
      if (source.id !== args.expectedSourceDocId)
        throw new McpError(
          'Source changed. Preview again.',
          'REVISION_CONFLICT'
        );
      checkRevision(destination, args.expectedRevision);
      checkRevision(source, args.expectedSourceRevision);
    }
    if (args.action === 'write' && !capture.validValue(args.value))
      throw new McpError(
        'Invalid scalar for this property type.',
        'CELL_VALIDATION'
      );
    const allowed =
      args.action === 'write'
        ? capture.writable()
        : args.action === 'select_authority'
          ? capture.canSelect()
          : capture.canRelease();
    if (!allowed)
      throw new McpError(
        'This representation cannot change the property or authority.',
        'CELL_LOCKED'
      );
    if (preview)
      return {
        ...describe(destination, source, capture, args),
        preview,
        action: args.action,
        proposedValue: args.value,
        proposedAuthority:
          args.action === 'select_authority'
            ? 'selected'
            : args.action === 'release_authority'
              ? 'shared'
              : capture.authority,
      };
    const changed =
      args.action === 'write'
        ? capture.write(args.value)
        : args.action === 'select_authority'
          ? capture.select()
          : capture.release();
    if (!changed)
      throw new McpError(
        'Property changed or write denied. Preview again.',
        'REVISION_CONFLICT'
      );
    // Verify the original cell/policy after synchronous observers have run.
    // A concurrent observer can apply another update, even though the
    // captured write succeeded. Do not report the requested value as current.
    const actualValue =
      new DatabaseBlockDataSource(capture.db).cellValueGet(
        args.rowId,
        args.columnId
      ) ?? null;
    const owner = databaseCellAuthority(capture.db, args.rowId, args.columnId);
    if (
      source.getModelById(capture.db.id) !== capture.db ||
      !supportsDatabaseAuthority(capture.db, args.rowId, args.columnId) ||
      (actualValue !== null &&
        typeof actualValue !== 'number' &&
        typeof actualValue !== 'boolean') ||
      (args.action === 'write' && !Object.is(actualValue, args.value)) ||
      (args.action === 'select_authority' && owner !== capture.target.writer) ||
      (args.action === 'release_authority' && owner !== undefined)
    )
      throw new McpError(
        'A concurrent update followed the operation. Inspect the canonical cell before retrying.',
        'PARTIAL_COMMIT'
      );
    // Do not create generic history snapshots for authority-controlled cells.
    return {
      docId: destination.id,
      revision: revisionOf(destination.spaceDoc),
      sourceDocId: source.id,
      sourceRevision: revisionOf(source.spaceDoc),
      databaseId: capture.target.databaseId,
      rowId: args.rowId,
      columnId: args.columnId,
      columnType: capture.columnType,
      preview: false,
      action: args.action,
      value: actualValue,
      authority:
        owner === undefined
          ? 'shared'
          : owner === capture.target.writer
            ? 'selected'
            : 'other',
    };
  });
}
export async function listDatabaseAuthorities(
  access: Access,
  args: Args<'list_database_authorities'>
) {
  localOnly(access);
  return withPage(access, args.docId, store => {
    const db = requireBlock(
      store,
      args.databaseId,
      'affine:database'
    ) as DatabaseBlockModel;
    return {
      ...pageOf(
        databaseAuthorityRecords(store.spaceDoc)
          .filter(record => record.databaseId === db.id)
          .map(({ rowId, columnId }) => ({
            rowId,
            columnId,
            authority: 'exclusive',
            eligible: supportsDatabaseAuthority(db, rowId, columnId),
          })),
        args.offset
      ),
      revision: revisionOf(store.spaceDoc),
    };
  });
}
export async function recoverDatabaseAuthority(
  access: Access,
  args: Args<'recover_database_authority'>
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
      checkRevision(store, args.expectedRevision);
      const db = requireBlock(
        store,
        args.databaseId,
        'affine:database'
      ) as DatabaseBlockModel;
      const capture = captureRecovery(db, args.rowId, args.columnId, () => {
        localOnly(access);
        assertWritableNow(access, store);
        return access.grants?.().edit === true;
      });
      if (!capture.exists)
        throw new McpError(
          'No existing authority for this property.',
          'INVALID_TARGET'
        );
      if (!preview && !capture.release())
        throw new McpError('Cannot release source authority.', 'CELL_LOCKED');
      return {
        docId: store.id,
        databaseId: db.id,
        rowId: args.rowId,
        columnId: args.columnId,
        preview,
        revision: revisionOf(store.spaceDoc),
        authority: preview ? 'exclusive' : 'shared',
        proposedAuthority: 'shared',
      };
    },
    true
  );
}
