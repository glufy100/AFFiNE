import type { SheetChart } from './chart-model';
import type { SheetMap } from './model';
export type LinkSpec = {
  sourceDocId: string;
  range: string;
  sourceRange?: string;
  databaseId?: string;
  columns?: string[];
  header?: boolean;
};
export type ChartReference = {
  kind: 'reference';
  sourceDocId: string;
  chartId: string;
};
export function chartReference(
  map: SheetMap,
  key: string
): ChartReference | undefined {
  const raw = map.get(key);
  if (!key.startsWith('chart:') || !raw) return;
  try {
    const ref = JSON.parse(raw);
    if (
      ref?.kind === 'reference' &&
      typeof ref.sourceDocId === 'string' &&
      ref.sourceDocId &&
      typeof ref.chartId === 'string' &&
      ref.chartId
    )
      return {
        kind: 'reference',
        sourceDocId: ref.sourceDocId,
        chartId: ref.chartId,
      };
  } catch {
    /* Invalid metadata is not a link. */
  }
  return;
}
export function chartReferences(map: SheetMap) {
  const refs = new Map<string, ChartReference>();
  for (const key of map.keys()) {
    const ref = chartReference(map, key);
    if (ref) refs.set(key, ref);
  }
  return refs;
}
export function protectedChart(map: SheetMap, key: string) {
  return map.has('chart-protected:' + key);
}
type Values = {
  charts?: Map<string, SheetChart>;
  cells: Map<string, string>;
  sources: Map<string, (cell: string) => string>;
  issues: string[];
  // Unreadable sources are inconclusive, not proof of a damaged link.
  inaccessibleIssues?: Set<number>;
};
// Values are never written into the destination Y.Doc. They are scoped to
// this client's live, authorized document handles and discarded on release.
const state = new WeakMap<SheetMap, Values>();
const listeners = new WeakMap<SheetMap, Set<() => void>>();
export function projections(map: SheetMap) {
  return state.get(map);
}
export function publish(map: SheetMap, next: Values | undefined) {
  if (next) state.set(map, next);
  else state.delete(map);
  for (const listener of listeners.get(map) ?? []) listener();
}
export function onProjection(map: SheetMap, fn: () => void) {
  let set = listeners.get(map);
  if (!set) listeners.set(map, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}
export function links(map: SheetMap) {
  const result: LinkSpec[] = [];
  for (const [k, v] of map) {
    if (!k.startsWith('link:')) continue;
    try {
      const spec = JSON.parse(v);
      if (
        typeof spec?.range === 'string' &&
        typeof spec.sourceDocId === 'string' &&
        (!spec.columns ||
          (Array.isArray(spec.columns) &&
            spec.columns.every((s: unknown) => typeof s === 'string'))) &&
        (!spec.sourceRange || typeof spec.sourceRange === 'string') &&
        (!spec.databaseId || typeof spec.databaseId === 'string') &&
        spec.range === k.slice(5)
      )
        result.push(spec);
    } catch {
      /* leave corrupted entries untouched */
    }
  }
  return result;
}
export function linkedCell(map: SheetMap, cell: string) {
  return state.get(map)?.cells.get(cell);
}

export type ShapeLabelBinding = {
  sourceDocId: string;
  cell: string;
  prefix?: string;
  suffix?: string;
};

export function shapeLabelBindings(map: SheetMap) {
  const values = new Map<string, ShapeLabelBinding>();
  for (const [key, raw] of map) {
    if (!key.startsWith('shape-label:')) continue;
    try {
      const v = JSON.parse(raw);
      if (
        typeof v?.sourceDocId === 'string' &&
        v.sourceDocId &&
        typeof v.cell === 'string' &&
        /^[A-Z]{1,3}[1-9][0-9]{0,5}$/.test(v.cell) &&
        (v.prefix === undefined || typeof v.prefix === 'string') &&
        (v.suffix === undefined || typeof v.suffix === 'string')
      )
        values.set(key.slice('shape-label:'.length), {
          sourceDocId: v.sourceDocId,
          cell: v.cell,
          prefix: v.prefix?.slice(0, 200),
          suffix: v.suffix?.slice(0, 200),
        });
    } catch {
      /* malformed records are never executed */
    }
    if (values.size >= 100) break;
  }
  return values;
}
