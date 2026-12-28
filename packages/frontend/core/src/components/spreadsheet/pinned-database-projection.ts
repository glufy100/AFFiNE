import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import {
  chartBlockFlavour,
  type ChartBlockModel,
} from '../../blocksuite/chart/model';
import { parsePlacement } from './canvas-layout';
import { type ChartOptions, chartRange, readSheetChart } from './chart-model';
import { chartReference, links, type LinkSpec } from './live-values';
import { coordinates, type SheetMap } from './model';
import { cellAt, contains, merges, region } from './sheet-layout';

export const maxPinnedDatabaseRows = 500;
export const pinnedDatabaseScalarTypes = new Set([
  'number',
  'date',
  'progress',
  'checkbox',
]);

export type PinnedDatabaseSpec = LinkSpec & {
  databaseId: string;
  rowIds: string[];
  columns: string[];
};

/** A pinned relation is explicitly distinct from a positional projection.
 * Invalid metadata must never fall back to positional row ordering. */
export function isPinnedDatabaseSpec(
  link: LinkSpec
): link is PinnedDatabaseSpec {
  return (
    typeof link.databaseId === 'string' &&
    !!link.databaseId &&
    !link.sourceRange &&
    Array.isArray(link.rowIds) &&
    link.rowIds.length > 0 &&
    link.rowIds.length <= maxPinnedDatabaseRows &&
    link.rowIds.every(id => typeof id === 'string' && !!id) &&
    new Set(link.rowIds).size === link.rowIds.length &&
    Array.isArray(link.columns) &&
    link.columns.length > 0 &&
    link.columns.length <= 256 &&
    link.columns.every(id => typeof id === 'string' && !!id) &&
    new Set(link.columns).size === link.columns.length &&
    (link.header === undefined || typeof link.header === 'boolean')
  );
}

const refError = '#REF!';
type ProjectedValue = { value: string; missing?: true };
const missing: ProjectedValue = { value: refError, missing: true };

