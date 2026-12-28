import { describe, expect, it } from 'vitest';
import { Doc } from 'yjs';

import {
  readSpreadsheet,
  restoreSpreadsheet,
  spreadsheetForDuplicate,
  spreadsheetKey,
  spreadsheetMap,
} from './spreadsheet-storage';

describe('spreadsheet snapshots', () => {
  it('leaves ordinary documents untouched and clears a replaced sheet for old snapshots', () => {
    const doc = new Doc();
    restoreSpreadsheet(doc, readSpreadsheet(new Doc()), true);
    expect(doc.share.has(spreadsheetKey)).toBe(false);
    spreadsheetMap(doc).set('A1', 'old value');
    restoreSpreadsheet(doc, undefined, false);
    expect(readSpreadsheet(doc)).toEqual({ A1: 'old value' });
    restoreSpreadsheet(doc, undefined, true);
    expect(readSpreadsheet(doc)).toBeUndefined();
  });

  it('preserves the original keys, source ranges and formulas in an independent copy', () => {
    const source = new Doc();
    const copy = new Doc();
    const legacy = {
      A1: 'Jan',
      B1: '8',
      C1: '=B1*2',
      'format:B1:bold': '1',
      'chart:sales': JSON.stringify({
        kind: 'range',
        options: { type: 'bar', labels: 'A1', values: 'C1' },
      }),
      'sheet:chart:sales': JSON.stringify({
        x: 10,
        y: 20,
        width: 400,
        height: 300,
      }),
    };
    restoreSpreadsheet(source, legacy, true);
    spreadsheetMap(copy).set('D2', 'stale');
    restoreSpreadsheet(copy, readSpreadsheet(source), true);
    expect(readSpreadsheet(copy)).toEqual(legacy);
    restoreSpreadsheet(copy, { B1: '9' }, false);
    expect(readSpreadsheet(copy)).toEqual({ ...legacy, B1: '9' });
    expect(readSpreadsheet(source)).toEqual(legacy);
  });
});

it('retargets a copied topology to its own sheet without stale authority or nonexistent shapes', () => {
  const label = (sourceDocId: string) =>
    JSON.stringify({ sourceDocId, cell: 'A2' });
  const before = {
    A2: 'Switch',
    'shape-label:a': label('original'),
    'shape-label:b': label('external'),
    'shape-label:missing': label('original'),
    'authority:A2': JSON.stringify(['original', 'shape:a', 'A2']),
  };
  const duplicate = spreadsheetForDuplicate(
    before,
    'original',
    'copy',
    id => id !== 'missing'
  );
  expect(duplicate).toEqual({
    A2: 'Switch',
    'shape-label:a': label('copy'),
    'shape-label:b': label('external'),
  });
  expect(before['shape-label:a']).toBe(label('original'));
});
