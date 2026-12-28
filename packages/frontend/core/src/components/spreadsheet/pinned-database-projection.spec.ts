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
import {
  assignDatabaseAuthority,
  type DatabaseBlockModel,
  databaseCellAuthority,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { BehaviorSubject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { sheetChartData } from './chart-data-view';
import { chartSnapshot, type SheetChart } from './chart-model';
import { mountSpreadsheet } from './grid';
import { bindSources } from './live-sources';
import {
  canWriteLiveCell,
  captureLiveCell,
  type LinkSpec,
  liveCellAuthority,
  liveCellIdentity,
  projections,
  toggleLiveCellAuthority,
  writeLiveCell,
} from './live-values';
import { calculateSheet } from './model';
import {
  parsePinnedDatabaseValue,
  pinnedDatabaseProjection,
  pinnedDatabaseTarget,
  resolvePinnedDatabaseCell,
  validPinnedScheduleValue,
} from './pinned-database-projection';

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
    localDatabaseAuthorityEnabled: true,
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
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'sheet')).toBe(true);
      expect(liveCellAuthority(f.map, 'A2', 'sheet').editable).toBe(true);
      expect(
        await writeLiveCell(
          f.map,
          'A2',
          '=99',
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

  it('writes typed scalar values, preserves stable identities and transfers local grid authority', async () => {
    const f = fixture();
    const binding = bindSources(f.destination.store, f.docs, f.guard);
    try {
      await binding.ready;
      const write = (
        cell: string,
        next: string,
        expected: string,
        view = 'sheet'
      ) =>
        writeLiveCell(f.map, cell, next, expected, undefined, undefined, view);
      expect(canWriteLiveCell(f.map, 'A1', undefined, 'sheet')).toBe(false);
      expect(canWriteLiveCell(f.map, 'G2', undefined, 'sheet')).toBe(false);
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'canvas-grid')).toBe(
        false
      );
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'chart:x')).toBe(false);
      expect(await write('A2', '9', '8')).toBe(true);
      expect(f.data.cellValueGet(f.second, f.cost)).toBe(9);
      expect(calculateSheet(f.map)('E1')).toBe('21');
      expect(await write('B2', 'FAUX', 'TRUE')).toBe(true);
      expect(f.data.cellValueGet(f.second, f.booked)).toBe(false);
      expect(await write('D2', '101', '75')).toBe(false);
      expect(await write('D2', '80.5', '75')).toBe(true);
      expect(f.data.cellValueGet(f.second, f.progress)).toBe(80.5);
      expect(await write('C2', '2026-02-30', '2026-12-28')).toBe(false);
      expect(await write('C2', '2027-01-03', '2026-12-28')).toBe(true);
      expect(f.data.cellValueGet(f.second, f.date)).toBe(
        new Date(2027, 0, 3).getTime()
      );
      expect(await write('A2', '0x10', '9')).toBe(false);
      const nativeWriter = 'another-native-view';
      expect(
        assignDatabaseAuthority(f.db, f.second, f.cost, nativeWriter)
      ).toBe(true);
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'sheet')).toBe(false);
      expect(await write('A2', '10', '9')).toBe(false);
      expect(await toggleLiveCellAuthority(f.map, 'A2', 'sheet')).toBe(true);
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'sheet')).toBe(true);
      expect(f.data.cellValueChange(f.second, f.cost, 10)).toBe(false);
      f.map.set(
        'canvasPlacement',
        JSON.stringify({ x: 0, y: 0, width: 500, height: 300 })
      );
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'canvas-grid')).toBe(
        false
      );
      expect(await toggleLiveCellAuthority(f.map, 'A2', 'canvas-grid')).toBe(
        true
      );
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'sheet')).toBe(false);
      expect(await write('A2', '10', '9', 'canvas-grid')).toBe(true);
      expect(f.data.cellValueGet(f.second, f.cost)).toBe(10);
      expect(databaseCellAuthority(f.db, f.second, f.cost)).toBe(
        resolvePinnedDatabaseCell(
          f.destination.store,
          f.source.store,
          'A2',
          'canvas-grid'
        )?.writer
      );
      f.map.delete('canvasPlacement');
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'canvas-grid')).toBe(
        false
      );
      // Canonical source can deliberately recover an orphaned placement.
      expect(assignDatabaseAuthority(f.db, f.second, f.cost, null)).toBe(true);
      expect(await write('A2', '11', '10')).toBe(true);
      for (const key of ['A2', 'B2', 'C2', 'D2'])
        expect(f.map.has(key)).toBe(false);
      expect(f.data.cellValueGet(f.first, f.cost)).toBe(12);
    } finally {
      binding.release();
    }
  });

  it('edits only actual direct chart Data fields and transfers authority across chart placements', async () => {
    const f = fixture();
    const chart: SheetChart = {
      kind: 'range',
      options: {
        title: 'Budget',
        type: 'bar',
        labels: 'B2:B3',
        values: 'A2:A3',
      },
    };
    const id = f.destination.store.addBlock(
      'affine:chart',
      {
        sourceMode: 'sheet',
        linkedChart: chart.options,
      },
      f.destination.note
    );
    const key = 'chart:budget';
    const placement = JSON.stringify({ x: 10, y: 10, width: 440, height: 280 });
    f.map.set(key, JSON.stringify(chart));
    f.map.set('sheet:' + key, placement);
    f.map.set('canvas:' + key, placement);
    const binding = bindSources(f.destination.store, f.docs, f.guard);
    const note = 'chart-block:' + id;
    const sheet = 'chart:sheet:' + key;
    const canvas = 'chart:canvas:' + key;
    const data = (view: string) =>
      sheetChartData(
        f.map,
        view === note ? undefined : key,
        chart,
        false,
        () => true,
        view
      ).rows[0].cells[1];
    try {
      await binding.ready;
      expect(canWriteLiveCell(f.map, 'A2', undefined, note)).toBe(true);
      expect(
        canWriteLiveCell(f.map, 'A2', undefined, 'chart-block:forged')
      ).toBe(false);
      expect(canWriteLiveCell(f.map, 'C2', undefined, note)).toBe(false);
      expect(
        canWriteLiveCell(f.map, 'A2', undefined, 'chart:sheet:chart:forged')
      ).toBe(false);
      expect(await data(note).write?.('19')).toBe(true);
      expect(f.data.cellValueGet(f.second, f.cost)).toBe(19);
      expect(await data(note).authority?.toggle()).toBe(true);
      expect(data(sheet).write).toBeUndefined();
      expect(f.data.cellValueChange(f.second, f.cost, 20)).toBe(false);
      expect(await data(sheet).authority?.toggle()).toBe(true);
      expect(data(note).write).toBeUndefined();
      expect(await data(sheet).write?.('20')).toBe(true);
      expect(await data(canvas).authority?.toggle()).toBe(true);
      expect(await data(canvas).write?.('21')).toBe(true);
      expect(await data(canvas).authority?.toggle()).toBe(true);
      expect(f.data.cellValueGet(f.second, f.cost)).toBe(21);
      expect(calculateSheet(f.map)('E1')).toBe('33');
      expect(f.map.has('A2')).toBe(false);
      const stale = data(note);
      const model = f.destination.store.getModelById(id)!;
      f.destination.store.updateBlock(model, {
        linkedChart: { ...chart.options, values: 'D2:D3' },
      });
      expect(stale.draft?.()).toBe(false);
      expect(await stale.write?.('99')).toBe(false);
      expect(f.data.cellValueGet(f.second, f.cost)).toBe(21);
      expect(canWriteLiveCell(f.map, 'A2', undefined, note)).toBe(false);
      f.map.delete('sheet:' + key);
      expect(canWriteLiveCell(f.map, 'A2', undefined, sheet)).toBe(false);
      f.map.set('sheet:' + key, placement);
      f.map.set(
        key,
        JSON.stringify({
          kind: 'reference',
          sourceDocId: f.source.store.id,
          chartId: 'chart:source',
        })
      );
      expect(canWriteLiveCell(f.map, 'A2', undefined, sheet)).toBe(false);
      f.destination.store.updateBlock(model, { sourceMode: 'own' });
      expect(canWriteLiveCell(f.map, 'D2', undefined, note)).toBe(false);
    } finally {
      binding.release();
    }
  });

  it('edits real mapped schedule scalars with constraints, local transfer, filtering and draft CAS', async () => {
    const f = fixture();
    const mapping = { title: 'H', duration: 'A', start: 'C', progress: 'D' };
    f.map.set('H1', 'Title');
    f.map.set('H2', 'First task');
    f.map.set('H3', 'Second task');
    const props = {
      kind: 'database',
      layout: 'gantt',
      source: {
        workspaceId: f.destination.store.workspace.id,
        docId: f.destination.store.id,
        blockId: '',
        sheet: true,
      },
      ganttFields: mapping,
    };
    const id = f.destination.store.addBlock(
      'affine:linked-data',
      props,
      f.destination.note
    );
    const model = f.destination.store.getModelById(id)!;
    const alias = 'schedule:' + f.destination.store.id + ':' + id;
    const binding = bindSources(f.destination.store, f.docs, f.guard);
    try {
      await binding.ready;
      const writable = (cell: string) =>
        canWriteLiveCell(f.map, cell, undefined, alias);
      const write = (
        cell: string,
        next: string,
        before: string,
        draft?: () => boolean
      ) => writeLiveCell(f.map, cell, next, before, undefined, draft, alias);
      expect(writable('A2')).toBe(true);
      expect(writable('B2')).toBe(false);
      expect(writable('C1')).toBe(false);
      expect(
        canWriteLiveCell(
          f.map,
          'A2',
          undefined,
          'schedule:' + f.destination.store.id + ':forged'
        )
      ).toBe(false);
      expect(await write('A2', '1.5', '8')).toBe(false);
      expect(await write('A2', '3651', '8')).toBe(false);
      expect(await write('A2', '0', '8')).toBe(true);
      expect(f.data.cellValueGet(f.second, f.cost)).toBe(0);
      expect(await write('D2', '101', '75')).toBe(false);
      expect(await write('D2', '80', '75')).toBe(true);
      expect(await write('C2', '2027-01-03', '2026-12-28')).toBe(true);
      expect(assignDatabaseAuthority(f.db, f.second, f.cost, 'native')).toBe(
        true
      );
      expect(writable('A2')).toBe(false);
      expect(liveCellAuthority(f.map, 'A2', alias).editable).toBe(true);
      expect(await toggleLiveCellAuthority(f.map, 'A2', alias)).toBe(true);
      expect(await write('A2', '4', '0')).toBe(true);
      expect(f.data.cellValueChange(f.second, f.cost, 5)).toBe(false);
      expect(await toggleLiveCellAuthority(f.map, 'A2', alias)).toBe(true);
      const captured = captureLiveCell(f.map, 'C2', alias);
      const identity = liveCellIdentity(f.map, 'C2', alias);
      f.data.cellValueChange(
        f.second,
        f.date,
        new Date(2027, 0, 3, 12).getTime()
      );
      expect(captured?.()).toBe(false);
      expect(liveCellIdentity(f.map, 'C2', alias)).not.toBe(identity);
      expect(await write('C2', '2027-01-04', '2027-01-03', captured)).toBe(
        false
      );
      f.destination.store.updateBlock(model, { filter: 'Second task' });
      expect(writable('A2')).toBe(false);
      expect(writable('A3')).toBe(true);
      f.destination.store.updateBlock(model, {
        filter: '',
        layout: 'calendar',
      });
      expect(writable('A2')).toBe(true);
      f.destination.store.updateBlock(model, { layout: 'kanban' });
      expect(writable('A2')).toBe(true);
      f.destination.store.updateBlock(model, {
        ganttFields: { ...mapping, progress: 'B' },
      });
      expect(writable('B2')).toBe(false);
      expect(writable('D2')).toBe(false);
      f.destination.store.updateBlock(model, {
        source: { ...props.source, docId: f.source.store.id },
      });
      expect(writable('A2')).toBe(false);
      expect(f.map.has('A2')).toBe(false);
    } finally {
      binding.release();
    }
  });

  it('resolves an explicit source-only schedule without ambient projection and refuses unrelated data', () => {
    const f = fixture();
    f.map.delete('link:G1:G3');
    f.map.delete('E1');
    f.map.delete('F1');
    f.map.set('H1', 'Title');
    f.map.set('H2', 'First task');
    f.map.set('H3', 'Second task');
    const id = f.destination.store.addBlock(
      'affine:linked-data',
      {
        kind: 'database',
        layout: 'gantt',
        source: {
          workspaceId: f.destination.store.workspace.id,
          docId: f.destination.store.id,
          blockId: '',
          sheet: true,
        },
        ganttFields: { title: 'H', duration: 'A', start: 'C', progress: 'D' },
      },
      f.destination.note
    );
    const alias = 'schedule:' + f.destination.store.id + ':' + id;
    const scoped = { scheduleSourceOnly: true };
    expect(projections(f.map)).toBeUndefined();
    const metadata = pinnedDatabaseTarget(
      f.destination.store,
      'A2',
      alias,
      scoped
    );
    const actual = resolvePinnedDatabaseCell(
      f.destination.store,
      f.source.store,
      'A2',
      alias,
      scoped
    );
    expect(metadata?.scheduleKind).toBe('duration');
    expect(actual?.scheduleKind).toBe('duration');
    expect(actual?.placementFingerprint).toBe(metadata?.placementFingerprint);
    expect(actual?.rawValue).toBe(8);
    expect(validPinnedScheduleValue('duration', 'number', 0)).toBe(true);
    expect(validPinnedScheduleValue('duration', 'number', 1.5)).toBe(false);
    const model = f.destination.store.getModelById(id)!;
    f.destination.store.updateBlock(model, { filter: 'Second task' });
    expect(
      resolvePinnedDatabaseCell(
        f.destination.store,
        f.source.store,
        'A2',
        alias,
        scoped
      )
    ).toBeUndefined();
    f.destination.store.updateBlock(model, { filter: '' });
    f.map.set('E1', '=SUM(A2:A3)');
    expect(
      pinnedDatabaseTarget(f.destination.store, 'A2', alias, scoped)
    ).toBeUndefined();
  });

  it('rejects stale drafts, changed target metadata, same-display date collisions and revoked permissions', async () => {
    const f = fixture();
    const binding = bindSources(f.destination.store, f.docs, f.guard);
    try {
      await binding.ready;
      const draft = captureLiveCell(f.map, 'A2', 'sheet');
      expect(draft?.()).toBe(true);
      f.data.cellValueChange(f.first, f.cost, 8);
      f.map.set(
        'link:A1:D3',
        JSON.stringify({ ...f.pinned, rowIds: [f.first, f.second] })
      );
      await vi.waitFor(() =>
        expect(captureLiveCell(f.map, 'A2', 'sheet')?.()).toBe(true)
      );
      expect(draft?.()).toBe(false);
      expect(
        await writeLiveCell(f.map, 'A2', '99', '8', undefined, draft, 'sheet')
      ).toBe(false);
      expect(f.data.cellValueGet(f.first, f.cost)).toBe(8);
      f.map.set('link:A1:D3', JSON.stringify(f.pinned));
      await vi.waitFor(() =>
        expect(captureLiveCell(f.map, 'C2', 'sheet')?.()).toBe(true)
      );
      const dateDraft = captureLiveCell(f.map, 'C2', 'sheet');
      const noon = new Date(2026, 11, 28, 12).getTime();
      f.data.cellValueChange(f.second, f.date, noon);
      expect(dateDraft?.()).toBe(false);
      expect(
        await writeLiveCell(
          f.map,
          'C2',
          '2026-12-28',
          '2026-12-28',
          undefined,
          undefined,
          'sheet'
        )
      ).toBe(true);
      expect(f.data.cellValueGet(f.second, f.date)).toBe(noon);
      const pending = writeLiveCell(
        f.map,
        'A2',
        '99',
        '8',
        undefined,
        undefined,
        'sheet'
      );
      f.read.next(false);
      expect(await pending).toBe(false);
      expect(f.data.cellValueGet(f.second, f.cost)).toBe(8);
      expect(canWriteLiveCell(f.map, 'A2', undefined, 'sheet')).toBe(false);
    } finally {
      binding.release();
    }
  });

  it('edits a pinned scalar through the actual grid formula bar', async () => {
    const f = fixture();
    const binding = bindSources(f.destination.store, f.docs, f.guard);
    const host = document.createElement('div');
    document.body.append(host);
    let dispose: (() => void) | undefined;
    try {
      await binding.ready;
      dispose = mountSpreadsheet(host, f.map, false, { initialCell: 'A2' });
      const formula = host.querySelector<HTMLInputElement>(
        'input[aria-label="Value or formula"]'
      )!;
      expect(formula.readOnly).toBe(false);
      formula.value = '19';
      formula.dispatchEvent(new Event('input'));
      formula.form!.dispatchEvent(new Event('submit', { cancelable: true }));
      await vi.waitFor(() =>
        expect(f.data.cellValueGet(f.second, f.cost)).toBe(19)
      );
      expect(calculateSheet(f.map)('E1')).toBe('31');
      expect(f.map.has('A2')).toBe(false);
    } finally {
      dispose?.();
      binding.release();
      host.remove();
    }
  });

  it('rejects malformed scalar edit text without coercing invalid values', () => {
    for (const value of ['NaN', 'Infinity', '0x10', '=', '1,2'])
      expect(parsePinnedDatabaseValue('number', value)).toBeUndefined();
    expect(parsePinnedDatabaseValue('number', '')).toEqual({ value: null });
    expect(parsePinnedDatabaseValue('checkbox', '')).toBeUndefined();
    expect(parsePinnedDatabaseValue('progress', '-1')).toBeUndefined();
    expect(parsePinnedDatabaseValue('date', '2026-02-30')).toBeUndefined();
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
