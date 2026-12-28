import { parsePlacement } from '@affine/core/components/spreadsheet/canvas-layout';
import { setSheetCell } from '@affine/core/components/spreadsheet/cell-checkbox';
import {
  canonicalCellWritable,
  canvasLabelBindings,
  cellAuthority,
  connectorStyleBindingKey,
  connectorStyleBindings,
  type ConnectorStyleField,
  links,
  parseConnectorStyleValue,
  parseShapeStyleValue,
  setSourceExclusive,
  shapeStyleBindingKey,
  shapeStyleBindings,
  type ShapeStyleField,
} from '@affine/core/components/spreadsheet/live-values';
import {
  address,
  calculateSheet,
  coordinates,
  type SheetMap,
} from '@affine/core/components/spreadsheet/model';
import {
  cellAt,
  contains,
  merges,
  region,
  writePolicy,
} from '@affine/core/components/spreadsheet/sheet-layout';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  ConnectorElementModel,
  FrameBlockModel,
  GroupElementModel,
  ShapeElementModel,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import type { Transaction } from 'yjs';

import {
  type Access,
  type Args,
  assertReadableNow,
  assertWritableNow,
  type Call,
  checkRevision,
  McpError,
  withPage,
} from './access';
import { revisionOf } from './revision';

type Representation = Args<'inspect_cell_representation'>['representation'];
type Target = {
  sourceDocId: string;
  cell: string;
  writer: string;
  canonical: boolean;
  locked?: boolean;
  styleField?:
    | { kind: 'connector'; field: ConnectorStyleField }
    | { kind: 'shape'; field: ShapeStyleField };
};

function fail(message: string, code = 'INVALID_SOURCE'): never {
  throw new McpError(message, code);
}
function sourceMap(store: Store) {
  if (!store.spaceDoc.share.has(spreadsheetKey))
    fail('There is no spreadsheet on this page.', 'DOCUMENT_UNAVAILABLE');
  return spreadsheetMap(store.spaceDoc);
}

function normalizedCell(cell: string) {
  const normalized = cell.toUpperCase();
  if (!coordinates(normalized)) fail('Invalid cell address.', 'CELL_INVALID');
  return normalized;
}

function isLocked(map: SheetMap, cell: string) {
  const pos = coordinates(cell);
  return (
    !pos ||
    map.get('locked:' + cell) === '1' ||
    merges(map).some(merge => contains(merge, pos) && cellAt(merge.a) !== cell)
  );
}

