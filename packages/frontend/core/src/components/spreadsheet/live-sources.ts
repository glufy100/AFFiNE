import type { DocsService } from '@affine/core/modules/doc';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import type { GuardService } from '@affine/core/modules/permissions';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { ShapeElementModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import type { ChartBlockModel } from '../../blocksuite/chart/model';
import {
  chartSource,
  tableChartSnapshot,
} from '../../blocksuite/chart/table-source';
import { observeSource } from '../../blocksuite/linked-data/source';
import { chartsIn, readSheetChart, type SheetChart } from './chart-model';
import { ownChartSnapshot } from './chart-own-data';
import {
  chartReference,
  chartReferences,
  links,
  publish,
  shapeLabelBindings,
} from './live-values';
import { address, calculateSheet, type SheetMap } from './model';
import { region } from './sheet-layout';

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
  const projectedShapes = new Set<ShapeElementModel>();
  function clearShapeLabels() {
    for (const shape of projectedShapes)
      if (shape.liveLabel !== undefined) shape.liveLabel = undefined;
    projectedShapes.clear();
  }
  function refresh() {
    if (closed) return;
    const sources = new Map<string, (cell: string) => string>(),
      cells = new Map<string, string>(),
      issues: string[] = [],
      inaccessibleIssues = new Set<number>();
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
    const visited = new Set<ShapeElementModel>();
    for (const [id, binding] of shapeLabelBindings(map)) {
      const shape = surface?.getElementById(id);
      if (!(shape instanceof ShapeElementModel)) {
        issues.push('Missing bound shape ' + id);
        continue;
      }
      const source = sources.get(binding.sourceDocId);
      const value = source?.(binding.cell);
      if (!source) {
        inaccessibleIssues.add(issues.length);
        issues.push('Unavailable shape label source ' + id);
      }
      const text = source
        ? (binding.prefix ?? '') +
          (value || '—').slice(0, 1000) +
          (binding.suffix ?? '')
        : 'Source unavailable';
      if (shape.liveLabel !== text) shape.liveLabel = text;
      visited.add(shape);
    }
    for (const shape of projectedShapes)
      if (!visited.has(shape) && shape.liveLabel !== undefined)
        shape.liveLabel = undefined;
    projectedShapes.clear();
    for (const shape of visited) projectedShapes.add(shape);
    publish(map, { cells, sources, issues, charts, inaccessibleIssues });
  }
  function reset() {
    for (const fn of closeHandles) fn();
    handles.clear();
    closeHandles.clear();
  }
  function sourceIds() {
    const ids = new Set(links(map).map(link => link.sourceDocId));
    for (const ref of chartReferences(map).values()) ids.add(ref.sourceDocId);
    for (const binding of shapeLabelBindings(map).values())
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
      sequence++;
    }
    function unavailable() {
      detach();
      if (closed || token !== generation) return;
      clearShapeLabels();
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
        if (source === candidate || checking === candidate) return;
        detach();
        checking = candidate;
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
      ...shapeLabelBindings(map),
    ]);
    if (signature === previous) return binding.ready;
    previous = signature;
    const token = ++generation;
    reset();
    clearShapeLabels();
    requested.clear();
    for (const id of ids) requested.add(id);
    if (!ids.length) {
      clearShapeLabels();
      publish(map, undefined);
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
          shapeLabelBindings(map).size)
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
      generation++;
      reset();
      clearShapeLabels();
      store.spaceDoc.off('afterTransaction', changed);
      if (previous !== '[[]]') publish(map, undefined);
    },
  };
  return binding;
}
