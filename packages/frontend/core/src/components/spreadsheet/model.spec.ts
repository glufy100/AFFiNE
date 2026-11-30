import { describe, expect, it, vi } from 'vitest';
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs';

import {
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
      ['A3', '=Z81'],
      ['A4', '=2*'],
    ]);
    const result = sheetCalculator(cell => cells.get(cell));
    expect(result('A1')).toBe('#CYCLE!');
    expect(result('A2')).toBe('#DIV/0!');
    expect(result('A3')).toBe('#RÉF!');
    expect(result('A4')).toBe('#FORMULE!');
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
