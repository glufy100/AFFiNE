// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { databaseTool } from '@affine/core/desktop/local-mcp/data';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  assignDatabaseAuthority,
  databaseAuthorityMapKey,
  type DatabaseBlockModel,
  databaseCellKey,
  databaseViewWriter,
  nativeDatabaseViewWriter,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { computed } from '@preact/signals-core';
import { describe, expect, it } from 'vitest';

import { tableChartData } from '../chart/table-source';
import {
  captureDatabaseAuthority,
  captureDatabaseProperty,
} from './database-write';
import { scheduleDatabase } from './gantt-source';

const extensions = getStoreManager().config.init().value.get('store');

function fixture() {
  const workspace = new TestWorkspace({ id: 'test' });
  workspace.meta.initialize();
  const store = workspace.createDoc('source').getStore({ extensions });
  store.load();
  const root = store.addBlock('affine:page', { title: new Text('Source') });
  const note = store.addBlock('affine:note', {}, root);
  const id = store.addBlock(
    'affine:database',
    { title: new Text('Tasks') },
    note
  );
  const db = store.getModelById(id) as DatabaseBlockModel;
  const source = new DatabaseBlockDataSource(db);
  const col = source.propertyAdd('end', { type: 'number', name: 'Cost' })!;
  const row = source.rowAdd('end');
  expect(source.cellValueChange(row, col, 10)).toBe(true);
  return { store, db, source, col, row };
}

