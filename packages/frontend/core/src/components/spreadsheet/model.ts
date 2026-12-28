import {
  defaultViewKey,
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { Editor } from '@affine/core/modules/editor';
import { I18n } from '@affine/i18n';
import {
  address,
  coordinates,
  sheetCalculator as calculate,
} from '@affine/reader/spreadsheet';
import type { Doc as YDoc, Map as YMap } from 'yjs';

import { formulaLibrary, formulaNames } from './formula-functions';
import { links, projections } from './live-values';
export {
  address,
  columnName,
  coordinates,
  needsTextEscape,
  sheetColumns,
  sheetRows,
} from '@affine/reader/spreadsheet';
export { defaultViewKey };

export type SheetMap = YMap<string>;

type SpreadsheetEditor = { doc: { yDoc: YDoc; id?: string } };

// The default view belongs to the document. Selection and scroll position
// belong to each editor, so two open tabs can show different parts of a sheet.
const openModes = new WeakMap<SpreadsheetEditor, boolean>();
const sheetLocations = new WeakMap<SpreadsheetEditor, string>();
const subscriptions = new WeakMap<SpreadsheetEditor, Set<() => void>>();

// Cell addresses, formatting and chart definitions share this document map.
// Only keys accepted by coordinates() represent cells.
export function sheetMap(editor: SpreadsheetEditor) {
  return spreadsheetMap(editor.doc.yDoc);
}

// A document can have sheet preferences or a chart without any cells.
export function hasSpreadsheetCells({ spaceDoc }: { spaceDoc: YDoc }) {
  if (!spaceDoc.share.has(spreadsheetKey)) return false;
  for (const key of spreadsheetMap(spaceDoc).keys()) {
    if (coordinates(key) || key.startsWith('link:')) return true;
  }
  return false;
}

export function sheetIsOpen(editor: SpreadsheetEditor) {
  return (
    openModes.get(editor) ?? sheetMap(editor).get(defaultViewKey) === 'sheet'
  );
}

export function sheetLocation(editor: SpreadsheetEditor) {
  return sheetLocations.get(editor);
}

export function setSheetOpen(
  editor: SpreadsheetEditor,
  open: boolean,
  cell?: string
) {
  if (open && cell && coordinates(cell)) sheetLocations.set(editor, cell);
  else sheetLocations.delete(editor);
  openModes.set(editor, open);
  subscriptions.get(editor)?.forEach(listener => listener());
}

export function setDefaultDocumentMode(
  editor: Editor,
  mode: 'page' | 'edgeless' | 'spreadsheet'
) {
  if (mode === 'spreadsheet') {
    sheetMap(editor).set(defaultViewKey, 'sheet');
    setSheetOpen(editor, true);
    return;
  }
  setSheetOpen(editor, false);
  sheetMap(editor).delete(defaultViewKey);
  editor.setMode(mode);
  editor.doc.setPrimaryMode(mode);
}

export function subscribeToSheet(
  editor: SpreadsheetEditor,
  listener: () => void
) {
  const map = sheetMap(editor);
  let listeners = subscriptions.get(editor);
  if (!listeners) {
    listeners = new Set();
    subscriptions.set(editor, listeners);
  }
  listeners.add(listener);
  const observeDefault = (event: { keysChanged: Set<string> }) => {
    if (event.keysChanged.has(defaultViewKey)) listener();
  };
  map.observe(observeDefault);
  return () => {
    listeners.delete(listener);
    map.unobserve(observeDefault);
  };
}

export function formulaCompletions(value: string, cursor: number) {
  if (!value.startsWith('=')) return [];
  const left = value.slice(0, cursor);
  // Escaped quotes occur in pairs, so only an odd count is inside a string.
  if ((left.match(/"/g)?.length ?? 0) % 2) return [];
  const token = /[a-z.]+$/i.exec(left)?.[0] ?? '';
  const ahead = value.slice(cursor).replace(/^[a-z.]+/i, '');
  if (
    !/[=(;,+*:/<>-]$/.test(
      left.slice(0, left.length - token.length).trimEnd()
    ) ||
    /^\d/.test(ahead)
  )
    return [];
  const prefix = token.toUpperCase();
  return [...formulaNames]
    .filter(
      ([name]) =>
        name.startsWith(prefix) && (name !== prefix || !ahead.startsWith('('))
    )
    .map(([name, key]) => ({ name, label: formulaLibrary[key].label }));
}

export function completeFormula(value: string, cursor: number, name: string) {
  const before = value.slice(0, cursor).replace(/[a-z.]+$/i, '') + name;
  const after = value.slice(cursor).replace(/^[a-z.]+/i, '');
  return {
    value: before + (after.startsWith('(') ? after : '()' + after),
    cursor: before.length + 1,
  };
}

const formulaErrors = {
  '#CYCLE!': () => I18n['com.affine.spreadsheet.result.cycle'](),
  '#DIV/0!': () => I18n['com.affine.spreadsheet.result.division'](),
  '#FORMULE!': () => I18n['com.affine.spreadsheet.result.formula'](),
  '#RÉF!': () => I18n['com.affine.spreadsheet.result.reference'](),
  '#VALEUR!': () => I18n['com.affine.spreadsheet.result.value'](),
};

export function calculateSheet(
  map: SheetMap,
  format: 'display' | 'raw' = 'raw',
  includeLinks = true
) {
  const view = includeLinks ? projections(map) : undefined;
  const referenceErrorCells = new Set(view?.referenceErrors);
  // A pinned relation may exist without an authorized mounted source
  // (closed editor, source denied, or an intentionally one-hop calculation).
  // Its unprojected cells are unavailable, never silently empty/raw values.
  let remaining = 50000;
  for (const link of links(map)) {
    if (!Object.hasOwn(link, 'rowIds')) continue;
    const [first, last = first, ...rest] = link.range.toUpperCase().split(':');
    const a = coordinates(first),
      b = coordinates(last);
    if (!a || !b || rest.length || a.row > b.row || a.column > b.column)
      continue;
    const size = (b.row - a.row + 1) * (b.column - a.column + 1);
    if (size > remaining) continue;
    remaining -= size;
    for (let row = a.row; row <= b.row; row++)
      for (let column = a.column; column <= b.column; column++) {
        const cell = address(row, column);
        if (!view?.cells.has(cell)) referenceErrorCells.add(cell);
      }
  }
  const calc = sheetCalculator(
    cell => {
      const value = view?.cells.get(cell);
      if (value === undefined) return map.get(cell);
      return value.startsWith('=') || value.startsWith("'")
        ? "'" + value
        : value;
    },
    () =>
      view?.cells.size || referenceErrorCells.size
        ? new Set([
            ...map.keys(),
            ...(view?.cells.keys() ?? []),
            ...referenceErrorCells,
          ])
        : map.keys(),
    format,
    cell => referenceErrorCells.has(cell)
  );
  return Object.assign(calc, {
    source: (id: string) => view?.sources.get(id),
    referenceErrorCells,
  });
}

export function sheetCalculator(
  read: (cell: string) => string | undefined,
  populatedKeys?: () => Iterable<string>,
  format: 'display' | 'raw' = 'raw',
  referenceError?: (cell: string) => boolean
) {
  return calculate(
    read,
    populatedKeys,
    format === 'display'
      ? {
          boolean: value =>
            value
              ? I18n['com.affine.spreadsheet.result.true']()
              : I18n['com.affine.spreadsheet.result.false'](),
          error: code => formulaErrors[code](),
        }
      : undefined,
    referenceError
  );
}
