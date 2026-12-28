import type { Store } from '@blocksuite/affine/store';

import { projections } from '../../components/spreadsheet/live-values';
import {
  calculateSheet,
  columnName,
  coordinates,
} from '../../components/spreadsheet/model';
import { spreadsheetMap } from '../../modules/doc/spreadsheet-storage';

export function readDashboardSheet(store: Store, includeLinks = true) {
  const map = spreadsheetMap(store.spaceDoc);
  const calculate = calculateSheet(map, 'raw', includeLinks);
  return readDashboardCells(
    new Set([
      ...map.keys(),
      ...(includeLinks ? (projections(map)?.cells.keys() ?? []) : []),
      ...calculate.referenceErrorCells,
    ]),
    calculate,
    calculate.hasProjectedReferenceError
  );
}

/** Build records from a caller-owned authorized read function. */
export function readDashboardCells(
  keys: Iterable<string>,
  calculate: (cell: string) => string,
  hasReferenceError: (cell: string) => boolean
) {
  const columns = new Set<number>();
  const records = new Map<number, Map<string, string>>();
  const referenceErrors = new Map<Map<string, string>, Set<string>>();
  // Walk only populated cells. A value in the last row must not allocate
  // a million empty records or trigger a full grid scan.
  for (const key of keys) {
    const position = coordinates(key);
    if (!position) continue;
    const { column, row } = position;
    const value = calculate(key);
    if (!value) continue;
    columns.add(column);
    const record = records.get(row) ?? new Map<string, string>();
    const field = columnName(column);
    record.set(field, value);
    if (hasReferenceError(key)) {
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