describe('canonical native database edits', () => {
  it('writes one source property from linked, Gantt and native chart data and rejects stale captures', () => {
    const { store, db, source, col, row } = fixture();
    const writer = databaseViewWriter('destination', 'linked-block');
    const stale = captureDatabaseProperty(
      db,
      row,
      col,
      () => true,
      writer,
      source
    );
    const edit = captureDatabaseProperty(
      db,
      row,
      col,
      () => true,
      writer,
      source
    );
    expect(edit.value).toBe(10);
    expect(edit.write(12)).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(12);
    expect(stale.write(99)).toBe(false);
    const schedule = scheduleDatabase(db, () => true, writer);
    expect(schedule.write?.(row, col, '12', '15')).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(15);
    expect(schedule.write?.(row, col, '12', '18')).toBe(false);
    const view = tableChartData(store, {
      sourceId: db.id,
      title: 'Cost',
      type: 'bar',
      header: false,
      category: 'title',
      measure: col,
      aggregation: 'sum',
    });
    const index = view!.columns.indexOf('Cost');
    expect(view!.rows[0].cells[index].write?.('19')).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(19);
    const invalid = captureDatabaseProperty(
      db,
      row,
      col,
      () => true,
      writer,
      source
    );
    expect(invalid.write(NaN)).toBe(false);
    let allowed = true;
    const denied = captureDatabaseProperty(
      db,
      row,
      col,
      () => allowed,
      writer,
      source
    );
    allowed = false;
    expect(denied.write(20)).toBe(false);
    expect(source.cellValueGet(row, col)).toBe(19);
    expect(store.spaceDoc.share.has(databaseAuthorityMapKey)).toBe(false);
  });

  it('updates existing rich-text properties through the MCP without losing the value', () => {
    const { store, db, source, row } = fixture();
    const col = source.propertyAdd('end', {
      type: 'rich-text',
      name: 'Status',
    })!;
    expect(source.cellValueChange(row, col, new Text('Ready'))).toBe(true);
    const update = (value: string) =>
      databaseTool(store, {
        name: 'update_database_cell',
        args: {
          docId: store.id,
          databaseId: db.id,
          rowId: row,
          columnId: col,
          value,
        },
      });
    update('Sold');
    expect(source.cellValueGet(row, col)?.toString()).toBe('Sold');
    update('');
    expect(source.cellValueGet(row, col)?.toString()).toBe('');
    update('Restocked');
    expect(source.cellValueGet(row, col)?.toString()).toBe('Restocked');
  });

  it('initializes and edits responsive linked properties independently of the native mobile view feature gate', () => {
    const { store, db, source, col, row } = fixture();
    // Model the upstream experimental mobile database UI being disabled.
    Object.defineProperty(source, 'readonly$', { value: { value: true } });
    expect(source.readonly$.value).toBe(true);
    expect(source.cellValueChange(row, col, 12)).toBe(true);
    const writer = databaseViewWriter('destination', 'linked-block');
    expect(
      captureDatabaseProperty(db, row, col, () => true, writer, source).write(
        23.75
      )
    ).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(23.75);
    store.readonly = true;
    expect(source.cellValueChange(row, col, 99)).toBe(false);
    expect(
      captureDatabaseProperty(db, row, col, () => true, writer, source).write(
        99
      )
    ).toBe(false);
    expect(source.cellValueGet(row, col)).toBe(23.75);
  });

  it('protects scalar authority through generic block mutations and the underlying undo manager', () => {
    const { store, db, source, col, row } = fixture();
    const note = db.parent!;
    const target = store.addBlock('affine:note', {}, store.root!);
    const writer = databaseViewWriter('destination', 'linked-block');
    store.captureSync();
    expect(source.cellValueChange(row, col, 22)).toBe(true);
    store.captureSync();
    expect(store.history.undoManager.canUndo()).toBe(true);
    const readonly = computed(() => source.cellReadonlyGet(row, col));
    expect(readonly.value).toBe(false);
    expect(source.propertyCanDelete(col)).toBe(true);
    expect(assignDatabaseAuthority(db, row, col, writer)).toBe(true);
    expect(readonly.value).toBe(true);
    expect(source.propertyCanDelete(col)).toBe(false);
    expect(store.history.undoManager.canUndo()).toBe(false);
    expect(store.history.undoManager.undo()).toBeNull();
    expect(store.history.undoManager.redo()).toBeNull();
    expect(source.cellValueGet(row, col)).toBe(22);
    expect(() => store.deleteBlock(row)).toThrow('source-of-truth');
    expect(() => store.deleteBlock(db)).toThrow('source-of-truth');
    expect(() => store.deleteBlock(note)).toThrow('source-of-truth');
    expect(() =>
      store.moveBlocks([store.getModelById(row)!], store.getModelById(target)!)
    ).toThrow('source-of-truth');
    expect(() => store.updateBlock(db, { children: [] })).toThrow(
      'source-of-truth'
    );
    expect(() => store.updateBlock(db, { cells: {} })).toThrow(
      'source-of-truth'
    );
    expect(() =>
      store.updateBlock(db, () => {
        db.props.cells = {};
      })
    ).toThrow('source-of-truth');
    expect(() => store.assertMutationAllowed({ kind: 'restore' })).toThrow(
      'source-of-truth'
    );
    expect(() =>
      store.addBlock(
        'affine:note',
        { children: [store.getModelById(row)!] },
        store.root!
      )
    ).toThrow('source-of-truth');
    expect(
      captureDatabaseProperty(db, row, col, () => true, writer, source).write(
        23
      )
    ).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(23);
    // The original owner can release the policy even with the alias absent.
    expect(assignDatabaseAuthority(db, row, col, null)).toBe(true);
    expect(readonly.value).toBe(false);
    expect(store.history.undoManager.canUndo()).toBe(true);
    expect(source.cellValueChange(row, col, 24)).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(24);
  });

  it('transfers scalar authority across stable native placements, linked views and source recovery', () => {
    const { store, db, source, col, row } = fixture();
    db.props.views = [
      { id: 'table-view', name: 'Table', mode: 'table' },
      { id: 'second-view', name: 'Second', mode: 'table' },
    ];
    const table = nativeDatabaseViewWriter(store.id, db.id, 'table-view');
    const second = source.cellWriterForView('second-view');
    const alias = databaseViewWriter('destination', 'linked');
    let allowed = true;
    const delayed = captureDatabaseAuthority(
      db,
      row,
      col,
      alias,
      () => allowed
    );
    expect(delayed?.selected).toBe(false);
    allowed = false;
    expect(delayed?.toggle()).toBe(false);
    allowed = true;
    expect(assignDatabaseAuthority(db, row, col, table)).toBe(true);
    expect(delayed?.toggle()).toBe(false); // stale policy compare-and-set
    expect(source.cellReadonlyGet(row, col, table)).toBe(false);
    expect(source.cellReadonlyGet(row, col, second)).toBe(true);
    expect(source.cellValueChange(row, col, 15, table)).toBe(true);
    expect(source.cellValueChange(row, col, 16, second)).toBe(false);
    const transfer = captureDatabaseAuthority(db, row, col, alias, () => true);
    expect(transfer?.toggle()).toBe(true);
    expect(source.cellValueChange(row, col, 17, table)).toBe(false);
    expect(
      captureDatabaseProperty(db, row, col, () => true, alias, source).write(18)
    ).toBe(true);
    expect(assignDatabaseAuthority(db, row, col, null)).toBe(true);
    expect(source.cellValueChange(row, col, 19, second)).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(19);
    expect(assignDatabaseAuthority(db, row, col, table)).toBe(true);
    db.props.views = db.props.views.filter(view => view.id !== 'table-view');
    expect(source.cellValueChange(row, col, 99, table)).toBe(false);
    expect(assignDatabaseAuthority(db, row, col, null)).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(19);
  });

  it('prepares stable writer policy without enabling a premature authority UI', () => {
    const { store, db, source, col, row } = fixture();
    // Internal future-policy test. No user feature creates this metadata.
    const writer = databaseViewWriter('destination', 'linked-block');
    const authority = store.spaceDoc.getMap<string>(databaseAuthorityMapKey);
    const key = databaseCellKey(db.id, row, col);
    authority.set(key, writer);
    expect(source.cellValueChange(row, col, 99)).toBe(false);
    expect(source.cellValueGet(row, col)).toBe(10);
    expect(
      captureDatabaseProperty(db, row, col, () => true, writer, source).write(
        11
      )
    ).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(11);
    expect(() =>
      databaseTool(store, {
        name: 'update_database_cell',
        args: {
          docId: store.id,
          databaseId: db.id,
          rowId: row,
          columnId: col,
          value: 12,
        },
      })
    ).toThrow('read-only');
    source.propertyDelete(col);
    expect(db.props.columns.some(c => c.id === col)).toBe(true);
    source.propertyTypeSet(col, 'rich-text');
    expect(db.props.columns.find(c => c.id === col)?.type).toBe('number');
    source.rowDelete([row]);
    expect(db.children.some(child => child.id === row)).toBe(true);
    authority.delete(key);
    expect(source.cellValueChange(row, col, 17)).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(17);
  });
});
