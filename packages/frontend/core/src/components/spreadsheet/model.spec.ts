import { describe, expect, it, vi } from 'vitest';
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs';

import {
  address,
  calculateSheet,
  coordinates,
  defaultViewKey,
  setSheetOpen,
  sheetCalculator,
  sheetIsOpen,
  sheetMap,
  subscribeToSheet,
} from './model';

describe('spreadsheet', () => {
  it('calculates references, French decimals and rectangular ranges', () => {
    const cells = new Map([
      ['A1', '2,5'],
      ['A2', '4'],
      ['B1', '=A1*A2'],
      ['B2', '=SOMME(A1:B1;A2)'],
      ['B3', '=MOYENNE(A1:A2)'],
      ['C1', '=-(B1+2)/4'],
    ]);
    const result = sheetCalculator(cell => cells.get(cell));
    expect(result('B1')).toBe('10');
    expect(result('B2')).toBe('16.5');
    expect(result('B3')).toBe('3.25');
    expect(result('C1')).toBe('-3');
  });

  it('reports invalid references, cycles and division by zero', () => {
    const cells = new Map([
      ['A1', '=B1'],
      ['B1', '=A1'],
      ['A2', '=1/0'],
      ['A3', '=XFE1048576'],
      ['A4', '=2*'],
    ]);
    const result = sheetCalculator(cell => cells.get(cell));
    expect(result('A1')).toBe('#CYCLE!');
    expect(result('A2')).toBe('#DIV/0!');
    expect(result('A3')).toBe('#RÉF!');
    expect(result('A4')).toBe('#FORMULE!');
  });

  it('supports Excel addresses and evaluates a sparse full-height range', () => {
    expect(address(1_048_575, 16_383)).toBe('XFD1048576');
    expect(address(99, 26)).toBe('AA100');
    expect(coordinates('XFD1048576')).toEqual({
      row: 1_048_575,
      column: 16_383,
    });
    expect(coordinates('XFE1')).toBeUndefined();
    expect(coordinates('A1048577')).toBeUndefined();
    const doc = new Doc();
    const map = sheetMap({ doc: { yDoc: doc } });
    map.set('XFD1', '3');
    map.set('XFD1048576', '5');
    map.set('A1', '=SUM(XFD1:XFD1048576)');
    map.set('B1', '=COUNT(XFD1:XFD1048576)');
    map.set('C1', '=MAX(XFD1:XFD1048576)');
    map.set('canvas:chart:test', 'metadata');
    const calculate = calculateSheet(map);
    expect(calculate('A1')).toBe('8');
    expect(calculate('B1')).toBe('2');
    expect(calculate('C1')).toBe('5');
    doc.destroy();
  });

  it('persists data and the default mode for one document only', () => {
    const editor = { doc: { yDoc: new Doc() } };
    const separate = { doc: { yDoc: new Doc() } };
    const listener = vi.fn();
    const unsubscribe = subscribeToSheet(editor, listener);
    expect(sheetIsOpen(editor)).toBe(false);
    sheetMap(editor).set('A1', '42');
    expect(listener).not.toHaveBeenCalled();
    sheetMap(editor).set(defaultViewKey, 'sheet');
    expect(sheetIsOpen(editor)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    setSheetOpen(editor, false);
    expect(sheetIsOpen(editor)).toBe(false);
    const reopened = { doc: { yDoc: new Doc() } };
    applyUpdate(reopened.doc.yDoc, encodeStateAsUpdate(editor.doc.yDoc));
    expect(sheetMap(reopened).get('A1')).toBe('42');
    expect(sheetIsOpen(reopened)).toBe(true);
    expect(sheetMap(separate).get('A1')).toBeUndefined();
    expect(sheetIsOpen(separate)).toBe(false);

    unsubscribe();
    setSheetOpen(editor, true);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
