import { canonicalCellWritable, links } from './live-values';
import { address, coordinates, type SheetMap } from './model';

export type Position = { row: number; column: number };
export type Region = { a: Position; b: Position };
export function region(range: string): Region | undefined {
  const [first, end = first, ...rest] = range.toUpperCase().split(':');
  const a = coordinates(first),
    b = coordinates(end);
  if (!a || !b || rest.length || a.row > b.row || a.column > b.column) return;
  return { a, b };
}
export function normalized(a: Position, b: Position): Region {
  return {
    a: { row: Math.min(a.row, b.row), column: Math.min(a.column, b.column) },
    b: { row: Math.max(a.row, b.row), column: Math.max(a.column, b.column) },
  };
}
export const cellAt = ({ row, column }: Position) => address(row, column);
export const rangeOf = ({ a, b }: Region) => cellAt(a) + ':' + cellAt(b);
export function contains({ a, b }: Region, p: Position) {
  return (
    p.row >= a.row &&
    p.row <= b.row &&
    p.column >= a.column &&
    p.column <= b.column
  );
}
export function overlaps({ a, b }: Region, r: Region) {
  return (
    a.row <= r.b.row &&
    a.column <= r.b.column &&
    b.row >= r.a.row &&
    b.column >= r.a.column
  );
}
export function merges(map: SheetMap) {
  const result: Region[] = [];
  for (const [key, value] of map) {
    if (!key.startsWith('merge:')) continue;
    const r = region(value);
    if (r && !result.some(m => overlaps(r, m))) result.push(r);
  }
  return result;
}
export function toggleMerge(map: SheetMap, r: Region, remove: boolean) {
  const active = merges(map);
  if (remove) {
    const found = active.find(item => contains(item, r.a));
    if (!found) return false;
    map.delete('merge:' + cellAt(found.a));
    return true;
  }
  if (cellAt(r.a) === cellAt(r.b) || active.some(item => overlaps(item, r)))
    return false;
  // Hide covered cells instead of dropping their values or formulas.
  map.set('merge:' + cellAt(r.a), rangeOf(r));
  return true;
}
export function sizeKey(axis: 'row' | 'column', index: number) {
  return 'size:' + axis + ':' + index;
}
export function gridSize(
  map: SheetMap,
  axis: 'row' | 'column',
  index: number,
  fallback: number
) {
  const value = Number(map.get(sizeKey(axis, index)));
  return value >= (axis === 'row' ? 24 : 48) &&
    value <= (axis === 'row' ? 480 : 1200)
    ? value
    : fallback;
}

export type SheetRule = {
  kind: 'validation' | 'format' | 'filter';
  range: string;
  operator:
    | 'equals'
    | 'notEqual'
    | 'contains'
    | 'greater'
    | 'less'
    | 'between'
    | 'oneOf'
    | 'number'
    | 'notEmpty';
  value?: string;
  max?: number;
  choices?: string[];
  color?: string;
  background?: string;
};
type ActiveRule = SheetRule & Region & { id: string };
export function sheetRules(map: SheetMap) {
  const rules: ActiveRule[] = [];
  for (const [id, value] of map) {
    if (!id.startsWith('rule:')) continue;
    try {
      const rule = JSON.parse(value) as SheetRule;
      const r = region(rule.range);
      if (r && r.b.row - r.a.row < 50000) rules.push({ ...rule, ...r, id });
    } catch {
      /* Ignore damaged or newer rules. */
    }
  }
  return rules;
}
export function matches(rule: SheetRule, text: string) {
  const n = text.trim() ? Number(text.replace(',', '.')) : NaN;
  const expected = rule.value ?? '';
  switch (rule.operator) {
    case 'notEmpty':
      return !!text.trim();
    case 'number':
      return Number.isFinite(n);
    case 'greater':
      return n > Number(expected);
    case 'less':
      return n < Number(expected);
    case 'between':
      return n >= Number(expected) && n <= Number(rule.max);
    case 'equals':
      return text === expected;
    case 'notEqual':
      return text !== expected;
    case 'oneOf':
      return Array.isArray(rule.choices) && rule.choices.includes(text);
    case 'contains':
      return text.toLowerCase().includes(expected.toLowerCase());
    default:
      return true;
  }
}
export function canWrite(rules: ActiveRule[], cell: string, value: string) {
  const p = coordinates(cell);
  return (
    !!p &&
    rules.every(
      rule =>
        rule.kind !== 'validation' || !contains(rule, p) || matches(rule, value)
    )
  );
}
export function hiddenRows(rules: ActiveRule[], read: (key: string) => string) {
  const hidden = new Set<number>();
  for (const rule of rules) {
    if (rule.kind !== 'filter') continue;
    for (let i = rule.a.row; i <= rule.b.row; i++) {
      if (!matches(rule, read(address(i, rule.a.column)))) hidden.add(i);
    }
  }
  return hidden;
}

export function writePolicy(map: SheetMap, writer = 'sheet') {
  const ranges = links(map)
    .map(l => region(l.range))
    .filter((r): r is Region => !!r);
  const rules = sheetRules(map);
  return (cell: string, value: string) => {
    const p = coordinates(cell);
    return (
      !!p &&
      canonicalCellWritable(map, cell, writer) &&
      !ranges.some(r => contains(r, p)) &&
      canWrite(rules, cell, value)
    );
  };
}
