import type { DocsService } from '@affine/core/modules/doc';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import type { GuardService } from '@affine/core/modules/permissions';
import type { Store } from '@blocksuite/affine/store';

import type { ChartBlockModel } from '../../blocksuite/chart/model';
import { chartSource } from '../../blocksuite/chart/table-source';
import { chartsIn } from './chart-model';
import { links, publish } from './live-values';
import { address, calculateSheet, type SheetMap } from './model';
import { region } from './sheet-layout';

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
  function refresh() {
    if (closed) return;
    const sources = new Map<string, (cell: string) => string>(),
      cells = new Map<string, string>(),
      issues: string[] = [];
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
    for (const [id, source] of handles)
      if (source === store) sources.delete(id);
    publish(map, { cells, sources, issues });
  }
  function reset() {
    for (const fn of closeHandles) fn();
    handles.clear();
    closeHandles.clear();
  }
  function sourceIds() {
    const ids = new Set(links(map).map(link => link.sourceDocId));
    for (const { chart } of chartsIn(map))
      if (chart.kind === 'range' && chart.options.sourceDocId)
        ids.add(chart.options.sourceDocId);
    for (const block of store.getModelsByFlavour([
      'affine:chart',
    ]) as ChartBlockModel[]) {
      const source = block.props.linkedChart?.sourceDocId;
      if (source) ids.add(source);
    }
    return [...ids].sort().slice(0, 32);
  }
  async function load(id: string, token: number) {
    if (id === store.id) {
      handles.set(id, store);
      return;
    }
    if (
      !docs.list.nonTrashDocsIds$.value.includes(id) ||
      !(await guard.can('Doc_Read', id)) ||
      token !== generation
    )
      return;
    const ref = docs.open(id),
      stop = ref.doc.addPriorityLoad(10);
    closeHandles.add(() => {
      stop();
      ref.release();
    });
    await ref.doc.waitForSyncReady();
    if (
      token !== generation ||
      !docs.list.nonTrashDocsIds$.value.includes(id) ||
      !(await guard.can('Doc_Read', id)) ||
      token !== generation
    )
      return;
    const source = ref.doc.blockSuiteDoc;
    const allowed = guard.can$('Doc_Read', id);
    function permission() {
      if (token !== generation) return;
      if (allowed.value && docs.list.nonTrashDocsIds$.value.includes(id))
        handles.set(id, source);
      else handles.delete(id);
      refresh();
    }
    const permissions = allowed.subscribe(permission);
    const visibility = docs.list.nonTrashDocsIds$.subscribe(permission);
    source.spaceDoc.on('afterTransaction', refresh);
    closeHandles.add(() => {
      permissions.unsubscribe();
      visibility.unsubscribe();
      source.spaceDoc.off('afterTransaction', refresh);
    });
    permission();
  }
  function sync() {
    if (closed) return Promise.resolve();
    const ids = sourceIds();
    const signature = JSON.stringify(ids);
    if (signature === previous) return binding.ready;
    previous = signature;
    const token = ++generation;
    reset();
    if (!ids.length) {
      publish(map, undefined);
      binding.ready = Promise.resolve();
      return binding.ready;
    }
    refresh();
    binding.ready = Promise.allSettled(ids.map(id => load(id, token))).then(
      () => {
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
          });
      });
      if (previous === old && (handles.has(store.id) || links(map).length))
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
      store.spaceDoc.off('afterTransaction', changed);
      if (previous !== '[]') publish(map, undefined);
    },
  };
  return binding;
}
