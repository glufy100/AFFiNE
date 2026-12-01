import type { Doc as YDoc, Map as YMap } from 'yjs';

export const sheetRows = 80;
export const sheetColumns = 26;
export const defaultViewKey = 'defaultView';

export type SheetMap = YMap<string>;

type SpreadsheetEditor = { doc: { yDoc: YDoc } };

const openModes = new WeakMap<SpreadsheetEditor, boolean>();
const sheetLocations = new WeakMap<SpreadsheetEditor, string>();
const subscriptions = new WeakMap<SpreadsheetEditor, Set<() => void>>();

export function sheetMap(editor: SpreadsheetEditor) {
  return editor.doc.yDoc.getMap<string>('affine:spreadsheet');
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
  if (cell && coordinates(cell)) sheetLocations.set(editor, cell);
  openModes.set(editor, open);
  subscriptions.get(editor)?.forEach(listener => listener());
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

export function address(row: number, column: number) {
  return String.fromCharCode(65 + column) + (row + 1);
}

export function coordinates(cell: string) {
  const match = /^([A-Z])([1-9][0-9]?)$/.exec(cell);
  if (!match) return undefined;
  const row = Number(match[2]) - 1;
  const column = match[1].charCodeAt(0) - 65;
  return row < sheetRows ? { row, column } : undefined;
}

export const formulaFunctions = {
  SOMME: 'Additionner les valeurs',
  SUM: 'Additionner les valeurs',
  MOYENNE: 'Calculer la moyenne',
  AVERAGE: 'Calculer la moyenne',
  MIN: 'Trouver le minimum',
  MAX: 'Trouver le maximum',
  NB: 'Compter les nombres',
  COUNT: 'Compter les nombres',
};

export function formulaCompletions(value: string, cursor: number) {
  if (!value.startsWith('=')) return [];
  const left = value.slice(0, cursor);
  const token = /[a-z]+$/i.exec(left)?.[0] ?? '';
  const ahead = value.slice(cursor).replace(/^[a-z]+/i, '');
  if (
    !/[=(;,+*:/-]$/.test(left.slice(0, left.length - token.length).trimEnd()) ||
    /^\d/.test(ahead)
  )
    return [];
  const prefix = token.toUpperCase();
  return Object.entries(formulaFunctions)
    .filter(
      ([name]) =>
        name.startsWith(prefix) && (name !== prefix || !ahead.startsWith('('))
    )
    .map(([name, label]) => ({ name, label }));
}

export function completeFormula(value: string, cursor: number, name: string) {
  const before = value.slice(0, cursor).replace(/[a-z]+$/i, '') + name;
  const after = value.slice(cursor).replace(/^[a-z]+/i, '');
  return {
    value: before + (after.startsWith('(') ? after : '()' + after),
    cursor: before.length + 1,
  };
}

type Value = string | number;

class FormulaError extends Error {}

export function sheetCalculator(read: (cell: string) => string | undefined) {
  const cache = new Map<string, Value>();
  const path = new Set<string>();

  const lookup = (cell: string): Value => {
    if (!coordinates(cell)) throw new FormulaError('#RÉF!');
    if (path.has(cell)) throw new FormulaError('#CYCLE!');
    if (path.size >= 128) throw new FormulaError('#FORMULE!');
    const cached = cache.get(cell);
    if (cached !== undefined) return cached;
    const raw = read(cell) ?? '';
    if (!raw.startsWith('=')) return raw;

    path.add(cell);
    try {
      const result = evaluate(raw.slice(1), lookup);
      cache.set(cell, result);
      return result;
    } finally {
      path.delete(cell);
    }
  };

  return (cell: string): string => {
    try {
      const value = lookup(cell);
      if (typeof value !== 'number') return value;
      return String(Number(value.toPrecision(12)));
    } catch (error) {
      return error instanceof FormulaError ? error.message : '#FORMULE!';
    }
  };
}

function numeric(value: Value) {
  const number =
    typeof value === 'number' ? value : Number(value.replace(',', '.'));
  if (!Number.isFinite(number)) throw new FormulaError('#VALEUR!');
  return number;
}

function evaluate(formula: string, lookup: (cell: string) => Value): number {
  if (formula.length > 1024) throw new FormulaError('#FORMULE!');
  const tokens =
    formula.toUpperCase().match(/[A-Z][A-Z0-9]*|\d+(?:[.,]\d+)?|[^\s]/g) ?? [];
  let index = 0;
  let rangeReads = 0;

  function take(token: string) {
    if (tokens[index] !== token) return false;
    index++;
    return true;
  }

  function required(token: string) {
    if (!take(token)) throw new FormulaError('#FORMULE!');
  }

  function aggregate(name: string) {
    required('(');
    const values: number[] = [];
    do {
      const from = coordinates(tokens[index] ?? '');
      if (from && tokens[index + 1] === ':') {
        index += 2;
        const to = coordinates(tokens[index++] ?? '');
        if (!to) throw new FormulaError('#RÉF!');
        for (
          let row = Math.min(from.row, to.row);
          row <= Math.max(from.row, to.row);
          row++
        ) {
          for (
            let col = Math.min(from.column, to.column);
            col <= Math.max(from.column, to.column);
            col++
          ) {
            if (++rangeReads > sheetRows * sheetColumns * 20)
              throw new FormulaError('#FORMULE!');
            const value = lookup(address(row, col));
            if (
              value !== '' &&
              Number.isFinite(
                typeof value === 'number'
                  ? value
                  : Number(value.replace(',', '.'))
              )
            ) {
              values.push(numeric(value));
            }
          }
        }
      } else {
        values.push(sum());
      }
    } while (take(';') || take(','));
    required(')');
    const total = values.reduce((result, value) => result + value, 0);
    if (name === 'SUM' || name === 'SOMME') return total;
    if (name === 'NB' || name === 'COUNT') return values.length;
    if (name === 'MIN') return values.length ? Math.min(...values) : 0;
    if (name === 'MAX') return values.length ? Math.max(...values) : 0;
    if (!values.length) throw new FormulaError('#DIV/0!');
    return total / values.length;
  }

  function primary(): number {
    if (take('-')) return -primary();
    if (take('+')) return primary();
    if (take('(')) {
      const value = sum();
      required(')');
      return value;
    }
    const token = tokens[index++] ?? '';
    if (/^\d+(?:[.,]\d+)?$/.test(token)) return numeric(token);
    if (Object.hasOwn(formulaFunctions, token)) return aggregate(token);
    if (/^[A-Z]+[0-9]+$/.test(token)) return numeric(lookup(token));
    throw new FormulaError('#FORMULE!');
  }

  function product() {
    let value = primary();
    while (tokens[index] === '*' || tokens[index] === '/') {
      const operator = tokens[index++];
      const right = primary();
      if (operator === '/' && right === 0) throw new FormulaError('#DIV/0!');
      value = operator === '*' ? value * right : value / right;
    }
    return value;
  }

  function sum() {
    let value = product();
    while (tokens[index] === '+' || tokens[index] === '-') {
      const operator = tokens[index++];
      const right = product();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  }

  const result = sum();
  if (index !== tokens.length || !Number.isFinite(result))
    throw new FormulaError('#FORMULE!');
  return result;
}
