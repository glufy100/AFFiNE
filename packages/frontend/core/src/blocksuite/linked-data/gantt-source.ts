import {
  DatabaseBlockDataSource,
  databaseBlockProperties,
} from '@blocksuite/affine/blocks/database';
import type {
  DatabaseBlockModel,
  TableBlockModel,
} from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';

import { displayValue } from './data';
import {
  captureDatabaseAuthority,
  captureDatabaseProperty,
  captureDatabaseTitle,
} from './database-write';
import {
  databaseScheduleFieldCompatible,
  formatDay,
  maxDuration,
  type ScheduleField,
  type ScheduleFields,
  type ScheduleSource,
  todayDay,
} from './gantt-data';
import { label } from './labels';
import type { LinkedDataModel } from './model';
import { captureSyncCell } from './sync-write';

export function scheduleDatabase(
  db: DatabaseBlockModel,
  canWrite: () => boolean,
  writer = 'database',
  enableAuthority = false
): ScheduleSource {
  const data = new DatabaseBlockDataSource(db);
  const columns = db.props.columns.filter(
    c => c.type !== 'title' && c.type !== 'type'
  );
  const get = (row: string, field: string) => {
    if (field === 'title')
      return db.store.getModelById(row)?.text?.toString() ?? '';
    const column = columns.find(c => c.id === field);
    return column ? displayValue(column, data.cellValueGet(row, field)) : '';
  };
  const compatible = (field: string, kind?: ScheduleField) => {
    if (!kind) return true;
    if (field === 'title')
      return !['start', 'deadline', 'duration', 'progress'].includes(kind);
    const column = columns.find(c => c.id === field);
    if (!column) return false;
    if (column.type === 'rich-text') return true;
    return databaseScheduleFieldCompatible(column.type, kind);
  };
  const writable = (row: string, field: string, kind?: ScheduleField) =>
    compatible(field, kind) &&
    (field === 'title'
      ? captureDatabaseTitle(db, row, canWrite).writable()
      : columns.some(
          c =>
            c.id === field &&
            ['rich-text', 'number', 'date', 'progress'].includes(c.type)
        ) &&
        captureDatabaseProperty(
          db,
          row,
          field,
          canWrite,
          writer,
          data
        ).writable());
  const authorityCaptures = new Map<
    string,
    NonNullable<ReturnType<typeof captureDatabaseAuthority>>
  >();
  const fields = [
    { id: 'title', name: label('title') },
    ...columns.map(c => ({ id: c.id, name: c.name })),
  ];
  return {
    fields,
    rows: db.children.map(row => ({
      key: row.id,
      values: new Map(fields.map(f => [f.id, get(row.id, f.id)])),
    })),
    canWrite: writable,
    authority(row, field, kind) {
      if (
        !enableAuthority ||
        !columns.some(
          column =>
            column.id === field &&
            databaseScheduleFieldCompatible(column.type, kind)
        )
      )
        return;
      const edit = captureDatabaseAuthority(db, row, field, writer, canWrite);
      if (!edit) return;
      authorityCaptures.set(JSON.stringify([row, field, kind]), edit);
      return { selected: edit.selected, editable: edit.writable() };
    },
    toggleAuthority(row, field, kind) {
      return (
        authorityCaptures.get(JSON.stringify([row, field, kind]))?.toggle() ??
        false
      );
    },
    add: canWrite()
      ? fields => {
          if (!canWrite() || db.store.readonly) return;
          db.store.captureSync();
          db.store.transact(() => {
            const row = db.store.addBlock(
              'affine:paragraph',
              { text: new Text(label('ganttTasks')) },
              db,
              db.children.length
            );
            for (const [kind, value] of [
              ['id', row],
              [
                'start',
                new Date(formatDay(todayDay()) + 'T00:00:00').getTime(),
              ],
              ['duration', 1],
              ['progress', 0],
            ] as const) {
              const column = db.props.columns.find(c => c.id === fields[kind]);
              if (!column) continue;
              if (kind === 'id' && column.type === 'rich-text')
                data.cellValueChange(row, column.id, new Text(String(value)));
              else if (
                typeof value === 'number' &&
                databaseScheduleFieldCompatible(column.type, kind)
              )
                data.cellValueChange(row, column.id, value);
            }
          });
          db.store.captureSync();
        }
      : undefined,
    write(row, field, before, value, kind) {
      if (!writable(row, field, kind) || before !== get(row, field))
        return false;
      if (field === 'title')
        return captureDatabaseTitle(db, row, canWrite).write(value);
      const column = columns.find(c => c.id === field);
      if (!column) return false;
      const edit = captureDatabaseProperty(
        db,
        row,
        field,
        canWrite,
        writer,
        data
      );
      if (column.type === 'rich-text') return edit.write(value);
      if (column.type === 'date')
        return edit.write(
          value ? new Date(value + 'T00:00:00').getTime() : null
        );
      if (column.type === 'progress' || column.type === 'number') {
        const next = value
          ? Number(value)
          : column.type === 'progress'
            ? 0
            : null;
        if (
          next !== null &&
          kind === 'duration' &&
          (!Number.isInteger(next) || next <= 0 || next > maxDuration)
        )
          return false;
        if (
          next !== null &&
          kind === 'progress' &&
          (!Number.isFinite(next) || next < 0 || next > 100)
        )
          return false;
        return edit.write(next);
      }
      return false;
    },
  };
}

