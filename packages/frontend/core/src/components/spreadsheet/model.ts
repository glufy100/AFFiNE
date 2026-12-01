import type { Doc as YDoc, Map as YMap } from 'yjs';

export const sheetRows = 1_048_576;
export const sheetColumns = 16_384;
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

export function columnName(column: number) {
  let name = '';
  for (
    let value = column + 1;
    value > 0;
    value = Math.floor((value - 1) / 26)
  ) {
    name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
  }
  return name;
}

export function address(row: number, column: number) {
  return columnName(column) + (row + 1);
}

export function coordinates(cell: string) {
  const match = /^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(cell);
  if (!match) return undefined;
  const row = Number(match[2]) - 1;
  let column = 0;
  for (const letter of match[1])
    column = column * 26 + letter.charCodeAt(0) - 64;
  column -= 1;
  return row < sheetRows && column < sheetColumns ? { row, column } : undefined;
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

type CellPosition = NonNullable<ReturnType<typeof coordinates>>;
type PopulatedCell = CellPosition & { cell: string };

export function calculateSheet(map: SheetMap) {
  return sheetCalculator(
    cell => map.get(cell),
    () => map.keys()
  );
}

export function sheetCalculator(
  read: (cell: string) => string | undefined,
  populatedKeys?: () => Iterable<string>
) {
  let populated: PopulatedCell[] | undefined;
  const getPopulated =
    populatedKeys &&
    (() => {
      if (!populated) {
        populated = [];
        for (const cell of populatedKeys()) {
          const position = coordinates(cell);
          if (position) populated.push({ ...position, cell });
        }
        populated.sort(
          (left, right) => left.row - right.row || left.column - right.column
        );
      }
      return populated;
    });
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
      const result = evaluate(raw.slice(1), lookup, getPopulated);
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

function evaluate(
  formula: string,
  lookup: (cell: string) => Value,
  getPopulated?: () => PopulatedCell[]
): number {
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
    let total = 0;
    let count = 0;
    let min = Infinity;
    let max = -Infinity;

    function add(number: number) {
      total += number;
      count++;
      min = Math.min(min, number);
      max = Math.max(max, number);
    }

    function countRead() {
      if (++rangeReads > 4_000_000) throw new FormulaError('#FORMULE!');
    }

    function addCell(cell: string) {
      const value = lookup(cell);
      if (value === '') return;
      const number =
        typeof value === 'number' ? value : Number(value.replace(',', '.'));
      if (Number.isFinite(number)) add(number);
    }

    do {
      if (tokens[index + 1] === ':') {
        const from = coordinates(tokens[index] ?? '');
        const to = coordinates(tokens[index + 2] ?? '');
        index += 3;
        if (!from || !to) throw new FormulaError('#RÉF!');
        const top = Math.min(from.row, to.row);
        const bottom = Math.max(from.row, to.row);
        const left = Math.min(from.column, to.column);
        const right = Math.max(from.column, to.column);
        const area = (bottom - top + 1) * (right - left + 1);
        if (area > 4096 && getPopulated) {
          for (const entry of getPopulated()) {
            countRead();
            if (entry.row > bottom) break;
            if (
              entry.row >= top &&
              entry.column >= left &&
              entry.column <= right
            )
              addCell(entry.cell);
          }
        } else {
          if (!getPopulated && area > 250_000)
            throw new FormulaError('#FORMULE!');
          for (let row = top; row <= bottom; row++) {
            for (let column = left; column <= right; column++) {
              countRead();
              addCell(address(row, column));
            }
          }
        }
      } else {
        add(sum());
      }
    } while (take(';') || take(','));
    required(')');
    if (name === 'SUM' || name === 'SOMME') return total;
    if (name === 'NB' || name === 'COUNT') return count;
    if (name === 'MIN') return count ? min : 0;
    if (name === 'MAX') return count ? max : 0;
    if (!count) throw new FormulaError('#DIV/0!');
    return total / count;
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
