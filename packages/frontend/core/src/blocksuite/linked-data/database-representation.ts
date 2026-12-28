import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  assignDatabaseAuthority,
  type DatabaseBlockModel,
  databaseCellAuthority,
  databaseDetailWriter,
  databaseViewWriter,
  nativeDatabaseViewWriter,
  supportsDatabaseAuthority,
} from '@blocksuite/affine/model';
import type { BlockModel, Store } from '@blocksuite/affine/store';

import { chartBlockFlavour, type ChartBlockModel } from '../chart/model';
import { displayValue, filterRows } from './data';
import { captureDatabaseProperty } from './database-write';
import {
  databaseScheduleFieldCompatible,
  maxDuration,
  maxTasks,
  readTasks,
  resolveScheduleFields,
  type ScheduleField,
  type ScheduleSource,
} from './gantt-data';
import { label } from './labels';
import {
  isScheduleLayout,
  linkedDataFlavour,
  type LinkedDataModel,
} from './model';

export type DatabaseRepresentation =
  | { kind: 'native-view'; databaseId: string; viewId: string }
  | { kind: 'row-detail'; databaseId: string }
  | { kind: 'linked-view'; blockId: string }
  | { kind: 'chart'; blockId: string };

export type DatabaseScalar = number | boolean | null;
export type DatabaseAuthorityState = 'shared' | 'selected' | 'other';

export type DatabaseRepresentationTarget = {
  sourceDocId: string;
  databaseId: string;
  writer: string;
  canonical: boolean;
  placement: BlockModel;
  layout?: string;
};

/** No caller can supply the source or a writer ID. Resolve the actual
 * persisted reference from the authorized destination. */
export function resolveDatabaseRepresentation(
  destination: Store,
  representation: DatabaseRepresentation
): DatabaseRepresentationTarget | undefined {
  if (
    representation.kind === 'native-view' ||
    representation.kind === 'row-detail'
  ) {
    const model = destination.getModelById(representation.databaseId);
    if (model?.flavour !== 'affine:database') return;
    const db = model as DatabaseBlockModel;
    if (
      representation.kind === 'native-view' &&
      !db.props.views.some(view => view.id === representation.viewId)
    )
      return;
    return {
      sourceDocId: destination.id,
      databaseId: db.id,
      writer:
        representation.kind === 'native-view'
          ? nativeDatabaseViewWriter(
              destination.id,
              db.id,
              representation.viewId
            )
          : databaseDetailWriter(destination.id, db.id),
      canonical: true,
      placement: db,
    };
  }

  const placement = destination.getModelById(representation.blockId);
  if (
    representation.kind === 'linked-view' &&
    placement?.flavour === linkedDataFlavour
  ) {
    const { source, layout, kind } = (placement as LinkedDataModel).props;
    if (
      kind !== 'database' ||
      !source ||
      source.sheet ||
      source.workspaceId !== destination.workspace.id ||
      (!isScheduleLayout(layout) &&
        !['table', 'list', 'gallery'].includes(layout))
    )
      return;
    return {
      sourceDocId: source.docId,
      databaseId: source.blockId,
      writer: databaseViewWriter(destination.id, placement.id),
      canonical: false,
      placement,
      layout,
    };
  }
  if (
    representation.kind === 'chart' &&
    placement?.flavour === chartBlockFlavour
  ) {
    const chart = placement as ChartBlockModel;
    const options = chart.props.tableChart;
    if (
      !options ||
      (chart.props.sourceMode && chart.props.sourceMode !== 'table') ||
      (chart.parent?.flavour === 'affine:surface' && chart.isLocked())
    )
      return;
    if (
      destination.getModelById(options.sourceId)?.flavour !== 'affine:database'
    )
      return;
    return {
      sourceDocId: destination.id,
      databaseId: options.sourceId,
      writer: databaseViewWriter(destination.id, chart.id),
      canonical: false,
      placement: chart,
      layout: 'chart-table',
    };
  }
  return undefined;
}

function dateValue(value: unknown): boolean {
  return (
    value === null ||
    (typeof value === 'number' &&
      Number.isFinite(value) &&
      Number.isFinite(new Date(value).getTime()))
  );
}

function validScalar(
  type: string,
  next: unknown,
  scheduleKind?: ScheduleField
): next is DatabaseScalar {
  if (scheduleKind === 'duration' && next !== null)
    return (
      typeof next === 'number' &&
      Number.isInteger(next) &&
      next > 0 &&
      next <= maxDuration
    );
  if (scheduleKind === 'progress' && next !== null)
    return (
      typeof next === 'number' &&
      Number.isFinite(next) &&
      next >= 0 &&
      next <= 100
    );
  switch (type) {
    case 'checkbox':
      return typeof next === 'boolean';
    case 'number':
      return (
        next === null || (typeof next === 'number' && Number.isFinite(next))
      );
    case 'date':
      return dateValue(next);
    case 'progress':
      return (
        typeof next === 'number' &&
        Number.isFinite(next) &&
        next >= 0 &&
        next <= 100
      );
    default:
      return false;
  }
}

