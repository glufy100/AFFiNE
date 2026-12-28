import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { Store } from '@blocksuite/affine/store';
import { describe, expect, it } from 'vitest';
import { Doc } from 'yjs';

import { setSourceExclusive } from '../../components/spreadsheet/live-values';
import type { Args } from './access';
import { sheetTool } from './sheets';

function fixture() {
  const spaceDoc = new Doc();
  const store = { spaceDoc } as Store;
  const docId = 'note';
  return {
    spaceDoc,
    write: (cells: Args<'write_cells'>['cells']) =>
      sheetTool(store, { name: 'write_cells', args: { docId, cells } }),
    read: (range: string) =>
      sheetTool(store, { name: 'read_spreadsheet', args: { docId, range } }),
    importCsv: (csv: string, origin?: string) =>
      sheetTool(store, { name: 'import_csv', args: { docId, csv, origin } }),
    exportCsv: (range: string) =>
      sheetTool(store, { name: 'export_csv', args: { docId, range } }),
  };
}

describe('local MCP spreadsheet', () => {
  it('does not create sheet state while inspecting a plain note', () => {
    const { spaceDoc, read } = fixture();
    expect(() => read('A1')).toThrow('No spreadsheet');
    expect(spaceDoc.share.has(spreadsheetKey)).toBe(false);
  });

  it('checks the entire batch before writing to the shared document', () => {
    const { spaceDoc, write } = fixture();
    write([
      { cell: 'A1', value: 1 },
      { cell: 'B1', value: 'old' },
    ]);
    const edit = { cell: 'a1', value: 2 };
    expect(() =>
      write([edit, { cell: 'B1', expected: 'stale', value: 'new' }])
    ).toThrow('changed');
    expect(() => write([edit, { cell: 'A1', value: 3 }])).toThrow('twice');
    expect(() =>
      write([edit, { cell: 'B1', value: 'invalid', checkbox: true }])
    ).toThrow('boolean');
    expect(() => write([edit, { cell: 'XFE1', value: 4 }])).toThrow('address');
    expect(spreadsheetMap(spaceDoc).toJSON()).toEqual({ A1: '1', B1: 'old' });
  });

  it('refuses canonical MCP edits and CSV imports when a different view owns the cell', () => {
    const { spaceDoc, write, read, importCsv } = fixture();
    write([
      { cell: 'A1', value: 'original' },
      { cell: 'B1', value: 'other' },
    ]);
    const map = spreadsheetMap(spaceDoc);
    setSourceExclusive(map, 'A1', true, 'shape:authoritative');
    expect(read('A1')).toMatchObject({
      cells: [{ authority: 'other' }],
    });
    expect(() =>
      write([
        { cell: 'B1', value: 'new' },
        { cell: 'A1', value: 'no' },
      ])
    ).toThrow('source of truth');
    expect(() => importCsv('no;other', 'A1')).toThrow('source of truth');
    expect(map.get('A1')).toBe('original');
    expect(map.get('B1')).toBe('other');
    setSourceExclusive(map, 'A1', true, 'sheet');
    expect(() => write([{ cell: 'A1', value: 'yes' }])).not.toThrow();
    expect(map.get('A1')).toBe('yes');
  });

  it('uses the editor formula engine, checkbox format and CSV quoting', () => {
    const { read, write, importCsv, exportCsv } = fixture();
    importCsv('"A;B";2;3', 'B2');
    write([
      { cell: 'E2', value: '=SUM(C2:D2)' },
      { cell: 'F2', value: true, checkbox: true },
    ]);
    expect(read('E2:F2')).toMatchObject({
      cells: [{ value: '5' }, { checked: true }],
    });
    write([{ cell: 'D2', expected: '3', value: 8 }]);
    expect(exportCsv('B2:E2')).toEqual({ csv: '"A;B";"2";"8";"10"' });
    expect(() => importCsv('bad;offset', 'XFD1')).toThrow('bounds');
    expect(read('XFD1')).toMatchObject({ cells: [{ raw: '' }] });
    expect(read('A1:A201')).toMatchObject({ cells: expect.any(Array) });
    expect(() => read('A1:A5001')).toThrow('5000 cells');
  });
});
