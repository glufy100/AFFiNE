import type { DocsService } from '@affine/core/modules/doc';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import type { GuardService } from '@affine/core/modules/permissions';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  canvasStyleBindingKey,
  type CanvasStyleField,
  ConnectorElementModel,
  databaseCellAuthority,
  databaseCellWritable,
  FrameBlockModel,
  GroupElementModel,
  parseCanvasStyleValue,
  rawCanvasBindingElementId,
  ShapeElementModel,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import type { ChartBlockModel } from '../../blocksuite/chart/model';
import {
  chartSource,
  tableChartSnapshot,
} from '../../blocksuite/chart/table-source';
import {
  captureDatabaseAuthority,
  captureDatabaseProperty,
} from '../../blocksuite/linked-data/database-write';
import { observeSource } from '../../blocksuite/linked-data/source';
import { setSheetCell } from './cell-checkbox';
import { chartsIn, readSheetChart, type SheetChart } from './chart-model';
import { ownChartSnapshot } from './chart-own-data';
import { openLiveCellEditor } from './live-shape-editor';
import {
  canonicalCellWritable,
  canvasLabelBindings,
  cellAuthority,
  chartReference,
  chartReferences,
  connectorStyleBindings,
  links,
  publish,
  registerCellWriter,
  setSourceExclusive,
  shapeStyleBindings,
} from './live-values';
import { address, calculateSheet, coordinates, type SheetMap } from './model';
import {
  parsePinnedDatabaseValue,
  pinnedDatabaseProjection,
  pinnedDatabaseTarget,
  resolvePinnedDatabaseCell,
  validPinnedScheduleValue,
} from './pinned-database-projection';
import { editSheet } from './sheet-history';
import {
  canWrite,
  cellAt,
  contains,
  merges,
  region,
  sheetRules,
  writePolicy,
} from './sheet-layout';

// The destination only stores IDs. Resolve an original block or sheet
// definition from its authorized store; never follow another alias.
export function originalChart(
  store: Store,
  id: string
): SheetChart | undefined {
  const map = spreadsheetMap(store.spaceDoc);
  if (id.startsWith('chart:')) return readSheetChart(map.get(id) ?? '');
  const block = store.getModelById(id) as ChartBlockModel | null;
  if (block?.flavour !== 'affine:chart') return;
  const { sourceMode, linkedChart, sheetChart, ownChart, tableChart } =
    block.props;
  if (sourceMode === 'own' && ownChart)
    return { kind: 'snapshot', snapshot: ownChartSnapshot(ownChart) };
  if ((sourceMode === 'table' || !sourceMode) && tableChart)
    return {
      kind: 'snapshot',
      snapshot: tableChartSnapshot(store, tableChart),
    };
  if (linkedChart) return { kind: 'range', options: linkedChart };
  if (sheetChart) return readSheetChart(map.get(sheetChart) ?? '');
  if (ownChart)
    return { kind: 'snapshot', snapshot: ownChartSnapshot(ownChart) };
  return;
}

type Binding = {
  users: number;
  ready: Promise<void>;
  close: () => void;
  sync: () => Promise<void>;
};
const bindings = new WeakMap<SheetMap, Binding>();
export function bindSources(
  store: Store,
  docs: DocsService,
  guard: GuardService
) {
  const map = spreadsheetMap(store.spaceDoc);
  let active = bindings.get(map);
  if (!active) {
    active = createBinding(store, map, docs, guard);
    bindings.set(map, active);
  }
  active.users++;
  const binding = active;
  return {
    ready: binding.sync(),
    release: () => {
      if (--binding.users === 0) {
        binding.close();
        bindings.delete(map);
      }
    },
  };
}

