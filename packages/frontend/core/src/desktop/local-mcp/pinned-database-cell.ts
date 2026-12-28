import { captureDatabaseProperty } from '@affine/core/blocksuite/linked-data/database-write';
import {
  pinnedDatabaseTarget,
  resolvePinnedDatabaseCell,
  validPinnedScheduleValue,
} from '@affine/core/components/spreadsheet/pinned-database-projection';
import { spreadsheetKey } from '@affine/core/modules/doc/spreadsheet-storage';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  assignDatabaseAuthority,
  databaseCellAuthority,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import {
  type Access,
  type Args,
  assertReadableNow,
  assertWritableNow,
  checkRevision,
  McpError,
  withPage,
} from './access';
import { revisionOf } from './revision';

type Request = Args<'inspect_pinned_database_cell'>;
type Target = NonNullable<ReturnType<typeof resolvePinnedDatabaseCell>>;
type Loaded = {
  destination: Store;
  source: Store;
  target: Target;
  current: () => boolean;
  canWrite: () => boolean;
  cell: string;
  view: string;
};
function localOnly(access: Access) {
  if (
    access.docs.localDatabaseAuthorityEnabled !== true ||
    access.services?.synced === true
  )
    throw new McpError(
      'Pinned database editing is local-workspace only.',
      'UNSUPPORTED_WORKSPACE'
    );
}
function withPinned<T>(
  access: Access,
  args: Request,
  edit: boolean,
  run: (loaded: Loaded) => T
) {
  localOnly(access);
  const scoped = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources: new Set<string>(),
  };
  const cell = args.cell.toUpperCase(),
    view = args.view ?? 'sheet';
  return withPage(scoped, args.docId, destination => {
    if (!destination.spaceDoc.share.has(spreadsheetKey))
      throw new McpError(
        'No pinned database relation on this page.',
        'INVALID_TARGET'
      );
    const first = pinnedDatabaseTarget(destination, cell, view, {
      scheduleSourceOnly: true,
    });
    if (!first)
      throw new McpError(
        'Choose an existing pinned scalar data cell, not a header.',
        'INVALID_TARGET'
      );
    const open = async (source: Store) => {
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
      const target = resolvePinnedDatabaseCell(
        destination,
        source,
        cell,
        view,
        { scheduleSourceOnly: true }
      );
      if (
        !target ||
        target.rawLink !== first.rawLink ||
        target.linkKey !== first.linkKey ||
        target.placementFingerprint !== first.placementFingerprint ||
        target.placementModel !== first.placementModel ||
        target.scheduleKind !== first.scheduleKind ||
        target.rowId !== first.rowId ||
        target.columnId !== first.columnId ||
        source.workspace.id !== destination.workspace.id
      )
        throw new McpError(
          'Pinned relation changed or source property unavailable.',
          'INVALID_TARGET'
        );
      const current = () => {
        const next = resolvePinnedDatabaseCell(
          destination,
          source,
          cell,
          view,
          { scheduleSourceOnly: true }
        );
        return (
          !!next &&
          next.rawLink === target.rawLink &&
          next.linkKey === target.linkKey &&
          next.row === target.row &&
          next.db === target.db &&
          next.columnType === target.columnType &&
          next.placementFingerprint === target.placementFingerprint &&
          next.placementModel === target.placementModel &&
          next.scheduleKind === target.scheduleKind &&
          next.writer === target.writer &&
          !next.blocked
        );
      };
      const canWrite = () =>
        access.docs.localDatabaseAuthorityEnabled === true &&
        access.services?.synced !== true &&
        access.grants?.().edit === true &&
        [destination.id, source.id].every(
          id =>
            access.docs.list.nonTrashDocsIds$.value.includes(id) &&
            access.guard.can$('Doc_Read', id).value === true &&
            access.guard.can$('Doc_Update', id).value === true
        ) &&
        current();
      scoped.readSources.add(source.id);
      return run({
        destination,
        source,
        target,
        current,
        canWrite,
        cell,
        view,
      });
    };
    return first.link.sourceDocId === destination.id
      ? open(destination)
      : withPage(scoped, first.link.sourceDocId, open);
  });
}
function validScalar(type: string, value: unknown) {
  if (type === 'checkbox') return typeof value === 'boolean';
  if (value === null) return type === 'number' || type === 'date';
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (type === 'progress') return value >= 0 && value <= 100;
  if (type === 'date') return Number.isFinite(new Date(value).getTime());
  return type === 'number';
}
function describe(loaded: Loaded) {
  const { destination, source, target, canWrite, cell, view } = loaded;
  const owner = databaseCellAuthority(target.db, target.rowId, target.columnId);
  const authority =
    owner === undefined
      ? 'shared'
      : owner === target.writer
        ? 'selected'
        : 'other';
  return {
    docId: destination.id,
    revision: revisionOf(destination.spaceDoc),
    sourceDocId: source.id,
    sourceRevision: revisionOf(source.spaceDoc),
    cell,
    view,
    databaseId: target.db.id,
    rowId: target.rowId,
    columnId: target.columnId,
    columnType: target.columnType,
    scheduleField: target.scheduleKind,
    value: target.rawValue ?? null,
    displayValue: target.value,
    authority,
    writable: canWrite() && authority !== 'other',
    canSelect: canWrite(),
    canRelease: canWrite() && authority !== 'other',
  };
}
export async function inspectPinnedDatabaseCell(access: Access, args: Request) {
  return withPinned(access, args, false, describe);
}
export async function changePinnedDatabaseCell(
  access: Access,
  args: Args<'change_pinned_database_cell'>
) {
  if ((args.action === 'write') !== (args.value !== undefined))
    throw new McpError(
      'Supply a typed scalar value only for write.',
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
      'Preview first and provide both revisions and expectedSourceDocId.',
      'REVISION_REQUIRED'
    );
  return withPinned(access, args, true, loaded => {
    const { destination, source, target, canWrite } = loaded;
    if (!preview) {
      if (source.id !== args.expectedSourceDocId)
        throw new McpError(
          'Pinned source changed. Preview again.',
          'REVISION_CONFLICT'
        );
      checkRevision(destination, args.expectedRevision);
      checkRevision(source, args.expectedSourceRevision);
    }
    const before = describe(loaded);
    const owner = databaseCellAuthority(
      target.db,
      target.rowId,
      target.columnId
    );
    const actual = () =>
      canWrite() &&
      databaseCellAuthority(target.db, target.rowId, target.columnId) === owner;
    const capture = captureDatabaseProperty(
      target.db,
      target.rowId,
      target.columnId,
      actual,
      target.writer
    );
    if (
      args.action === 'write' &&
      (!validScalar(target.columnType, args.value) ||
        !validPinnedScheduleValue(
          target.scheduleKind,
          target.columnType,
          args.value
        ))
    )
      throw new McpError(
        'Invalid typed scalar for pinned property.',
        'CELL_VALIDATION'
      );
    const allowed =
      args.action === 'write'
        ? before.writable && capture.writable()
        : args.action === 'select_authority'
          ? before.canSelect
          : before.canRelease;
    if (!allowed || !actual())
      throw new McpError(
        'Pinned property is locked or inaccessible.',
        'CELL_LOCKED'
      );
    if (preview)
      return {
        ...before,
        preview,
        action: args.action,
        proposedValue: args.value,
        proposedAuthority:
          args.action === 'select_authority'
            ? 'selected'
            : args.action === 'release_authority'
              ? 'shared'
              : before.authority,
      };
    const changed =
      args.action === 'write'
        ? capture.write(args.value)
        : assignDatabaseAuthority(
            target.db,
            target.rowId,
            target.columnId,
            args.action === 'select_authority' ? target.writer : null
          );
    if (!changed)
      throw new McpError(
        'Pinned property changed. Inspect before retrying.',
        'REVISION_CONFLICT'
      );
    const next = resolvePinnedDatabaseCell(
      destination,
      source,
      loaded.cell,
      loaded.view,
      { scheduleSourceOnly: true }
    );
    const raw =
      new DatabaseBlockDataSource(target.db).cellValueGet(
        target.rowId,
        target.columnId
      ) ?? null;
    const nextOwner = databaseCellAuthority(
      target.db,
      target.rowId,
      target.columnId
    );
    if (
      !next ||
      next.rawLink !== target.rawLink ||
      next.writer !== target.writer ||
      next.placementFingerprint !== target.placementFingerprint ||
      next.placementModel !== target.placementModel ||
      next.scheduleKind !== target.scheduleKind ||
      next.db !== target.db ||
      next.row !== target.row ||
      (args.action === 'write' && !Object.is(raw, args.value)) ||
      (args.action === 'select_authority' && nextOwner !== target.writer) ||
      (args.action === 'release_authority' && nextOwner !== undefined)
    )
      throw new McpError(
        'Concurrent pinned property change. Inspect original database before retrying.',
        'PARTIAL_COMMIT'
      );
    return {
      ...describe({ ...loaded, target: next }),
      preview: false,
      action: args.action,
    };
  });
}
