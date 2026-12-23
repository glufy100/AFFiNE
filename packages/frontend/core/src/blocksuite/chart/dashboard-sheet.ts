import {
  calculateSheet,
  columnName,
  coordinates,
} from '../../components/spreadsheet/model';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '../../modules/doc/spreadsheet-storage';
import { dashboardSheet } from '../linked-data/dashboard-source';

export const sheetReader = dashboardSheet({
  available(store) {
    const doc = store.spaceDoc;
    if (!doc.share.has(spreadsheetKey)) return false;
    for (const key of spreadsheetMap(doc).keys())
      if (coordinates(key)) return true;
    return false;
  },
  read(store) {
    const map = spreadsheetMap(store.spaceDoc);
    const calculate = calculateSheet(map);
    const columns = new Set<number>();
    const records = new Map<number, Map<string, string>>();
    // Walk only populated cells. A value in the last row must not allocate
    // a million empty records or trigger a full grid scan.
    for (const key of map.keys()) {
      const position = coordinates(key);
      if (!position) continue;
      const { column, row } = position;
      const value = calculate(key);
      if (!value) continue;
      columns.add(column);
      const record = records.get(row) ?? new Map<string, string>();
      record.set(columnName(column), value);
      records.set(row, record);
    }
    const header = records.get(0);
    records.delete(0);
    const fields = [...columns]
      .sort((a, b) => a - b)
      .map(column => {
        const id = columnName(column);
        return { id, name: header?.get(id) || id };
      });
    return {
      fields,
      rows: [...records].sort(([a], [b]) => a - b).map(([, row]) => row),
    };
  },
});