function eligible(
  db: DatabaseBlockModel,
  rowId: string,
  columnId: string,
  target: DatabaseRepresentationTarget
): { scheduleKind?: ScheduleField } | undefined {
  if (!supportsDatabaseAuthority(db, rowId, columnId)) return;
  if (target.placement.flavour !== linkedDataFlavour) return {};
  const model = target.placement as LinkedDataModel;
  const { layout, filter, order, ganttFields } = model.props;
  const row = db.store.getModelById(rowId);
  if (!row) return;
  const columns = db.props.columns.filter(
    c => c.type !== 'title' && c.type !== 'type'
  );
  const column = columns.find(c => c.id === columnId);
  if (!column) return;
  if (isScheduleLayout(layout)) {
    if (db.children.findIndex(item => item.id === rowId) >= maxTasks) return;
    const data = new DatabaseBlockDataSource(db);
    // Same field names/order and values as the rendered schedule, but only
    // materialize the one candidate row, never a large unrelated dataset.
    const source: ScheduleSource = {
      fields: [
        { id: 'title', name: label('title') },
        ...columns.map(c => ({ id: c.id, name: c.name })),
      ],
      rows: [
        {
          key: rowId,
          values: new Map<string, string>([
            ['title', row.text?.toString() ?? ''],
            ...columns.map(
              c =>
                [c.id, displayValue(c, data.cellValueGet(rowId, c.id))] as [
                  string,
                  string,
                ]
            ),
          ]),
        },
      ],
    };
    const mapping = resolveScheduleFields(source, ganttFields);
    const kind = (Object.keys(mapping) as ScheduleField[]).find(
      key => mapping[key] === columnId
    );
    if (!kind || !databaseScheduleFieldCompatible(column.type, kind)) return;
    const task = readTasks(source, mapping)[0];
    const normalized = filter.trim().toLocaleLowerCase();
    if (
      normalized &&
      ![task.title, task.id, task.status].some(text =>
        text.toLocaleLowerCase().includes(normalized)
      )
    )
      return;
    return { scheduleKind: kind };
  }
  if (filter.trim()) {
    const data = new DatabaseBlockDataSource(db);
    const visible = filterRows(
      [
        {
          id: rowId,
          title: row.text?.toString() ?? '',
          values: columns.map(c =>
            displayValue(c, data.cellValueGet(rowId, c.id))
          ),
        },
      ],
      filter,
      order
    );
    if (!visible.length) return;
  }
  return {};
}

function sameTarget(
  left: DatabaseRepresentationTarget,
  right?: DatabaseRepresentationTarget
) {
  return (
    !!right &&
    left.placement === right.placement &&
    left.sourceDocId === right.sourceDocId &&
    left.databaseId === right.databaseId &&
    left.writer === right.writer &&
    left.layout === right.layout
  );
}

/** Typed scalar capture: caller retains both document leases, validates their
 * revisions and permissions before invoking any mutation. Each operation
 * also rechecks the actual placement, eligible field and captured policy. */
export function captureDatabaseRepresentation(
  destination: Store,
  source: Store,
  representation: DatabaseRepresentation,
  rowId: string,
  columnId: string,
  canWrite: () => boolean
) {
  const target = resolveDatabaseRepresentation(destination, representation);
  if (
    !target ||
    target.sourceDocId !== source.id ||
    destination.workspace.id !== source.workspace.id
  )
    return;
  const model = source.getModelById(target.databaseId);
  if (model?.flavour !== 'affine:database') return;
  const db = model as DatabaseBlockModel;
  const eligibility = eligible(db, rowId, columnId, target);
  if (!eligibility) return;
  const columnType = db.props.columns.find(c => c.id === columnId)?.type;
  if (!columnType) return;
  const before = databaseCellAuthority(db, rowId, columnId);
  const authority: DatabaseAuthorityState =
    before === undefined
      ? 'shared'
      : before === target.writer
        ? 'selected'
        : 'other';
  const current = () => {
    if (
      !canWrite() ||
      source.readonly ||
      destination.readonly ||
      source.getModelById(db.id) !== db ||
      databaseCellAuthority(db, rowId, columnId) !== before ||
      !sameTarget(
        target,
        resolveDatabaseRepresentation(destination, representation)
      )
    )
      return false;
    const next = eligible(db, rowId, columnId, target);
    return (
      !!next &&
      next.scheduleKind === eligibility.scheduleKind &&
      db.props.columns.find(c => c.id === columnId)?.type === columnType
    );
  };
  const edit = captureDatabaseProperty(
    db,
    rowId,
    columnId,
    current,
    target.writer
  );
  const scalar = edit.value ?? null;
  if (
    scalar !== null &&
    typeof scalar !== 'number' &&
    typeof scalar !== 'boolean'
  )
    return;
  if (typeof scalar === 'number' && !Number.isFinite(scalar)) return;
  const value: DatabaseScalar = scalar;
  const validValue = (next: unknown) =>
    validScalar(columnType, next, eligibility.scheduleKind);
  const canRelease = () =>
    current() && (target.canonical || authority !== 'other');
  return {
    target,
    db,
    columnType,
    value,
    authority,
    validValue,
    writable: edit.writable,
    canSelect: current,
    canRelease,
    write(next: unknown) {
      return validValue(next) && edit.write(next);
    },
    select() {
      return (
        current() && assignDatabaseAuthority(db, rowId, columnId, target.writer)
      );
    },
    release() {
      return canRelease() && assignDatabaseAuthority(db, rowId, columnId, null);
    },
  };
}

/** Recover an orphan without needing its removed representation. Caller
 * obtains canonical source permission and supplies the expected authority
 * record captured after preview/revision validation; no alias ID returned. */
export function recoverDatabaseAuthority(
  db: DatabaseBlockModel,
  rowId: string,
  columnId: string,
  canWrite: () => boolean
) {
  const before = databaseCellAuthority(db, rowId, columnId);
  return {
    exists: before !== undefined,
    release: () =>
      canWrite() &&
      !db.store.readonly &&
      db.store.getModelById(db.id) === db &&
      before !== undefined &&
      databaseCellAuthority(db, rowId, columnId) === before &&
      assignDatabaseAuthority(db, rowId, columnId, null),
  };
}