export function scheduleTable(
  table: TableBlockModel,
  canWrite: () => boolean
): ScheduleSource {
  const order = (a: { order: string }, b: { order: string }) =>
    a.order.localeCompare(b.order);
  const [header, ...body] = Object.values(table.props.rows).sort(order);
  const get = (row: string, field: string) =>
    table.props.cells[row + ':' + field]?.text.toString() ?? '';
  const fields = Object.values(table.props.columns)
    .sort(order)
    .map(c => ({
      id: c.columnId,
      name: get(header?.rowId ?? '', c.columnId) || c.columnId,
    }));
  // Capture stable native cell identities at rendering time, before a
  // deferred authorization request or a reactive update can replace them.
  const edits = new Map(
    body.map(r => [
      r.rowId,
      new Map(
        fields.map(f => [
          f.id,
          captureSyncCell(
            table,
            r.rowId,
            f.id,
            () => canWrite() && rowIsBody(r.rowId)
          ),
        ])
      ),
    ])
  );
  function rowIsBody(row: string) {
    return Object.values(table.props.rows).sort(order)[0]?.rowId !== row;
  }
  const edit = (row: string, field: string) => edits.get(row)?.get(field);
  return {
    fields,
    rows: body.map(r => ({
      key: r.rowId,
      values: new Map(
        fields.map(f => [f.id, edit(r.rowId, f.id)?.value ?? ''])
      ),
    })),
    canWrite: (row, field) => edit(row, field)?.writable() ?? false,
    fieldIdentity: (row, field) => edit(row, field)?.identity,
    write: (row, field, before, value) =>
      edit(row, field)?.write(before, value) ?? false,
  };
}

// Independent Gantt uses a native task database in the same note. This is
// the single editable source (not a duplicate task array on the view block).
export function createTaskDatabase(store: Store, view: LinkedDataModel) {
  if (
    store.readonly ||
    !view.parent ||
    store.getModelById(view.id) !== view ||
    view.props.source ||
    !store.schema.isValid('affine:database', view.parent.flavour)
  )
    return false;
  const parent = view.parent;
  const index = parent.children.indexOf(view);
  if (index < 0) return false;

  // In an outer Yjs transaction, a newly added block does not yet have a
  // materialized Store model. Prepare its complete native schema first,
  // then create both the database and reference in a single undoable edit.
  const presets = databaseBlockProperties;
  const fields: ScheduleFields = { title: 'title' };
  const columns = (
    [
      ['id', 'ganttId', presets.richTextColumnConfig],
      ['start', 'ganttStart', presets.dateColumnConfig],
      ['duration', 'ganttDuration', presets.numberColumnConfig],
      ['dependencies', 'ganttDependencies', presets.richTextColumnConfig],
      ['progress', 'ganttProgress', presets.numberColumnConfig],
      ['deadline', 'ganttDeadline', presets.dateColumnConfig],
      ['status', 'ganttStatus', presets.richTextColumnConfig],
    ] as const
  ).map(([key, name, preset]) => {
    const id = store.workspace.idGenerator();
    fields[key] = id;
    return { id, ...preset.create(label(name)) };
  });
  // Same defaults as the native database's table view model.
  const views = [
    {
      id: store.workspace.idGenerator(),
      name: label('table'),
      mode: 'table',
      columns: [],
      filter: { type: 'group', op: 'and', conditions: [] },
      header: { titleColumn: 'title', iconColumn: 'type' },
    },
  ];
  const isLinkedTo = (id: string) => {
    const source = view.props.source;
    return (
      source?.docId === store.id &&
      source.blockId === id &&
      source.workspaceId === store.workspace.id
    );
  };
  let databaseId: string | undefined;
  let success = false;
  store.captureSync();
  try {
    store.transact(() => {
      if (
        store.readonly ||
        store.getModelById(view.id) !== view ||
        view.props.source
      )
        return;
      databaseId = store.addBlock(
        'affine:database',
        { title: new Text(label('ganttTasks')), columns, views },
        parent,
        index + 1
      );
      store.updateBlock(view, {
        source: {
          workspaceId: store.workspace.id,
          docId: store.id,
          blockId: databaseId,
        },
        ganttFields: fields,
      });
    });
    success =
      !!databaseId &&
      store.getModelById(databaseId)?.flavour === 'affine:database' &&
      isLinkedTo(databaseId);
  } catch {
    success = false;
  } finally {
    // Yjs transactions do not roll back thrown mutations. Only remove the
    // empty block created above; never touch an existing or populated source.
    if (!success && databaseId && !store.readonly) {
      const created = store.getModelById(databaseId);
      if (store.getModelById(view.id) === view && isLinkedTo(databaseId))
        store.updateBlock(view, { source: null, ganttFields: null });
      if (
        created?.flavour === 'affine:database' &&
        created.parent === parent &&
        !created.children.length
      )
        store.deleteBlock(created);
    }
    store.captureSync();
  }
  return success;
}
