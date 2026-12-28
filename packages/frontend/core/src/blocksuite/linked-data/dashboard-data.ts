import type { Order } from './model';

export type DashboardData = {
  fields: { id: string; name: string }[];
  rows: Map<string, string>[];
  referenceErrors?: Map<Map<string, string>, Set<string>>;
};
export const operations = [
  'count',
  'distinct',
  'sum',
  'average',
  'minimum',
  'maximum',
] as const;
export const displays = ['metric', 'bars', 'line', 'ring'] as const;
export const colors = {
  blue: '#4188e8',
  teal: '#149d87',
  purple: '#9061cf',
  orange: '#dc822d',
};
export type Tile = {
  id: string;
  title: string;
  display: (typeof displays)[number];
  operation: (typeof operations)[number];
  field: string;
  group: string;
  color: keyof typeof colors;
  wide: boolean;
};
export type Point = { name: string; value: number };

function numeric(raw: string) {
  const clean = raw
    .trim()
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(',', '.');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(clean)) return;
  const n = Number(clean);
  return Number.isFinite(n) ? n : undefined;
}

export function defaultTiles({ fields, rows }: DashboardData): Tile[] {
  const group = fields[0]?.id ?? '';
  const numericField = [...fields.slice(1), ...fields.slice(0, 1)].find(f =>
    rows.some(row => numeric(row.get(f.id) ?? '') !== undefined)
  )?.id;
  const base: Tile = {
    id: 'rows',
    title: '',
    display: 'metric',
    operation: 'count',
    field: numericField ?? group,
    group,
    color: 'blue',
    wide: false,
  };
  const total: Tile = {
    ...base,
    id: 'summary',
    operation: numericField ? 'sum' : 'distinct',
    color: 'teal',
  };
  return [
    base,
    total,
    {
      ...base,
      id: 'chart',
      operation: numericField ? 'sum' : 'count',
      display: 'bars',
      wide: true,
    },
  ];
}

export function dashboardRows(
  data: DashboardData,
  filter: string,
  order: Order
) {
  const key = data.fields[0]?.id;
  const needle = filter.trim().toLocaleLowerCase();
  const rows = data.rows.filter(
    row =>
      !needle ||
      Array.from(row.entries()).some(
        ([field, value]) =>
          !data.referenceErrors?.get(row)?.has(field) &&
          value.toLocaleLowerCase().includes(needle)
      )
  );
  if (key && (order === 'asc' || order === 'desc')) {
    const sign = order === 'asc' ? 1 : -1;
    rows.sort(
      (a, b) =>
        sign *
        (a.get(key) ?? '').localeCompare(b.get(key) ?? '', undefined, {
          numeric: true,
        })
    );
  }
  return rows;
}

/** A metric with relevant unavailable pinned data may be incomplete.
 * Suppress it rather than present a plausible partial total. An unrelated
 * broken column does not suppress independently valid metrics. */
export function dashboardTileIncomplete(
  tile: Tile,
  data: DashboardData,
  rows: DashboardData['rows'],
  filter: string
) {
  if (!data.referenceErrors?.size) return false;
  const visible = new Set(rows);
  if (filter.trim()) {
    for (const [row, errors] of data.referenceErrors)
      if (errors.size && !visible.has(row)) return true;
  }
  return rows.some(row => {
    const errors = data.referenceErrors?.get(row);
    if (!errors?.size) return false;
    if (tile.display !== 'metric' && errors.has(tile.group)) return true;
    if (tile.operation !== 'count') return errors.has(tile.field);
    // Count refers to rows. A row containing only missing references has
    // no confirmed observation; a different populated field can confirm it.
    return [...row.entries()].every(
      ([field, value]) => errors.has(field) || !value.trim()
    );
  });
}

// Aggregate each group once, ignoring blanks and formula errors for numerical
// measures. Missing data stays distinct from a measured zero.
export function pointsFor(tile: Tile, rows: DashboardData['rows']): Point[] {
  const groups = new Map<
    string,
    {
      count: number;
      sum: number;
      min: number;
      max: number;
      unique?: Set<string>;
    }
  >();
  for (const row of rows) {
    const key =
      tile.display === 'metric' ? '' : (row.get(tile.group) ?? '').trim();
    const raw = (row.get(tile.field) ?? '').trim();
    let stat = groups.get(key);
    if (!stat) {
      stat = { count: 0, sum: 0, min: Infinity, max: -Infinity };
      groups.set(key, stat);
    }
    if (tile.operation === 'count') {
      stat.count++;
      continue;
    }
    if (tile.operation === 'distinct') {
      if (raw) (stat.unique ??= new Set()).add(raw);
      continue;
    }
    const number = numeric(raw);
    if (number === undefined) continue;
    stat.count++;
    stat.sum += number;
    stat.min = Math.min(stat.min, number);
    stat.max = Math.max(stat.max, number);
  }
  const points: Point[] = [];
  for (const [name, stat] of groups) {
    const value = {
      count: stat.count,
      distinct: stat.unique?.size ?? 0,
      sum: stat.sum,
      average: stat.sum / stat.count,
      minimum: stat.min,
      maximum: stat.max,
    }[tile.operation];
    if (Number.isFinite(value) && (stat.count || tile.operation === 'distinct'))
      points.push({ name, value });
  }
  if (
    tile.display === 'metric' &&
    !rows.length &&
    ['count', 'distinct'].includes(tile.operation)
  )
    return [{ name: '', value: 0 }];
  return points;
}
