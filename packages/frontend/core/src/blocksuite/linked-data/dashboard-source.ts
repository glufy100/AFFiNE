import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import type {
  DatabaseBlockModel,
  TableBlockModel,
} from '@blocksuite/affine/model';
import { ConfigExtensionFactory } from '@blocksuite/affine/std';
import type { Store } from '@blocksuite/affine/store';

import type { DashboardData } from './dashboard-data';
import { displayValue } from './data';
import type { ScheduleSource } from './gantt-data';
import { label } from './labels';
import type { SourceServices } from './source';

// The spreadsheet edition registers the reader. Both editions use the same
// block schema and refuse to relink a missing sheet to an unrelated table.
export const dashboardSheet = ConfigExtensionFactory<{
  available: (store: Store) => boolean;
  read: (store: Store) => DashboardData;
  observe?: (
    store: Store,
    services: SourceServices,
    refresh: () => void
  ) => () => void;
  schedule?: (
    store: Store,
    canWrite: () => boolean,
    destination: { docId: string; blockId: string },
    authorityEnabled?: boolean
  ) => ScheduleSource;
}>('affine:dashboard-sheet');

export function databaseData(db: DatabaseBlockModel): DashboardData {
  const source = new DatabaseBlockDataSource(db);
  const columns = db.props.columns.filter(
    c => c.type !== 'title' && c.type !== 'type'
  );
  return {
    fields: [
      { id: 'title', name: label('title') },
      ...columns.map(c => ({ id: c.id, name: c.name })),
    ],
    rows: db.children.map(child => {
      const row = new Map([['title', child.text?.toString() ?? '']]);
      for (const field of columns) {
        row.set(
          field.id,
          displayValue(field, source.cellValueGet(child.id, field.id))
        );
      }
      return row;
    }),
  };
}

export function tableData(table: TableBlockModel): DashboardData {
  const { rows, columns, cells } = table.props;
  const byOrder = (a: { order: string }, b: { order: string }) =>
    a.order === b.order ? 0 : a.order < b.order ? -1 : 1;
  const [header, ...body] = Object.values(rows).sort(byOrder);
  const fields = Object.values(columns)
    .sort(byOrder)
    .map(({ columnId: id }, index) => ({
      id,
      name:
        cells[header?.rowId + ':' + id]?.text.toString() || String(index + 1),
    }));
  return {
    fields,
    rows: body.map(
      row =>
        new Map(
          fields.map(({ id }) => [
            id,
            cells[row.rowId + ':' + id]?.text.toString() ?? '',
          ])
        )
    ),
  };
}