// A writer identity is derived from the real destination range or shape;
// the API never accepts an arbitrary source document, cell or writer ID.
export function resolveRepresentation(
  store: Store,
  representation: Representation
): Target {
  const map = sourceMap(store);
  if (representation.kind !== 'spreadsheet') {
    const primitive = getSurfaceBlock(store)?.getElementById(
      representation.elementId
    );
    const block =
      representation.kind === 'frame'
        ? store.getModelById(representation.elementId)
        : undefined;
    const element =
      representation.kind === 'frame'
        ? block instanceof FrameBlockModel &&
          block.parent?.flavour === 'affine:surface'
          ? block
          : undefined
        : primitive;
    if (
      representation.kind === 'connector' &&
      representation.property &&
      representation.property !== 'label'
    ) {
      const field = representation.property;
      const binding = connectorStyleBindings(map).get(
        connectorStyleBindingKey(representation.elementId, field)
      );
      if (!(element instanceof ConnectorElementModel) || !binding)
        fail('Choose an existing bound connector property.', 'INVALID_TARGET');
      const cell = normalizedCell(binding.cell);
      return {
        sourceDocId: binding.sourceDocId,
        cell,
        writer: JSON.stringify([
          store.id,
          'connector:' + element.id + ':' + field,
          cell,
        ]),
        canonical: false,
        locked: element.isLocked(),
        styleField: { kind: 'connector', field },
      };
    }
    if (
      representation.kind === 'shape' &&
      representation.property &&
      representation.property !== 'label'
    ) {
      const field = representation.property;
      const binding = shapeStyleBindings(map).get(
        shapeStyleBindingKey(representation.elementId, field)
      );
      if (!(element instanceof ShapeElementModel) || !binding)
        fail('Choose an existing bound shape property.', 'INVALID_TARGET');
      const cell = normalizedCell(binding.cell);
      return {
        sourceDocId: binding.sourceDocId,
        cell,
        writer: JSON.stringify([
          store.id,
          'shape:' + element.id + ':' + field,
          cell,
        ]),
        canonical: false,
        locked: element.isLocked(),
        styleField: { kind: 'shape', field },
      };
    }
    const binding = canvasLabelBindings(map).get(representation.elementId);
    const kind = representation.kind;
    if (
      !binding ||
      binding.kind !== kind ||
      (kind === 'shape' && !(element instanceof ShapeElementModel)) ||
      (kind === 'connector' && !(element instanceof ConnectorElementModel)) ||
      (kind === 'group' && !(element instanceof GroupElementModel)) ||
      (kind === 'frame' && !(element instanceof FrameBlockModel))
    )
      fail(
        'Choose an existing bound shape, connector, group or frame.',
        'INVALID_TARGET'
      );
    if (!element) fail('The canvas element is unavailable.', 'INVALID_TARGET');
    const cell = normalizedCell(binding.cell);
    return {
      sourceDocId: binding.sourceDocId,
      cell,
      writer: JSON.stringify([store.id, kind + ':' + element.id, cell]),
      canonical: false,
      locked: element.isLocked(),
    };
  }
  const cell = normalizedCell(representation.cell);
  const view = representation.view ?? 'sheet';
  if (
    view === 'canvas-grid' &&
    !parsePlacement(map.get('canvasPlacement'), 300, 180)
  )
    fail(
      'The embedded spreadsheet is not placed on this canvas.',
      'INVALID_TARGET'
    );
  const locked = isLocked(map, cell);
  const pos = coordinates(cell);
  if (!pos) fail('Invalid cell address.', 'CELL_INVALID');
  const matching = links(map).filter(link => {
    const area = region(link.range);
    return area && contains(area, pos);
  });
  if (!matching.length)
    return {
      sourceDocId: store.id,
      cell,
      writer: view,
      canonical: true,
      locked,
    };
  const link = matching[0];
  const area = region(link.range);
  const source = link.sourceRange && region(link.sourceRange);
  if (matching.length !== 1 || !area || !source || link.databaseId)
    fail(
      'Only one direct, literal spreadsheet range can be edited.',
      'CELL_LINKED'
    );
  const row = source.a.row + pos.row - area.a.row;
  const column = source.a.column + pos.column - area.a.column;
  if (row > source.b.row || column > source.b.column)
    fail('The linked cell falls outside its source.', 'CELL_LINKED');
  return {
    sourceDocId: link.sourceDocId,
    cell: address(row, column),
    writer: JSON.stringify([store.id, view, cell]),
    canonical: false,
    locked,
  };
}

function canonicalStatus(map: SheetMap, target: Target) {
  const { cell, writer } = target;
  const raw = map.get(cell) ?? '';
  const pos = coordinates(cell);
  if (!pos) fail('Invalid cell address.', 'CELL_INVALID');
  const reason =
    target.locked || isLocked(map, cell)
      ? 'locked'
      : links(map).some(link => {
            const area = region(link.range);
            return area && contains(area, pos);
          })
        ? 'linked'
        : raw.trimStart().startsWith('=')
          ? 'formula'
          : undefined;
  const authority = cellAuthority(map, cell);
  const state =
    authority === undefined
      ? 'shared'
      : authority === writer
        ? 'selected'
        : 'other';
  return { raw, blocked: reason !== undefined, reason, state, authority };
}

type Loaded = {
  destination: Store;
  source: Store;
  target: Target;
  map: SheetMap;
};