function createBinding(
  store: Store,
  map: SheetMap,
  docs: DocsService,
  guard: GuardService
): Binding {
  const handles = new Map<string, Store>(),
    closeHandles = new Set<() => void>();
  let closed = false,
    generation = 0,
    previous = '',
    dirty = false;
  type StyledElement = ShapeElementModel | ConnectorElementModel;
  type BoundLabelElement = StyledElement | GroupElementModel | FrameBlockModel;
  const projectedLabels = new Set<BoundLabelElement>();
  const projectedStyles = new Set<StyledElement>();
  const editableSources = new Set<string>();
  function target(
    cell: string,
    sourceDocId?: string,
    view?: string,
    checkAuthority = true
  ) {
    const pos = coordinates(cell);
    if (!pos) return;
    let id = sourceDocId;
    let key = cell;
    if (!id) {
      const matching = links(map).filter(link => {
        const range = region(link.range);
        return range && contains(range, pos);
      });
      // Positional database projections and ambiguous overlaps are read-only.
      // Pinned grid edits use the typed resolver below, never this path.
      if (matching.length !== 1) return;
      const link = matching[0];
      const range = region(link.range);
      const original = link.sourceRange && region(link.sourceRange);
      if (!range || !original || link.databaseId) return;
      const row = original.a.row + pos.row - range.a.row;
      const column = original.a.column + pos.column - range.a.column;
      if (row > original.b.row || column > original.b.column) return;
      key = address(row, column);
      id = link.sourceDocId;
    }
    const source = id === store.id ? store : handles.get(id);
    if (!source || source.readonly || store.readonly) return;
    if (id !== store.id && !editableSources.has(id)) return;
    const canonical = spreadsheetMap(source.spaceDoc);
    // Do not follow a second link, replace a formula, or bypass locks.
    const raw = canonical.get(key) ?? '';
    // Only explicit view identities can own an alias lock. Anonymous
    // readers (e.g. charts/shape labels) can edit only if no lock exists.
    const writer = view ? JSON.stringify([store.id, view, cell]) : undefined;
    const p = coordinates(key);
    if (
      !p ||
      links(canonical).some(link => {
        const range = region(link.range);
        return range && contains(range, p);
      }) ||
      canonical.get('locked:' + key) === '1' ||
      merges(canonical).some(
        merge => contains(merge, p) && cellAt(merge.a) !== key
      ) ||
      (checkAuthority &&
        !canonicalCellWritable(canonical, key, writer ?? 'anonymous-view')) ||
      raw.trimStart().startsWith('=')
    )
      return;
    return { id, source, canonical, key, raw, writer };
  }
  async function validAccess(sourceId: string, token: number) {
    const ids = new Set([store.id, sourceId]);
    try {
      for (const id of ids) {
        if (!docs.list.nonTrashDocsIds$.value.includes(id)) return false;
        if (
          !(await guard.can('Doc_Read', id)) ||
          !(await guard.can('Doc_Update', id))
        )
          return false;
      }
    } catch {
      return false;
    }
    if (closed || token !== generation) return false;
    for (const id of ids) {
      if (
        !docs.list.nonTrashDocsIds$.value.includes(id) ||
        guard.can$('Doc_Read', id).value !== true ||
        guard.can$('Doc_Update', id).value !== true
      )
        return false;
    }
    return true;
  }
  function pinnedTarget(cell: string, sourceDocId?: string, view?: string) {
    // Explicit external sourceDocId would add an unchecked projection hop.
    // The resolver validates actual local grid/chart placements and fields.
    if (closed || sourceDocId || !view) return;
    const metadata = pinnedDatabaseTarget(store, cell, view);
    if (!metadata) return;
    const id = metadata.link.sourceDocId;
    const source = id === store.id ? store : handles.get(id);
    if (!source || (id !== store.id && !editableSources.has(id))) return;
    const resolved = resolvePinnedDatabaseCell(store, source, cell, view);
    if (!resolved || resolved.blocked) return;
    return { ...resolved, id, source };
  }
  type PinnedTarget = NonNullable<ReturnType<typeof pinnedTarget>>;
  function unchangedPinned(initial: PinnedTarget, current?: PinnedTarget) {
    return (
      !!current &&
      initial.source === current.source &&
      initial.db === current.db &&
      initial.row === current.row &&
      initial.columnType === current.columnType &&
      initial.writer === current.writer &&
      initial.linkKey === current.linkKey &&
      initial.rawLink === current.rawLink &&
      initial.placementFingerprint === current.placementFingerprint &&
      initial.placementModel === current.placementModel &&
      Object.is(initial.rawValue, current.rawValue)
    );
  }
  function canEdit(cell: string, sourceDocId?: string, view?: string) {
    const pinned = pinnedTarget(cell, sourceDocId, view);
    if (pinned)
      return databaseCellWritable(
        pinned.db,
        pinned.rowId,
        pinned.columnId,
        pinned.writer
      );
    return !closed && !!target(cell, sourceDocId, view);
  }
  const unregisterWriter = registerCellWriter(map, {
    canWrite: canEdit,
    identity(cell, view) {
      const pinned = pinnedTarget(cell, undefined, view);
      if (!pinned) {
        if (!view.startsWith('schedule:')) return;
        const literal = target(cell, undefined, view, false);
        if (!literal) return;
        const owner = cellAuthority(literal.canonical, literal.key);
        return JSON.stringify([
          generation,
          literal.id,
          literal.key,
          literal.raw,
          owner === undefined
            ? 'shared'
            : owner === literal.writer
              ? 'selected'
              : 'other',
        ]);
      }
      const owner = databaseCellAuthority(
        pinned.db,
        pinned.rowId,
        pinned.columnId
      );
      return JSON.stringify([
        generation,
        pinned.writer,
        pinned.rawLink,
        pinned.placementFingerprint,
        pinned.rawValue,
        owner === undefined
          ? 'shared'
          : owner === pinned.writer
            ? 'selected'
            : 'other',
      ]);
    },
    capture(cell, view) {
      const pinned = pinnedTarget(cell, undefined, view);
      if (!pinned) {
        if (!view.startsWith('schedule:')) return;
        const literal = target(cell, undefined, view, false);
        if (!literal) return;
        const token = generation;
        const owner = cellAuthority(literal.canonical, literal.key);
        return () => {
          const current = target(cell, undefined, view, false);
          return (
            !closed &&
            token === generation &&
            !!current &&
            current.source === literal.source &&
            current.canonical === literal.canonical &&
            current.key === literal.key &&
            current.raw === literal.raw &&
            cellAuthority(current.canonical, current.key) === owner
          );
        };
      }
      const token = generation;
      const authority = databaseCellAuthority(
        pinned.db,
        pinned.rowId,
        pinned.columnId
      );
      return () =>
        token === generation &&
        unchangedPinned(pinned, pinnedTarget(cell, undefined, view)) &&
        databaseCellAuthority(pinned.db, pinned.rowId, pinned.columnId) ===
          authority;
    },
    authority(cell, view, sourceDocId) {
      const pinned = pinnedTarget(cell, sourceDocId, view);
      if (pinned) {
        const enabled = docs.localDatabaseAuthorityEnabled === true;
        return {
          selected:
            databaseCellAuthority(pinned.db, pinned.rowId, pinned.columnId) ===
            pinned.writer,
          editable: enabled,
        };
      }
      const resolved = target(cell, sourceDocId, view, false);
      return {
        selected:
          !!resolved?.writer &&
          cellAuthority(resolved.canonical, resolved.key) === resolved.writer,
        editable: !closed && !!resolved?.writer,
      };
    },
    async setAuthority(cell, view, sourceDocId, stillCurrent) {
      const pinned = pinnedTarget(cell, sourceDocId, view);
      if (pinned) {
        const token = generation;
        const current = () =>
          !closed &&
          token === generation &&
          docs.localDatabaseAuthorityEnabled === true &&
          (!stillCurrent || stillCurrent()) &&
          unchangedPinned(pinned, pinnedTarget(cell, sourceDocId, view));
        const edit = captureDatabaseAuthority(
          pinned.db,
          pinned.rowId,
          pinned.columnId,
          pinned.writer,
          current
        );
        if (
          !edit?.writable() ||
          !(await validAccess(pinned.id, token)) ||
          !edit.toggle()
        )
          return false;
        refresh();
        return true;
      }
      const initial = target(cell, sourceDocId, view, false);
      if (closed || !initial?.writer || (stillCurrent && !stillCurrent()))
        return false;
      const expected = cellAuthority(initial.canonical, initial.key);
      if (
        !(await validAccess(initial.id, generation)) ||
        (stillCurrent && !stillCurrent())
      )
        return false;
      const current = target(cell, sourceDocId, view, false);
      if (
        !current?.writer ||
        initial.source !== current.source ||
        initial.key !== current.key ||
        expected !== cellAuthority(current.canonical, current.key)
      )
        return false;
      editSheet(current.canonical, () =>
        setSourceExclusive(
          current.canonical,
          current.key,
          expected !== current.writer,
          current.writer
        )
      );
      refresh();
      return true;
    },
    async write(cell, value, expected, sourceDocId, stillCurrent, view) {
      const pinned = pinnedTarget(cell, sourceDocId, view);
      if (pinned) {
        const token = generation;
        const authority = databaseCellAuthority(
          pinned.db,
          pinned.rowId,
          pinned.columnId
        );
        const parsed = parsePinnedDatabaseValue(pinned.columnType, value);
        if (
          !parsed ||
          !validPinnedScheduleValue(
            pinned.scheduleKind,
            pinned.columnType,
            parsed.value
          ) ||
          pinned.value !== expected ||
          !canWrite(sheetRules(map), cell, value)
        )
          return false;
        const current = () =>
          !closed &&
          token === generation &&
          (!stillCurrent || stillCurrent()) &&
          unchangedPinned(pinned, pinnedTarget(cell, sourceDocId, view)) &&
          databaseCellAuthority(pinned.db, pinned.rowId, pinned.columnId) ===
            authority &&
          canWrite(sheetRules(map), cell, value);
        const edit = captureDatabaseProperty(
          pinned.db,
          pinned.rowId,
          pinned.columnId,
          current,
          pinned.writer
        );
        if (
          !edit.writable() ||
          !(await validAccess(pinned.id, token)) ||
          !edit.writable()
        )
          return false;
        // A displayed date only represents the day. Re-entering the same
        // day must not truncate an existing native timestamp.
        if (pinned.columnType === 'date' && value.trim() === pinned.value)
          return true;
        if (!edit.write(parsed.value)) return false;
        refresh();
        return true;
      }
      const initial = target(cell, sourceDocId, view);
      if (
        !initial ||
        closed ||
        value.trimStart().startsWith('=') ||
        (stillCurrent && !stillCurrent())
      )
        return false;
      if (
        calculateSheet(initial.canonical, 'raw', false)(initial.key) !==
        expected
      )
        return false;
      if (
        !(await validAccess(initial.id, generation)) ||
        (stillCurrent && !stillCurrent())
      )
        return false;
      const current = target(cell, sourceDocId, view);
      if (
        !current ||
        current.source !== initial.source ||
        current.key !== initial.key ||
        current.raw !== initial.raw ||
        !writePolicy(current.canonical, current.writer ?? 'anonymous-view')(
          current.key,
          value
        )
      )
        return false;
      editSheet(current.canonical, () =>
        setSheetCell(
          current.canonical,
          current.key,
          value,
          current.writer ?? 'anonymous-view'
        )
      );
      refresh();
      return true;
    },
  });
  function styleFields(model: StyledElement): readonly CanvasStyleField[] {
    return model instanceof ConnectorElementModel
      ? ['strokeWidth', 'stroke']
      : ['strokeWidth', 'strokeColor', 'fillColor'];
  }
  function applyStyle(
    model: StyledElement,
    field: CanvasStyleField,
    bound: boolean,
    value?: number | string,
    callback?: () => void
  ) {
    // A link can be installed during a transient custom-color gesture.
    // Never let a later pop() commit the stale authored preview.
    if (bound) model.discardStash(field);
    if (field === 'strokeWidth') {
      if (model.strokeWidthBound !== bound) model.strokeWidthBound = bound;
      const width = typeof value === 'number' ? value : undefined;
      if (model.liveStrokeWidth !== width) model.liveStrokeWidth = width;
      model.editLiveStrokeWidth = callback;
    } else if (model instanceof ConnectorElementModel && field === 'stroke') {
      if (model.strokeBound !== bound) model.strokeBound = bound;
      const stroke = typeof value === 'string' ? value : undefined;
      if (model.liveStroke !== stroke) model.liveStroke = stroke;
      model.editLiveStroke = callback;
    } else if (model instanceof ShapeElementModel) {
      const color = typeof value === 'string' ? value : undefined;
      if (field === 'fillColor') {
        if (model.fillColorBound !== bound) model.fillColorBound = bound;
        if (model.liveFillColor !== color) model.liveFillColor = color;
        model.editLiveFillColor = callback;
      } else if (field === 'strokeColor') {
        if (model.strokeColorBound !== bound) model.strokeColorBound = bound;
        if (model.liveStrokeColor !== color) model.liveStrokeColor = color;
        model.editLiveStrokeColor = callback;
      }
    }
  }
  function clearStyle(model: StyledElement) {
    for (const field of styleFields(model)) applyStyle(model, field, false);
  }
  function clearCanvasLabels() {
    for (const element of projectedLabels) {
      element.editLiveLabel = undefined;
      if (element.liveLabel !== undefined) element.liveLabel = undefined;
    }
    projectedLabels.clear();
    for (const model of projectedStyles) clearStyle(model);
    projectedStyles.clear();
  }
  function refresh() {
    if (closed) return;
    const sources = new Map<string, (cell: string) => string>(),
      cells = new Map<string, string>(),
      issues: string[] = [],
      inaccessibleIssues = new Set<number>(),
      referenceErrors = new Set<string>();
    for (const [id, source] of handles)
      sources.set(
        id,
        calculateSheet(spreadsheetMap(source.spaceDoc), 'raw', false)
      );
    for (const link of links(map)) {
      const target = region(link.range),
        source = handles.get(link.sourceDocId);
      if (
        !target ||
        cells.size +
          (target.b.row - target.a.row + 1) *
            (target.b.column - target.a.column + 1) >
          50000
      ) {
        issues.push('Invalid or oversized link ' + link.range);
        continue;
      }
      // Presence (even malformed metadata) chooses pinned semantics.
      // Never reinterpret a broken pinned relation as a positional one.
      if (Object.hasOwn(link, 'rowIds')) {
        const projection = pinnedDatabaseProjection(
          source,
          link,
          target.b.column - target.a.column + 1,
          target.b.row - target.a.row + 1
        );
        if (projection.broken) {
          if (!source) inaccessibleIssues.add(issues.length);
          issues.push('Unavailable pinned database source for ' + link.range);
        }
        for (let row = target.a.row; row <= target.b.row; row++) {
          for (let col = target.a.column; col <= target.b.column; col++) {
            const key = address(row, col);
            const result = projection.read(
              row - target.a.row,
              col - target.a.column
            );
            cells.set(key, result.value);
            if (result.missing) referenceErrors.add(key);
          }
        }
        continue;
      }
      const area = link.sourceRange ? region(link.sourceRange) : undefined;
      const db =
        source && link.databaseId
          ? chartSource(source, link.databaseId, true)
          : undefined;
      const columns = link.columns ?? db?.columns.map(c => c.id) ?? [];
      const header = link.header !== false;
      const missing =
        !source ||
        (!db && !area) ||
        (!!db && columns.some(id => !db.columns.some(c => c.id === id)));
      if (!source) inaccessibleIssues.add(issues.length);
      if (missing) issues.push('Unavailable source for ' + link.range);
      for (let row = target.a.row; row <= target.b.row; row++) {
        const i = row - target.a.row;
        for (let col = target.a.column; col <= target.b.column; col++) {
          const j = col - target.a.column,
            key = address(row, col);
          let value = '';
          if (missing) value = '#REF!';
          else if (area)
            value =
              sources.get(link.sourceDocId)?.(
                address(area.a.row + i, area.a.column + j)
              ) ?? '#REF!';
          else if (db && columns[j]) {
            const id = db.rows[i - (header ? 1 : 0)];
            value =
              header && !i
                ? (db.columns.find(c => c.id === columns[j])?.label ?? '')
                : id
                  ? db.read(id, columns[j])
                  : '';
          }
          cells.set(key, value);
        }
      }
    }
    const charts = new Map<string, SheetChart>();
    for (const [key, ref] of chartReferences(map)) {
      const owner = handles.get(ref.sourceDocId);
      const chart = owner && originalChart(owner, ref.chartId);
      if (!chart) {
        if (!owner) inaccessibleIssues.add(issues.length);
        issues.push('Missing definition ' + key);
        continue;
      }
      // Range addresses without an explicit source belong to the owner, not
      // the destination sheet. Third-page data needs a separate read grant.
      if (chart.kind === 'range') {
        const sourceDocId = chart.options.sourceDocId ?? ref.sourceDocId;
        charts.set(key, {
          kind: 'range',
          options: { ...chart.options, sourceDocId },
        });
      } else charts.set(key, chart);
    }
    const surface = getSurfaceBlock(store);
    const visited = new Set<BoundLabelElement>();
    for (const [id, binding] of canvasLabelBindings(map)) {
      const getModel = () =>
        binding.kind === 'frame'
          ? store.getModelById(id)
          : surface?.getElementById(id);
      const model = getModel();
      const element =
        binding.kind === 'shape' && model instanceof ShapeElementModel
          ? model
          : binding.kind === 'connector' &&
              model instanceof ConnectorElementModel
            ? model
            : binding.kind === 'group' && model instanceof GroupElementModel
              ? model
              : binding.kind === 'frame' && model instanceof FrameBlockModel
                ? model
                : undefined;
      if (!element) {
        issues.push('Missing bound ' + binding.kind + ' ' + id);
        continue;
      }
      const source = sources.get(binding.sourceDocId);
      const value = source?.(binding.cell);
      if (!source) {
        inaccessibleIssues.add(issues.length);
        issues.push('Unavailable ' + binding.kind + ' label source ' + id);
      }
      const text = source
        ? (binding.prefix ?? '') +
          (value || '—').slice(0, 1000) +
          (binding.suffix ?? '')
        : 'Source unavailable';
      if (element.liveLabel !== text) element.liveLabel = text;
      const { sourceDocId, cell, kind } = binding;
      const view = kind + ':' + id;
      element.editLiveLabel =
        !element.isLocked() && !!target(cell, sourceDocId, view, false)
          ? () => {
              // The target and lock are checked again at submission.
              const stillCurrent = () => {
                const current = canvasLabelBindings(map).get(id);
                return (
                  getModel() === element &&
                  !element.isLocked() &&
                  current?.kind === kind &&
                  current.sourceDocId === sourceDocId &&
                  current.cell === cell
                );
              };
              if (stillCurrent())
                openLiveCellEditor(map, sourceDocId, cell, stillCurrent, view);
            }
          : undefined;
      visited.add(element);
    }
    for (const element of projectedLabels)
      if (!visited.has(element)) {
        element.editLiveLabel = undefined;
        if (element.liveLabel !== undefined) element.liveLabel = undefined;
      }
    projectedLabels.clear();
    for (const element of visited) projectedLabels.add(element);
    const styles = new Map<string, { sourceDocId: string; cell: string }>([
      ...connectorStyleBindings(map),
      ...shapeStyleBindings(map),
    ]);
    const styled = new Set<StyledElement>();
    // Scan reference keys, not every primitive on a large canvas.
    const styleIds = new Set([...projectedStyles].map(model => model.id));
    for (const key of map.keys()) {
      if (
        !key.startsWith('connector-style:') &&
        !key.startsWith('shape-style:')
      )
        continue;
      const id = rawCanvasBindingElementId(key);
      if (id) styleIds.add(id);
    }
    for (const id of styleIds) {
      const model = surface?.getElementById(id);
      if (
        !(
          model instanceof ConnectorElementModel ||
          model instanceof ShapeElementModel
        )
      )
        continue;
      const kind =
        model instanceof ConnectorElementModel ? 'connector' : 'shape';
      for (const field of styleFields(model)) {
        const key = canvasStyleBindingKey(kind, id, field);
        const bound = map.has(key);
        if (!bound && !projectedStyles.has(model)) continue;
        const ref = styles.get(key);
        const source = ref && sources.get(ref.sourceDocId);
        const value =
          ref && source
            ? parseCanvasStyleValue(field, source(ref.cell))
            : undefined;
        if (ref && !source) {
          inaccessibleIssues.add(issues.length);
          issues.push('Unavailable ' + kind + ' style source ' + model.id);
        } else if (ref && value === undefined) {
          issues.push('Invalid ' + kind + ' style ' + model.id + ':' + field);
        }
        const view = kind + ':' + model.id + ':' + field;
        const callback =
          ref &&
          !!target(ref.cell, ref.sourceDocId, view, false) &&
          !model.isLocked()
            ? () => {
                const stillCurrent = () => {
                  const current = (
                    kind === 'connector'
                      ? connectorStyleBindings(map)
                      : shapeStyleBindings(map)
                  ).get(key);
                  return (
                    surface?.getElementById(model.id) === model &&
                    !model.isLocked() &&
                    current?.sourceDocId === ref.sourceDocId &&
                    current.cell === ref.cell
                  );
                };
                if (stillCurrent())
                  openLiveCellEditor(
                    map,
                    ref.sourceDocId,
                    ref.cell,
                    stillCurrent,
                    view,
                    undefined,
                    value => parseCanvasStyleValue(field, value) !== undefined
                  );
              }
            : undefined;
        applyStyle(model, field, bound, value, callback);
        if (bound) styled.add(model);
      }
    }
    for (const model of projectedStyles)
      if (!styled.has(model)) clearStyle(model);
    projectedStyles.clear();
    for (const model of styled) projectedStyles.add(model);
    publish(map, {
      cells,
      sources,
      issues,
      charts,
      inaccessibleIssues,
      referenceErrors,
    });
  }
  function reset() {
    for (const fn of closeHandles) fn();
    handles.clear();
    editableSources.clear();
    closeHandles.clear();
  }
  function sourceIds() {
    const ids = new Set(links(map).map(link => link.sourceDocId));
    for (const ref of chartReferences(map).values()) ids.add(ref.sourceDocId);
    for (const binding of canvasLabelBindings(map).values())
      ids.add(binding.sourceDocId);
    for (const binding of connectorStyleBindings(map).values())
      ids.add(binding.sourceDocId);
    for (const binding of shapeStyleBindings(map).values())
      ids.add(binding.sourceDocId);
    for (const { chart, key } of chartsIn(map))
      if (
        !chartReference(map, key) &&
        chart.kind === 'range' &&
        chart.options.sourceDocId
      )
        ids.add(chart.options.sourceDocId);
    for (const block of store.getModelsByFlavour([
      'affine:chart',
    ]) as ChartBlockModel[]) {
      const source = block.props.linkedChart?.sourceDocId;
      if (source) ids.add(source);
    }
    return [...ids].sort().slice(0, 32);
  }
  const requested = new Set<string>();
  function loadDependencies(token: number) {
    const pending: Promise<void>[] = [];
    for (const ref of chartReferences(map).values()) {
      const owner = handles.get(ref.sourceDocId);
      const chart = owner && originalChart(owner, ref.chartId);
      const id =
        chart?.kind === 'range' ? chart.options.sourceDocId : undefined;
      if (!id || requested.has(id) || requested.size >= 32) continue;
      requested.add(id);
      pending.push(load(id, token));
    }
    return Promise.allSettled(pending);
  }
  async function load(id: string, token: number) {
    if (id === store.id) {
      handles.set(id, store);
      return;
    }
    // Reuse the linked-block source lifecycle: unavailable pages are observed
    // without opening them, and revoked in-flight loads release their handle.
    const visible = () => docs.list.nonTrashDocsIds$.value.includes(id);
    const permitted =
      visible() && (await guard.can('Doc_Read', id).catch(() => false));
    if (closed || token !== generation) return;
    const ready = Promise.withResolvers<void>();
    let initialDone = false;
    const finishInitial = () => {
      initialDone = true;
      ready.resolve();
    };
    let source: Store | undefined;
    let checking: Store | undefined;
    let sequence = 0;
    const allowed = guard.can$('Doc_Read', id);
    function sourceChanged() {
      if (closed || token !== generation) return;
      refresh();
      loadDependencies(token)
        .then(() => {
          if (token === generation) refresh();
        })
        .catch(() => {
          if (token === generation) publish(map, undefined);
        });
    }
    function detach() {
      source?.spaceDoc.off('afterTransaction', sourceChanged);
      source = undefined;
      checking = undefined;
      handles.delete(id);
      editableSources.delete(id);
      sequence++;
    }
    function unavailable() {
      detach();
      if (closed || token !== generation) return;
      clearCanvasLabels();
      refresh();
    }
    const subscription = observeSource({ docs, guard }, id).subscribe({
      next(state) {
        if (closed || token !== generation) return;
        if (state.status !== 'ready') {
          unavailable();
          if (state.status === 'unavailable') finishInitial();
          return;
        }
        const candidate = state.store;
        if (source === candidate || checking === candidate) {
          if (state.editable) editableSources.add(id);
          else editableSources.delete(id);
          refresh();
          return;
        }
        detach();
        checking = candidate;
        if (state.editable) editableSources.add(id);
        const attempt = sequence;
        // A ready event means the document synced, not that its cached read
        // right is fresh. Recheck before publishing any projected data.
        void guard
          .can('Doc_Read', id)
          .then(canRead => {
            if (
              closed ||
              token !== generation ||
              attempt !== sequence ||
              !canRead ||
              !visible() ||
              allowed.value !== true
            )
              return;
            source = candidate;
            handles.set(id, candidate);
            candidate.spaceDoc.on('afterTransaction', sourceChanged);
            // Restored chart definitions can introduce another source. For
            // initial loads, sync() awaits dependencies after all are ready.
            if (initialDone) sourceChanged();
            else refresh();
          })
          .catch(() => {
            if (attempt === sequence) unavailable();
          })
          .finally(() => {
            if (attempt === sequence) checking = undefined;
            finishInitial();
          });
      },
      error() {
        unavailable();
        finishInitial();
      },
    });
    closeHandles.add(() => {
      subscription.unsubscribe();
      detach();
      finishInitial();
    });
    // An initially denied or missing source is not an outstanding load. Its
    // subscription still receives a later permission or visibility change.
    if (!permitted) finishInitial();
    return ready.promise;
  }
  function sync() {
    if (closed) return Promise.resolve();
    const ids = sourceIds();
    const signature = JSON.stringify([
      ids,
      ...chartReferences(map),
      ...canvasLabelBindings(map),
      ...[...map.keys()].filter(
        key =>
          key.startsWith('connector-style:') || key.startsWith('shape-style:')
      ),
      ...connectorStyleBindings(map),
      ...shapeStyleBindings(map),
    ]);
    if (signature === previous) return binding.ready;
    previous = signature;
    const token = ++generation;
    reset();
    clearCanvasLabels();
    requested.clear();
    for (const id of ids) requested.add(id);
    if (!ids.length) {
      clearCanvasLabels();
      if (
        [...map.keys()].some(
          key =>
            key.startsWith('connector-style:') || key.startsWith('shape-style:')
        )
      )
        refresh();
      else publish(map, undefined);
      binding.ready = Promise.resolve();
      return binding.ready;
    }
    refresh();
    binding.ready = Promise.allSettled(ids.map(id => load(id, token))).then(
      async () => {
        if (token !== generation) return;
        await loadDependencies(token);
        if (token === generation) refresh();
      }
    );
    return binding.ready;
  }
  function changed() {
    if (dirty || closed) return;
    dirty = true;
    queueMicrotask(() => {
      dirty = false;
      if (closed) return;
      const old = previous;
      sync().catch(() => {
        if (!closed)
          publish(map, {
            cells: new Map(),
            sources: new Map(),
            issues: ['Unable to refresh linked data.'],
            inaccessibleIssues: new Set([0]),
          });
      });
      if (
        previous === old &&
        (handles.has(store.id) ||
          links(map).length ||
          canvasLabelBindings(map).size ||
          connectorStyleBindings(map).size ||
          shapeStyleBindings(map).size)
      )
        refresh();
    });
  }
  store.spaceDoc.on('afterTransaction', changed);
  const binding: Binding = {
    users: 0,
    ready: Promise.resolve(),
    sync,
    close: () => {
      closed = true;
      unregisterWriter();
      generation++;
      reset();
      clearCanvasLabels();
      store.spaceDoc.off('afterTransaction', changed);
      if (previous !== '[[]]') publish(map, undefined);
    },
  };
  return binding;
}
