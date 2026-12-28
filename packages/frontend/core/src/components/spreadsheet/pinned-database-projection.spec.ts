// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import {
  observeDashboardSheet,
  readDashboardSheet,
} from '@affine/core/blocksuite/chart/dashboard-sheet';
import {
  dashboardTileIncomplete,
  defaultTiles,
  pointsFor,
} from '@affine/core/blocksuite/linked-data/dashboard-data';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import type { DocsService } from '@affine/core/modules/doc';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import type { GuardService } from '@affine/core/modules/permissions';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { BehaviorSubject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { chartSnapshot } from './chart-model';
import { bindSources } from './live-sources';
import {
  canWriteLiveCell,
  type LinkSpec,
  liveCellAuthority,
  projections,
  writeLiveCell,
} from './live-values';
import { calculateSheet } from './model';
import { pinnedDatabaseProjection } from './pinned-database-projection';

const extensions = getStoreManager().config.init().value.get('store');

function fixture() {
  const workspace = new TestWorkspace({ id: 'workspace' });
  workspace.meta.initialize();
  function create(id: string) {
    const store = workspace.createDoc(id).getStore({ extensions });
    store.load();
    const root = store.addBlock('affine:page', { title: new Text(id) });
    const note = store.addBlock('affine:note', {}, root);
    return { store, note };
  }
  const source = create('database-page');
  const destination = create('sheet-page');
  const dbId = source.store.addBlock(
    'affine:database',
    { title: new Text('Budget') },
    source.note
  );
  const db = source.store.getModelById(dbId) as DatabaseBlockModel;
  const data = new DatabaseBlockDataSource(db);
  const cost = data.propertyAdd('end', { type: 'number', name: 'Cost' })!;
  const booked = data.propertyAdd('end', { type: 'checkbox', name: 'Booked' })!;
  const date = data.propertyAdd('end', { type: 'date', name: 'Date' })!;
  const progress = data.propertyAdd('end', {
    type: 'progress',
    name: 'Progress',
  })!;
  const text = data.propertyAdd('end', { type: 'rich-text', name: 'Text' })!;
  const first = data.rowAdd('end');
  const second = data.rowAdd('end');
  data.cellValueChange(first, cost, 12);
  data.cellValueChange(second, cost, 8);
  data.cellValueChange(first, booked, false);
  data.cellValueChange(second, booked, true);
  data.cellValueChange(second, date, new Date(2026, 11, 28).getTime());
  data.cellValueChange(second, progress, 75);
  data.cellValueChange(first, text, new Text('private text'));
  const map = spreadsheetMap(destination.store.spaceDoc);
  const pinned: LinkSpec = {
    sourceDocId: source.store.id,
    range: 'A1:D3',
    databaseId: db.id,
    columns: [cost, booked, date, progress],
    rowIds: [second, first],
  };
  map.set('link:' + pinned.range, JSON.stringify(pinned));
  map.set('E1', '=SUM(A2:A3)');
  map.set('F1', '=IF(B2;1;0)');
  map.set(
    'link:G1:G3',
    JSON.stringify({
      sourceDocId: source.store.id,
      range: 'G1:G3',
      databaseId: db.id,
      columns: [cost],
    })
  );
  const read = new BehaviorSubject<boolean | undefined>(true);
  const trash = new BehaviorSubject(false);
  const visible = new BehaviorSubject([source.store.id, destination.store.id]);
  const release = vi.fn();
  const docs = {
    list: {
      nonTrashDocsIds$: visible,
      doc$: () => of({ trash$: trash, title$: of('Database page') }),
    },
    open: vi.fn(() => ({
      doc: {
        blockSuiteDoc: source.store,
        waitForSyncReady: () => Promise.resolve(),
        addPriorityLoad: () => () => {},
      },
      release,
    })),
  } as unknown as DocsService;
  const guard = {
    can: async () => read.value === true,
    can$: () => read,
    revalidateCan: vi.fn(),
  } as unknown as GuardService;
  return {
    source,
    destination,
    db,
    data,
    cost,
    booked,
    date,
    progress,
    text,
    first,
    second,
    map,
    pinned,
    read,
    trash,
    visible,
    docs,
    guard,
    release,
  };
}

describe('pinned database relation', () => {
  it('keeps row/property identity after reorder, recomputes actual formulas/charts/KPIs and never copies values into destination', async () => {
    const f = fixture();
    const binding = bindSources(f.destination.store, f.docs, f.guard);
    try {
      await binding.ready;
      const projected = () => projections(f.map)?.cells;
      expect(projected()?.get('A1')).toBe('Cost');
      expect(projected()?.get('A2')).toBe('8');
      expect(projected()?.get('A3')).toBe('12');
      expect(projected()?.get('B2')).toBe('TRUE');
      expect(projected()?.get('B3')).toBe('FALSE');
      expect(projected()?.get('C2')).toBe('2026-12-28');
      expect(projected()?.get('C3')).toBe('');
      expect(projected()?.get('D2')).toBe('75');
      expect(projected()?.get('G2')).toBe('12'); // existing positional semantics
      expect(calculateSheet(f.map)('E1')).toBe('20');
      expect(calculateSheet(f.map)('F1')).toBe('1');
      const chart = () =>
        chartSnapshot(
          {
            kind: 'range',
            options: {
              title: 'Budget',
              type: 'bar',
              labels: 'B2:B3',
              values: 'A2:A3',
            },
          },
          calculateSheet(f.map)
        );
      expect(chart().points.map(point => point.value)).toEqual([8, 12]);
      const kpi = () => {
        const dataset = readDashboardSheet(f.destination.store);
        const tile = {
          ...defaultTiles(dataset)[1],
          field: 'A',
          operation: 'sum' as const,
        };
        return pointsFor(tile, dataset.rows)[0].value;
      };
      expect(kpi()).toBe(20);
      // Same relation, opposite native row order; pinned values must not move.
      f.data.rowMove(f.second, 'start');
      await vi.waitFor(() => expect(projected()?.get('G2')).toBe('8'));
      expect(projected()?.get('A2')).toBe('8');
      expect(projected()?.get('A3')).toBe('12');
      expect(f.data.cellValueChange(f.first, f.cost, 22)).toBe(true);
      await vi.waitFor(() => expect(calculateSheet(f.map)('E1')).toBe('30'));
      expect(projected()?.get('A3')).toBe('22');
      expect(chart().points.map(point => point.value)).toEqual([8, 22]);
      expect(kpi()).toBe(30);
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'sheet')).toBe(false);
      expect(liveCellAuthority(f.map, 'A2', 'sheet').editable).toBe(false);
      expect(
        await writeLiveCell(
          f.map,
          'A2',
          '99',
          '8',
          undefined,
          undefined,
          'sheet'
        )
      ).toBe(false);
      expect(f.data.cellValueGet(f.second, f.cost)).toBe(8);
      expect(f.map.has('A2')).toBe(false);
      expect(f.map.has('B2')).toBe(false);
      expect(f.map.has('C2')).toBe(false);
      expect(JSON.parse(f.map.get('link:A1:D3') ?? '{}').rowIds).toEqual([
        f.second,
        f.first,
      ]);
    } finally {
      binding.release();
    }
    expect(projections(f.map)).toBeUndefined();
    expect(calculateSheet(f.map)('E1')).toBe('#RÉF!');
  });

  it('clears only the missing pinned slots and propagates formula reference errors; access revocation never discloses prior values', async () => {
    const f = fixture();
    const binding = bindSources(f.destination.store, f.docs, f.guard);
    try {
      await binding.ready;
      f.data.rowDelete([f.second]);
      await vi.waitFor(() =>
        expect(projections(f.map)?.cells.get('A2')).toBe('#REF!')
      );
      expect(projections(f.map)?.cells.get('A3')).toBe('12');
      // A formula must not quietly report an incomplete total of 12.
      expect(calculateSheet(f.map)('E1')).toBe('#RÉF!');
      expect(calculateSheet(f.map)('F1')).toBe('#RÉF!');
      expect(calculateSheet(f.map)('A3')).toBe('12');
      const bad = chartSnapshot(
        {
          kind: 'range',
          options: {
            title: 'Incomplete',
            type: 'number',
            labels: '',
            values: 'A2:A3',
          },
        },
        calculateSheet(f.map)
      );
      expect(bad).toMatchObject({ points: [], incomplete: true });
      // Independent numeric cell remains usable despite a different pinned error.
      f.map.set('H2', '99');
      const independent = chartSnapshot(
        {
          kind: 'range',
          options: {
            title: 'Independent',
            type: 'number',
            labels: '',
            values: 'H2',
          },
        },
        calculateSheet(f.map)
      );
      expect(independent.points.map(point => point.value)).toEqual([99]);
      expect(independent.incomplete).toBeUndefined();
      const dataset = readDashboardSheet(f.destination.store);
      const base = defaultTiles(dataset)[1];
      expect(
        dashboardTileIncomplete(
          { ...base, field: 'A' },
          dataset,
          dataset.rows,
          ''
        )
      ).toBe(true);
      expect(
        dashboardTileIncomplete(
          { ...base, field: 'H' },
          dataset,
          dataset.rows,
          ''
        )
      ).toBe(false);
      expect(
        dashboardTileIncomplete({ ...base, field: 'H' }, dataset, [], 'unknown')
      ).toBe(true);

      f.data.propertyDelete(f.booked);
      await vi.waitFor(() =>
        expect(projections(f.map)?.cells.get('B1')).toBe('#REF!')
      );
      expect(projections(f.map)?.cells.get('A1')).toBe('Cost');
      expect(projections(f.map)?.cells.get('B3')).toBe('#REF!');
      f.read.next(false);
      await vi.waitFor(() =>
        expect(projections(f.map)?.cells.get('A3')).toBe('#REF!')
      );
      expect(projections(f.map)?.cells.get('A1')).toBe('#REF!');
      expect(calculateSheet(f.map)('E1')).toBe('#RÉF!');
      expect(projections(f.map)?.inaccessibleIssues?.size).toBeGreaterThan(0);
      expect(f.map.has('A3')).toBe(false);
      f.read.next(true);
      await vi.waitFor(() =>
        expect(projections(f.map)?.cells.get('A3')).toBe('12')
      );
      expect(projections(f.map)?.cells.get('A2')).toBe('#REF!');
      expect(calculateSheet(f.map)('E1')).toBe('#RÉF!');
    } finally {
      binding.release();
    }
    expect(f.release).toHaveBeenCalled();
    expect(projections(f.map)).toBeUndefined();
  });

  it('lets an independently mounted sheet dashboard observe authorized projection updates and release its source handle', async () => {
    const f = fixture();
    const refresh = vi.fn();
    const stop = observeDashboardSheet(
      f.destination.store,
      { docs: f.docs, guard: f.guard },
      refresh
    );
    try {
      await vi.waitFor(() =>
        expect(projections(f.map)?.cells.get('A2')).toBe('8')
      );
      expect(refresh).toHaveBeenCalled();
      const before = refresh.mock.calls.length;
      expect(f.data.cellValueChange(f.second, f.cost, 9)).toBe(true);
      await vi.waitFor(() =>
        expect(refresh.mock.calls.length).toBeGreaterThan(before)
      );
      expect(calculateSheet(f.map)('E1')).toBe('21');
      const changed = refresh.mock.calls.length;
      f.read.next(false);
      await vi.waitFor(() =>
        expect(refresh.mock.calls.length).toBeGreaterThan(changed)
      );
      expect(calculateSheet(f.map)('E1')).toBe('#RÉF!');
    } finally {
      stop();
    }
    const finished = refresh.mock.calls.length;
    f.read.next(true);
    await Promise.resolve();
    expect(refresh.mock.calls.length).toBe(finished);
    expect(projections(f.map)).toBeUndefined();
    expect(f.release).toHaveBeenCalled();
  });

  it('shares an existing grid projection lease instead of replacing or prematurely clearing it', async () => {
    const f = fixture();
    const grid = bindSources(f.destination.store, f.docs, f.guard);
    await grid.ready;
    const openCount = vi.mocked(f.docs.open).mock.calls.length;
    const stop = observeDashboardSheet(
      f.destination.store,
      { docs: f.docs, guard: f.guard },
      vi.fn()
    );
    try {
      await Promise.resolve();
      expect(vi.mocked(f.docs.open).mock.calls.length).toBe(openCount);
      expect(projections(f.map)?.cells.get('A2')).toBe('8');
    } finally {
      stop();
    }
    expect(projections(f.map)?.cells.get('A2')).toBe('8');
    expect(f.data.cellValueChange(f.second, f.cost, 10)).toBe(true);
    await vi.waitFor(() =>
      expect(projections(f.map)?.cells.get('A2')).toBe('10')
    );
    grid.release();
    expect(projections(f.map)).toBeUndefined();
  });

  it('rejects malformed pinned metadata, non-scalar properties and incorrect dimensions instead of switching to positional', () => {
    const f = fixture();
    expect(
      pinnedDatabaseProjection(
        f.source.store,
        { ...f.pinned, rowIds: [f.first, f.first] },
        4,
        3
      ).read(1, 0).value
    ).toBe('#REF!');
    expect(
      pinnedDatabaseProjection(
        f.source.store,
        { ...f.pinned, rowIds: [] },
        4,
        3
      ).read(1, 0).value
    ).toBe('#REF!');
    expect(
      pinnedDatabaseProjection(f.source.store, f.pinned, 3, 3).read(1, 0).value
    ).toBe('#REF!');
    const typed = pinnedDatabaseProjection(
      f.source.store,
      { ...f.pinned, columns: [f.text, f.cost, f.date, f.progress] },
      4,
      3
    );
    expect(typed.read(1, 0).value).toBe('#REF!');
    expect(typed.read(1, 1).value).toBe('8');
    expect(typed.broken).toBe(true);
  });
});