// Keep both source and destination leases alive until the last mutation.
// withPage revalidates read permission on completion. For an apply, we
// also revalidate both update permissions synchronously after every await.
async function withRepresentation<T>(
  access: Access,
  docId: string,
  representation: Representation,
  edit: boolean,
  run: (loaded: Loaded) => T | Promise<T>
) {
  const readSources = new Set<string>();
  const scoped = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources,
  };
  return withPage(scoped, docId, destination => {
    const first = resolveRepresentation(destination, representation);
    const runWith = async (source: Store) => {
      if (edit) {
        access.check(true);
        if (!access.grants?.().edit)
          fail('Editing grant required.', 'FORBIDDEN');
        for (const id of new Set([destination.id, source.id]))
          if (!(await access.guard.can('Doc_Update', id)))
            fail('Document is read-only.', 'DOCUMENT_READ_ONLY');
        assertWritableNow(access, destination);
        assertWritableNow(access, source);
      }
      assertReadableNow(access, destination.id);
      assertReadableNow(access, source.id);
      const target = resolveRepresentation(destination, representation);
      if (
        target.sourceDocId !== first.sourceDocId ||
        target.cell !== first.cell ||
        target.writer !== first.writer ||
        source.id !== target.sourceDocId
      )
        fail('Representation changed. Preview it again.', 'REVISION_CONFLICT');
      const map = sourceMap(source);
      readSources.add(source.id);
      return run({ destination, source, target, map });
    };
    return first.sourceDocId === destination.id
      ? runWith(destination)
      : withPage(scoped, first.sourceDocId, runWith);
  });
}

function describe(loaded: Loaded, access: Access) {
  const { destination, source, target, map } = loaded;
  const { raw, blocked, reason, state } = canonicalStatus(map, target);
  const value = calculateSheet(map, 'raw', false)(target.cell);
  return {
    docId: destination.id,
    revision: revisionOf(destination.spaceDoc),
    sourceDocId: source.id,
    sourceRevision: revisionOf(source.spaceDoc),
    sourceCell: target.cell,
    raw: raw.slice(0, 8000),
    value: value.slice(0, 8000),
    truncated: raw.length > 8000 || value.length > 8000,
    authority: state,
    writable:
      !blocked &&
      canonicalCellWritable(map, target.cell, target.writer) &&
      !destination.readonly &&
      !source.readonly &&
      access.grants?.().edit === true &&
      access.guard.can$('Doc_Update', destination.id).value === true &&
      access.guard.can$('Doc_Update', source.id).value === true,
    literal: !raw.trimStart().startsWith('='),
    ...(reason ? { unsupportedReason: reason } : {}),
  };
}

export function inspectCellRepresentation(
  access: Access,
  args: Args<'inspect_cell_representation'>
) {
  return withRepresentation(
    access,
    args.docId,
    args.representation,
    false,
    loaded => {
      checkRevision(loaded.destination, args.expectedRevision);
      return describe(loaded, access);
    }
  );
}

function checkExpected(
  loaded: Loaded,
  args: Args<'change_cell_representation'>
) {
  if (
    !args.expectedRevision ||
    !args.expectedSourceRevision ||
    !args.expectedSourceDocId
  )
    fail(
      'Preview first and supply both revisions and expectedSourceDocId.',
      'REVISION_REQUIRED'
    );
  if (loaded.source.id !== args.expectedSourceDocId)
    fail('Source changed. Preview it again.', 'REVISION_CONFLICT');
  checkRevision(loaded.destination, args.expectedRevision);
  checkRevision(loaded.source, args.expectedSourceRevision);
}

// An observer may perform a second synchronous Yjs update. Do not
// attach an undo record that would silently undo that separate edit.
function transactCell(access: Access, loaded: Loaded, run: () => void) {
  const { source, destination } = loaded;
  assertWritableNow(access, destination);
  assertWritableNow(access, source);
  let own: Transaction | undefined;
  let concurrent = false;
  const changed = (
    _update: Uint8Array,
    _origin: unknown,
    _doc: unknown,
    transaction: Transaction
  ) => {
    if (transaction !== own) concurrent = true;
  };
  const pages = new Set([source.spaceDoc, destination.spaceDoc]);
  for (const page of pages) page.on('update', changed);
  try {
    source.spaceDoc.transact(transaction => {
      own = transaction;
      run();
    });
  } finally {
    for (const page of pages) page.off('update', changed);
  }
  if (concurrent)
    fail(
      'The source or destination changed during commit; inspect again before retrying.',
      'PARTIAL_COMMIT'
    );
}

