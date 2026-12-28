// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  databaseAuthorityMapKey,
  type DatabaseBlockModel,
  databaseCellKey,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { describe, expect, it } from 'vitest';

import { chartBlockFlavour, type ChartBlockModel } from '../chart/model';
import { authorityDialogSelection } from './database-authority-selection';
import {
  captureDatabaseRepresentation,
  recoverDatabaseAuthority,
  resolveDatabaseRepresentation,
} from './database-representation';
import { scheduleDatabase } from './gantt-source';
import { linkedDataFlavour, type LinkedDataModel } from './model';

const extensions = getStoreManager().config.init().value.get('store');

function fixture() {
  const workspace = new TestWorkspace({ id: 'workspace' });
  workspace.meta.initialize();
  function create(id: string) {
    const store = workspace.createDoc(id).getStore({ extensions });
    store.load();
    const root = store.addBlock('affine:page', { title: new Text(id) });
    const note = store.addBlock('affine:note', {}, root);
    return { store, root, note };
  }
  const source = create('source');
  const dest = create('destination');
  const dbId = source.store.addBlock(
    'affine:database',
    {
      title: new Text('Budget'),
      views: [{ id: 'table', name: 'Table', mode: 'table' }],
    },
    source.note
  );
  const db = source.store.getModelById(dbId) as DatabaseBlockModel;
  const data = new DatabaseBlockDataSource(db);
  const cost = data.propertyAdd('end', { type: 'number', name: 'Cost' })!;
  const start = data.propertyAdd('end', { type: 'date', name: 'Start' })!;
  const row = data.rowAdd('end');
  expect(data.cellValueChange(row, cost, 12)).toBe(true);
  const alias = dest.store.addBlock(
    linkedDataFlavour,
    {
      kind: 'database',
      layout: 'table',
      source: {
        workspaceId: workspace.id,
        docId: source.store.id,
        blockId: db.id,
      },
    },
    dest.note
  );
  return { source, dest, db, data, cost, start, row, alias };
}

