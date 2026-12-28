import {
  asCheckboxState,
  setSheetCell,
  sheetCheckboxState,
  toggleSheetCheckbox,
} from '@affine/core/components/spreadsheet/cell-checkbox';
import {
  parseCsv,
  quoteCsvField,
} from '@affine/core/components/spreadsheet/csv';
import { setCellStyle } from '@affine/core/components/spreadsheet/format';
import {
  canonicalCellWritable,
  cellAuthority,
  linkedCell,
  links,
  projections,
} from '@affine/core/components/spreadsheet/live-values';
import {
  address,
  calculateSheet,
  coordinates,
  hasSpreadsheetCells,
  sheetColumns,
  sheetRows,
} from '@affine/core/components/spreadsheet/model';
import {
  canWrite,
  cellAt,
  contains,
  merges,
  rangeOf,
  region,
  sheetRules,
} from '@affine/core/components/spreadsheet/sheet-layout';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { Store } from '@blocksuite/affine/store';

import { type Call, McpError } from './access';
import { revisionOf } from './revision';

function position(cell: string) {
  const p = coordinates(cell.toUpperCase());
  if (!p)
    throw new McpError('Invalid spreadsheet address.', 'CELL_INVALID', {
      cell,
      field: 'cell',
    });
  return p;
}

function checkWrites(map: ReturnType<typeof spreadsheetMap>) {
  const ranges = links(map).map(link => region(link.range)),
    rules = sheetRules(map),
    merged = merges(map);
  return (cell: string, value: string) => {
    const pos = position(cell);
    if (ranges.some(r => r && contains(r, pos)))
      throw new McpError('Linked cell is read-only.', 'CELL_LINKED', {
        field: 'cell',
        cell,
      });
    if (!canonicalCellWritable(map, cell))
      throw new McpError(
        'Another representation is the source of truth.',
        'CELL_LOCKED',
        { cell, field: 'cell' }
      );
    const cover = merged.find(r => contains(r, pos) && cellAt(r.a) !== cell);
    if (cover || map.get('locked:' + cell) === '1')
      throw new McpError(
        'Cell is locked or covered by a merge.',
        'CELL_LOCKED',
        { field: 'cell', cell, anchor: cover && cellAt(cover.a) }
      );
    const rule = rules.find(rule => !canWrite([rule], cell, value));
    if (rule)
      throw new McpError(
        'Value rejected by cell validation.',
        'CELL_VALIDATION',
        {
          field: 'value',
          cell,
          ruleId: rule.id,
          expected: rule.operator,
          value: rule.value,
          max: rule.max,
          choices: rule.choices,
        }
      );
  };
}
export function sheetTool(
  store: Store,
  call: Call<'write_cells' | 'import_csv' | 'export_csv' | 'read_spreadsheet'>
) {
  if (call.name === 'import_csv') {
    const origin = position(call.args.origin ?? 'A1');
    let cells: Map<string, string>;
    try {
      cells = parseCsv(call.args.csv, false);
    } catch {
      throw new McpError('Invalid CSV. Check the quotes and field separators.');
    }
    const writes = Array.from(cells, ([cell, value]) => {
      const { row, column } = position(cell);
      if (
        origin.row + row >= sheetRows ||
        origin.column + column >= sheetColumns
      )
        throw new McpError('CSV exceeds spreadsheet bounds.');
      return { cell: address(origin.row + row, origin.column + column), value };
    });
    const map = spreadsheetMap(store.spaceDoc);
    const validate = checkWrites(map);
    for (const entry of writes) validate(entry.cell, entry.value);
    store.spaceDoc.transact(() => {
      for (const entry of writes) setSheetCell(map, entry.cell, entry.value);
    });
    return { imported: writes.length };
  }
  if (call.name === 'write_cells') {
    const map = spreadsheetMap(store.spaceDoc);
    const seen = new Set<string>();
    const validate = checkWrites(map);
    // Yjs batches changes but cannot roll back a failed validation.
    const entries = call.args.cells.map(entry => {
      const cell = entry.cell.toUpperCase();
      position(cell);
      if (seen.has(cell))
        throw new McpError('Cell appears twice in this request.');
      seen.add(cell);
      if (
        entry.expected !== undefined &&
        entry.expected !== (map.get(cell) ?? '')
      )
        throw new McpError('A source cell changed. Read the range again.');
      const value = String(entry.value);
      if (entry.checkbox && asCheckboxState(value) === undefined)
        throw new McpError(
          'Use a boolean for checkbox cells.',
          'CELL_VALIDATION',
          { cell, field: 'value', expected: 'boolean' }
        );
      validate(cell, value);
      return { ...entry, cell, value };
    });
    store.spaceDoc.transact(() => {
      for (const {
        cell,
        value,
        checkbox,
        bold,
        color,
        background,
      } of entries) {
        if (checkbox === false && sheetCheckboxState(map, cell) !== undefined)
          toggleSheetCheckbox(map, cell);
        setSheetCell(map, cell, value);
        if (checkbox && sheetCheckboxState(map, cell) === undefined)
          toggleSheetCheckbox(map, cell, false);
        if (bold !== undefined)
          setCellStyle(map, cell, 'bold', bold ? '1' : '');
        if (color) setCellStyle(map, cell, 'color', color);
        if (background) setCellStyle(map, cell, 'background', background);
      }
    });
    return { written: entries.length };
  }
  const [a, b = a] = call.args.range.split(':');
  const start = position(a),
    end = position(b);
  const limit = call.name === 'export_csv' ? 10000 : 5000;
  if (
    start.row > end.row ||
    start.column > end.column ||
    (end.row - start.row + 1) * (end.column - start.column + 1) > limit
  )
    throw new McpError('Use a range of up to ' + limit + ' cells.');
  if (!hasSpreadsheetCells(store) && !store.spaceDoc.share.has(spreadsheetKey))
    throw new McpError('No spreadsheet on this page.');
  const map = spreadsheetMap(store.spaceDoc);
  const calculate = calculateSheet(map);
  const cells = [];
  const lines = [];
  for (let row = start.row; row <= end.row; row++) {
    const fields = [];
    for (let col = start.column; col <= end.column; col++) {
      const cell = address(row, col);
      const raw = linkedCell(map, cell) ?? map.get(cell) ?? '';
      const value = calculate(cell);
      if (call.name === 'export_csv') fields.push(quoteCsvField(value));
      else
        cells.push({
          cell,
          raw: raw.slice(0, 1000),
          value: value.slice(0, 1000),
          checked: sheetCheckboxState(map, cell),
          authority: (() => {
            const owner = cellAuthority(map, cell);
            // A linked view's raw writer identity includes another page ID
            // that a source-only reader may not be authorized to know.
            return owner === undefined
              ? 'shared'
              : owner === 'sheet' || owner === 'canvas-grid'
                ? owner
                : 'other';
          })(),
          truncated: raw.length > 1000 || value.length > 1000,
        });
    }
    if (fields.length) lines.push(fields.join(';'));
  }
  return call.name === 'export_csv'
    ? { csv: lines.join('\r\n') }
    : {
        cells,
        revision: revisionOf(store.spaceDoc),
        merges: merges(map).map(rangeOf),
        rules: sheetRules(map),
        links: links(map),
        issues: projections(map)?.issues ?? [],
        sizes: Object.fromEntries(
          [...map].filter(([key]) => key.startsWith('size:'))
        ),
      };
}