export async function changeCellRepresentation(
  access: Access,
  call: Call<'change_cell_representation'>
) {
  const args = call.args;
  if ((args.action === 'write') !== (args.value !== undefined))
    fail('Specify a value only for a literal write.', 'INVALID_ARGUMENT');
  return withRepresentation(
    access,
    args.docId,
    args.representation,
    true,
    loaded => {
      const { source, target, map } = loaded;
      const { cell, writer } = target;
      if (args.preview === false) checkExpected(loaded, args);
      const status = canonicalStatus(map, target);
      if (status.blocked)
        fail(
          'Calculated, locked, merged or multi-hop sources cannot be edited here.',
          'CELL_LOCKED'
        );
      const value = args.value === undefined ? undefined : String(args.value);
      if (
        value !== undefined &&
        target.styleField &&
        (target.styleField.kind === 'connector'
          ? parseConnectorStyleValue(target.styleField.field, value)
          : parseShapeStyleValue(target.styleField.field, value)) === undefined
      )
        fail(
          'The literal is not a valid connector property value.',
          'CELL_VALIDATION'
        );
      if (value !== undefined && !canonicalCellWritable(map, cell, writer))
        fail('Another representation owns this cell.', 'CELL_LOCKED');
      if (
        value !== undefined &&
        (value.trimStart().startsWith('=') ||
          !writePolicy(map, writer)(cell, value))
      )
        fail(
          'Only a validated literal may be written through the selected representation.',
          'CELL_VALIDATION'
        );
      const release = args.action === 'release_authority';
      if (release && status.state === 'other' && !target.canonical)
        fail(
          'Only the selected or original representation may release authority.',
          'CELL_LOCKED'
        );
      if (args.preview !== false)
        return {
          ...describe(loaded, access),
          preview: true,
          action: args.action,
          proposedValue: value,
          proposedAuthority:
            args.action === 'write'
              ? status.state
              : release
                ? 'shared'
                : 'selected',
        };
      // Commit only the original cell's data/authority, never a duplicate in
      // the projection, and do so synchronously after the last access barrier.
      const keys = [cell, 'checkbox:' + cell, 'authority:' + cell];
      const before = keys.map(key => map.get(key));
      transactCell(access, loaded, () => {
        if (value !== undefined) setSheetCell(map, cell, value, writer);
        else if (
          release ? status.state !== 'shared' : status.state !== 'selected'
        )
          setSourceExclusive(map, cell, !release, writer);
      });
      const after = describe(loaded, access);
      let changeId: string | undefined;
      if (access.session && keys.some((key, i) => map.get(key) !== before[i])) {
        const session = access.session;
        changeId = session.rememberGroup(call, source.id, {
          dispose: () => {},
          undo: async (undoAccess, id) => {
            const grants = undoAccess.grants?.();
            if (!grants?.create || !grants.edit || !grants.delete)
              fail('Undo requires all write permissions.', 'FORBIDDEN');
            return withRepresentation(
              undoAccess,
              args.docId,
              args.representation,
              true,
              current => {
                if (current.source.id !== after.sourceDocId)
                  fail('Original source changed.', 'REVISION_CONFLICT');
                checkRevision(current.destination, after.revision);
                checkRevision(current.source, after.sourceRevision);
                try {
                  transactCell(undoAccess, current, () => {
                    keys.forEach((key, i) => {
                      const prior = before[i];
                      if (prior === undefined) current.map.delete(key);
                      else current.map.set(key, prior);
                    });
                  });
                } finally {
                  session.expire(id);
                }
                return {
                  undone: id,
                  docId: current.source.id,
                  revision: revisionOf(current.source.spaceDoc),
                };
              }
            );
          },
        });
      }
      return {
        ...after,
        preview: false,
        action: args.action,
        ...(changeId ? { changeId, undoDocId: source.id } : {}),
      };
    }
  );
}