describe('real native database scalar representations', () => {
  it('derives the writer from actual placement, rejects stale policy and typed writes, and recovers from the canonical source', () => {
    const { source, dest, db, data, cost, row, alias } = fixture();
    const linked = { kind: 'linked-view', blockId: alias } as const;
    const native = {
      kind: 'native-view',
      databaseId: db.id,
      viewId: 'table',
    } as const;
    const inspect = () =>
      captureDatabaseRepresentation(
        dest.store,
        source.store,
        linked,
        row,
        cost,
        () => true
      )!;
    const stale = captureDatabaseRepresentation(
      source.store,
      source.store,
      native,
      row,
      cost,
      () => true
    )!;
    expect(inspect().value).toBe(12);
    expect(inspect().authority).toBe('shared');
    expect(inspect().select()).toBe(true);
    expect(stale.select()).toBe(false);
    expect(inspect().authority).toBe('selected');
    expect(inspect().write(true)).toBe(false);
    expect(inspect().write(NaN)).toBe(false);
    expect(inspect().write(23.75)).toBe(true);
    expect(data.cellValueGet(row, cost)).toBe(23.75);
    const sourceCapture = captureDatabaseRepresentation(
      source.store,
      source.store,
      native,
      row,
      cost,
      () => true
    )!;
    expect(sourceCapture.authority).toBe('other');
    expect(sourceCapture.writable()).toBe(false);
    expect(sourceCapture.canRelease()).toBe(true);
    expect(sourceCapture.select()).toBe(true);
    expect(inspect().authority).toBe('other');
    expect(inspect().write(99)).toBe(false);
    expect(inspect().release()).toBe(false);
    const sourceOwner = captureDatabaseRepresentation(
      source.store,
      source.store,
      native,
      row,
      cost,
      () => true
    )!;
    expect(sourceOwner.write(24)).toBe(true);
    expect(sourceOwner.release()).toBe(true);
    expect(inspect().authority).toBe('shared');
    const old = inspect();
    dest.store.updateBlock(alias, {
      source: { workspaceId: 'wrong', docId: source.store.id, blockId: db.id },
    });
    expect(old.write(99)).toBe(false);
    expect(inspect()).toBeUndefined();
    expect(data.cellValueGet(row, cost)).toBe(24);
  });

  it('supports only real compatible Gantt mappings and rejects changes while an edit is pending', () => {
    const { source, dest, db, data, cost, start, row, alias } = fixture();
    const linked = { kind: 'linked-view', blockId: alias } as const;
    const model = dest.store.getModelById(alias) as LinkedDataModel;
    dest.store.updateBlock(model, {
      layout: 'gantt',
      ganttFields: { title: 'title', duration: cost, start },
    });
    const duration = captureDatabaseRepresentation(
      dest.store,
      source.store,
      linked,
      row,
      cost,
      () => true
    )!;
    expect(duration.validValue(1)).toBe(true);
    expect(duration.validValue(0)).toBe(false);
    expect(duration.validValue(2.5)).toBe(false);
    // A valid day timestamp is distinct from a duration scalar.
    const date = captureDatabaseRepresentation(
      dest.store,
      source.store,
      linked,
      row,
      start,
      () => true
    )!;
    expect(date.validValue(0)).toBe(true);
    expect(date.validValue(Infinity)).toBe(false);
    expect(date.validValue(Number.MAX_VALUE)).toBe(false);
    const schedule = scheduleDatabase(
      db,
      () => true,
      duration.target.writer,
      true
    );
    expect(schedule.authority?.(row, start, 'duration')).toBeUndefined();
    expect(schedule.authority?.(row, cost, 'duration')).toBeDefined();
    expect(schedule.write?.(row, cost, '12', '0', 'duration')).toBe(false);
    expect(schedule.write?.(row, cost, '12', '2', 'duration')).toBe(true);
    expect(data.cellValueGet(row, cost)).toBe(2);
    dest.store.updateBlock(model, {
      ganttFields: { title: 'title', start: cost, duration: start },
    });
    expect(duration.select()).toBe(false);
    expect(
      captureDatabaseRepresentation(
        dest.store,
        source.store,
        linked,
        row,
        cost,
        () => true
      )
    ).toBeUndefined();
    dest.store.updateBlock(model, {
      layout: 'table',
      filter: 'does not match',
    });
    expect(
      captureDatabaseRepresentation(
        dest.store,
        source.store,
        linked,
        row,
        cost,
        () => true
      )
    ).toBeUndefined();
    dest.store.updateBlock(model, { layout: 'dashboard', filter: '' });
    expect(resolveDatabaseRepresentation(dest.store, linked)).toBeUndefined();
  });

  it('checks actual chart mode and rejects stale captures when a chart changes source mode', () => {
    const { source, db, cost, row } = fixture();
    const chartId = source.store.addBlock(
      chartBlockFlavour,
      {
        sourceMode: 'table',
        tableChart: {
          sourceId: db.id,
          title: 'Chart',
          type: 'bar',
          header: false,
          category: 'title',
          measure: cost,
          aggregation: 'sum',
        },
      },
      source.note
    );
    const rep = { kind: 'chart', blockId: chartId } as const;
    const edit = captureDatabaseRepresentation(
      source.store,
      source.store,
      rep,
      row,
      cost,
      () => true
    )!;
    expect(edit.value).toBe(12);
    expect(edit.select()).toBe(true);
    const selected = captureDatabaseRepresentation(
      source.store,
      source.store,
      rep,
      row,
      cost,
      () => true
    )!;
    expect(selected.write(30)).toBe(true);
    const chart = source.store.getModelById(chartId) as ChartBlockModel;
    source.store.updateBlock(chart, { sourceMode: 'own' });
    expect(resolveDatabaseRepresentation(source.store, rep)).toBeUndefined();
    expect(selected.release()).toBe(false);
    expect(recoverDatabaseAuthority(db, row, cost, () => true).release()).toBe(
      true
    );
  });

  it('honors a canvas chart lock when resolving the representation', () => {
    const { source, db, cost, row } = fixture();
    const surfaceId = source.store.addBlock('affine:surface', {}, source.root);
    const chartId = source.store.addBlock(
      chartBlockFlavour,
      {
        lockedBySelf: true,
        sourceMode: 'table',
        tableChart: {
          sourceId: db.id,
          title: 'Chart',
          type: 'bar',
          header: false,
          category: 'title',
          measure: cost,
          aggregation: 'sum',
        },
      },
      surfaceId
    );
    const rep = { kind: 'chart', blockId: chartId } as const;
    expect(resolveDatabaseRepresentation(source.store, rep)).toBeUndefined();
    const chart = source.store.getModelById(chartId) as ChartBlockModel;
    chart.lockedBySelf = false;
    const edit = captureDatabaseRepresentation(
      source.store,
      source.store,
      rep,
      row,
      cost,
      () => true
    );
    expect(edit?.value).toBe(12);
    chart.lockedBySelf = true;
    expect(edit?.write(19)).toBe(false);
  });

  it('only releases an orphan from the actual source and never overrides a changed authority', () => {
    const { source, db, cost } = fixture();
    const map = source.store.spaceDoc.getMap<string>(databaseAuthorityMapKey);
    const key = databaseCellKey(db.id, 'removed-row', cost);
    map.set(key, 'owner');
    const stale = recoverDatabaseAuthority(db, 'removed-row', cost, () => true);
    map.set(key, 'new-owner');
    expect(stale.release()).toBe(false);
    expect(
      recoverDatabaseAuthority(db, 'removed-row', cost, () => false).release()
    ).toBe(false);
    expect(
      recoverDatabaseAuthority(db, 'removed-row', cost, () => true).release()
    ).toBe(true);
    expect(map.has(key)).toBe(false);
  });
});

describe('source authority selection drafts', () => {
  it('preserves pending native choice on unrelated transactions and marks changed owner or removed view as conflict', () => {
    const draft = {
      rowId: 'row',
      columnId: 'property',
      writer: 'native-view',
      before: 'alias-owner',
    };
    const choices = ['', 'native-view'];
    expect(
      authorityDialogSelection('row', 'property', 'alias-owner', choices, draft)
    ).toMatchObject({
      writer: 'native-view',
      conflicted: false,
      expected: 'alias-owner',
    });
    expect(
      authorityDialogSelection(
        'row',
        'property',
        'another-owner',
        choices,
        draft
      )
    ).toMatchObject({
      writer: 'native-view',
      conflicted: true,
      expected: 'alias-owner',
    });
    expect(
      authorityDialogSelection('row', 'property', 'alias-owner', [''], draft)
        .conflicted
    ).toBe(true);
    expect(
      authorityDialogSelection(
        'other-row',
        'property',
        'alias-owner',
        choices,
        draft
      ).conflicted
    ).toBe(true);
    const release = { ...draft, writer: '' };
    expect(
      authorityDialogSelection(
        'row',
        'property',
        'alias-owner',
        choices,
        release
      )
    ).toMatchObject({ writer: '', conflicted: false });
    expect(
      authorityDialogSelection('row', 'property', 'alias-owner', choices)
    ).toMatchObject({ writer: '', conflicted: false, ownerVisible: false });
  });
});