function scalar(type: string, raw: unknown): ProjectedValue {
  if (raw === null || raw === undefined) return { value: '' };
  if (type === 'checkbox') {
    return typeof raw === 'boolean'
      ? { value: raw ? 'TRUE' : 'FALSE' }
      : missing;
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return missing;
  if (type === 'number' || type === 'progress') {
    return { value: String(raw) };
  }
  if (type === 'date') {
    const date = new Date(raw);
    if (!Number.isFinite(date.getTime())) return missing;
    return {
      value: [
        String(date.getFullYear()).padStart(4, '0'),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-'),
    };
  }
  return missing;
}

/** Build an ephemeral typed projection using only the authorized source.
 * Stable row and column IDs are selected in the caller's explicit order.
 * No cell value or source model is written into destination metadata. */
export function pinnedDatabaseProjection(
  source: Store | undefined,
  link: LinkSpec,
  width: number,
  height: number
) {
  if (
    !source ||
    source.id !== link.sourceDocId ||
    !isPinnedDatabaseSpec(link) ||
    link.columns.length !== width ||
    link.rowIds.length + (link.header === false ? 0 : 1) !== height
  )
    return { broken: true, read: () => missing };
  const model = source.getModelById(link.databaseId);
  if (model?.flavour !== 'affine:database')
    return { broken: true, read: () => missing };
  const db = model as DatabaseBlockModel;
  const rows = new Set(db.children.map(row => row.id));
  const columns = new Map(
    db.props.columns
      .filter(column => pinnedDatabaseScalarTypes.has(column.type))
      .map(column => [column.id, column])
  );
  const header = link.header !== false;
  const broken =
    link.rowIds.some(rowId => !rows.has(rowId)) ||
    link.columns.some(columnId => !columns.has(columnId));
  return {
    broken,
    read(rowIndex: number, columnIndex: number): ProjectedValue {
      const columnId = link.columns[columnIndex];
      const column = columns.get(columnId);
      if (!column) return missing;
      if (header && rowIndex === 0) return { value: column.name };
      const rowId = link.rowIds[rowIndex - (header ? 1 : 0)];
      if (!rowId || !rows.has(rowId)) return missing;
      return scalar(column.type, db.props.cells[rowId]?.[columnId]?.value);
    },
  };
}

export type PinnedDatabaseView = 'sheet' | 'canvas-grid';

/** Mirror the rows and fields actually displayed in Chart Data. A filter or
 * unused range is not a writable representation merely because it is stored. */
function hasChartDataAddress(options: ChartOptions, cell: string) {
  if (options.sourceDocId) return false;
  const { labels, values, series, type, rangeSeries } = options;
  const fields = [chartRange(labels)];
  let count = 0;
  if (rangeSeries?.length) {
    for (const entry of rangeSeries) {
      if (type === 'scatter' && entry.x) fields.push(chartRange(entry.x));
      const y = chartRange(entry.y);
      fields.push(y);
      count = Math.max(count, y.length);
    }
  } else {
    const y = chartRange(values);
    count = y.length;
    fields.push(y, chartRange(series ?? ''));
  }
  return fields.some(addresses => addresses.slice(0, count).includes(cell));
}

function pinnedPlacement(
  destination: Store,
  map: SheetMap,
  cell: string,
  view: string
): { fingerprint: string; model?: ChartBlockModel } | undefined {
  if (view === 'sheet') return { fingerprint: view };
  if (view === 'canvas-grid') {
    if (parsePlacement(map.get('canvasPlacement'), 300, 180))
      return { fingerprint: view };
    return;
  }

  // Chart references and external ranges are deliberately read-only here.
  // This direct local definition belongs to the same document as the pin.
  function directChart(key: string): string | undefined {
    if (!key.startsWith('chart:') || chartReference(map, key)) return;
    const raw = map.get(key);
    const chart = raw && readSheetChart(raw);
    if (
      chart &&
      chart.kind === 'range' &&
      hasChartDataAddress(chart.options, cell)
    )
      return raw;
    return;
  }
  if (view.startsWith('chart-block:')) {
    const model = destination.getModelById(view.slice('chart-block:'.length));
    if (model?.flavour !== chartBlockFlavour) return;
    const chart = model as ChartBlockModel;
    if (
      !chart.parent ||
      (chart.parent.flavour === 'affine:surface' && chart.isLocked())
    )
      return;
    const props = chart.props;
    const mode =
      props.sourceMode ??
      (props.tableChart
        ? 'table'
        : props.sheetChart || props.linkedChart
          ? 'sheet'
          : 'own');
    if (mode !== 'sheet') return;
    if (props.linkedChart) {
      const raw = JSON.stringify({ kind: 'range', options: props.linkedChart });
      const parsed = readSheetChart(raw);
      if (
        parsed?.kind !== 'range' ||
        !hasChartDataAddress(parsed.options, cell)
      )
        return;
      return {
        model: chart,
        fingerprint: JSON.stringify([view, chart.parent.id, mode, raw]),
      };
    }
    const raw = directChart(props.sheetChart);
    if (raw)
      return {
        model: chart,
        fingerprint: JSON.stringify([
          view,
          chart.parent.id,
          mode,
          props.sheetChart,
          raw,
        ]),
      };
    return;
  }
  const match = /^chart:(sheet|canvas):(chart:.+)$/.exec(view);
  if (!match) return;
  const [, location, key] = match;
  const placement = map.get(location + ':' + key);
  const raw = directChart(key);
  if (raw && parsePlacement(placement, 240, 160))
    return { fingerprint: JSON.stringify([view, raw]) };
  return;
}

/** Resolve one existing grid/chart placement and one stable source property.
 * The caller must hold an authorized source store; this is not permission
 * checking and it never opens a source from caller-supplied identifiers. */
export function pinnedDatabaseTarget(
  destination: Store,
  cell: string,
  view: string
) {
  if (!destination.spaceDoc.share.has(spreadsheetKey)) return;
  const map = spreadsheetMap(destination.spaceDoc);
  const placement = pinnedPlacement(destination, map, cell, view);
  if (!placement) return;
  const pos = coordinates(cell);
  if (!pos) return;
  const matching = links(map).filter(link => {
    const area = region(link.range);
    return area && contains(area, pos);
  });
  const link = matching[0];
  if (matching.length !== 1 || !link || !isPinnedDatabaseSpec(link)) return;
  const area = region(link.range);
  if (
    !area ||
    link.columns.length !== area.b.column - area.a.column + 1 ||
    link.rowIds.length + (link.header === false ? 0 : 1) !==
      area.b.row - area.a.row + 1
  )
    return;
  const linkKey = 'link:' + link.range;
  const rawLink = map.get(linkKey);
  if (!rawLink) return;
  const rowId =
    link.rowIds[pos.row - area.a.row - (link.header === false ? 0 : 1)];
  const columnId = link.columns[pos.column - area.a.column];
  if (!rowId || !columnId) return;
  return {
    link,
    linkKey,
    rawLink,
    rowId,
    columnId,
    pos,
    placementFingerprint: placement.fingerprint,
    placementModel: placement.model,
  };
}

/** Resolve only from the caller's already authorized source store. */
export function resolvePinnedDatabaseCell(
  destination: Store,
  source: Store | undefined,
  cell: string,
  view: string
) {
  const target = pinnedDatabaseTarget(destination, cell, view);
  if (!target || !source || source.id !== target.link.sourceDocId) return;
  const {
    link,
    linkKey,
    rawLink,
    rowId,
    columnId,
    pos,
    placementFingerprint,
    placementModel,
  } = target;
  const map = spreadsheetMap(destination.spaceDoc);
  const model = source.getModelById(link.databaseId);
  if (model?.flavour !== 'affine:database') return;
  const db = model as DatabaseBlockModel;
  const row = source.getModelById(rowId);
  const column = db.props.columns.find(c => c.id === columnId);
  if (
    !row ||
    row.parent?.id !== db.id ||
    !column ||
    !pinnedDatabaseScalarTypes.has(column.type)
  )
    return;
  const rawValue = db.props.cells[rowId]?.[columnId]?.value;
  const projected = scalar(column.type, rawValue);
  if (projected.missing) return;
  return {
    db,
    row,
    rowId,
    columnId,
    columnType: column.type,
    value: projected.value,
    rawValue,
    linkKey,
    rawLink,
    placementFingerprint,
    placementModel,
    writer: JSON.stringify([
      destination.id,
      'sheet-db',
      view,
      link.range,
      cell,
      db.id,
      rowId,
      columnId,
    ]),
    blocked:
      destination.readonly ||
      source.readonly ||
      map.get('locked:' + cell) === '1' ||
      merges(map).some(
        merge => contains(merge, pos) && cellAt(merge.a) !== cell
      ) ||
      (map.get(cell) ?? '').trimStart().startsWith('='),
  };
}

/** A string editor must not let Number() silently accept hex, blank, or
 * non-finite input. Dates round-trip in the same local-day representation. */
export function parsePinnedDatabaseValue(
  type: string,
  input: string
): { value: number | boolean | null } | undefined {
  const value = input.trim();
  if (type === 'checkbox') {
    if (/^(true|vrai)$/i.test(value)) return { value: true };
    if (/^(false|faux)$/i.test(value)) return { value: false };
    return;
  }
  if (!value && (type === 'number' || type === 'date')) return { value: null };
  if (type === 'number' || type === 'progress') {
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return;
    const number = Number(value);
    if (
      !Number.isFinite(number) ||
      (type === 'progress' && (number < 0 || number > 100))
    )
      return;
    return { value: number };
  }
  if (type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(0);
    date.setFullYear(year, month - 1, day);
    date.setHours(0, 0, 0, 0);
    if (scalar('date', date.getTime()).value === value)
      return { value: date.getTime() };
  }
  return;
}
