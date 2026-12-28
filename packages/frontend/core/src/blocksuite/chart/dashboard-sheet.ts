import type { Store } from '@blocksuite/affine/store';

import { setSheetCell } from '../../components/spreadsheet/cell-checkbox';
import { bindSources } from '../../components/spreadsheet/live-sources';
import {
  canonicalCellWritable,
  canWriteLiveCell,
  cellAuthority,
  linkedCell,
  links,
  liveCellAuthority,
  onProjection,
  projections,
  setSourceExclusive,
  toggleLiveCellAuthority,
  writeLiveCell,
} from '../../components/spreadsheet/live-values';
import {
  calculateSheet,
  columnName,
  coordinates,
  hasSpreadsheetCells,
} from '../../components/spreadsheet/model';
import { editSheet } from '../../components/spreadsheet/sheet-history';
import {
  canWrite as validValue,
  cellAt,
  contains,
  merges,
  region,
  sheetRules,
} from '../../components/spreadsheet/sheet-layout';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '../../modules/doc/spreadsheet-storage';
import { dashboardSheet } from '../linked-data/dashboard-source';
import type { SourceServices } from '../linked-data/source';

export function readDashboardSheet(store: Store, includeLinks = true) {
  const map = spreadsheetMap(store.spaceDoc);
  const calculate = calculateSheet(map, 'raw', includeLinks);
  const columns = new Set<number>();
  const records = new Map<number, Map<string, string>>();
  const referenceErrors = new Map<Map<string, string>, Set<string>>();
  // Walk only populated cells. A value in the last row must not allocate
  // a million empty records or trigger a full grid scan.
  for (const key of new Set([
    ...map.keys(),
    ...(includeLinks ? (projections(map)?.cells.keys() ?? []) : []),
    ...calculate.referenceErrorCells,
  ])) {
    const position = coordinates(key);
    if (!position) continue;
    const { column, row } = position;
    const value = calculate(key);
    if (!value) continue;
    columns.add(column);
    const record = records.get(row) ?? new Map<string, string>();
    const field = columnName(column);
    record.set(field, value);
    if (calculate.hasProjectedReferenceError(key)) {
      const errors = referenceErrors.get(record) ?? new Set<string>();
      errors.add(field);
      referenceErrors.set(record, errors);
    }
    records.set(row, record);
  }
  const header = records.get(0);
  records.delete(0);
  if (header) referenceErrors.delete(header);
  const fields = [...columns]
    .sort((a, b) => a - b)
    .map(column => {
      const id = columnName(column);
      return { id, name: header?.get(id) || id };
    });
  return {
    fields,
    referenceErrors,
    rows: [...records].sort(([a], [b]) => a - b).map(([, row]) => row),
    scheduleRows: [...records]
      .sort(([a], [b]) => a - b)
      .map(([index, values]) => ({ key: String(index + 1), values })),
  };
}

/** A sheet dashboard/schedule consumes the same transient authorized
 * projection as the grid. Yjs alone cannot notify it when a remote source
 * loads, changes access or publishes new projected values. */
export function observeDashboardSheet(
  store: Store,
  { docs, guard }: SourceServices,
  refresh: () => void
) {
  if (!store.spaceDoc.share.has(spreadsheetKey)) return () => {};
  const map = spreadsheetMap(store.spaceDoc);
  let active = true;
  const update = () => {
    if (active) refresh();
  };
  const off = onProjection(map, update);
  const binding = bindSources(store, docs, guard);
  void binding.ready.then(update).catch(update);
  return () => {
    active = false;
    off();
    binding.release();
  };
}

export const sheetReader = dashboardSheet({
  available: hasSpreadsheetCells,
  read: readDashboardSheet,
  observe: observeDashboardSheet,
  schedule(store, canWrite, destination) {
    const map = spreadsheetMap(store.spaceDoc);
    const { fields, scheduleRows: rows } = readDashboardSheet(store);
    const isLinked = (cell: string) => {
      const p = coordinates(cell);
      return (
        linkedCell(map, cell) !== undefined ||
        (!!p &&
          links(map).some(link => {
            const area = region(link.range);
            return area && contains(area, p);
          }))
      );
    };
    const alias = 'schedule:' + destination.docId + ':' + destination.blockId;
    const writer = (cell: string) =>
      JSON.stringify([destination.docId, alias, cell]);
    const directWritable = (cell: string) => {
      const p = coordinates(cell);
      const raw = map.get(cell) ?? '';
      return (
        !!p &&
        map.get('locked:' + cell) !== '1' &&
        !merges(map).some(
          merge => contains(merge, p) && cellAt(merge.a) !== cell
        ) &&
        canonicalCellWritable(map, cell, writer(cell)) &&
        !raw.trimStart().startsWith('=') &&
        !raw.startsWith("'")
      );
    };
    const writable = (row: string, field: string) => {
      const cell = field + row;
      return (
        canWrite() &&
        !!coordinates(cell) &&
        row !== '1' &&
        (isLinked(cell)
          ? canWriteLiveCell(map, cell, undefined, alias)
          : directWritable(cell))
      );
    };
    return {
      fields,
      rows,
      canWrite: writable,
      authority(row, field) {
        const cell = field + row;
        if (!canWrite() || !coordinates(cell) || row === '1')
          return { selected: false, editable: false };
        if (isLinked(cell)) return liveCellAuthority(map, cell, alias);
        return {
          selected: cellAuthority(map, cell) === writer(cell),
          editable: directWritable(cell),
        };
      },
      toggleAuthority(row, field) {
        const cell = field + row;
        if (!writable(row, field)) return false;
        if (isLinked(cell))
          return toggleLiveCellAuthority(map, cell, alias, undefined, () =>
            canWrite()
          );
        editSheet(map, () =>
          setSourceExclusive(
            map,
            cell,
            cellAuthority(map, cell) !== writer(cell),
            writer(cell)
          )
        );
        return true;
      },
      write(row, field, before, value) {
        const cell = field + row;
        if (!writable(row, field) || value.trimStart().startsWith('='))
          return false;
        if (isLinked(cell))
          return writeLiveCell(
            map,
            cell,
            value,
            before,
            undefined,
            () => writable(row, field),
            alias
          );
        if (
          (map.get(cell) ?? '') !== before ||
          !validValue(sheetRules(map), cell, value)
        )
          return false;
        editSheet(map, () => setSheetCell(map, cell, value, writer(cell)));
        return true;
      },
    };
  },
});
