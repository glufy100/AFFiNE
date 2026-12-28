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

it('uses remapped primitive and database IDs while preserving external bindings and formulas', () => {
  const own = (sourceDocId: string) =>
    JSON.stringify({ sourceDocId, cell: 'A2' });
  const input = {
    A2: 'router',
    B2: '=A2',
    'shape-label:old-shape': own('original'),
    'group-label:old-group': own('original'),
    'frame-label:old-frame': own('original'),
    'shape-style:old-shape:fillColor': own('original'),
    'shape-style:old-shape:strokeColor': own('external'),
    'shape-style:old-shape:stroke': own('original'),
    'connector-label:old-wire': own('external'),
    'connector-style:old-wire:strokeWidth': own('original'),
    'connector-style:old-wire:stroke': own('external'),
    'connector-style:missing:strokeWidth': own('original'),
    'authority:A2': 'sheet',
    'link:B1:B2': JSON.stringify({
      range: 'B1:B2',
      sourceDocId: 'original',
      databaseId: 'old-db',
      columns: ['column'],
      rowIds: ['old-row', 'missing-row'],
    }),
    'link:C1:C2': JSON.stringify({
      range: 'C1:C2',
      sourceDocId: 'external',
      databaseId: 'old-db',
      columns: ['column'],
    }),
    'chart:own': JSON.stringify({
      kind: 'range',
      options: { sourceDocId: 'original', labels: 'A1:A2', values: 'B1:B2' },
    }),
    'chart:ref': JSON.stringify({
      kind: 'reference',
      sourceDocId: 'external',
      chartId: 'chart:original',
    }),
  };
  const result = spreadsheetForDuplicate(
    input,
    'original',
    'copy',
    (id, kind) =>
      kind === 'shape' && id === 'old-shape'
        ? 'new-shape'
        : kind === 'connector' && id === 'old-wire'
          ? 'new-wire'
          : kind === 'group' && id === 'old-group'
            ? 'new-group'
            : undefined,
    new Map([
      ['old-db', 'new-db'],
      ['old-row', 'new-row'],
      ['old-frame', 'new-frame'],
    ])
  );
  expect(result).toMatchObject({
    A2: 'router',
    B2: '=A2',
    'shape-label:new-shape': own('copy'),
    'group-label:new-group': own('copy'),
    'frame-label:new-frame': own('copy'),
    'shape-style:new-shape:fillColor': own('copy'),
    'shape-style:new-shape:strokeColor': own('external'),
    'connector-label:new-wire': own('external'),
    'connector-style:new-wire:strokeWidth': own('copy'),
    'connector-style:new-wire:stroke': own('external'),
    'link:C1:C2': input['link:C1:C2'],
    'chart:ref': input['chart:ref'],
  });
  expect(result?.['authority:A2']).toBeUndefined();
  expect(result?.['connector-style:old-wire:strokeWidth']).toBeUndefined();
  expect(result?.['connector-style:missing:strokeWidth']).toBeUndefined();
  expect(result?.['shape-label:old-shape']).toBeUndefined();
  expect(result?.['shape-style:new-shape:stroke']).toBeUndefined();
  expect(JSON.parse(result?.['link:B1:B2'] ?? '{}')).toMatchObject({
    sourceDocId: 'copy',
    databaseId: 'new-db',
    columns: ['column'],
    rowIds: ['new-row', 'missing-clone-row:missing-row'],
  });
  expect(JSON.parse(result?.['chart:own'] ?? '{}')).toMatchObject({
    options: { sourceDocId: 'copy' },
  });
});
