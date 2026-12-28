import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import {
  readDashboardCells,
  readDashboardSheet,
} from '../../blocksuite/chart/dashboard-sheet-data';
import {
  chartBlockFlavour,
  type ChartBlockModel,
} from '../../blocksuite/chart/model';
import {
  databaseScheduleFieldCompatible,
  displayedScheduleTasks,
  maxDuration,
  parseDay,
  readTasks,
  resolveScheduleFields,
  type ScheduleField,
} from '../../blocksuite/linked-data/gantt-data';
import {
  isScheduleLayout,
  linkedDataFlavour,
  type LinkedDataModel,
} from '../../blocksuite/linked-data/model';
import { parsePlacement } from './canvas-layout';
import { type ChartOptions, chartRange, readSheetChart } from './chart-model';
import {
  chartReference,
  links,
  type LinkSpec,
  onProjection,
} from './live-values';
import {
  address,
  columnName,
  coordinates,
  sheetCalculator,
  type SheetMap,
} from './model';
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

/** Only native scalar schedule fields have an unambiguous write-through.
 * The server/MCP adapter shares these semantic constraints with the UI. */
export function validPinnedScheduleValue(
  kind: ScheduleField | undefined,
  type: string,
  value: unknown
) {
  if (!kind) return true;
  if (!databaseScheduleFieldCompatible(type, kind)) return false;
  if (kind === 'start' || kind === 'deadline') {
    if (value === null) return true;
    return (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      parseDay(scalar('date', value).value) !== undefined
    );
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (kind === 'duration')
    return Number.isInteger(value) && value >= 0 && value <= maxDuration;
  return kind === 'progress' && value >= 0 && value <= 100;
}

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

type PinnedResolutionOptions = {
  /** For MCP: only inspect the explicitly authorized selected pin, not
   * ambient UI projections or unrelated formula/linked dependencies. */
  scheduleSourceOnly?: boolean;
};
function narrowScheduleData(
  map: SheetMap,
  link: PinnedDatabaseSpec,
  source?: Store
) {
  const area = region(link.range);
  if (!area || links(map).length !== 1) return;
  for (const [key, value] of map)
    if (coordinates(key) && value.trimStart().startsWith('=')) return;
  const projection = pinnedDatabaseProjection(
    source,
    link,
    area.b.column - area.a.column + 1,
    area.b.row - area.a.row + 1
  );
  const cells = new Map<string, string>();
  const errors = new Set<string>();
  for (let row = area.a.row; row <= area.b.row; row++)
    for (let column = area.a.column; column <= area.b.column; column++) {
      const key = address(row, column);
      const result = projection.read(row - area.a.row, column - area.a.column);
      cells.set(key, result.value);
      if (result.missing) errors.add(key);
    }
  const keys = new Set([...map.keys(), ...cells.keys()]);
  const calculated = sheetCalculator(
    cell => {
      const value = cells.get(cell);
      if (value === undefined) return map.get(cell);
      return value.startsWith('=') || value.startsWith("'")
        ? "'" + value
        : value;
    },
    () => keys,
    'raw',
    cell => errors.has(cell)
  );
  return readDashboardCells(keys, calculated, cell => errors.has(cell));
}

/** One transient schedule scan per source projection / destination edit.
 * Both map edits and projection publications invalidate all cached data,
 * including explicit access revocation and last binding release. No source
 * values are persisted; MCP never uses this ambient cache. */
type ScheduleDataset = ReturnType<typeof readDashboardSheet>;
type ScheduleMapping = {
  mapping: ReturnType<typeof resolveScheduleFields>;
  visibleRows: Set<string>;
};
const scheduleCache = new WeakMap<
  SheetMap,
  {
    data?: ScheduleDataset;
    mappings: Map<string, ScheduleMapping>;
  }
>();
function mappedSchedule(
  data: ScheduleDataset,
  configured: LinkedDataModel['props']['ganttFields'],
  filter: string
): ScheduleMapping {
  const actual = { fields: data.fields, rows: data.scheduleRows };
  const mapping = resolveScheduleFields(actual, configured);
  const normalized = filter.trim().toLocaleLowerCase();
  const visibleRows = new Set(
    displayedScheduleTasks(readTasks(actual, mapping))
      .filter(
        row =>
          !normalized ||
          [row.title, row.id, row.status].some(text =>
            text.toLocaleLowerCase().includes(normalized)
          )
      )
      .map(row => row.key)
  );
  return { mapping, visibleRows };
}
function mountedScheduleMapping(
  destination: Store,
  map: SheetMap,
  configured: LinkedDataModel['props']['ganttFields'],
  filter: string
) {
  let entry = scheduleCache.get(map);
  if (!entry) {
    const fresh: NonNullable<ReturnType<typeof scheduleCache.get>> = {
      mappings: new Map(),
    };
    const clear = () => {
      fresh.data = undefined;
      fresh.mappings.clear();
    };
    map.observe(clear);
    onProjection(map, clear);
    scheduleCache.set(map, fresh);
    entry = fresh;
  }
  const data = (entry.data ??= readDashboardSheet(destination));
  const key = JSON.stringify([configured, filter]);
  const existing = entry.mappings.get(key);
  if (existing) return existing;
  const resolved = mappedSchedule(data, configured, filter);
  // UI descriptors can change often (e.g. search filter typing).
  if (entry.mappings.size >= 64) entry.mappings.clear();
  entry.mappings.set(key, resolved);
  return resolved;
}

function pinnedPlacement(
  destination: Store,
  map: SheetMap,
  cell: string,
  view: string,
  link: PinnedDatabaseSpec,
  options?: PinnedResolutionOptions,
  authorizedSource?: Store
):
  | {
      fingerprint: string;
      model?: ChartBlockModel | LinkedDataModel;
      scheduleKind?: ScheduleField;
    }
  | undefined {
  if (view === 'sheet') return { fingerprint: view };
  if (view === 'canvas-grid') {
    if (parsePlacement(map.get('canvasPlacement'), 300, 180))
      return { fingerprint: view };
    return;
  }

  // A schedule can edit the local sheet's pin, not a chain through a
  // different sheet page. Re-resolve its actual mapped visible row/field.
  const schedulePrefix = 'schedule:' + destination.id + ':';
  if (view.startsWith(schedulePrefix)) {
    const model = destination.getModelById(view.slice(schedulePrefix.length));
    if (model?.flavour !== linkedDataFlavour || !model.parent) return;
    const schedule = model as LinkedDataModel;
    const { kind, source, layout, ganttFields, filter } = schedule.props;
    if (
      kind !== 'database' ||
      !source?.sheet ||
      source.docId !== destination.id ||
      source.workspaceId !== destination.workspace.id ||
      !isScheduleLayout(layout)
    )
      return;
    const pos = coordinates(cell);
    if (!pos || pos.row === 0) return;
    if (options?.scheduleSourceOnly && !ganttFields) return;
    let displayed: ScheduleMapping;
    if (options?.scheduleSourceOnly) {
      const data = narrowScheduleData(map, link, authorizedSource);
      if (!data) return;
      displayed = mappedSchedule(
        data,
        ganttFields,
        authorizedSource ? filter : ''
      );
    } else
      displayed = mountedScheduleMapping(destination, map, ganttFields, filter);
    const { mapping, visibleRows } = displayed;
    const column = columnName(pos.column);
    const scheduleKind = (
      ['start', 'deadline', 'duration', 'progress'] as const
    ).find(name => mapping[name] === column);
    if (!scheduleKind || !visibleRows.has(String(pos.row + 1))) return;
    return {
      model: schedule,
      scheduleKind,
      fingerprint: JSON.stringify([
        view,
        schedule.parent?.id,
        source,
        layout,
        mapping,
        filter,
        ganttFields,
      ]),
    };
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
  view: string,
  options?: PinnedResolutionOptions,
  authorizedSource?: Store
) {
  if (!destination.spaceDoc.share.has(spreadsheetKey)) return;
  const map = spreadsheetMap(destination.spaceDoc);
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
      area.b.row - area.a.row + 1 ||
    link.columns.length * (area.b.row - area.a.row + 1) > 50000
  )
    return;
  const placement = pinnedPlacement(
    destination,
    map,
    cell,
    view,
    link,
    options,
    authorizedSource
  );
  if (!placement) return;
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
    scheduleKind: placement.scheduleKind,
  };
}

/** Resolve only from the caller's already authorized source store. */
export function resolvePinnedDatabaseCell(
  destination: Store,
  source: Store | undefined,
  cell: string,
  view: string,
  options?: PinnedResolutionOptions
) {
  if (!source || source.workspace.id !== destination.workspace.id) return;
  const target = pinnedDatabaseTarget(destination, cell, view, options, source);
  if (!target || source.id !== target.link.sourceDocId) return;
  const {
    link,
    linkKey,
    rawLink,
    rowId,
    columnId,
    pos,
    placementFingerprint,
    placementModel,
    scheduleKind,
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
    !pinnedDatabaseScalarTypes.has(column.type) ||
    (scheduleKind &&
      !databaseScheduleFieldCompatible(column.type, scheduleKind))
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
    scheduleKind,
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
